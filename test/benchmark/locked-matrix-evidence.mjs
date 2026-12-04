import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import {
  SCENARIOS,
  TARGETS,
  assertNormalTelemetry,
  assertSameContract,
  expectedBody,
  findUnstableMeasurements,
  rotateTargets,
  summarizeSamples,
} from "./run-adapter-matrix.mjs";
import {
  digest,
  isSha256,
  nodeFlags,
  protocol,
  validateDependencyProof,
} from "./locked-matrix-inputs.mjs";

export const suite = "vext-adapter-matrix-locked";
export const protocolSha256 = digest(protocol);

export function runId(commit, startedAt) {
  return `${commit.slice(0, 12)}-${startedAt.replace(/[:.]/gu, "")}-${protocolSha256.slice(0, 12)}`;
}

function validateSample(sample) {
  for (const field of ["rps", "totalRequests", "throughput"]) {
    assert.ok(
      Number.isFinite(sample?.[field]) && sample[field] > 0,
      `Bad sample ${field}`,
    );
  }
  for (const field of ["latencyP50", "latencyP99", "latencyAvg"]) {
    assert.ok(
      Number.isFinite(sample[field]) && sample[field] >= 0,
      `Bad sample ${field}`,
    );
  }
  assert.ok(
    sample.latencyP99 >= sample.latencyP50 &&
      Number.isSafeInteger(sample.totalRequests),
    "Bad percentile or request count",
  );
  for (const field of ["errors", "timeouts", "non2xx"]) {
    assert.equal(sample[field], 0, `Measured request failure in ${field}`);
  }
}

export function validateMeasurements(evidence) {
  assert.ok(
    Array.isArray(evidence) && evidence.length === SCENARIOS.length,
    "Incomplete locked scenario matrix",
  );
  const results = SCENARIOS.map((scenario, scenarioIndex) => {
    const measurement = evidence[scenarioIndex];
    assert.equal(
      measurement?.scenario,
      scenario.name,
      "Missing, duplicate or out-of-order locked scenario",
    );
    assert.equal(measurement.path, scenario.path, "Wrong locked scenario path");
    assert.deepEqual(
      Object.keys(measurement.checks),
      TARGETS.map(({ id }) => id),
      "Missing or unexpected locked adapter checks",
    );
    assert.equal(
      measurement.runs.length,
      protocol.rounds * TARGETS.length,
      "Incomplete locked rounds",
    );
    const samples = Object.fromEntries(TARGETS.map(({ id }) => [id, []]));
    const reference = measurement.checks[TARGETS[0].id].contract;
    assert.equal(reference.status, 200);
    assert.equal(reference.contentType, "application/json");
    assert.deepEqual(reference.body, expectedBody(scenario));
    assert.equal(typeof reference.headers.responseTime, "boolean");
    assert.equal(typeof reference.headers.requestId, "boolean");
    if (scenario.name === "chain" || scenario.name === "middleware-chain") {
      assert.ok(
        reference.headers.responseTime && reference.headers.requestId,
        "Missing benchmark headers",
      );
    }
    for (const target of TARGETS) {
      const { contract, telemetry, warmup } = measurement.checks[target.id];
      assertSameContract(reference, contract, scenario, target);
      assertNormalTelemetry(target, scenario, telemetry, protocol.handlerMode);
      validateSample(warmup);
    }
    let index = 0;
    for (let round = 0; round < protocol.rounds; round++) {
      for (const target of rotateTargets(TARGETS, round + scenarioIndex)) {
        const sample = measurement.runs[index++];
        assert.equal(sample?.round, round + 1, "Wrong locked round");
        assert.equal(sample.target, target.id, "Wrong locked target rotation");
        validateSample(sample.metrics);
        samples[target.id].push(sample.metrics);
      }
    }
    return {
      scenario: scenario.name,
      targets: Object.fromEntries(
        TARGETS.map(({ id }) => [id, summarizeSamples(samples[id])]),
      ),
    };
  });
  const unstable = findUnstableMeasurements(
    results,
    protocol.maxCv,
    protocol.rounds,
  );
  assert.equal(
    unstable.length,
    0,
    `Benchmark CV gate failed (max ${protocol.maxCv}%): ${JSON.stringify(unstable)}`,
  );
  return results;
}

export function regenerateReport(run, inputs) {
  assert.ok(
    run?.schemaVersion === 1 && run.suite === suite && run.complete === true,
    "Expected a complete non-formal locked Benchmark archive",
  );
  assert.deepEqual(
    run.source,
    inputs.source,
    "Locked source commit, tree or lock SHA256 mismatch",
  );
  assert.deepEqual(run.protocol, protocol, "Locked protocol mismatch");
  assert.equal(
    run.protocolSha256,
    protocolSha256,
    "Locked protocol SHA256 mismatch",
  );
  assert.deepEqual(run.command.nodeFlags, nodeFlags, "Wrong locked Node flags");
  assert.equal(
    run.command.argv[0],
    "test/benchmark/run-locked-matrix.mjs",
    "Wrong locked entry point",
  );
  const { values, positionals } = parseArgs({
    args: run.command.argv.slice(1),
    allowPositionals: true,
    options: { archive: { type: "string" } },
  });
  assert.deepEqual(positionals, ["run"], "Wrong locked command");
  assert.ok(
    values.archive && run.command.executable,
    "Incomplete locked command",
  );
  assert.match(run.build.id, /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/u);
  assert.ok(
    isSha256(run.build.inputSha256) && isSha256(run.build.outputSha256),
    "Missing build evidence",
  );
  const start = Date.parse(run.startedAt);
  const end = Date.parse(run.completedAt);
  assert.equal(
    run.id,
    runId(run.source.commit, run.startedAt),
    "Wrong locked run ID",
  );
  const sampleCount = SCENARIOS.length * TARGETS.length * protocol.rounds;
  const minimumMs =
    (sampleCount * protocol.duration +
      SCENARIOS.length * TARGETS.length * protocol.warmup) *
    1000;
  assert.ok(
    end - start >= minimumMs - 1000,
    "Locked result elapsed time is below the measured protocol",
  );
  for (const key of [
    "node",
    "platform",
    "arch",
    "cpuModel",
    "osRelease",
    "osVersion",
  ]) {
    assert.ok(
      typeof run.environment[key] === "string" && run.environment[key],
      `Missing benchmark environment ${key}`,
    );
  }
  assert.equal(run.environment.processPriority, protocol.processPriority);
  assert.ok(
    run.environment.logicalCpus > 0 && run.environment.totalMemoryBytes > 0,
    "Incomplete benchmark hardware evidence",
  );
  validateDependencyProof(inputs, run.dependencies);
  const results = validateMeasurements(run.measurements);
  const rows = results.flatMap(({ scenario, targets }) =>
    TARGETS.map(({ id, title }) => {
      const value = targets[id];
      return `| ${scenario} | ${title} | ${value.rps.toFixed(2)} | ${value.latencyP50} | ${value.latencyP99} | ${value.stats.cv.toFixed(2)}% |`;
    }),
  );
  return [
    "# Vext locked Adapter Matrix",
    "",
    "Non-formal reproducibility evidence for maintainers. This run uses the candidate lock and has separate formal eligibility.",
    "",
    `Run \`${run.id}\` from ${run.startedAt} to ${run.completedAt}.`,
    `Source commit \`${run.source.commit}\`, tree \`${run.source.tree}\`.`,
    `Root lock SHA256 \`${run.source.lockSha256}\`, installed tree SHA256 \`${run.dependencies.installedSha256}\`.`,
    `Protocol \`${protocol.id}\` with ${protocol.rounds} rotating rounds, ${protocol.duration}s per sample, ${protocol.warmup}s warmup, ${protocol.connections} connections, pipelining ${protocol.pipelining}, ${protocol.handlerMode} handlers and CV ≤ ${protocol.maxCv}%.`,
    `Environment ${run.environment.node} on ${run.environment.platform} ${run.environment.arch} ${run.environment.osRelease}, ${run.environment.cpuModel}.`,
    `${sampleCount} real samples, five Normal adapters and four scenarios, with passing HTTP and telemetry checks.`,
    "",
    "| Scenario | Adapter | Median RPS | P50 ms | P99 ms | RPS CV |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
    ...rows,
    "",
  ].join("\n");
}
