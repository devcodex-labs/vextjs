import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

function workflow(name: string): string {
  return readFileSync(
    path.join(process.cwd(), ".github", "workflows", name),
    "utf8",
  );
}

function script(name: string): string {
  return readFileSync(path.join(process.cwd(), "scripts", name), "utf8");
}

function workflowGraph(name = "docs.yml"): Map<string, string[]> {
  const jobs = new Map<string, string[]>();
  for (const match of workflow(name).matchAll(
    /^  ([a-z][a-z-]+):\s*\n([\s\S]*?)(?=^  [a-z][a-z-]+:|$(?![\s\S]))/gmu,
  )) {
    const dependencies = match[2].match(
      /^    needs:[ \t]*(?:[ \t]*\n[ \t]+)?(\[[^\]]*\]|[^\n]+)$/mu,
    )?.[1];
    jobs.set(
      match[1],
      dependencies
        ?.trim()
        .replace(/[\[\]]/gu, "")
        .split(",")
        .map((need) => need.trim())
        .filter(Boolean) ?? [],
    );
  }
  return jobs;
}

// GitHub skips a job when any required dependency fails. Traverse the actual
// workflow graph so an indirect shared dependency cannot restore the coupling.
function blockedByFailure(graph: Map<string, string[]>, failed: string) {
  const blocked = new Set([failed]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [job, dependencies] of graph) {
      if (!blocked.has(job) && dependencies.some((need) => blocked.has(need))) {
        blocked.add(job);
        changed = true;
      }
    }
  }
  return blocked;
}

describe("main CI and deployment workflow contract", () => {
  it("requires Release's actual integration step to have a healthy Redis service and target", () => {
    const root = mkdtempSync(
      path.join(os.tmpdir(), "vext-ci-resource-contract-"),
    );
    const files = [
      ".github/workflows/ci.yml",
      ".github/workflows/coverage.yml",
      ".github/workflows/release.yml",
      ".github/workflows/schema-dsl-compat.yml",
      "scripts/validation/verify-ci-contract.mjs",
      "scripts/ci-local.sh",
      "scripts/ci-local.ps1",
      "scripts/release-preflight.mjs",
      "package.json",
    ];
    try {
      for (const file of files) {
        const target = path.join(root, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, readFileSync(path.join(process.cwd(), file)));
      }
      const release = workflow("release.yml");
      const target = path.join(root, ".github/workflows/release.yml");
      const run = (source: string) => {
        writeFileSync(target, source);
        return spawnSync(
          process.execPath,
          [path.join(root, "scripts/validation/verify-ci-contract.mjs")],
          { encoding: "utf8" },
        );
      };
      const baseline = run(release);
      expect(baseline.status, baseline.stderr).toBe(0);
      const mutations = [
        release.replace(/    services:\n[\s\S]*?(?=    steps:)/u, ""),
        release.replace("          - 6379:6379\n", ""),
        release.replace('          --health-cmd "redis-cli ping"\n', ""),
        release.replace(
          "          VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379\n",
          "",
        ),
        release
          .replace(
            "        env:\n          VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379\n",
            "",
          )
          .replace(
            "      - name: Unit tests\n",
            "      - name: Unit tests\n        env:\n          VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379\n",
          ),
      ];
      for (const source of mutations) {
        expect(source).not.toBe(release);
        const result = run(source);
        expect(result.status, result.stdout).toBe(1);
        expect(result.stderr).toContain("CI contract verification failed:");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("runs push CI on main while retaining pull requests to main", () => {
    const ci = workflow("ci.yml");
    expect(ci).toMatch(/push:\s*\n\s+branches: \[main\]/u);
    expect(ci).toMatch(/pull_request:\s*\n\s+branches: \[main\]/u);
    expect(ci).not.toContain('branches: ["*"]');
    expect(ci).toContain("bash scripts/check-version-sync.sh");
  });

  it("reports coverage on main pushes and pull requests in an independent workflow", () => {
    const ci = workflow("ci.yml");
    const coverage = workflow("coverage.yml");

    expect(coverage).toMatch(/push:\s*\n\s+branches: \[main\]/u);
    expect(coverage).toMatch(/pull_request:\s*\n\s+branches: \[main\]/u);
    expect(workflowGraph("coverage.yml").get("coverage")).toEqual([]);
    expect(coverage).toContain(
      "npm run test:cov -- --maxWorkers=2 --coverage.reportOnFailure",
    );
    expect(coverage).toContain("steps.coverage.outcome == 'failure'");
    expect(coverage).toContain("path: coverage/lcov.info");
    expect(coverage).not.toContain("continue-on-error");
    expect(workflowGraph("ci.yml").has("coverage")).toBe(false);
    expect(ci).not.toContain("needs.coverage");
    expect(blockedByFailure(workflowGraph("ci.yml"), "coverage")).toEqual(
      new Set(["coverage"]),
    );
    expect(blockedByFailure(workflowGraph("release.yml"), "coverage")).toEqual(
      new Set(["coverage"]),
    );
    expect(workflow("release.yml")).not.toContain("test:cov");
    expect(script("release-preflight.mjs")).not.toMatch(
      /test:cov|coverageWaived/u,
    );
  });

  it("uses a tracked ignore source for reproducible Prettier checks", () => {
    const ci = workflow("ci.yml");
    const formatCheck = script("format-check.mjs");

    expect(formatCheck).toContain('"--ignore-path"');
    expect(formatCheck).toContain('".gitignore"');
    expect(formatCheck).toContain("FORMAT_CHECK_BASE");
    expect(formatCheck).toContain('process.env.CI === "true"');
    expect(ci).toContain("fetch-depth: 0");
    expect(ci).toContain(
      "github.event.pull_request.base.sha || github.event.before",
    );
  });

  it("isolates website and package admission while preserving the legacy summary", () => {
    const graph = workflowGraph("ci.yml");
    const withWebsiteFailure = blockedByFailure(graph, "docs-build");
    expect(withWebsiteFailure.has("website-admission")).toBe(true);
    expect(withWebsiteFailure.has("package-admission")).toBe(false);
    expect(withWebsiteFailure.has("ci-ok")).toBe(true);

    const packageGates = [
      "version-check",
      "lint-typecheck",
      "unit-tests",
      "jobs-node24",
      "integration-tests",
      "redis-integration",
      "e2e-tests",
      "package-contracts",
      "mcp-contracts",
      "windows-node22",
      "frontend-browser",
    ];
    expect(graph.get("package-admission")).toEqual(packageGates);
    expect(graph.get("ci-ok")).toEqual(
      expect.arrayContaining([
        ...packageGates,
        "docs-build",
        "package-admission",
        "website-admission",
      ]),
    );
    expect(workflow("ci.yml")).toContain(`length == ${packageGates.length}`);
    for (const gate of packageGates) {
      const failed = blockedByFailure(graph, gate);
      expect(failed.has("package-admission")).toBe(true);
      expect(failed.has("ci-ok")).toBe(true);
    }
    expect(workflow("ci.yml")).toContain('all(.[]; .result == "success")');
    expect(workflow("ci.yml")).toContain('test "$DOCS_RESULT" = success');
  });

  it("isolates release website failures without allowing package gate failures", () => {
    const graph = workflowGraph("release.yml");
    expect(graph.get("source-evidence")).toEqual(["version-check"]);
    expect(graph.get("docs-build")).toEqual(["version-check"]);
    expect(graph.get("ci")).toEqual(["source-evidence"]);
    expect(graph.get("source-admission")).toEqual(["source-evidence", "ci"]);
    expect(graph.get("freeze-candidate")).toEqual(["source-admission"]);
    expect(blockedByFailure(graph, "docs-build").has("publish")).toBe(false);
    for (const gate of [
      "ci",
      "version-check",
      "source-evidence",
      "source-admission",
      "freeze-candidate",
      "external-consumer",
      "aggregate-evidence",
    ]) {
      expect(blockedByFailure(graph, gate).has("publish")).toBe(true);
    }
  });

  it("keeps exact public-version validation in the tag release", () => {
    expect(workflow("release.yml")).toMatch(
      /push:\s*\n\s+tags:\s*\n\s+- "v\*"/u,
    );
    expect(workflow("release.yml")).toContain(
      "bash scripts/check-version-sync.sh --release",
    );
  });

  it("deploys only the exact successful main push CI commit", () => {
    const docs = workflow("docs.yml");
    expect(docs).toContain("workflow_run:");
    expect(docs).toContain("workflows: [CI]");
    expect(docs).toContain("types: [completed]");
    expect(docs).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(docs).toContain("github.event.workflow_run.event == 'push'");
    expect(docs).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(docs).toContain("github.event.workflow_run.head_sha || github.sha");
    expect(workflow("docs-build.yml")).toContain("ref: ${{ env.DEPLOY_SHA }}");
    expect(docs).not.toMatch(/^\s{2}push:/mu);
  });

  it.each([
    ["build-organization", "deploy-organization", "deploy-pages"],
    ["build-project", "deploy-pages", "deploy-organization"],
  ])(
    "isolates %s failure while blocking its own publication",
    (failed, own, other) => {
      const graph = workflowGraph();
      expect(graph.has(failed)).toBe(true);
      expect(graph.has(own)).toBe(true);
      expect(graph.has(other)).toBe(true);
      const blocked = blockedByFailure(graph, failed);
      expect(blocked.has(own)).toBe(true);
      expect(blocked.has(other)).toBe(false);
    },
  );

  it("keeps organization publication failure outside the source publication dependency chain", () => {
    expect(
      blockedByFailure(workflowGraph(), "deploy-organization").has(
        "deploy-pages",
      ),
    ).toBe(false);
  });

  it("runs complete publishing checks for both independent build callers", () => {
    const docs = workflow("docs.yml");
    expect(
      docs.match(/uses: \.\/\.github\/workflows\/docs-build\.yml/gu),
    ).toHaveLength(2);
    expect(docs).toContain("base: /vextjs/");
    expect(docs).toContain("base: /\n");
    const build = workflow("docs-build.yml");
    expect(build).toContain("workflow_call:");
    expect(build).toContain("DEPLOY_SHA: ${{ inputs.sha }}");
    expect(build).toContain("npm run build:publish -- --rollout=final");
    expect(build).toContain("docs-dist-${{ inputs.site }}");
    expect(build).toContain("if: inputs.site == 'project'");
    expect(build).toContain("actions/upload-pages-artifact@v5");
  });
});
