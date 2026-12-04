import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { BENCHMARK_PACKAGES } from "../benchmark/dependency-versions.mjs";
import {
  digest,
  nodeFlags,
  protocol,
  sha256,
} from "../benchmark/locked-matrix-inputs.mjs";
import {
  protocolSha256,
  regenerateReport,
  runId,
  suite,
} from "../benchmark/locked-matrix-evidence.mjs";
import {
  SCENARIOS,
  TARGETS,
  expectedBody,
  loadMergedResults,
  rotateTargets,
} from "../benchmark/run-adapter-matrix.mjs";
import { verifyArchive } from "../benchmark/run-locked-matrix.mjs";

const source = {
  commit: "a".repeat(40),
  tree: "b".repeat(40),
  lockSha256: "c".repeat(64),
};
const versions = Object.fromEntries(
  BENCHMARK_PACKAGES.map((name) => [
    name,
    name === "autocannon" ? "8.0.0" : "1.2.3",
  ]),
);
const entries = Object.fromEntries(
  BENCHMARK_PACKAGES.map((name) => [
    name,
    { path: `node_modules/${name}/index.js`, sha256: "a".repeat(64) },
  ]),
);
const installed = Object.keys(versions)
  .sort()
  .map((name) => [`node_modules/${name}`, versions[name]]);
const inputs = {
  source,
  manifest: { devDependencies: versions },
  lock: {
    packages: {
      "": { devDependencies: versions },
      ...Object.fromEntries(
        installed.map(([name, version]) => [name!, { version }]),
      ),
    },
  },
};
const startedAt = "2026-01-01T01:00:00.000Z";

function sample() {
  return {
    rps: 100,
    totalRequests: 1000,
    throughput: 1000,
    latencyP50: 1,
    latencyP99: 2,
    latencyAvg: 1,
    errors: 0,
    timeouts: 0,
    non2xx: 0,
  };
}

function fixtureRun() {
  return {
    schemaVersion: 1,
    suite,
    complete: true,
    id: runId(source.commit, startedAt),
    source: { ...source },
    startedAt,
    completedAt: "2026-01-01T01:31:00.000Z",
    protocol: { ...protocol },
    protocolSha256,
    command: {
      executable: "fixture-node",
      nodeFlags: [...nodeFlags],
      argv: [
        "test/benchmark/run-locked-matrix.mjs",
        "run",
        "--archive",
        "fixture-archive",
      ],
    },
    build: {
      id: "00000000-0000-0000-0000-000000000000",
      inputSha256: "d".repeat(64),
      outputSha256: "e".repeat(64),
    },
    environment: {
      node: "v24.0.0",
      platform: "win32",
      arch: "x64",
      cpuModel: "fixture",
      osRelease: "10.0.1",
      osVersion: "fixture",
      processPriority: 0,
      logicalCpus: 8,
      totalMemoryBytes: 16000000000,
    },
    dependencies: {
      versions: { ...versions },
      entries: structuredClone(entries),
      installed: structuredClone(installed),
      installedSha256: digest(installed),
    },
    measurements: SCENARIOS.map((scenario, index) => ({
      scenario: scenario.name,
      path: scenario.path,
      checks: Object.fromEntries(
        TARGETS.map(({ id }) => [
          id,
          {
            contract: {
              status: 200,
              contentType: "application/json",
              body: expectedBody(scenario),
              headers: { requestId: true, responseTime: true },
            },
            telemetry: {
              mode: "normal",
              adapter: id,
              handlerMode: "sync",
              globalMiddlewareCount: 1,
              routeChainLengths: {
                [scenario.name === "params"
                  ? "GET /users/:id"
                  : `GET ${scenario.path}`]:
                  scenario.name === "middleware-chain" ? 5 : 2,
              },
            },
            warmup: sample(),
          },
        ]),
      ),
      runs: Array.from({ length: protocol.rounds }, (_, round) =>
        rotateTargets(TARGETS, round + index).map(({ id }: { id: string }) => ({
          round: round + 1,
          target: id,
          metrics: sample(),
        })),
      ).flat(),
    })),
  };
}

describe("locked Benchmark evidence", () => {
  it("regenerates the private report for a complete matrix fixture", () => {
    expect(regenerateReport(fixtureRun(), inputs)).toContain(
      "Non-formal reproducibility evidence",
    );
  });

  const mutations: [
    string,
    (run: ReturnType<typeof fixtureRun>) => void,
    RegExp,
  ][] = [
    [
      "wrong SHA",
      (run) => {
        run.source.commit = "0".repeat(40);
      },
      /commit, tree or lock/,
    ],
    [
      "wrong tree",
      (run) => {
        run.source.tree = "0".repeat(40);
      },
      /commit, tree or lock/,
    ],
    [
      "wrong lock",
      (run) => {
        run.source.lockSha256 = "0".repeat(64);
      },
      /commit, tree or lock/,
    ],
    [
      "wrong protocol",
      (run) => {
        run.protocol.rounds--;
      },
      /protocol mismatch/,
    ],
    [
      "too short",
      (run) => {
        run.completedAt = startedAt;
      },
      /elapsed time/,
    ],
    [
      "wrong comparison version",
      (run) => {
        run.dependencies.versions.hono = "9.0.0";
      },
      /installed version/,
    ],
    [
      "wrong physical version",
      (run) => {
        run.dependencies.installed[0]![1] = "9.0.0";
      },
      /installed version mismatch/,
    ],
    [
      "wrong entry path",
      (run) => {
        run.dependencies.entries.hono!.path = "../hono/index.js";
      },
      /resolution proof/,
    ],
    [
      "incomplete run",
      (run) => {
        run.complete = false;
      },
      /complete non-formal/,
    ],
    [
      "missing scenario",
      (run) => {
        run.measurements.pop();
      },
      /scenario matrix/,
    ],
    [
      "duplicate scenario",
      (run) => {
        run.measurements[1] = run.measurements[0]!;
      },
      /duplicate/,
    ],
    [
      "missing adapter",
      (run) => {
        delete run.measurements[0]!.checks.native;
      },
      /adapter checks/,
    ],
    [
      "missing sample",
      (run) => {
        run.measurements[0]!.runs.pop();
      },
      /Incomplete locked rounds/,
    ],
    [
      "out-of-order sample",
      (run) => {
        run.measurements[0]!.runs[0]!.target = "express";
      },
      /target rotation/,
    ],
    [
      "HTTP drift",
      (run) => {
        run.measurements[0]!.checks.hono!.contract.status = 201;
      },
      /shared json contract/,
    ],
    [
      "chain drift",
      (run) => {
        run.measurements[0]!.checks.native!.telemetry.globalMiddlewareCount = 2;
      },
      /telemetry mismatch/,
    ],
    [
      "request errors",
      (run) => {
        run.measurements[0]!.runs[0]!.metrics.errors = 1;
      },
      /Measured request failure/,
    ],
    [
      "high CV",
      (run) => {
        run.measurements[0]!.runs[0]!.metrics.rps = 5000;
      },
      /Benchmark CV gate failed/,
    ],
  ];

  it.each(mutations)("rejects %s", (_name, change, reason) => {
    const run = fixtureRun();
    change(run);
    expect(() => regenerateReport(run, inputs)).toThrow(reason);
  });

  it("requires the independently recorded receipt and the matching archived bytes", () => {
    const archive = mkdtempSync(path.join(tmpdir(), "vext-locked-integrity-"));
    try {
      const raw = JSON.stringify(fixtureRun());
      const receipt = JSON.stringify({
        files: { "run.json": sha256(raw), "report.md": sha256("report") },
      });
      writeFileSync(path.join(archive, "receipt.json"), receipt);
      expect(() => verifyArchive(archive, "0".repeat(64), inputs)).toThrow(
        /Trusted receipt SHA256 mismatch/,
      );
      expect(() => verifyArchive(archive, sha256(receipt), inputs)).toThrow(
        /ENOENT/,
      );
      writeFileSync(path.join(archive, "run.json"), raw + " ");
      expect(() => verifyArchive(archive, sha256(receipt), inputs)).toThrow(
        /Raw result SHA256 mismatch/,
      );
      writeFileSync(path.join(archive, "run.json"), raw);
      writeFileSync(path.join(archive, "report.md"), "edited");
      expect(() => verifyArchive(archive, sha256(receipt), inputs)).toThrow(
        /Archived report SHA256 mismatch/,
      );
    } finally {
      rmSync(archive, { recursive: true, force: true });
    }
  });

  it("verifies a sealed test archive and rejects the same receipt for another candidate", () => {
    const archive = mkdtempSync(
      path.join(tmpdir(), "vext-locked-sealed-fixture-"),
    );
    try {
      const run = fixtureRun();
      const raw = JSON.stringify(run);
      const report = regenerateReport(run, inputs);
      const receipt = {
        schemaVersion: 1,
        suite,
        id: run.id,
        source,
        protocolSha256,
        completedAt: run.completedAt,
        files: { "run.json": sha256(raw), "report.md": sha256(report) },
      };
      const receiptBytes = JSON.stringify(receipt);
      const receiptSha256 = sha256(receiptBytes);
      writeFileSync(path.join(archive, "run.json"), raw);
      writeFileSync(path.join(archive, "report.md"), report);
      writeFileSync(path.join(archive, "receipt.json"), receiptBytes);
      writeFileSync(
        path.join(archive, "index.json"),
        JSON.stringify({
          ...receipt,
          files: { ...receipt.files, "receipt.json": receiptSha256 },
        }),
      );
      expect(verifyArchive(archive, receiptSha256, inputs)).toEqual({
        report,
        receipt,
      });
      expect(() =>
        verifyArchive(archive, receiptSha256, {
          ...inputs,
          source: { ...source, tree: "0".repeat(40) },
        }),
      ).toThrow(/commit, tree or lock SHA256 mismatch/);
    } finally {
      rmSync(archive, { recursive: true, force: true });
    }
  });

  it("rejects the locked suite from formal merge and website generation", async () => {
    const archive = mkdtempSync(path.join(tmpdir(), "vext-locked-formal-"));
    const raw = path.join(archive, "run.json");
    try {
      writeFileSync(raw, JSON.stringify({ ...fixtureRun(), results: [] }));
      await expect(
        loadMergedResults([raw], path.join(archive, "report.md"), true, true),
      ).rejects.toThrow(/Invalid or incomplete benchmark artifact/);
      const result = spawnSync(
        process.execPath,
        [
          "test/benchmark/generate-website-results.mjs",
          "--input",
          raw,
          "--check",
        ],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Input is not a complete Vext Adapter Matrix artifact",
      );
    } finally {
      rmSync(archive, { recursive: true, force: true });
    }
  });
});
