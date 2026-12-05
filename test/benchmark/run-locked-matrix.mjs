import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readImplementationFile } from "../../src/lib/project/implementation-fingerprint.mjs";
import { measureAdapterMatrix } from "./run-adapter-matrix.mjs";
import { assertLockedCheck, lockedLaunch } from "./locked-matrix-contract.mjs";
import {
  candidateInputs,
  isSha256,
  measurementEnvironment,
  protocol,
  readBuild,
  readDependencyProof,
  repository,
  sha256,
} from "./locked-matrix-inputs.mjs";
import {
  protocolSha256,
  regenerateReport,
  runId,
  schemaVersion,
  suite,
} from "./locked-matrix-evidence.mjs";

const json = (value) => JSON.stringify(value, null, 2) + "\n";

function requireExternal(file) {
  const relative = path.relative(repository, file);
  assert.ok(
    relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative),
    "Locked Benchmark output must be outside the repository",
  );
  return file;
}

async function newExternalPath(file) {
  const absolute = path.resolve(file);
  return requireExternal(
    path.join(await realpath(path.dirname(absolute)), path.basename(absolute)),
  );
}

function receiptFor(run, raw, report) {
  return {
    schemaVersion,
    suite,
    id: run.id,
    source: run.source,
    protocolSha256,
    completedAt: run.completedAt,
    files: { "run.json": sha256(raw), "report.md": sha256(report) },
  };
}

function indexFor(receipt, receiptSha256) {
  return {
    ...receipt,
    files: { ...receipt.files, "receipt.json": receiptSha256 },
  };
}

export function verifyArchive(archive, receiptSha256, inputs) {
  assert.ok(
    isSha256(receiptSha256),
    "Supply the receipt SHA256 from the recorded run",
  );
  const read = (file) =>
    readImplementationFile(path.join(archive, file), 1024 * 1024);
  const receiptBytes = read("receipt.json");
  assert.equal(
    sha256(receiptBytes),
    receiptSha256,
    "Trusted receipt SHA256 mismatch",
  );
  const receipt = JSON.parse(receiptBytes);
  const raw = read("run.json");
  assert.equal(
    sha256(raw),
    receipt.files["run.json"],
    "Raw result SHA256 mismatch",
  );
  const savedReport = read("report.md");
  assert.equal(
    sha256(savedReport),
    receipt.files["report.md"],
    "Archived report SHA256 mismatch",
  );
  const run = JSON.parse(raw);
  const report = regenerateReport(run, inputs);
  assert.ok(
    savedReport.equals(Buffer.from(report)),
    "Regenerated report differs from archived report",
  );
  assert.deepEqual(
    receipt,
    receiptFor(run, raw, report),
    "Unexpected receipt identity",
  );
  assert.deepEqual(
    JSON.parse(read("index.json")),
    indexFor(receipt, receiptSha256),
    "Unexpected archive index",
  );
  return { report, receipt };
}

async function measure(archive) {
  const environment = measurementEnvironment();
  const inputs = candidateInputs();
  const dependencies = readDependencyProof(inputs);
  const build = readBuild(inputs);
  const measurements = [];
  await mkdir(archive);
  const startedAt = new Date().toISOString();
  const run = {
    schemaVersion,
    suite,
    id: runId(inputs.source.commit, startedAt),
    source: inputs.source,
    protocol,
    protocolSha256,
    command: {
      executable: process.execPath,
      nodeFlags: process.execArgv,
      argv: [
        path
          .relative(repository, fileURLToPath(import.meta.url))
          .replaceAll("\\", "/"),
        ...process.argv.slice(2),
      ],
    },
    build,
    environment,
    dependencies,
    startedAt,
    measurements,
  };
  const write = (file, bytes) =>
    writeFile(path.join(archive, file), bytes, { flag: "wx" });
  console.log(
    JSON.stringify({ archive, source: run.source, id: run.id, startedAt }),
  );
  let raw, report;
  try {
    await measureAdapterMatrix(protocol, measurements, {
      firstPort: protocol.firstPort,
      launch: lockedLaunch,
      assertCheck: (check, target, scenario, port) =>
        assertLockedCheck(check, target, scenario, port, environment),
    });
    run.completedAt = new Date().toISOString();
    const current = candidateInputs();
    assert.deepEqual(
      current.source,
      inputs.source,
      "Candidate changed during measurement",
    );
    assert.deepEqual(
      readBuild(current),
      build,
      "Framework build changed during measurement",
    );
    assert.deepEqual(
      readDependencyProof(current),
      dependencies,
      "Benchmark dependencies changed during measurement",
    );
    run.complete = true;
    report = regenerateReport(run, inputs);
    raw = json(run);
  } catch (error) {
    await write(
      "run.json",
      json({
        ...run,
        complete: false,
        completedAt: new Date().toISOString(),
        failure: error instanceof Error ? error.message : String(error),
      }),
    );
    throw error;
  }
  const receipt = receiptFor(run, raw, report);
  const receiptBytes = json(receipt);
  const receiptSha256 = sha256(receiptBytes);
  await write("run.json", raw);
  await write("report.md", report);
  await write("receipt.json", receiptBytes);
  const index = json(indexFor(receipt, receiptSha256));
  await write("index.json", index);
  console.log(
    JSON.stringify({
      archive,
      id: run.id,
      completedAt: run.completedAt,
      receiptSha256,
      indexSha256: sha256(index),
    }),
  );
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      archive: { type: "string" },
      "receipt-sha256": { type: "string" },
      output: { type: "string" },
    },
  });
  assert.ok(
    values.archive && positionals.length === 1,
    "Specify run|verify and --archive <external directory>",
  );
  const [command] = positionals;
  if (command === "run") {
    assert.ok(
      !values.output && !values["receipt-sha256"],
      "Use verify for report regeneration",
    );
    await measure(await newExternalPath(values.archive));
  } else {
    assert.equal(command, "verify", "Use run or verify");
    const archive = requireExternal(await realpath(values.archive));
    const { report, receipt } = verifyArchive(
      archive,
      values["receipt-sha256"],
      candidateInputs(),
    );
    if (values.output) {
      await writeFile(await newExternalPath(values.output), report, {
        flag: "wx",
      });
    }
    console.log(
      JSON.stringify({
        verified: true,
        id: receipt.id,
        archive,
        reportSha256: sha256(report),
      }),
    );
  }
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  });
}
