import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import {
  checkedOutReleaseCommit,
  decideReleaseSource,
  verifyReleaseSourceAdmission,
} from "../../scripts/release-source-evidence.mjs";

const sha = "a".repeat(40);
const repository = { full_name: "devcodex-labs/vextjs" };
const ciPath = ".github/workflows/ci.yml";
const releasePath = ".github/workflows/release.yml";
const workflowId = 7;
const tag = "v2.2.7";

function ci(fields = {}) {
  return {
    id: 41,
    run_attempt: 2,
    workflow_id: workflowId,
    path: ciPath,
    repository,
    head_repository: repository,
    head_sha: sha,
    head_branch: "main",
    event: "push",
    status: "completed",
    conclusion: "success",
    ...fields,
  };
}

const ok = { status: "completed", conclusion: "success" };
const job = (name: string, steps: string[] = [], fields = {}) => ({
  name,
  run_id: 41,
  run_attempt: 2,
  head_sha: sha,
  ...ok,
  steps: steps.map((step) => ({ name: step, ...ok })),
  ...fields,
});

function mainJobs() {
  return [
    job("CI ✅", ["Check all jobs passed"]),
    job("Package Admission", ["Require every package gate to succeed"]),
    job("Package Contracts (Node 22)", [
      "Verify public exports and package composition",
      "Verify public surface coverage",
      "Verify package documentation source contracts",
      "Verify adapter startup contract",
    ]),
    job("E2E Tests (Node 22)", ["Run E2E tests"]),
    ...[20, 22].flatMap((version) => [
      job(`Lint & Typecheck (Node ${version})`, [
        "ESLint",
        "Prettier format check",
        "TypeScript type check",
        "Public type contract tests",
        "Build (verify compilation)",
      ]),
      job(`Unit Tests (Node ${version})`, ["Run unit tests"]),
      job(`Integration Tests (Node ${version})`, ["Run integration tests"]),
    ]),
  ];
}

function mainReader(
  runs: () => ReturnType<typeof ci>[] = () => [ci()],
  attemptJobs:
    | ReturnType<typeof mainJobs>
    | ((
        id: number,
        attempt: number,
      ) => ReturnType<typeof mainJobs>) = mainJobs(),
) {
  return vi.fn(async (endpoint: string) => {
    if (endpoint === "workflows/ci.yml")
      return { id: workflowId, path: ciPath };
    if (endpoint.startsWith("workflows/7/runs?")) {
      const query = new URLSearchParams(endpoint.split("?")[1]);
      expect(query.get("head_sha")).toBe(sha);
      expect(query.get("event")).toBe("push");
      expect(query.get("branch")).toBe("main");
      const workflow_runs = runs();
      return { total_count: workflow_runs.length, workflow_runs };
    }
    const match = /^runs\/(\d+)\/attempts\/(\d+)\/jobs\?per_page=100$/u.exec(
      endpoint,
    );
    if (!match) throw new Error(`Unexpected endpoint ${endpoint}`);
    const jobs =
      typeof attemptJobs === "function"
        ? attemptJobs(Number(match[1]), Number(match[2]))
        : attemptJobs;
    return { total_count: jobs.length, jobs };
  });
}

it("reuses the latest complete same-SHA main push attempt with all required checks", async () => {
  const read = mainReader();
  await expect(decideReleaseSource({ read, sha })).resolves.toMatchObject({
    mode: "reuse",
    ci: "41:2:success",
  });
  expect(read).toHaveBeenCalledTimes(4);
});

it.each([
  { event: "pull_request" },
  { event: "workflow_dispatch" },
  { head_branch: "another" },
  { head_sha: "b".repeat(40) },
  { workflow_id: 8 },
  { path: ".github/workflows/coverage.yml" },
  { repository: { full_name: "another/vextjs" } },
  { head_repository: { full_name: "fork/vextjs" } },
])(
  "falls back when CI has the wrong trust or source identity (%j)",
  async (override) => {
    await expect(
      decideReleaseSource({ read: mainReader(() => [ci(override)]), sha }),
    ).resolves.toMatchObject({
      mode: "fallback",
      reason: /mismatched run list/u,
    });
  },
);

it("blocks a newer failed run even when older evidence passed", async () => {
  const failedJobs = mainJobs().map((entry) => ({ ...entry, run_id: 42 }));
  failedJobs[1].conclusion = "failure";
  await expect(
    decideReleaseSource({
      read: mainReader(
        () => [ci(), ci({ id: 42, conclusion: "failure" })],
        failedJobs,
      ),
      sha,
    }),
  ).resolves.toMatchObject({
    mode: "blocked",
    reason: /42.*Package Admission failed/u,
  });
});

it("reuses a completed package gate with a website-only failure and blocks a package failure", async () => {
  const runs = () => [ci({ conclusion: "failure" })];
  const jobs = mainJobs();
  jobs[0].conclusion = "failure";
  await expect(
    decideReleaseSource({ read: mainReader(runs, jobs), sha }),
  ).resolves.toMatchObject({ mode: "reuse", ci: "41:2:failure" });
  jobs.push(job("Build Docs", [], { conclusion: "failure" }));
  jobs.push(job("Website Admission", [], { conclusion: "failure" }));
  await expect(
    decideReleaseSource({ read: mainReader(runs, jobs), sha }),
  ).resolves.toMatchObject({
    mode: "reuse",
    ci: "41:2:failure",
    reason: /limited to website or CI summary/u,
  });
  jobs[1].conclusion = "failure";
  await expect(
    decideReleaseSource({ read: mainReader(runs, jobs), sha }),
  ).resolves.toMatchObject({
    mode: "blocked",
    reason: /Package Admission failed/u,
  });
});

it("blocks a failed required step even if the job reports success", async () => {
  const jobs = mainJobs();
  jobs.at(-1)!.steps[0].conclusion = "failure";
  await expect(
    decideReleaseSource({ read: mainReader(undefined, jobs), sha }),
  ).resolves.toMatchObject({ mode: "blocked" });
});

it("reruns aggregate failures caused by cancelled package jobs, but blocks actual failures", async () => {
  const jobs = mainJobs();
  jobs[0].conclusion = "failure";
  jobs[1].conclusion = "failure";
  jobs[1].steps[0].conclusion = "failure";
  const cancelled = jobs.filter((entry) =>
    /^(Integration|E2E) Tests/u.test(entry.name),
  );
  for (const entry of cancelled) {
    entry.conclusion = "cancelled";
    entry.steps[0].conclusion = "cancelled";
  }
  const read = mainReader(() => [ci({ conclusion: "failure" })], jobs);
  await expect(decideReleaseSource({ read, sha })).resolves.toMatchObject({
    mode: "fallback",
    reason: /cancelled package jobs/u,
  });
  jobs.at(-1)!.steps[0].conclusion = "failure";
  await expect(decideReleaseSource({ read, sha })).resolves.toMatchObject({
    mode: "blocked",
    reason: /Integration Tests \(Node 22\) failed/u,
  });
});

it("waits well beyond 75 seconds and reuses a CI that finishes before the deadline", async () => {
  let elapsed = 0;
  const read = mainReader(() => [
    elapsed >= 8 * 60_000
      ? ci()
      : ci({ status: "in_progress", conclusion: null }),
  ]);
  const wait = vi.fn(async (duration: number) => {
    elapsed += duration;
  });
  await expect(
    decideReleaseSource({ read, sha, wait, now: () => elapsed }),
  ).resolves.toMatchObject({ mode: "reuse", ci: "41:2:success" });
  expect(elapsed).toBe(480_000);
  expect(wait).toHaveBeenCalledTimes(32);
  expect(
    read.mock.calls.filter(([query]) => query.includes("/jobs")),
  ).toHaveLength(1);
});

it("uses a short visibility wait for missing CI, and fails closed for a known failure at timeout", async () => {
  let elapsed = 0;
  const timing = {
    now: () => elapsed,
    wait: async (ms: number) => {
      elapsed += ms;
    },
  };
  await expect(
    decideReleaseSource({ read: mainReader(() => []), sha, ...timing }),
  ).resolves.toMatchObject({ mode: "fallback", reason: /no trusted/u });
  expect(elapsed).toBe(10_000);
  const pending = () => [ci({ status: "in_progress", conclusion: null })];
  await expect(
    decideReleaseSource({ read: mainReader(pending), sha, maxWait: 0 }),
  ).resolves.toMatchObject({ mode: "fallback", reason: /bounded wait/u });
  const jobs = mainJobs();
  jobs.at(-1)!.steps[0].conclusion = "failure";
  await expect(
    decideReleaseSource({ read: mainReader(pending, jobs), sha, maxWait: 0 }),
  ).resolves.toMatchObject({ mode: "blocked" });
});

it("does not use a previous success when a rerun cancels or changes during inspection", async () => {
  const cancelled = mainReader(
    () => [ci({ run_attempt: 3, conclusion: "cancelled" })],
    mainJobs().map((entry) => ({ ...entry, run_attempt: 3 })),
  );
  await expect(
    decideReleaseSource({ read: cancelled, sha }),
  ).resolves.toMatchObject({ mode: "fallback", reason: /cancelled/u });
  let calls = 0;
  const changed = mainReader(
    () => [calls++ ? ci({ run_attempt: 3, conclusion: "failure" }) : ci()],
    (_id, attempt) =>
      mainJobs().map((entry) => ({
        ...entry,
        run_attempt: attempt,
        conclusion:
          attempt === 3 && entry.name === "Package Admission"
            ? "failure"
            : "success",
      })),
  );
  await expect(
    decideReleaseSource({ read: changed, sha, maxWait: 0 }),
  ).resolves.toMatchObject({ mode: "blocked" });
});

it("falls back on missing jobs, skipped steps, mixed attempts or API errors", async () => {
  const skipped = mainJobs();
  skipped.at(-1)!.steps[0].conclusion = "skipped";
  const mixed = mainJobs();
  mixed[0].run_attempt = 1;
  const missing = mainJobs().filter(
    (entry) => entry.name !== "Package Admission",
  );
  for (const jobs of [missing, skipped, mixed])
    await expect(
      decideReleaseSource({ read: mainReader(undefined, jobs), sha }),
    ).resolves.toMatchObject({ mode: "fallback" });
  const base = mainReader();
  const partial = async (endpoint: string) => {
    const result = await base(endpoint);
    return "workflow_runs" in result ? { ...result, total_count: 2 } : result;
  };
  await expect(
    decideReleaseSource({ read: partial, sha }),
  ).resolves.toMatchObject({
    mode: "fallback",
    reason: /incomplete.*run list/u,
  });
  const broken = vi.fn().mockRejectedValue(new Error("service unavailable"));
  await expect(
    decideReleaseSource({ read: broken, sha }),
  ).resolves.toMatchObject({
    mode: "fallback",
    reason: /service unavailable/u,
  });
});

const publication = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: repository.full_name,
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF_TYPE: "tag",
  GITHUB_REF: `refs/tags/${tag}`,
  GITHUB_JOB: "publish",
  GITHUB_WORKFLOW_REF: `${repository.full_name}/${releasePath}@refs/tags/${tag}`,
  GITHUB_RUN_ID: "70",
  GITHUB_RUN_ATTEMPT: "3",
};
const taskId = "release-70-3";
function publicationReader({
  rerun = false,
  fullFallback = false,
  admit = true,
  ciConclusion = "success",
  packageFailed = false,
} = {}) {
  const ciJobs = mainJobs();
  if (packageFailed) ciJobs[1].conclusion = "failure";
  const main = mainReader(
    () => [ci({ conclusion: ciConclusion, run_attempt: rerun ? 3 : 2 })],
    ciJobs,
  );
  const identity = { run_id: 70, run_attempt: 3 };
  const jobs = [
    job("Release Source Admission", [], {
      ...identity,
      conclusion: admit ? "success" : "failure",
    }),
    job("Aggregate and verify external evidence", [], identity),
    job("Publish to npm", [], {
      ...identity,
      status: "in_progress",
      conclusion: null,
    }),
    ...(fullFallback
      ? [
          job("CI Verification (20)", [], identity),
          job("CI Verification (22)", [], identity),
        ]
      : []),
  ];
  return async (request: string) => {
    if (request === "workflows/release.yml")
      return { id: 8, path: releasePath };
    if (request === "runs/70")
      return ci({
        id: 70,
        run_attempt: 3,
        workflow_id: 8,
        path: releasePath,
        head_branch: tag,
        status: "in_progress",
        conclusion: null,
      });
    if (request === "runs/70/attempts/3/jobs?per_page=100")
      return { total_count: jobs.length, jobs };
    return main(request);
  };
}

it("requires official, same-attempt source admission and fresh reused CI at publish", async () => {
  const args = {
    env: { ...publication, VEXT_RELEASE_SOURCE_CI: "41:2:success" },
    version: "2.2.7",
    sha,
    taskId,
  };
  await expect(
    verifyReleaseSourceAdmission({ ...args, read: publicationReader() }),
  ).resolves.toEqual({ id: 70, attempt: 3 });
  await expect(
    verifyReleaseSourceAdmission({
      ...args,
      read: publicationReader({ rerun: true }),
    }),
  ).rejects.toThrow(/no longer.*latest/u);
  await expect(
    verifyReleaseSourceAdmission({
      ...args,
      read: publicationReader({ admit: false }),
    }),
  ).rejects.toThrow(/Source admission.*succeed/u);
  for (const invalid of [
    { env: {} },
    { env: { ...publication, GITHUB_EVENT_NAME: "workflow_dispatch" } },
    { taskId: "release-70-2" },
    { env: { ...publication, GITHUB_RUN_ATTEMPT: "2" } },
  ])
    await expect(
      verifyReleaseSourceAdmission({
        ...args,
        ...invalid,
        read: publicationReader(),
      }),
    ).rejects.toThrow(/official publication.*same-attempt/u);
});

it("requires both completed fallback matrix jobs when no CI was reused", async () => {
  const args = { env: publication, version: "2.2.7", sha, taskId };
  await expect(
    verifyReleaseSourceAdmission({
      ...args,
      read: publicationReader({ fullFallback: true }),
    }),
  ).resolves.toEqual({ id: 70, attempt: 3 });
  await expect(
    verifyReleaseSourceAdmission({ ...args, read: publicationReader() }),
  ).rejects.toThrow(/fallback jobs/u);
  await expect(
    verifyReleaseSourceAdmission({
      ...args,
      read: publicationReader({
        fullFallback: true,
        ciConclusion: "failure",
        packageFailed: true,
      }),
    }),
  ).rejects.toThrow(/Package Admission failed/u);
});

it("peels an annotated release tag and rejects a different event commit", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "release-source-tag-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    writeFileSync(path.join(directory, "source"), "fixture\n");
    git("add", "source");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "fixture",
    );
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "tag.gpgsign=false",
      "tag",
      "-am",
      "fixture tag",
      tag,
    );
    const head = git("rev-parse", "HEAD");
    const object = git("rev-parse", tag);
    expect(object).not.toBe(head);
    git("update-ref", "refs/remotes/origin/main", head);
    const env = {
      ...publication,
      GITHUB_JOB: "source-evidence",
      GITHUB_SHA: object,
    };
    expect(checkedOutReleaseCommit(env, "2.2.7", directory)).toBe(head);
    expect(() =>
      checkedOutReleaseCommit({ ...env, GITHUB_SHA: sha }, "2.2.7", directory),
    ).toThrow();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
