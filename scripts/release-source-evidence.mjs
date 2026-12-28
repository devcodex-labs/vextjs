#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import {
  classifyReleaseEntry,
  isPackagePublicationJob,
} from "./release-entry.mjs";

const repository = "devcodex-labs/vextjs";
const ciPath = ".github/workflows/ci.yml";
const releasePath = ".github/workflows/release.yml";
const root = fileURLToPath(new URL("../", import.meta.url));
const packageAdmission = "Package Admission";
const admissionStep = "Require every package gate to succeed";
const packageSteps = [
  "Verify public exports and package composition",
  "Verify public surface coverage",
  "Verify package documentation source contracts",
  "Verify adapter startup contract",
];
const ciChecks = new Map([
  [packageAdmission, [admissionStep]],
  ["Package Contracts (Node 22)", packageSteps],
  ["E2E Tests (Node 22)", ["Run E2E tests"]],
  ...[20, 22].flatMap((version) => [
    [
      `Lint & Typecheck (Node ${version})`,
      [
        "ESLint",
        "Prettier format check",
        "TypeScript type check",
        "Public type contract tests",
        "Build (verify compilation)",
      ],
    ],
    [`Unit Tests (Node ${version})`, ["Run unit tests"]],
    [`Integration Tests (Node ${version})`, ["Run integration tests"]],
  ]),
]);
const websiteJobs = new Set(["Build Docs", "Website Admission", "CI ✅"]);
const waitLimit = 15 * 60_000;
const success = (entry) =>
  entry?.status === "completed" && entry.conclusion === "success";
const positiveInteger = (number) => Number.isSafeInteger(number) && number > 0;
const failed = (entry) =>
  entry?.status === "completed" &&
  ["failure", "timed_out", "startup_failure", "action_required"].includes(
    entry.conclusion,
  );
const cancelled = (job) =>
  job?.status === "completed" && job.conclusion === "cancelled";

function blocked(run, reason = run.conclusion) {
  return {
    mode: "blocked",
    reason: `main CI run ${run.id} attempt ${run.run_attempt}: ${reason}`,
  };
}

export function actionsReader(token) {
  return async (endpoint) => {
    if (!token) throw new Error("GitHub Actions read token unavailable");
    const response = await fetch(
      `https://api.github.com/repos/${repository}/actions/${endpoint}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok)
      throw new Error(`GitHub Actions API returned HTTP ${response.status}`);
    return response.json();
  };
}

async function workflow(read, name, expectedPath) {
  const metadata = await read(`workflows/${name}`);
  if (metadata.path !== expectedPath || !positiveInteger(metadata.id))
    throw new Error("GitHub Actions returned an unexpected workflow identity");
  return metadata.id;
}

function isTrusted(run, { workflowId, workflowPath, sha, event, branch }) {
  return (
    run?.repository?.full_name === repository &&
    run.head_repository?.full_name === repository &&
    run.workflow_id === workflowId &&
    run.path === workflowPath &&
    run.event === event &&
    run.head_branch === branch &&
    run.head_sha === sha &&
    positiveInteger(run.id) &&
    positiveInteger(run.run_attempt)
  );
}

async function jobsOfAttempt(read, run) {
  const result = await read(
    `runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  if (
    !Array.isArray(result.jobs) ||
    result.total_count !== result.jobs.length ||
    result.jobs.some(
      (job) =>
        job.run_id !== run.id ||
        job.run_attempt !== run.run_attempt ||
        job.head_sha !== run.head_sha,
    )
  )
    throw new Error(
      "GitHub Actions returned incomplete or mismatched attempt jobs",
    );
  return result.jobs;
}

function exactJob(jobs, name) {
  const matches = jobs.filter((job) => job.name === name);
  return matches.length === 1 ? matches[0] : undefined;
}

async function mainCIReader(read, sha) {
  const workflowId = await workflow(read, "ci.yml", ciPath);
  const identity = {
    workflowId,
    workflowPath: ciPath,
    sha,
    event: "push",
    branch: "main",
  };
  const query = new URLSearchParams({
    branch: "main",
    event: "push",
    head_sha: sha,
    per_page: "30",
  });
  return async () => {
    const runs = await read(`workflows/${workflowId}/runs?${query}`);
    if (
      !Array.isArray(runs.workflow_runs) ||
      runs.total_count !== runs.workflow_runs.length ||
      runs.workflow_runs.some((run) => !isTrusted(run, identity))
    )
      throw new Error(
        "GitHub Actions returned an incomplete or mismatched run list",
      );
    return runs.workflow_runs.sort(
      (a, b) => b.id - a.id || b.run_attempt - a.run_attempt,
    )[0];
  };
}

function fallback(reason) {
  return { mode: "fallback", reason };
}

async function inspectMainAttempt(read, run) {
  const jobs = await jobsOfAttempt(read, run);
  const checks = [...ciChecks].map(([name, steps]) => {
    const job = exactJob(jobs, name);
    return {
      name,
      entries: [job, ...steps.map((step) => exactJob(job?.steps ?? [], step))],
    };
  });
  const packageJobs = jobs.filter(
    (job) => !websiteJobs.has(job.name) && job.name !== "Coverage Report",
  );
  const upstream = packageJobs.filter((job) => job.name !== packageAdmission);
  const failingJob = upstream.find(
    (job) => failed(job) || job.steps?.some(failed),
  );
  if (failingJob) return blocked(run, `${failingJob.name} failed`);

  const [admissionJob, requireAll] = checks.find(
    ({ name }) => name === packageAdmission,
  ).entries;
  if (
    admissionJob?.steps?.some(
      (step) => step.name !== admissionStep && failed(step),
    )
  )
    return blocked(
      run,
      `${packageAdmission} failed outside its aggregate step`,
    );

  if (
    (!failed(admissionJob) ||
      (admissionJob.conclusion === "failure" && failed(requireAll))) &&
    upstream.some(cancelled) &&
    upstream.every((job) => success(job) || cancelled(job)) &&
    checks.every(
      ({ name, entries }) =>
        name === packageAdmission ||
        cancelled(entries[0]) ||
        entries.every(success),
    )
  )
    return fallback(
      `main CI run ${run.id} attempt ${run.run_attempt} has cancelled package jobs`,
    );

  if (failed(admissionJob) || failed(requireAll))
    return blocked(run, `${packageAdmission} failed`);

  const missing = checks.find(({ entries }) => !entries.every(success));
  const unrelatedFailure =
    run.conclusion === "failure" &&
    [...websiteJobs].some((name) => failed(exactJob(jobs, name))) &&
    packageJobs.every(success);
  if (missing)
    return fallback(
      `main CI run ${run.id} attempt ${run.run_attempt} lacks successful ${missing.name} evidence`,
    );
  if (!success(run) && !unrelatedFailure)
    return fallback(
      `main CI run ${run.id} concluded ${run.conclusion ?? "without evidence"}`,
    );
  return {
    mode: "reuse",
    ci: `${run.id}:${run.run_attempt}:${run.conclusion}`,
    reason: `main CI run ${run.id} attempt ${run.run_attempt} verified${unrelatedFailure ? " (failure limited to website or CI summary)" : ""}`,
  };
}

export async function decideReleaseSource({
  read,
  sha,
  wait = delay,
  now = () => performance.now(),
  maxWait = waitLimit,
  interval = 15_000,
}) {
  try {
    const newest = await mainCIReader(read, sha);
    const deadline = now() + maxWait;
    let run = await newest();
    // A tag can arrive before GitHub has made the main push visible.
    for (let retry = 0; !run && retry < 2 && now() < deadline; retry++) {
      await wait(Math.min(5_000, deadline - now()));
      run = await newest();
    }
    while (run) {
      if (run.status === "completed") {
        const decision = await inspectMainAttempt(read, run);
        if (decision.mode !== "reuse") return decision;
        const current = await newest();
        if (
          current?.id === run.id &&
          current.run_attempt === run.run_attempt &&
          current.status === run.status &&
          current.conclusion === run.conclusion
        )
          return decision;
        // Inspect a newly completed attempt even if it changed at the deadline.
        if (current?.status === "completed" && now() >= deadline) {
          const latest = await inspectMainAttempt(read, current);
          if (latest.mode === "blocked") return latest;
          return fallback("main CI changed at the end of the bounded wait");
        }
        run = current;
        continue;
      }
      const remaining = deadline - now();
      if (remaining <= 0) {
        const decision = await inspectMainAttempt(read, run);
        return decision.mode === "blocked"
          ? decision
          : fallback("main CI did not settle within the bounded wait");
      }
      await wait(Math.min(interval, remaining));
      run = await newest();
    }
    return fallback("no trusted main push CI for this commit");
  } catch (error) {
    return fallback(`CI evidence unavailable: ${error.message}`);
  }
}

export async function verifyReleaseSourceAdmission({
  read,
  env,
  version,
  sha,
  taskId,
}) {
  const id = Number(env.GITHUB_RUN_ID);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (
    !isPackagePublicationJob(env, version) ||
    env.GITHUB_REPOSITORY !== repository ||
    !positiveInteger(id) ||
    !positiveInteger(attempt) ||
    taskId !== `release-${id}-${attempt}`
  )
    throw new Error(
      "Source admission requires the official publication and its same-attempt candidate receipt",
    );

  const workflowId = await workflow(read, "release.yml", releasePath);
  const run = await read(`runs/${id}`);
  if (
    !isTrusted(run, {
      workflowId,
      workflowPath: releasePath,
      sha,
      event: "push",
      branch: `v${version}`,
    }) ||
    run.id !== id ||
    run.run_attempt !== attempt ||
    run.status !== "in_progress"
  )
    throw new Error(
      "Source admission Release run or attempt does not match publication",
    );
  const jobs = await jobsOfAttempt(read, run);
  if (
    !success(exactJob(jobs, "Release Source Admission")) ||
    !success(exactJob(jobs, "Aggregate and verify external evidence")) ||
    exactJob(jobs, "Publish to npm")?.status !== "in_progress"
  )
    throw new Error(
      "Source admission and external qualification must succeed in this publication attempt",
    );
  const sourceCI = env.VEXT_RELEASE_SOURCE_CI;
  if (sourceCI) {
    const ci = await (await mainCIReader(read, sha))();
    if (
      ci?.status !== "completed" ||
      sourceCI !== `${ci.id}:${ci.run_attempt}:${ci.conclusion}`
    )
      throw new Error(
        "Reused main CI is no longer the latest successful run and attempt for the release commit",
      );
  } else {
    if (
      ![20, 22].every((version) =>
        success(exactJob(jobs, `CI Verification (${version})`)),
      )
    ) {
      throw new Error(
        "Source admission lacks either reused main CI or successful Release fallback jobs",
      );
    }
    // A timed-out CI may finish while the fallback and consumers are running.
    let latest;
    try {
      const ci = await (await mainCIReader(read, sha))();
      if (ci && !success(ci)) latest = await inspectMainAttempt(read, ci);
    } catch (error) {
      console.log(
        `[release-source] Main CI recheck unavailable; this attempt has both verified fallback jobs: ${error.message}`,
      );
    }
    if (latest?.mode === "blocked") throw new Error(latest.reason);
  }
  return { id, attempt };
}

export function checkedOutReleaseCommit(env, version, cwd = root) {
  classifyReleaseEntry({
    eventName: env.GITHUB_EVENT_NAME,
    ref: env.GITHUB_REF,
    version,
  });
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== repository ||
    env.GITHUB_JOB !== "source-evidence" ||
    env.GITHUB_WORKFLOW_REF !==
      `${repository}/${releasePath}@${env.GITHUB_REF}` ||
    !/^[\da-f]{40}$/u.test(env.GITHUB_SHA ?? "")
  )
    throw new Error("Source selection requires a trusted Release entry");
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const head = git("rev-parse", "--verify", "HEAD^{commit}");
  if (
    git("rev-parse", "--verify", `${env.GITHUB_SHA}^{commit}`) !== head ||
    (env.GITHUB_EVENT_NAME === "push" &&
      git("rev-parse", "--verify", `${env.GITHUB_REF}^{commit}`) !== head)
  )
    throw new Error(
      "Checked-out release commit does not match its event and ref",
    );
  git("merge-base", "--is-ancestor", head, "refs/remotes/origin/main");
  return head;
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const token = process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;
    const { version } = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    );
    const sha = checkedOutReleaseCommit(process.env, version);
    const decision = await decideReleaseSource({
      read: actionsReader(token),
      sha,
    });
    console.log(
      `[release-source] ${decision.mode} for ${sha}: ${decision.reason}`,
    );
    if (decision.mode === "blocked") process.exitCode = 1;
    else
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `mode=${decision.mode}\nci=${decision.ci ?? ""}\n`,
      );
  } catch (error) {
    console.error(`[release-source] ${error.message}`);
    process.exitCode = 1;
  }
}
