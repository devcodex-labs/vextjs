import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { PROJECT_ROOT } from "./cluster/helpers.js";

const cli = join(PROJECT_ROOT, "dist/cli/index.js");
const localHost = "127.0.0.1";
const windows = process.platform === "win32";
const directories: string[] = [];
const processes: ReturnType<typeof launch>[] = [];

afterEach(async () => {
  const stopped = await Promise.allSettled(
    processes.splice(0).map((proc) => proc.stop()),
  );
  for (const dir of directories.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
  for (const result of stopped) {
    if (result.status === "rejected") throw result.reason;
  }
});

async function holdPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, localHost, resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No TCP port");
  return {
    server,
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

function launch(
  root: string,
  args: string[],
  overrides: NodeJS.ProcessEnv = {},
) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^VEXT_|^NODE_OPTIONS$/i.test(key),
    ),
  );
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...env, ...overrides },
    stdio: ["ignore", "pipe", "pipe"],
    detached: !windows,
  });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (text: string) => (stdout += text));
  child.stderr.on("data", (text: string) => (stderr += text));
  const output = () => stdout + stderr;
  const closed = new Promise<{ code: number | null; signal: string | null }>(
    (resolve) => {
      child.once("close", (code, signal) => resolve({ code, signal }));
      child.once("error", (error) => (stderr += error.message));
    },
  );

  async function exit(ms = 15_000) {
    const timer = new AbortController();
    try {
      return await Promise.race([
        closed,
        delay(ms, undefined, { signal: timer.signal }).then(() => {
          throw new Error(`Startup process did not exit:\n${output()}`);
        }),
      ]);
    } finally {
      timer.abort();
    }
  }

  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return exit();
    if (windows && child.pid) {
      // Windows cannot deliver the POSIX signal used by the real CLI for a
      // graceful stop. End only the test CLI's own process tree.
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
      return exit();
    }
    child.kill("SIGTERM");
    try {
      return await exit(5_000);
    } catch (error) {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (killError) {
          if ((killError as NodeJS.ErrnoException).code !== "ESRCH")
            throw killError;
        }
      }
      await exit();
      throw error;
    }
  }

  const proc = {
    output,
    exit,
    stop,
    async ready() {
      const deadline = Date.now() + 14_000;
      while (Date.now() < deadline) {
        const match = /ready on http:\/\/127\.0\.0\.1:(\d+)/.exec(stdout);
        if (match) return Number(match[1]);
        if (child.exitCode !== null || child.signalCode !== null) break;
        await delay(25);
      }
      throw new Error(`Startup did not report ready:\n${output()}`);
    },
  };
  processes.push(proc);
  return proc;
}

async function fixture(
  options: {
    port?: number;
    config?: string;
    provider?: string;
    required?: boolean;
    ts?: boolean;
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "vext-start-config-"));
  directories.push(root);
  const ext = options.ts ? "ts" : "js";
  const pidFile = join(root, "cluster.pid");
  const calls = join(root, "calls");
  const record = (file: string, value: string) =>
    writeFile(join(root, file), value);

  await Promise.all(
    ["src/config", "src/routes", "src/preload", "node_modules"].map((dir) =>
      mkdir(join(root, dir), { recursive: true }),
    ),
  );
  const openPort = options.port === undefined ? await holdPort() : undefined;
  const port = options.port ?? openPort!.port;
  await openPort?.close();
  await Promise.all([
    symlink(
      PROJECT_ROOT,
      join(root, "node_modules/vextjs"),
      windows ? "junction" : "dir",
    ),
    record(
      "package.json",
      JSON.stringify({
        name: "start-config-fixture",
        private: true,
        type: "module",
        dependencies: { vextjs: "2.2.0" },
      }),
    ),
    record(
      `src/config/default.${ext}`,
      `
      class LocalValue { value() { return "instance"; } }
      const config = {
        host: "${localHost}", port: ${port}, adapter: "native", frontend: false,
        logger: { level: "silent" }, openapi: { enabled: false },
        cluster: { enabled: false, workers: 1, pidFile: ${JSON.stringify(pidFile)}, healthCheck: { enabled: false } },
        localValue: new LocalValue(), localFn: () => "function",
        ${options.config ?? ""}
      };
      config.self = config;
      export default config;
    `,
    ),
    record(
      "src/preload/environment.js",
      `process.env.FIXTURE_PRELOAD = "injected";`,
    ),
    record(
      `src/config/bootstrap.${ext}`,
      `
      import cluster from "node:cluster";
      import { appendFileSync } from "node:fs";
      let n = 0;
      export default { providers: [{
        name: "probe", required: ${options.required ?? true}, timeoutMs: 50,
        load({ isBuilt, command, signal, configProfile }) {
          ++n;
          appendFileSync(${JSON.stringify(calls)}, JSON.stringify({
            n, worker: cluster.isWorker, isBuilt, command, configProfile,
            preload: process.env.FIXTURE_PRELOAD ?? null,
          }) + "\\n");
          ${options.provider ?? "return { token: 'patch-' + n };"}
        }
      }] };
    `,
    ),
    record(
      `src/routes/index.${ext}`,
      `
      import cluster from "node:cluster";
      import { defineRoutes } from "vextjs";
      export default defineRoutes(app => {
        app.get("/probe", async (_req, res) => res.rawJson({
          token: app.config.token ?? null,
          worker: cluster.isWorker,
          configuredCluster: app.config.cluster.enabled,
          port: app.config.port,
          local: [app.config.localFn(), app.config.localValue.value()],
          frozen: Object.isFrozen(app.config),
          self: app.config.self === app.config,
          preload: process.env.FIXTURE_PRELOAD ?? null,
        }));
      });
    `,
    ),
  ]);

  return {
    root,
    port,
    pidFile,
    record,
    calls: async () =>
      (await readFile(calls, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
  };
}

async function probe(port: number) {
  const response = await fetch(`http://${localHost}:${port}/probe`, {
    signal: AbortSignal.timeout(3000),
  });
  expect(response.status).toBe(200);
  return response.json();
}

describe("production start configuration", () => {
  it.each([
    { first: false, second: false },
    { first: false, second: true },
    { first: true, second: false },
  ])(
    "uses the first and only patch for $first -> $second",
    async ({ first, second }) => {
      const project = await fixture({
        provider: `return { token: "patch-" + n, cluster: { enabled: n === 1 ? ${first} : ${second} } };`,
      });
      const proc = launch(project.root, [cli, "start"]);
      const port = await proc.ready();
      expect(await probe(port)).toMatchObject({
        token: "patch-1",
        worker: first,
        configuredCluster: first,
        port,
        local: ["function", "instance"],
        frozen: true,
        preload: "injected",
      });
      expect(await project.calls()).toEqual([
        {
          n: 1,
          worker: false,
          isBuilt: false,
          command: "start",
          configProfile: "production",
          preload: "injected",
        },
      ]);
      if (!windows) {
        expect(await proc.stop()).toEqual({ code: 0, signal: null });
        if (first)
          await expect(readFile(project.pidFile)).rejects.toMatchObject({
            code: "ENOENT",
          });
      }
    },
  );

  it("stops after the first required provider error without forking a Worker", async () => {
    const project = await fixture({
      provider: `if (n === 1) throw new Error("first configuration failed"); return {cluster: { enabled: true }};`,
    });
    const proc = launch(project.root, [cli, "start"]);
    expect(await proc.exit(5_000)).toEqual({ code: 1, signal: null });
    expect(proc.output()).toContain("first configuration failed");
    expect(proc.output()).not.toContain("ready on http:");
    expect(await project.calls()).toHaveLength(1);
    await expect(readFile(project.pidFile)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it.each([
    ["cluster: { workers: 0 },", "config.cluster.workers"],
    ["logger: undefined,", "config.logger is required"],
  ])(
    "rejects %s before attempting to resolve an occupied port",
    async (config, diagnostic) => {
      const occupied = await holdPort();
      try {
        const project = await fixture({ port: occupied.port, config });
        const proc = launch(project.root, [
          cli,
          "start",
          "--port-conflict",
          "next",
        ]);
        expect(await proc.exit()).toEqual({ code: 1, signal: null });
        expect(proc.output()).toContain(diagnostic);
        expect(proc.output()).not.toContain("next available port");
        expect(proc.output()).not.toContain("ready on http:");
        expect(await project.calls()).toHaveLength(1);
        expect(occupied.server.listening).toBe(true);
      } finally {
        await occupied.close();
      }
    },
  );
});

it("preserves configured Cluster=false when forced and reuses an empty patch", async () => {
  const project = await fixture({ provider: "return null;" });
  const proc = launch(project.root, [cli, "start"], { VEXT_CLUSTER: "1" });
  const port = await proc.ready();
  expect(await probe(port)).toMatchObject({
    token: null,
    worker: true,
    configuredCluster: false,
    port,
    preload: "injected",
  });
  expect(await project.calls()).toMatchObject([{ n: 1, worker: false }]);
});

it.each([
  [
    "throw new Error('optional configuration failed');",
    "optional configuration failed",
  ],
  [
    `return new Promise(resolve => signal.addEventListener("abort", () => {
      console.log("provider aborted");
      resolve({ token: "too late" });
    }, { once: true }));`,
    "provider aborted",
  ],
])(
  "uses fallback after optional failure or timeout (%#)",
  async (provider, diagnostic) => {
    const project = await fixture({ provider, required: false });
    const proc = launch(project.root, [cli, "start"]);
    expect(await probe(await proc.ready())).toMatchObject({ token: null });
    expect(await project.calls()).toHaveLength(1);
    expect(proc.output()).toContain(diagnostic);
    expect(proc.output().match(/optional provider/g)).toHaveLength(1);
  },
);

it("returns the original required failure without a second attempt", async () => {
  const project = await fixture({
    provider: `throw new Error("failure " + n);`,
  });
  const proc = launch(project.root, [cli, "start"]);
  expect(await proc.exit()).toEqual({ code: 1, signal: null });
  expect(await project.calls()).toHaveLength(1);
  expect(proc.output()).toContain("failure 1");
  expect(proc.output()).not.toContain("failure 2");
});

it("uses the build profile, selected compiled output and highest-priority start overrides", async () => {
  const project = await fixture({
    ts: true,
    provider: `
      if (process.env.FIXTURE_BAD_FRONTEND) return { frontend: { outDir: false } };
      return { token: "patch-" + n + "-" + configProfile, port: 1 };
    `,
  });
  const outDir = await mkdtemp(join(tmpdir(), "vext-start-build-"));
  directories.push(outDir);
  await project.record("src/config/staging.ts", "export default { port: 1 };");
  const built = launch(project.root, [
    cli,
    "build",
    "--config",
    "staging",
    "--outdir",
    outDir,
  ]);
  const buildResult = await built.exit();
  expect(buildResult, built.output()).toEqual({ code: 0, signal: null });
  const args = [
    cli,
    "start",
    "--outdir",
    outDir,
    "--host",
    localHost,
    "--port",
    String(project.port),
  ];
  const proc = launch(project.root, args);
  expect(await proc.ready()).toBe(project.port);
  expect(await probe(project.port)).toMatchObject({
    token: "patch-1-staging",
    port: project.port,
    preload: "injected",
  });
  expect(await project.calls()).toEqual([
    {
      n: 1,
      worker: false,
      isBuilt: false,
      command: "build",
      configProfile: "staging",
      preload: null,
    },
    {
      n: 1,
      worker: false,
      isBuilt: true,
      command: "start",
      configProfile: "staging",
      preload: "injected",
    },
  ]);

  // The compiled config is selected, but its raw declaration must be rejected
  // even when a production output directory supplies a default frontend path.
  const invalid = launch(project.root, [...args, "--port-conflict", "next"], {
    FIXTURE_BAD_FRONTEND: "1",
  });
  expect(await invalid.exit()).toEqual({ code: 1, signal: null });
  expect(invalid.output()).toContain("config.frontend.outDir must be a string");
  expect(invalid.output()).not.toContain("next available port");
});

it("uses the effective next port for the Cluster listener, Worker and CLI profile", async () => {
  const occupied = await holdPort();
  try {
    const project = await fixture({
      port: occupied.port,
      provider: `return { cluster: { enabled: true, sticky: "ip" } };`,
    });
    const profileFile = join(project.root, "profile.json");
    const proc = launch(project.root, [
      cli,
      "start",
      "--port-conflict",
      "next",
      "--startup-profile-json",
      profileFile,
    ]);
    const port = await proc.ready();
    expect(port).toBeGreaterThan(occupied.port);
    expect(await probe(port)).toMatchObject({ worker: true, port, self: true });
    expect(await project.calls()).toHaveLength(1);
    await expect
      .poll(async () => {
        try {
          return JSON.parse(await readFile(profileFile, "utf8")).events.map(
            ({ name }: { name: string }) => name,
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          return [];
        }
      })
      .toEqual(
        expect.arrayContaining([
          "start.config.raw",
          "start.config.validate",
          "start.port.preflight",
          "start.config.finalize",
          "start.listen",
        ]),
      );
    expect(occupied.server.listening).toBe(true);
  } finally {
    await occupied.close();
  }
});

it.each(["mjs", "cjs"])(
  "keeps programmatic ports and configuration graphs independent via %s",
  async (extension) => {
    const occupied = await holdPort();
    try {
      const a = await fixture({ port: occupied.port });
      const b = await fixture();
      const c = await fixture();
      const appScript = `consumer.${extension}`;
      const loadFramework =
        extension === "mjs"
          ? 'import { bootstrap } from "vextjs";'
          : 'const { bootstrap } = require("vextjs");';
      await a.record(
        appScript,
        `
      ${loadFramework}
      const assert = ${extension === "mjs" ? 'await import("node:assert/strict").then(module => module.default)' : 'require("node:assert/strict")'};
      async function run() {
        const start = root => bootstrap(root);
        const apps = [];
        try {
          const appA = await start(process.cwd());
          apps.push(appA);
          assert.ok(appA.app.config.port > ${occupied.port});
          assert.equal(process.env.VEXT_PORT, undefined);
          const otherApps = await Promise.allSettled([start(${JSON.stringify(b.root)}), start(${JSON.stringify(c.root)})]);
          for (const entry of otherApps) if (entry.status === "fulfilled") apps.push(entry.value);
          for (const entry of otherApps) if (entry.status === "rejected") throw entry.reason;
          assert.equal(apps[1].serverHandle.port, ${b.port});
          assert.equal(apps[2].serverHandle.port, ${c.port});
          for (const { app, serverHandle } of apps) {
            const response = await fetch("http://127.0.0.1:" + serverHandle.port + "/probe", { signal: AbortSignal.timeout(3000) });
            assert.equal(response.status, 200);
            const result = await response.json();
            assert.equal(result.self, true);
            assert.equal(result.frozen, true);
            assert.equal(result.token, "patch-1");
            assert.equal(result.port, app.config.port);
            assert.deepEqual(result.local, ["function", "instance"]);
          }
        } finally {
          for (const app of apps.reverse()) await app.internals.shutdown(app.serverHandle, { skipExit: true });
        }
      }
      run().catch(error => { console.error(error); process.exitCode = 1; });
    `,
      );
      const proc = launch(a.root, [appScript], { VEXT_PORT_CONFLICT: "next" });
      expect(await proc.exit(), proc.output()).toEqual({
        code: 0,
        signal: null,
      });
      for (const project of [a, b, c])
        expect(await project.calls()).toHaveLength(1);
    } finally {
      await occupied.close();
    }
  },
);

it("rediscovers profile files between programmatic starts in the same process", async () => {
  const project = await fixture({ provider: "return {};" });
  await project.record(
    "consumer.mjs",
    `
    import assert from "node:assert/strict";
    import { rm, writeFile } from "node:fs/promises";
    import { bootstrap } from "vextjs";

    const profile = "src/config/startup-probe.js";

    async function check(expected) {
      const { internals, serverHandle } = await bootstrap();
      try {
        const response = await fetch("http://127.0.0.1:" + serverHandle.port + "/probe", {
          signal: AbortSignal.timeout(3000),
        });
        assert.equal(response.status, 200);
        assert.equal((await response.json()).token, expected);
      } finally {
        await internals.shutdown(serverHandle, { skipExit: true });
      }
    }

    await check(null);
    await writeFile(profile, 'export default { token: "profile" };');
    await check("profile");
    await rm(profile);
    await check(null);
  `,
  );
  const proc = launch(project.root, ["consumer.mjs"], {
    VEXT_CONFIG: "startup-probe",
  });
  expect(await proc.exit(), proc.output()).toEqual({ code: 0, signal: null });
});

it("returns a necessary readiness error and closes the programmatic listener", async () => {
  const project = await fixture();
  await mkdir(join(project.root, "src/jobs"));
  await project.record(
    "src/jobs/probe.js",
    `
    import { defineJob } from "vextjs";
    export default defineJob({ cron: "0 0 * * *", handler() {} });
  `,
  );
  await mkdir(join(project.root, "src/plugins"));
  await project.record(
    "src/plugins/failure.js",
    `
    import { writeFileSync } from "node:fs";
    export default { name: "ready-failure", setup(app) {
      app.onClose(() => writeFileSync("closed", "cleaned"));
      app.onReady(() => { throw new Error("probe readiness failure"); });
    }};
  `,
  );
  await project.record(
    "consumer.mjs",
    `
    import assert from "node:assert/strict";
    import { readFile } from "node:fs/promises";
    import { bootstrap } from "vextjs";
    await assert.rejects(bootstrap(), /probe readiness failure/);
    assert.equal(await readFile("closed", "utf8"), "cleaned");
    await assert.rejects(fetch("http://127.0.0.1:${project.port}/probe", {
      signal: AbortSignal.timeout(3000)
    }), error => error.cause?.code === "ECONNREFUSED");
  `,
  );
  const proc = launch(project.root, ["consumer.mjs"]);
  const status = await proc.exit();
  expect(status, proc.output()).toEqual({ code: 0, signal: null });
  expect(await project.calls()).toHaveLength(1);
});
