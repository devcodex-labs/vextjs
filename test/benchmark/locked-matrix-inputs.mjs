import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectBuildInputs } from "../../scripts/implementation-manifest.mjs";
import { fingerprintImplementationTree } from "../../src/lib/project/implementation-fingerprint.mjs";
import {
  BENCHMARK_PACKAGES,
  readLocalBenchmarkVersions,
  validateBenchmarkDependencyState,
} from "./dependency-versions.mjs";
import { applyProcessPriority, getEnvironment } from "./run-adapter-matrix.mjs";

export const repository = realpathSync(
  fileURLToPath(new URL("../..", import.meta.url)),
);
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export const digest = (value) => sha256(JSON.stringify(value));
export const isSha256 = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);

export const protocol = Object.freeze({
  id: "vext-normal-locked-v1",
  scenario: "all",
  duration: 10,
  connections: 50,
  pipelining: 10,
  warmup: 5,
  rounds: 7,
  handlerMode: "sync",
  maxCv: 20,
  processPriority: 0,
  targetScheduling: "round-interleaved-rotating",
});

export const nodeFlags = ["--expose-gc", "--max-old-space-size=512"];

function git(...args) {
  return execFileSync("git", args, {
    cwd: repository,
    encoding: "utf8",
  }).trim();
}

export function candidateInputs() {
  assert.equal(
    git("status", "--porcelain=v1", "--untracked-files=all"),
    "",
    "Locked Benchmark requires a clean source worktree",
  );
  const lockBytes = readFileSync(path.join(repository, "package-lock.json"));
  return {
    source: {
      commit: git("rev-parse", "HEAD"),
      tree: git("rev-parse", "HEAD^{tree}"),
      lockSha256: sha256(lockBytes),
    },
    manifest: JSON.parse(
      readFileSync(path.join(repository, "package.json"), "utf8"),
    ),
    lock: JSON.parse(lockBytes),
  };
}

function dependencyRows(lock, getVersion) {
  return Object.entries(lock.packages)
    .filter(([key]) => key !== "")
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .flatMap(([key, entry]) => {
      const version = getVersion(key);
      if (entry.optional && version === undefined) return [];
      assert.ok(
        version && version === entry.version,
        `Locked Benchmark installed version mismatch for ${key}: ${version ?? "missing"}; expected ${entry.version}`,
      );
      return [[key, version]];
    });
}

export function validateDependencyProof({ manifest, lock }, proof) {
  const versions = validateBenchmarkDependencyState({
    manifest,
    lock,
    installedVersions: proof.versions,
  });
  assert.deepEqual(
    proof.versions,
    versions,
    "Unexpected comparison dependency evidence",
  );
  const installed = new Map(proof.installed);
  const rows = dependencyRows(lock, (key) => installed.get(key));
  assert.deepEqual(proof.installed, rows, "Unexpected installed tree evidence");
  assert.equal(
    proof.installedSha256,
    digest(rows),
    "Installed tree SHA256 mismatch",
  );
  assert.deepEqual(
    Object.keys(proof.entries),
    BENCHMARK_PACKAGES,
    "Missing resolved dependency entries",
  );
  for (const name of BENCHMARK_PACKAGES) {
    const entry = proof.entries[name];
    const base = `node_modules/${name}/`;
    assert.ok(
      entry.path.startsWith(base) &&
        !entry.path.includes("\\") &&
        path.posix.normalize(entry.path) === entry.path &&
        isSha256(entry.sha256),
      `Invalid module resolution proof for ${name}`,
    );
  }
}

export function readDependencyProof(inputs) {
  const versions = readLocalBenchmarkVersions(repository);
  const entries = Object.fromEntries(
    BENCHMARK_PACKAGES.map((name) => {
      const file = realpathSync(fileURLToPath(import.meta.resolve(name)));
      return [
        name,
        {
          path: path.relative(repository, file).replaceAll("\\", "/"),
          sha256: sha256(readFileSync(file)),
        },
      ];
    }),
  );
  const installed = dependencyRows(inputs.lock, (key) => {
    const file = path.join(repository, key, "package.json");
    if (!existsSync(file)) return undefined;
    assert.equal(
      realpathSync(file),
      file,
      `Unexpected installation link at ${key}`,
    );
    return JSON.parse(readFileSync(file, "utf8")).version;
  });
  const proof = {
    versions,
    entries,
    installed,
    installedSha256: digest(installed),
  };
  validateDependencyProof(inputs, proof);
  return proof;
}

export function readBuild(inputs) {
  const dist = path.join(repository, "dist");
  assert.equal(realpathSync(dist), dist, "Benchmark dist must be local");
  const build = JSON.parse(
    readFileSync(path.join(dist, ".implementation.json"), "utf8"),
  );
  assert.ok(
    build.state === "complete" &&
      build.formats?.includes("esm") &&
      build.packageVersion === inputs.manifest.version &&
      build.inputDigest === inspectBuildInputs(repository).inputDigest &&
      build.outputDigest === fingerprintImplementationTree(dist),
    "Benchmark dist does not match the current source. Run npm run build.",
  );
  return {
    id: build.buildId,
    inputSha256: build.inputDigest,
    outputSha256: build.outputDigest,
  };
}

export function measurementEnvironment() {
  assert.deepEqual(
    process.execArgv,
    nodeFlags,
    "Use the locked Benchmark Node flags",
  );
  for (const key of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "VEXT_BUILT",
    "VEXT_CONFIG",
  ]) {
    assert.ok(!process.env[key], `Unset ${key} before the locked Benchmark`);
  }
  applyProcessPriority(protocol.processPriority);
  return {
    ...getEnvironment(),
    osRelease: os.release(),
    osVersion: os.version(),
    logicalCpus: os.cpus().length,
    nodeEnv: process.env.NODE_ENV ?? null,
  };
}
