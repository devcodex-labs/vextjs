import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { expectedBody } from "./run-adapter-matrix.mjs";
import {
  assertLockedChild,
  benchmarkHost,
  assertWindowsStartupKeys,
  lockedChildEnv,
  nodeFlags,
} from "./locked-matrix-environment.mjs";

const order = ["requestMetadata", "requestHook"];
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const handlerMode = "sync";

export function lockedLaunch(target, scenario, port) {
  return {
    file: fileURLToPath(
      new URL("./servers/vext-locked-start.mjs", import.meta.url),
    ),
    args: [target.id, String(port), handlerMode, scenario.path],
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    env: lockedChildEnv(target.id, port, handlerMode),
    execArgv: nodeFlags,
  };
}

export function assertLockedCheck(check, target, scenario, port, environment) {
  const { startup, telemetry, contract } = check;
  assertLockedChild(startup.env, target.id, port, handlerMode);
  assert.equal(
    startup.node,
    environment.node,
    "Wrong locked child Node version",
  );
  assert.equal(
    startup.platform,
    environment.platform,
    "Wrong locked child platform",
  );
  assertWindowsStartupKeys(startup.windowsStartupKeysRemoved, startup.platform);
  assert.deepEqual(
    startup.nodeFlags,
    nodeFlags,
    "Wrong locked child Node flags",
  );
  assert.equal(startup.host, benchmarkHost, "Wrong locked listen host");
  assert.equal(startup.port, port, "Wrong locked listen port");
  assert.deepEqual(
    startup.profile,
    { profile: "production", source: "default" },
    "Wrong locked config profile",
  );
  assert.equal(
    startup.clusterEnabled,
    false,
    "Unexpected locked cluster configuration",
  );
  assert.equal(
    startup.clusterWorker,
    false,
    "Unexpected locked cluster worker",
  );

  assert.equal(telemetry.mode, "normal", "Wrong locked benchmark mode");
  assert.equal(telemetry.adapter, target.id, "Wrong locked adapter");
  assert.equal(telemetry.handlerMode, handlerMode, "Wrong locked handler mode");
  assert.deepEqual(
    telemetry.globalMiddlewareOrder,
    order,
    "Wrong locked middleware registration order",
  );
  assert.equal(
    telemetry.globalMiddlewareCount,
    order.length,
    "Wrong locked global chain length",
  );
  const routeKey =
    scenario.name === "params" ? "GET /users/:id" : `GET ${scenario.path}`;
  assert.equal(
    telemetry.routeChainLengths[routeKey],
    scenario.name === "middleware-chain" ? 5 : 2,
    "Wrong locked route chain",
  );
  assert.deepEqual(
    telemetry.requestStart,
    [
      {
        method: "GET",
        path: scenario.path,
        matched: true,
        metadataLocale: "en-US",
      },
    ],
    "Locked requestHook must execute once after requestMetadata",
  );
  assert.equal(
    telemetry.probeDetached,
    true,
    "Locked execution probe still attached",
  );

  assert.equal(contract.status, 200, "Wrong locked HTTP status");
  assert.equal(
    contract.contentType?.split(";")[0].trim(),
    "application/json",
    "Wrong locked HTTP content type",
  );
  const { responseTime, requestId } = contract.headers;
  if (["chain", "middleware-chain"].includes(scenario.name)) {
    assert.match(
      responseTime,
      /^\d+ms$/u,
      "Invalid locked response timing header",
    );
    assert.match(requestId, uuid, "Invalid locked request ID header");
  } else {
    assert.equal(
      responseTime,
      null,
      "Unexpected locked response timing header",
    );
    assert.equal(requestId, null, "Unexpected locked request ID header");
  }
  const body =
    scenario.name === "chain"
      ? { ...expectedBody(scenario), requestId }
      : expectedBody(scenario);
  assert.deepEqual(contract.body, body, "Wrong locked HTTP body");
}
