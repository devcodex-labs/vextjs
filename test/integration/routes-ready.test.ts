import { execFileSync, spawn } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { PROJECT_ROOT } from "./cluster/helpers.js";

const host = "127.0.0.1";
const fixtures: string[] = [];
const running: Array<() => Promise<void>> = [];

afterEach(async () => {
  try {
    for (const stop of running.splice(0)) await stop();
  } finally {
    for (const root of fixtures.splice(0))
      await rm(root, { recursive: true, force: true });
  }
});

async function fixture(adapter = "native") {
  const root = await mkdtemp(join(tmpdir(), "vext-routes-ready-"));
  fixtures.push(root);
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, host, resolve);
  });
  const address = reservation.address();
  if (!address || typeof address === "string") throw new Error("No TCP port");
  const { port } = address;
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );

  const write = async (file: string, content: string) => {
    const path = join(root, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  };
  await mkdir(join(root, "node_modules"));
  await symlink(PROJECT_ROOT, join(root, "node_modules/vextjs"), "junction");
  await write(
    "package.json",
    JSON.stringify({
      name: "routes-ready-fixture",
      type: "module",
      dependencies: { vextjs: "2.2.0" },
    }),
  );
  await write(
    "src/config/default.js",
    `export default { host: "${host}", port: ${port}, adapter: "${adapter}", openapi: { enabled: true } };`,
  );
  await write(
    "src/plugins/status.js",
    `
    import {appendFileSync} from "node:fs";
    const record = (phase, data = {}) => appendFileSync("events.jsonl", JSON.stringify({phase, pid: process.pid, ...data}) + "\\n");
    const seen = new Set();
    export default {
      name: "routes-ready-fixture",
      setup(app) {
        record("setup");
        app.hooks.on("routes:ready", ({count, routes, collector}) => {
          const fresh = !seen.has(collector);
          seen.add(collector);
          const payload = { count, paths: routes.map(route => route.path).sort(),
            collected: collector.getRegisteredRoutes().map(route => route.path).sort(),
            fresh, pid: process.pid };
          record("routes:ready", payload);
          app.adapter.registerRoute("GET", "/hook-status", [async (_req, res) => res.rawJson(payload)]);
        });
        app.hooks.on("routes:ready", () => { throw new Error("fixture safe hook failure"); });
        app.hooks.on("server:beforeListen", () => record("listen"));
        app.onClose(() => record("close"));
      }
    };
  `,
  );
  await write(
    "programmatic.mjs",
    `
    import {bootstrap} from "vextjs";
    const result = await bootstrap();
    if (process.argv.includes("expect-failure")) {
      await result.internals.shutdown(result.serverHandle, {skipExit: true});
      process.exitCode = 42;
    } else {
      console.log("fixture bootstrap ready");
    }
  `,
  );
  const route = (name: string, version: number) =>
    write(
      `src/routes/${name}.js`,
      `
      import {defineRoutes} from "vextjs";
      export default defineRoutes(app => {
        app.get("/", {docs: {summary: "${name}"}}, async (_req, res) => res.rawJson({version: ${version}, pid: process.pid}));
      });
    `,
    );
  const request = async (path: string) =>
    fetch(`http://${host}:${port}${path}`, {
      headers: { connection: "close" },
      signal: AbortSignal.timeout(3000),
    });
  const events = async () =>
    (await readFile(join(root, "events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((row) => JSON.parse(row));
  return { root, write, route, request, events };
}

function start(root: string, args: string[]) {
  const windows = process.platform === "win32";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !/^VEXT_|^NODE_(ENV|OPTIONS)$/i.test(name),
    ),
  );
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
    detached: !windows,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (str) => (output += str));
  child.stderr.setEncoding("utf8").on("data", (str) => (output += str));
  child.once("error", (error) => (output += error.message));
  const closed = new Promise<number | null>((resolve) =>
    child.once("close", resolve),
  );
  const exit = async (ms = 10_000) => {
    const timeout = new AbortController();
    try {
      return await Promise.race([
        closed,
        delay(ms, undefined, { signal: timeout.signal }).then(() => {
          throw new Error(`Process did not close:\n${output}`);
        }),
      ]);
    } finally {
      timeout.abort();
    }
  };
  running.push(async () => {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      if (windows)
        execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
      else child.kill("SIGTERM");
      try {
        await exit(5000);
      } catch (error) {
        if (!windows && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL"); // detached fixture process group
          } catch (killError) {
            if ((killError as NodeJS.ErrnoException).code !== "ESRCH")
              throw killError;
          }
        }
        await exit();
        throw error;
      }
    } else {
      await exit();
    }
  });
  return {
    exit,
    offset: () => output.length,
    output: () => output,
    async wait(marker: string, offset = 0) {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (output.slice(offset).includes(marker)) return;
        if (child.exitCode !== null || child.signalCode !== null) break;
        await delay(30);
      }
      throw new Error(`Missing ${marker}:\n${output}`);
    },
  };
}

const cli = join(PROJECT_ROOT, "dist/cli/index.js");

function dev(root: string) {
  return start(root, [
    cli,
    "dev",
    "--poll",
    "--poll-interval",
    "80",
    "--debounce",
    "80",
  ]);
}

async function hookStatus(
  project: Awaited<ReturnType<typeof fixture>>,
  paths: string[],
) {
  const response = await project.request("/hook-status");
  expect(response.status).toBe(200);
  const status = await response.json();
  expect(status).toEqual({
    count: paths.length,
    paths,
    collected: paths,
    fresh: true,
    pid: expect.any(Number),
  });
  const spec = await project.request("/openapi.json");
  expect(spec.status).toBe(200);
  expect(Object.keys((await spec.json()).paths).sort()).toEqual(paths);
  return status.pid as number;
}

describe("routes:ready for real startup and dev reload", () => {
  it.each([
    ["native", "missing"],
    ["native", "empty"],
    ["hono", "empty"],
    ["fastify", "empty"],
    ["express", "empty"],
    ["koa", "empty"],
  ])(
    "notifies exactly once via %s when the route directory is %s",
    async (adapter, directory) => {
      const project = await fixture(adapter);
      if (directory === "empty") await mkdir(join(project.root, "src/routes"));
      const child = start(project.root, ["programmatic.mjs"]);
      await child.wait("fixture bootstrap ready");
      await hookStatus(project, []);
      expect((await project.events()).map((event) => event.phase)).toEqual([
        "setup",
        "routes:ready",
        "listen",
      ]);
      expect(child.output()).toContain("fixture safe hook failure");
    },
    25_000,
  );

  it.each(["file instead of directory", "module failure"])(
    "fails without notifying or listening on %s",
    async (failure) => {
      const project = await fixture();
      if (failure === "file instead of directory") {
        await project.write("src/routes", "not a directory");
      } else {
        await project.route("alpha", 1);
        await project.write(
          "src/routes/broken.js",
          'throw new Error("fixture route module failure");',
        );
      }
      const child = start(project.root, ["programmatic.mjs", "expect-failure"]);
      expect(await child.exit()).toBe(1);
      expect(child.output()).toMatch(
        /ENOTDIR|not a directory|fixture route module failure/,
      );
      expect((await project.events()).map((event) => event.phase)).toEqual([
        "setup",
        "close",
      ]);
      await expect(project.request("/hook-status")).rejects.toThrow();
    },
    20_000,
  );

  it.each(["start", "dev"])(
    "notifies on vext %s without a routes directory",
    async (command) => {
      const project = await fixture();
      const child =
        command === "dev"
          ? dev(project.root)
          : start(project.root, [cli, "start"]);
      await child.wait("ready on http:");
      await hookStatus(project, []);
      expect((await project.events()).map((event) => event.phase)).toEqual([
        "setup",
        "routes:ready",
        "listen",
      ]);
    },
    25_000,
  );

  it("retains the handler on a compile error and rebuilds the hook route through zero and cold restart", async () => {
    const project = await fixture();
    await project.route("alpha", 1);
    await project.route("beta", 1);
    const child = dev(project.root);
    await child.wait("ready on http:");
    const generation = await hookStatus(project, ["/alpha", "/beta"]);
    const eventsBeforeFailure = await project.events();
    let offset = child.offset();
    await project.write("src/routes/beta.js", "export default (");
    await child.wait("keeping previous version active", offset);
    expect(await hookStatus(project, ["/alpha", "/beta"])).toBe(generation);
    expect(await project.events()).toEqual(eventsBeforeFailure);

    async function reload(change: () => Promise<void>, paths: string[]) {
      const before = await project.events();
      const offset = child.offset();
      await change();
      await child.wait("[hot-reload] [OK]", offset);
      expect(await hookStatus(project, paths)).toBe(generation);
      expect((await project.events()).slice(before.length)).toEqual([
        {
          phase: "routes:ready",
          count: paths.length,
          paths,
          collected: paths,
          fresh: true,
          pid: generation,
        },
      ]);
    }
    await reload(() => project.route("beta", 2), ["/alpha", "/beta"]);
    expect(await (await project.request("/beta")).json()).toEqual({
      version: 2,
      pid: generation,
    });
    await reload(
      () => rm(join(project.root, "src/routes/alpha.js")),
      ["/beta"],
    );
    expect((await project.request("/alpha")).status).toBe(404);
    await reload(() => rm(join(project.root, "src/routes/beta.js")), []);
    expect((await project.request("/beta")).status).toBe(404);
    await reload(() => project.route("beta", 3), ["/beta"]);
    expect(await (await project.request("/beta")).json()).toEqual({
      version: 3,
      pid: generation,
    });
    await reload(() => rm(join(project.root, "src/routes/beta.js")), []);

    offset = child.offset();
    const config = await readFile(
      join(project.root, "src/config/default.js"),
      "utf8",
    );
    await project.write("src/config/default.js", config + "\n// cold restart");
    await child.wait("cold restart complete", offset);
    const nextGeneration = await hookStatus(project, []);
    expect(nextGeneration).not.toBe(generation);
    expect((await project.request("/beta")).status).toBe(404);
    const events = await project.events();
    expect(
      events
        .filter(({ pid }) => pid === nextGeneration)
        .map(({ phase }) => phase),
    ).toEqual(["setup", "routes:ready", "listen"]);
    expect(
      events.filter(
        ({ pid, phase }) => pid === generation && phase === "close",
      ),
    ).toHaveLength(1);
  }, 60_000);
});
