import assert from "node:assert/strict";
import cluster from "node:cluster";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  assertLockedChild,
  benchmarkHost,
  nodeFlags,
  removeWindowsStartupKeys,
} from "../locked-matrix-environment.mjs";

let server;
async function start() {
  const [adapter, portValue, handlerMode, requestPath] = process.argv.slice(2);
  const port = Number(portValue);
  const windowsStartupKeysRemoved = removeWindowsStartupKeys(
    process.env,
    process.platform,
  );
  assertLockedChild(process.env, adapter, port, handlerMode);
  assert.deepEqual(
    process.execArgv,
    nodeFlags,
    "Wrong locked child Node flags",
  );
  assert.equal(
    realpathSync(process.cwd()),
    realpathSync(fileURLToPath(new URL("../../..", import.meta.url))),
  );

  const { observeNormalRegistration } =
    await import("./vext-normal-adapter.mjs");
  const { createRequestMetadataMiddleware } =
    await import("../../../dist/lib/middlewares/request-metadata.js");
  const { createRequestHookMiddleware } =
    await import("../../../dist/lib/middlewares/request-hook.js");
  const { requestLocaleResolution } =
    await import("../../../dist/lib/i18n/locale-resolution.js");
  const { bootstrap } = await import("../../../dist/lib/bootstrap.js");
  const { resolveConfigProfile } =
    await import("../../../dist/lib/config-profile.js");
  const sourceOf = (middleware) => Function.prototype.toString.call(middleware);
  // The actual registered closures are compared with closures instantiated
  // from the loaded build. This avoids wrapping the timed request chain.
  const implementations = new Map([
    [sourceOf(createRequestMetadataMiddleware()), "requestMetadata"],
    [sourceOf(createRequestHookMiddleware({})), "requestHook"],
  ]);
  assert.equal(implementations.size, 2, "Ambiguous middleware identities");
  const globalMiddlewareOrder = [];
  const detach = observeNormalRegistration((middleware) => {
    globalMiddlewareOrder.push(
      implementations.get(sourceOf(middleware)) ?? "unknown",
    );
  });
  let app;
  try {
    const result = await bootstrap(
      fileURLToPath(new URL("./vext-app", import.meta.url)),
    );
    server = result.serverHandle;
    app = result.app;
  } finally {
    detach();
  }

  assert.equal(server.host, benchmarkHost, "Wrong locked listen host");
  assert.equal(server.port, port, "Wrong locked listen port");
  const requestStart = [];
  const off = app.hooks.on(
    "request:start",
    ({ req, method, path, matched }) => {
      requestStart.push({
        method,
        path,
        matched,
        metadataLocale: requestLocaleResolution(req)?.locale ?? null,
      });
    },
  );
  let response;
  try {
    const http = await fetch(
      `http://${server.host}:${server.port}${requestPath}`,
      {
        headers: { connection: "close" },
        signal: AbortSignal.timeout(5000),
      },
    );
    response = {
      status: http.status,
      contentType: http.headers.get("content-type"),
      body: await http.json(),
      headers: {
        responseTime: http.headers.get("x-response-time"),
        requestId: http.headers.get("x-bench-request-id"),
      },
    };
  } finally {
    off();
  }
  assertLockedChild(process.env, adapter, port, handlerMode);
  process.send({
    type: "ready",
    port: server.port,
    telemetry: {
      ...app.adapter.getBenchmarkTelemetry(),
      handlerMode,
      globalMiddlewareOrder,
      requestStart,
      probeDetached: !app.hooks.has("request:start"),
    },
    startup: {
      node: process.version,
      platform: process.platform,
      windowsStartupKeysRemoved,
      nodeFlags: process.execArgv,
      env: { ...process.env },
      host: server.host,
      port: server.port,
      profile: resolveConfigProfile({ command: "start" }),
      clusterEnabled: app.config.cluster?.enabled === true,
      clusterWorker: cluster.isWorker,
    },
    response,
  });
}

async function shutdown() {
  try {
    await server?.close();
  } finally {
    process.exit();
  }
}

for (const signal of ["SIGTERM", "SIGINT", "disconnect"])
  process.once(signal, shutdown);
start().catch(async (error) => {
  process.send?.({ type: "error", message: error.message });
  process.exitCode = 1;
  await shutdown();
});
