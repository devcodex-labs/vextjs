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
  schemaVersion,
  suite,
} from "../benchmark/locked-matrix-evidence.mjs";
import {
  assertLockedParent,
  lockedChildEnv,
} from "../benchmark/locked-matrix-environment.mjs";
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
const fixtureNode = "v24.0.0";
const requestId = "00000000-0000-4000-8000-000000000000";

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
    schemaVersion,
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
      node: fixtureNode,
      platform: "win32",
      arch: "x64",
      cpuModel: "fixture",
      osRelease: "10.0.1",
      osVersion: "fixture",
      processPriority: 0,
      logicalCpus: 8,
      totalMemoryBytes: 16000000000,
      executionPolicy: protocol.executionPolicy,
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
        TARGETS.map(({ id }, targetIndex) => [
          id,
          {
            contract: {
              status: 200,
              contentType: "application/json",
              body:
                scenario.name === "chain"
                  ? { ...expectedBody(scenario), requestId }
                  : expectedBody(scenario),
              headers: ["chain", "middleware-chain"].includes(scenario.name)
                ? { requestId, responseTime: "0ms" }
                : { requestId: null, responseTime: null },
            },
            startup: {
              node: fixtureNode,
              platform: "win32",
              windowsStartupKeysRemoved: ["SYSTEMROOT"],
              nodeFlags: [...nodeFlags],
              host: "127.0.0.1",
              profile: { profile: "production", source: "default" },
              clusterEnabled: false,
              clusterWorker: false,
              port: protocol.firstPort + index * TARGETS.length + targetIndex,
              env: lockedChildEnv(
                id,
                protocol.firstPort + index * TARGETS.length + targetIndex,
                "sync",
              ),
            },
            telemetry: {
              mode: "normal",
              adapter: id,
              handlerMode: "sync",
              globalMiddlewareCount: 2,
              globalMiddlewareOrder: ["requestMetadata", "requestHook"],
              requestStart: [
                {
                  method: "GET",
                  path: scenario.path,
                  matched: true,
                  metadataLocale: "en-US",
                },
              ],
              probeDetached: true,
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
      /Wrong locked HTTP status/,
    ],
    [
      "chain drift",
      (run) => {
        run.measurements[0]!.checks.native!.telemetry.globalMiddlewareCount = 1;
      },
      /Wrong locked global chain/,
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

  it.each([
    ["requestHook"],
    ["requestMetadata", "requestMetadata"],
    ["requestHook", "requestMetadata"],
    ["requestMetadata", "requestHook", "unknown"],
  ])("rejects a changed registration sequence %j", (...sequence) => {
    const run = fixtureRun();
    run.measurements[0]!.checks.native!.telemetry.globalMiddlewareOrder =
      sequence;
    expect(() => regenerateReport(run, inputs)).toThrow(
      /middleware registration order/,
    );
  });

  it("rejects missing metadata at hook execution, wrong route length and altered HTTP body", () => {
    const run = fixtureRun();
    const probe = run.measurements[0]!.checks.native!.telemetry;
    probe.requestStart[0]!.metadataLocale = "";
    expect(() => regenerateReport(run, inputs)).toThrow(
      /once after requestMetadata/,
    );
    probe.requestStart[0]!.metadataLocale = "en-US";
    probe.routeChainLengths["GET /json"] = 3;
    expect(() => regenerateReport(run, inputs)).toThrow(
      /Wrong locked route chain/,
    );
    probe.routeChainLengths["GET /json"] = 2;
    run.measurements[0]!.checks.native!.contract.body = { message: "wrong" };
    expect(() => regenerateReport(run, inputs)).toThrow(
      /Wrong locked HTTP body/,
    );
  });

  it("rejects v1 archives and tampered child execution evidence", () => {
    const run = fixtureRun();
    run.schemaVersion = 1;
    expect(() => regenerateReport(run, inputs)).toThrow(/complete non-formal/);
    run.schemaVersion = schemaVersion;
    const startup = run.measurements[0]!.checks.native!.startup;
    startup.env.PORT = "19123";
    expect(() => regenerateReport(run, inputs)).toThrow(
      /child environment mismatch/,
    );
    startup.env.PORT = String(protocol.firstPort);
    startup.nodeFlags.push("--inspect");
    expect(() => regenerateReport(run, inputs)).toThrow(
      /Wrong locked child Node flags/,
    );
  });

  it.each([
    "VEXT_PORT",
    "vext_host",
    "VEXT_CONFIG",
    "VEXT_CLUSTER_BOOTSTRAP_PATCH",
    "VEXT_WORKER_ID",
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_ENV",
    "UV_THREADPOOL_SIZE",
    "HTTP_PROXY",
    "AUTOCANNON_SOCKET",
    "LD_PRELOAD",
    "TZ",
  ])("rejects parent override %s without revealing its value", (name) => {
    const rejected = () =>
      assertLockedParent({ [name]: "fixture-value" }, nodeFlags);
    expect(rejected).toThrow(/Unset locked Benchmark overrides/);
    expect(rejected).not.toThrow(/fixture-value/);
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
        schemaVersion,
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
