import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { json } from "node:stream/consumers";
import { describe, expect, it } from "vitest";

async function port(requested = 0): Promise<number> {
  const server = createServer();
  server.listen(requested, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No TCP address");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

async function waitFor(assertion: () => Promise<void>, label: string) {
  const deadline = Date.now() + 15_000;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      await assertion();
      return;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${label}: ${String(last)}`);
}

function run(cli: string, root: string, args: string[]) {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (data) => {
    output = (output + String(data)).slice(-20_000);
  });
  child.stderr.on("data", (data) => {
    output = (output + String(data)).slice(-20_000);
  });
  const completed = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve(code));
  });
  return { child, completed, output: () => output };
}

async function stop(child: ChildProcess, completed: Promise<unknown>) {
  if (child.exitCode === null && child.signalCode === null)
    child.kill("SIGKILL");
  await completed;
}

describe("built CLI project ownership", () => {
  it("flushes a startup diagnostic to a delayed stderr reader", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-startup-error-"));
    let child: ChildProcess | undefined;
    let completed: Promise<unknown> | undefined;
    try {
      await mkdir(path.join(root, "src/config"), { recursive: true });
      await writeFile(
        path.join(root, "src/config/default.cjs"),
        `const value = ${"a".repeat(1024 * 1024)} + );\n`,
      );
      const worker = spawn(
        process.execPath,
        ["--enable-source-maps", path.resolve("dist/lib/dev/dev-entry.js")],
        {
          cwd: root,
          env: {
            ...process.env,
            VEXT_ROOT: root,
            VEXT_DEV_MODE: "1",
            VEXT_DEV_OWNER_REQUIRED: "0",
          },
          stdio: ["ignore", "ignore", "pipe"],
          windowsHide: true,
        },
      );
      child = worker;
      const closed = once(worker, "close");
      completed = closed;
      const output: Buffer[] = [];
      worker.stderr.on("data", (chunk: Buffer) => output.push(chunk));
      worker.stderr.pause();
      // Let startup reach stderr before reading, then give a forced exit time
      // to discard queued output beyond the pipe buffer.
      await Promise.race([once(worker.stderr, "readable"), closed]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      worker.stderr.resume();
      const [code] = await closed;
      const diagnostic = Buffer.concat(output).toString();
      expect(code).toBe(1);
      expect(diagnostic).toContain("default.cjs:1");
      expect(
        diagnostic.split("SyntaxError: Unexpected token ')'"),
      ).toHaveLength(2);
    } finally {
      try {
        if (child && completed) {
          child.stderr?.resume();
          await stop(child, completed);
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  });

  it.each([
    {
      scenario: "Plugin with a frames-only stack",
      file: "plugins/check.ts",
      source: `export default { name: "check", setup() {
        const error = new Error("synthetic startup failure");
        error.stack = "    at synthetic (custom-entry.ts:7:11)";
        throw error;
      } };`,
      summary: 'Plugin "check" setup() failed',
      frame: "at synthetic (custom-entry.ts:7:11)",
    },
    {
      scenario: "Plugin with an object rejection",
      file: "plugins/check.ts",
      source: `export default { name: "check", async setup() {
        throw { message: "synthetic startup failure", details: "must-not-display" };
      } };`,
      summary: 'Plugin "check" setup() failed',
      frame: false,
    },
    {
      scenario: "Plugin custom stack formatter",
      file: "plugins/check.ts",
      source: `export default { name: "check", async setup() {
        Error.prepareStackTrace = (_error, frames) => frames.map((frame) => "    at " + frame).join("\\n");
        throw { message: "synthetic startup failure", details: "must-not-display" };
      } };`,
      summary: 'Plugin "check" setup() failed',
      frame: "at wrapPluginStartupError",
    },
    {
      scenario: "Plugin with a multiline error heading",
      file: "plugins/check.ts",
      source: `export default { name: "check", setup() {
        throw new Error("synthetic startup failure\\n    at continuation of the message");
      } };`,
      summary: 'Plugin "check" setup() failed',
      frame: false,
      message: "synthetic startup failure\n    at continuation of the message",
    },
    {
      scenario: "Service constructor",
      file: "services/check.ts",
      source: `import { fail } from "../utils/fail.js";
        export default class Check { constructor() { fail(); } }`,
      summary: 'Failed to instantiate service "check"',
    },
    {
      scenario: "Service import",
      file: "services/check.ts",
      source: `import { fail } from "../utils/fail.js";
        fail();
        export default class Check {}`,
      summary: "Failed to load service file",
    },
    {
      scenario: "Service import with a syntax error location",
      file: "services/check.ts",
      source: `import { Script } from "node:vm";
        new Script("const = 1", { filename: "broken-user.js" });
        export default class Check {}`,
      summary: "Failed to load service file",
      frame: "broken-user.js:1",
      message: "Unexpected token '='",
    },
    {
      scenario: "Route factory",
      file: "routes/check.ts",
      source: `import { defineRoutes } from "vextjs";
        import { fail } from "../utils/fail.js";
        export default defineRoutes(app => {
          fail();
          app.get("/", () => {});
        });`,
      summary: "Failed to load route file",
    },
    {
      scenario: "Route import",
      file: "routes/check.ts",
      source: `import { defineRoutes } from "vextjs";
        import { fail } from "../utils/fail.js";
        fail();
        export default defineRoutes(app => { app.get("/", () => {}); });`,
      summary: "Failed to load route file",
    },
    {
      scenario: "Middleware import",
      file: "middlewares/check.js",
      source: `import { fail } from "../utils/fail.js";
        fail();
        export default function middleware() {}`,
      summary: 'Failed to import middleware "check"',
    },
    {
      scenario: "Middleware export",
      file: "middlewares/check.ts",
      source: "export default 42;",
      summary: "default export is not a function",
      validation: true,
    },
    {
      scenario: "Job import",
      file: "jobs/check.ts",
      source: `import { defineJob } from "vextjs";
        import { fail } from "../utils/fail.js";
        fail();
        export default defineJob({ cron: "* * * * * *", handler() {} });`,
      summary: "Failed to load job file",
    },
    {
      scenario: "Job declaration",
      file: "jobs/check.ts",
      source: "export default {};",
      summary: "Job declaration",
      validation: true,
    },
  ])("locates a failed dev startup for $scenario", async (fixture) => {
    const selectedPort = await port();
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-loader-error-"));
    let running: ReturnType<typeof run> | undefined;
    try {
      const physicalRoot = await realpath(root);
      const file = (name: string) => path.join(physicalRoot, name);
      for (const directory of [
        "src/config",
        "src/utils",
        path.dirname(`src/${fixture.file}`),
        "node_modules",
      ]) {
        await mkdir(file(directory), { recursive: true });
      }
      await symlink(process.cwd(), file("node_modules/vextjs"), "junction");
      await writeFile(
        file("package.json"),
        '{"name":"dev-loader-error","type":"module","private":true}',
      );
      await writeFile(
        file("src/config/default.js"),
        `export default {frontend:false, openapi:{enabled:false}${fixture.file.startsWith("middlewares/") ? ', middlewares:["check"]' : ""}};`,
      );
      await writeFile(
        file("src/utils/fail.ts"),
        'export function fail(): never {\n  throw new Error("synthetic startup failure");\n}\n',
      );
      await writeFile(file(`src/${fixture.file}`), fixture.source);
      running = run(path.resolve("dist/cli/index.js"), physicalRoot, [
        "dev",
        "--host",
        "127.0.0.1",
        "--port",
        String(selectedPort),
        "--port-conflict",
        "error",
      ]);
      await waitFor(async () => {
        expect(running!.output()).toContain("worker exited with code 1");
      }, "loader startup failure");
      const output = running.output().replaceAll("\\", "/");
      const diagnostic = output.slice(
        output.indexOf("[vext dev] worker startup failed:"),
      );
      // Earlier typegen warnings may mention sources independently of the Worker.
      expect(diagnostic, output).toContain("[vext dev] worker startup failed:");
      expect(diagnostic, output).toContain(fixture.summary);
      const heading = diagnostic.split(/\n[ \t]+at /u, 1)[0];
      expect(heading, output).toContain(
        file(`src/${fixture.file}`).replaceAll("\\", "/"),
      );
      expect(diagnostic, output).not.toContain("must-not-display");
      if (!fixture.validation) {
        if (fixture.frame !== false) {
          expect(diagnostic, output).toContain(
            fixture.frame ??
              file("src/utils/fail.ts:2:9").replaceAll("\\", "/"),
          );
        }
        const message = fixture.message ?? "synthetic startup failure";
        expect(diagnostic.split(message), output).toHaveLength(2);
        if (message.includes("\n")) {
          expect(
            diagnostic.split("at continuation of the message"),
            output,
          ).toHaveLength(2);
        }
      }
    } finally {
      try {
        if (running) await stop(running.child, running.completed);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  });

  it.each(["standard", "frames only", "throwing getter"] as const)(
    "reports a startup error once with a %s stack",
    async (stack) => {
      const selectedPort = await port();
      const root = await mkdtemp(
        path.join(tmpdir(), "vext-cli-startup-error-"),
      );
      let running: ReturnType<typeof run> | undefined;
      try {
        await mkdir(path.join(root, "src/config"), { recursive: true });
        await mkdir(path.join(root, "node_modules"));
        await symlink(
          process.cwd(),
          path.join(root, "node_modules/vextjs"),
          "junction",
        );
        await writeFile(
          path.join(root, "package.json"),
          '{"name":"dev-startup-error","type":"module","private":true}',
        );
        await writeFile(
          path.join(root, "src/config/default.js"),
          `const error = new Error("Missing required profile");
${stack === "frames only" ? 'error.stack = "    at start (src/main.ts:12:3)";' : ""}
${stack === "throwing getter" ? 'Object.defineProperty(error, "stack", { get() { throw new Error("formatter failed"); } });' : ""}
throw error;
export default {};`,
        );
        running = run(path.resolve("dist/cli/index.js"), root, [
          "dev",
          "--config",
          "development",
          "--host",
          "127.0.0.1",
          "--port",
          String(selectedPort),
          "--port-conflict",
          "error",
        ]);
        await waitFor(async () => {
          expect(running!.output()).toContain("worker exited with code 1");
        }, "configuration startup failure");
        const output = running.output().replaceAll("\\", "/");
        expect(output, output).toContain("[vext dev] worker startup failed:");
        if (stack === "frames only") {
          expect(output, output).toContain("at start (src/main.ts:12:3)");
        } else if (stack === "standard") {
          expect(output, output).toContain("src/config/default.js:1:");
        } else {
          expect(output, output).not.toContain("formatter failed");
        }
        expect(
          output.match(/Missing required profile/g) ?? [],
          output,
        ).toHaveLength(1);
      } finally {
        try {
          if (running) await stop(running.child, running.completed);
        } finally {
          await rm(root, { recursive: true, force: true });
        }
      }
    },
  );

  it.each([
    "async TypeScript setup",
    "JavaScript module evaluation",
    "TypeScript setup without source maps",
  ] as const)(
    "reports the plugin entry and actual throw site for %s",
    async (phase) => {
      const selectedPort = await port();
      const root = await mkdtemp(path.join(tmpdir(), "vext-cli-plugin-error-"));
      const isSetup = phase !== "JavaScript module evaluation";
      const noSourceMaps = phase === "TypeScript setup without source maps";
      let running: ReturnType<typeof run> | undefined;
      try {
        const physicalRoot = await realpath(root);
        const file = (name: string) => path.join(physicalRoot, name);
        const plugin = file(
          isSetup ? "src/plugins/check.ts" : "src/plugins/check.js",
        );
        const helper = file("src/utils/check.ts");
        for (const dir of [
          "node_modules",
          "src/config",
          "src/plugins",
          "src/routes",
          "src/utils",
        ])
          await mkdir(file(dir), { recursive: true });
        await symlink(process.cwd(), file("node_modules/vextjs"), "junction");
        await writeFile(
          file("package.json"),
          '{"name":"dev-plugin-error","type":"module","private":true}',
        );
        await writeFile(
          file("src/config/default.js"),
          "export default {frontend:false,openapi:{enabled:false}};",
        );
        await writeFile(
          file("src/routes/index.js"),
          `import { defineRoutes } from "vextjs";
          export default defineRoutes(app => {
            app.get("/health", {}, (_req, res) => res.rawJson({ healthy: true }));
          });`,
        );
        if (isSetup) {
          await writeFile(
            helper,
            `export function check(): never {
  throw Object.assign(new Error("${noSourceMaps ? "[vextjs] " : ""}synthetic plugin failure"), { details: "must-not-display" });
}
`,
          );
        }
        await writeFile(
          plugin,
          isSetup
            ? `import { check } from "../utils/check.js";
export default { name: "check", async setup() {
  await Promise.resolve();
${noSourceMaps ? "  process.setSourceMapsEnabled(false);\n" : ""}  check();
} };
`
            : 'export default { name: "check", setup() {} };\nthrow new Error("synthetic plugin failure");\n',
        );
        const server = (running = run(path.resolve("dist/cli/index.js"), root, [
          "dev",
          "--config",
          "development",
          "--host",
          "127.0.0.1",
          "--port",
          String(selectedPort),
          "--port-conflict",
          "error",
          "--poll",
          "--poll-interval",
          "50",
        ]));
        await waitFor(async () => {
          expect(server.output()).toContain("worker exited with code 1");
        }, "plugin startup failure");
        const output = server.output().replaceAll("\\", "/");
        const entry = plugin.replaceAll("\\", "/");
        const summary = isSetup
          ? '[vextjs] Plugin "check" setup() failed.'
          : "[vextjs] Failed to load plugin file:";
        expect(output.split(summary)).toHaveLength(2);
        expect(output).toContain(
          isSetup ? `File: ${entry}` : `${summary} ${entry}`,
        );
        expect(output.match(/synthetic plugin failure/g)).toHaveLength(1);
        expect(output).not.toContain("must-not-display");
        if (noSourceMaps) {
          expect(output).toMatch(
            /at check \(.*\/\.vext\/dev\/utils\/check\.js:\d+:\d+\)/,
          );
          expect(output).not.toContain(`${helper.replaceAll("\\", "/")}:`);
        } else if (isSetup) {
          expect(output).toContain(`${helper.replaceAll("\\", "/")}:2:23`);
          expect(output).toContain(`${entry}:4:3`);
        } else {
          expect(output).toContain(`${entry}:2:7`);
        }

        await writeFile(
          file("plugin-next"),
          'export default { name: "check", setup() {} };',
        );
        await rename(file("plugin-next"), plugin);
        await waitFor(async () => {
          const response = await fetch(
            `http://127.0.0.1:${selectedPort}/health`,
            {
              signal: AbortSignal.timeout(1000),
            },
          );
          expect(response.status).toBe(200);
          expect(await response.json()).toEqual({ healthy: true });
        }, "worker recovers after saving the plugin");
      } catch (error) {
        throw new Error(`${String(error)}\n${running?.output() ?? ""}`, {
          cause: error,
        });
      } finally {
        try {
          if (running) {
            await stop(running.child, running.completed);
            await waitFor(async () => {
              await port(selectedPort);
            }, "plugin fixture port released");
          }
        } finally {
          await rm(root, { recursive: true, force: true });
        }
      }
    },
    45_000,
  );

  it.each(["native", "hono", "fastify", "express", "koa"])(
    "finishes dev SSE on cold restart and shutdown with %s",
    async (adapter) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-cli-sse-close-"));
      const selected = await port();
      const base = `http://127.0.0.1:${selected}`;
      const file = (name: string) => path.join(root, name);
      const writeConfig = async (appName: string) => {
        await writeFile(
          file("pending-config"),
          `export default ${JSON.stringify({
            adapter,
            appName,
            openapi: { enabled: false },
            frontend: {
              enabled: true,
              apiClient: false,
              entry: "src/frontend/main.ts",
            },
          })};`,
        );
        await rename(file("pending-config"), file("src/config/default.js"));
      };
      let running: ReturnType<typeof run> | undefined;
      try {
        for (const dir of [
          "node_modules",
          "src/config",
          "src/frontend/pages",
          "src/routes",
        ])
          await mkdir(file(dir), { recursive: true });
        await writeFile(
          file("package.json"),
          '{"name":"dev-sse-close","type":"module","private":true}',
        );
        for (const name of ["vextjs", "react", "react-dom", "react-refresh"]) {
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            file("node_modules/" + name),
            "junction",
          );
        }
        await writeFile(file("src/frontend/main.ts"), "document.title='SSE';");
        await writeFile(
          file("src/frontend/pages/_document.html"),
          "<html><body>{vext.root}{vext.data}{vext.entry}</body></html>",
        );
        await writeFile(
          file("src/routes/index.js"),
          `import { Readable } from "node:stream";
          import { defineRoutes } from "vextjs";
          export default defineRoutes(app => {
            app.get("/health", {}, (_req, res) => res.rawJson({
              pid: process.pid, name: app.config.appName
            }));
            app.get("/finite", {}, (_req, res) => {
              res.stream(Readable.from(["data: ready\\n\\n"]), "text/event-stream");
            });
          });`,
        );
        await writeConfig("before");
        const server = (running = run(path.resolve("dist/cli/index.js"), root, [
          "dev",
          "--host",
          "127.0.0.1",
          "--port",
          String(selected),
          "--port-conflict",
          "error",
        ]));
        const health = async (): Promise<{ pid: number; name: string }> =>
          (
            await fetch(base + "/health", { signal: AbortSignal.timeout(2000) })
          ).json();
        await waitFor(async () => {
          expect(server.output()).toContain("ready on http://");
        }, "initial CLI Ready");
        const first = await health();
        expect(first.name).toBe("before");
        const finite = await fetch(base + "/finite", {
          signal: AbortSignal.timeout(2000),
        });
        expect(await finite.text()).toBe("data: ready\n\n");

        const subscribe = async () => {
          const response = await fetch(base + "/__vext/dev/events", {
            signal: AbortSignal.timeout(20_000),
          });
          expect(response.status).toBe(200);
          expect(response.headers.get("content-type")).toContain(
            "text/event-stream",
          );
          return response;
        };
        const beforeRestart = await subscribe();
        const restartResult = Promise.allSettled([beforeRestart.text()]);
        await writeConfig("after");
        await waitFor(async () => {
          expect(server.output()).toContain("cold restart complete");
        }, "replacement CLI Ready");
        // Probe the replacement worker without reusing a socket from before
        // the restart whose close has not reached the fetch pool yet.
        const after = await new Promise<unknown>((resolve, reject) => {
          get(
            base + "/health",
            { agent: false, signal: AbortSignal.timeout(2000) },
            (response) => {
              void json(response)
                .then((body) => {
                  expect(response.statusCode).toBe(200);
                  resolve(body);
                })
                .catch(reject);
            },
          ).once("error", reject);
        });
        expect(after).toMatchObject({ name: "after", pid: expect.any(Number) });
        expect(after).not.toMatchObject({ pid: first.pid });

        const beforeShutdown = await subscribe();
        const shutdownResult = Promise.allSettled([beforeShutdown.text()]);
        server.child.kill("SIGTERM");
        expect(await server.completed, server.output()).toBe(0);
        expect(
          [...(await restartResult), ...(await shutdownResult)],
          server.output(),
        ).toEqual([
          { status: "fulfilled", value: "retry: 500\n\n" },
          { status: "fulfilled", value: "retry: 500\n\n" },
        ]);
        await expect(
          fetch(base + "/health", { signal: AbortSignal.timeout(2000) }),
        ).rejects.toThrow();
      } finally {
        if (
          running &&
          running.child.exitCode === null &&
          running.child.signalCode === null
        ) {
          running.child.kill("SIGTERM");
          await running.completed;
        }
        await rm(root, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it("warns once for an untyped factory without treating every opaque import as untyped", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-factory-"));
    let server: ReturnType<typeof run> | undefined;
    try {
      const write = async (name: string, text: string) => {
        const file = path.join(root, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, text);
      };
      await write("package.json", '{"name":"factory-test","type":"module"}');
      await write(
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: {
            module: "ESNext",
            moduleResolution: "Bundler",
            types: [],
            noImplicitAny: false,
            skipLibCheck: true,
            paths: { mapped: ["./declared.d.ts"] },
          },
          include: ["src/plugins/*.ts", "*.d.ts"],
        }),
      );
      await write(
        "src/config/default.ts",
        "export default {frontend:false,openapi:{enabled:false}};",
      );
      await mkdir(path.join(root, "node_modules"));
      await symlink(
        process.cwd(),
        path.join(root, "node_modules/vextjs"),
        "junction",
      );
      await symlink(
        path.resolve("node_modules/typescript"),
        path.join(root, "node_modules/typescript"),
        "junction",
      );
      const declaration =
        "export default function make(name: string): unknown;";
      await write("declared.d.ts", declaration);
      await write("node_modules/typed/index.d.ts", declaration);
      await write("node_modules/@types/external/index.d.ts", declaration);
      await write(
        "ambient.d.ts",
        `declare module 'ambient' { ${declaration} }`,
      );
      for (const [i, name] of [
        "bare",
        "bare",
        "typed",
        "external",
        "ambient",
        "mapped",
      ].entries()) {
        await write(
          `node_modules/${name}/index.js`,
          "module.exports = name => ({name,setup(){}});",
        );
        await write(
          `src/plugins/p${i}.ts`,
          `import make from "${name}"; export default make("plugin${i}");`,
        );
      }
      server = run(path.resolve("dist/cli/index.js"), root, [
        "dev",
        "--host",
        "127.0.0.1",
        "--port",
        String(await port()),
        "--port-conflict",
        "error",
      ]);
      const { output, child, completed } = server;
      await waitFor(async () => {
        expect(output()).toContain("ready on http://");
        expect(output()).toContain('no declarations for "bare"');
      }, "factory diagnostics");
      expect(output().match(/\[vext dev\] warning:/g)).toHaveLength(1);
      expect(output()).not.toMatch(/statically projected|error TS\d+/);
      child.kill("SIGTERM");
      await completed;
    } finally {
      if (server) await stop(server.child, server.completed);
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);

  it.each(["ts", "js", "mixed", "syntax", "startup", "docs", "spec"])(
    "keeps the latest %s response and diagnostics in sync across edits",
    async (scenario) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-cli-edits-"));
      const cli = path.resolve("dist/cli/index.js");
      const selected = await port();
      const base = `http://127.0.0.1:${selected}`;
      const ts = scenario === "ts";
      const frontend =
        scenario === "js" || scenario === "mixed" || scenario === "docs";
      const target = ts ? "src/value.ts" : "src/value.js";
      const page = "src/frontend/pages/index.tsx";
      const file = (name: string) => path.join(root, name);
      const write = async (name: string, content: string) => {
        await mkdir(path.dirname(file(name)), { recursive: true });
        await writeFile(file(name), content);
      };
      const save = async (value: string | number) => {
        await write(
          "save.tmp",
          `export const value${ts ? ":number" : ""} = ${JSON.stringify(value)};`,
        );
        await rename(file("save.tmp"), file(target));
      };
      const health = async () => {
        const result = await fetch(base + "/health", {
          signal: AbortSignal.timeout(1500),
        });
        expect(result.status).toBe(200);
        const body = (await result.json()) as {
          data: { pid: number; value: string | number };
        };
        return body.data;
      };
      const html = async () => {
        const res = await fetch(base + "/app/", {
          signal: AbortSignal.timeout(2500),
        });
        expect(res.status).toBe(200);
        return res.text();
      };
      let running: ReturnType<typeof run> | undefined;
      const args = [
        "dev",
        "--port-conflict",
        "error",
        "--poll",
        "--poll-interval",
        "50",
        "--debounce",
        "80",
      ];
      const shutdown = async (server: ReturnType<typeof run>) => {
        server.child.kill("SIGTERM");
        const code = await server.completed;
        if (process.platform !== "win32") expect(code, server.output()).toBe(0);
      };
      try {
        await mkdir(file("node_modules"));
        for (const name of [
          "vextjs",
          ...(ts ? ["typescript"] : []),
          ...(frontend ? ["react", "react-dom", "react-refresh"] : []),
        ])
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            file("node_modules/" + name),
            process.platform === "win32" ? "junction" : "dir",
          );
        await write(
          "package.json",
          '{"name":"dev-edits","type":"module","dependencies":{"vextjs":"2.2.2"}}',
        );
        const configure = (enabled: boolean, docs?: boolean) =>
          write(
            "src/config/default.js",
            `export default {host:"127.0.0.1",port:${selected},adapter:"native",${docs === undefined ? "" : `openapi:{enabled:${docs}},`}frontend:${enabled ? "{enabled:true,apiClient:false,publicPath:'/app/',render:{layout:false}}" : "false"}};`,
          );
        if (scenario === "docs") await write("public/robots.txt", "active");
        const pageRoute = frontend && scenario !== "docs";
        await configure(
          pageRoute,
          scenario === "docs" || scenario === "spec" ? true : undefined,
        );
        await write(
          "src/routes/index.js",
          `import {defineRoutes} from 'vextjs';
        import {value} from '../value.js';
        export default defineRoutes(app=>{
          app.get('/health',{},async(_req,res)=>res.json({pid:process.pid,value}));
          ${pageRoute ? "app.get('/app/',{frontend:{page:'index'}},(_req,res)=>res.render('index'));" : ""}
        });`,
        );
        await save(0);
        if (ts)
          await write(
            "tsconfig.json",
            '{"compilerOptions":{"noEmit":true,"skipLibCheck":true,"target":"ES2022"},"files":["src/value.ts"]}',
          );
        if (frontend) {
          await write(
            "src/frontend/pages/_document.html",
            "<!doctype html><html><body>{vext.root}{vext.data}{vext.entry}</body></html>",
          );
          await write(
            page,
            "export default function Page(){return <main>first-view</main>}",
          );
        }
        if (scenario === "startup") {
          await write(target, "// 中文😀\r\nexport const value = ;");
          running = run(cli, root, args);
          await waitFor(async () => {
            expect(running?.output()).toContain("initial start failed");
          }, "startup syntax error");
          const failure = running.output();
          expect(failure.match(/Unexpected token/gu), failure).toHaveLength(1);
          expect(failure).toMatch(/src[/\\]value\.js:2:/u);
          expect(failure).toContain("worker startup failed");
          await save(1);
          await waitFor(async () => {
            expect((await health()).value).toBe(1);
          }, "startup repair");
          await shutdown(running);
          return;
        }
        const server = (running = run(cli, root, args));
        if (scenario === "docs" || scenario === "spec") {
          await waitFor(
            async () => expect(server.output()).toContain("ready on"),
            "initial ready",
          );
          const res = await fetch(
            base + (scenario === "docs" ? "/docs" : "/openapi.json"),
            { signal: AbortSignal.timeout(5000) },
          );
          expect(res.status).toBe(200);
          if (scenario === "docs")
            expect(await res.text()).toContain("openapi");
          else
            expect(await res.json()).toHaveProperty([
              "paths",
              "/health",
              "get",
            ]);
          expect(existsSync(file(".vext/client/manifest.json"))).toBe(false);
          if (scenario === "docs") {
            const pids = new Set([(await health()).pid]);
            for (const enabled of [true, false]) {
              const before = server.output().length;
              await configure(enabled, enabled);
              await waitFor(
                async () =>
                  expect(server.output().slice(before)).toContain(
                    "cold restart complete",
                  ),
                "frontend config restart",
              );
              if (enabled) {
                expect(existsSync(file(".vext/client/manifest.json"))).toBe(
                  true,
                );
                const asset = await fetch(base + "/app/robots.txt", {
                  signal: AbortSignal.timeout(3000),
                });
                expect(asset.status).toBe(200);
                expect(await asset.text()).toBe("active");
                const head = await fetch(asset.url, {
                  method: "HEAD",
                  signal: AbortSignal.timeout(3000),
                });
                expect(head.status).toBe(200);
                expect(await head.text()).toBe("");
              } else {
                for (const url of [
                  "/docs",
                  "/openapi.json",
                  "/app/robots.txt",
                ]) {
                  const missing = await fetch(base + url, {
                    signal: AbortSignal.timeout(3000),
                  });
                  expect(missing.status, url).toBe(404);
                  await missing.body?.cancel();
                }
              }
              pids.add((await health()).pid);
            }
            expect(pids.size).toBe(3);
          }
          await shutdown(server);
          return;
        }
        await waitFor(
          async () => expect((await health()).value).toBe(0),
          "initial API",
        );
        const first = await health();
        if (scenario === "syntax") {
          for (const n of [1, 2]) {
            const before = server.output().length;
            await write(target, "// 中文😀\r\nexport const value = ;");
            await waitFor(
              async () =>
                expect(server.output().slice(before)).toContain(
                  "file change could not be applied",
                ),
              "backend failure",
            );
            const failure = server.output().slice(before);
            expect(failure.match(/Unexpected token/gu), failure).toHaveLength(
              1,
            );
            expect(failure).toMatch(/src[/\\]value\.js:2:/u);
            expect(await health()).toEqual({ ...first, value: n - 1 });
            await save(n);
            await waitFor(
              async () =>
                expect(await health()).toEqual({ ...first, value: n }),
              "backend repair",
            );
          }
          await shutdown(server);
          return;
        }
        if (scenario === "mixed") {
          const updatePage = (text: string) =>
            write(
              page,
              `export default function Page(){return <main>${text}</main>}`,
            );
          for (const text of ["second-view", "third-view"]) {
            await updatePage(text);
            await waitFor(
              async () => expect(await html()).toContain(text),
              text,
            );
            expect(await health()).toEqual(first);
          }
          // A failed frontend operation must not advance the backend half of a batch.
          await Promise.all([save(4), write(page, "export default <invalid;")]);
          await waitFor(
            async () =>
              expect(server.output()).toContain(
                "file change could not be applied",
              ),
            "mixed failure",
          );
          expect(await health()).toEqual(first);
          expect(await html()).toContain("third-view");
          await updatePage("recovered-view");
          await waitFor(async () => {
            expect((await health()).value).toBe(4);
            expect(await html()).toContain("recovered-view");
          }, "mixed recovery");
          expect((await health()).pid).not.toBe(first.pid);
          await shutdown(server);
          return;
        }
        await save(1);
        await waitFor(
          async () => expect(await health()).toEqual({ ...first, value: 1 }),
          "first edit",
        );
        await save(2);
        await save("latest");
        await waitFor(
          async () =>
            expect(await health()).toEqual({ ...first, value: "latest" }),
          "last edit",
        );
        if (ts) {
          await waitFor(
            async () => expect(server.output()).toContain("TS2322"),
            "last project tsc",
          );
          expect(server.output()).toContain("latest");
          expect(existsSync(file(".vext/client/manifest.json"))).toBe(false);
          await shutdown(server);
          const production = (running = run(cli, root, [
            "build",
            "--typecheck",
          ]));
          expect(await production.completed, production.output()).toBe(1);
          expect(production.output()).toContain("TS2322");
          expect(production.output()).not.toContain("build complete");
          const strict = (running = run(cli, root, [
            ...args,
            "--strict-preflight",
          ]));
          await waitFor(
            async () =>
              expect(strict.output()).toContain("initial checks failed"),
            "strict preflight",
          );
          expect(strict.output()).toContain("TS2322");
          await expect(health()).rejects.toThrow();
          await save(3);
          await waitFor(
            async () => expect((await health()).value).toBe(3),
            "strict repair",
          );
          await shutdown(strict);
        } else {
          expect(await html()).toContain("first-view");
          const manifest = () =>
            readFile(file(".vext/client/manifest.json"), "utf8");
          const previous = await manifest();
          const events = await fetch(base + "/__vext/dev/events", {
            signal: AbortSignal.timeout(30000),
          });
          expect(events.headers.get("content-type")).toContain(
            "text/event-stream",
          );
          const reader = events
            .body!.pipeThrough(new TextDecoderStream())
            .getReader();
          const event = async (type: string) => {
            let data = "";
            while (!data.includes(`"type":"${type}"`)) {
              const { value, done } = await reader.read();
              if (done) throw new Error("Unexpected end of dev events");
              data += value;
            }
          };
          try {
            await write(page, "export default <invalid;");
            await event("frontend:error");
            expect(await manifest()).toBe(previous);
            expect(await html()).toContain("first-view");
            await write(
              page,
              "export default function Page(){return <main>fixed-view</main>}",
            );
            await event("frontend:built");
            await waitFor(
              async () => expect(await html()).toContain("fixed-view"),
              "SSR repair",
            );
            expect(await manifest()).not.toBe(previous);
            expect(await health()).toEqual({ ...first, value: "latest" });
          } finally {
            await reader.cancel();
          }
          expect(server.output()).not.toContain(
            "TypeScript diagnostics failed",
          );
          await shutdown(server);
        }
      } catch (error) {
        throw new Error(`${String(error)}\n${running?.output() ?? ""}`, {
          cause: error,
        });
      } finally {
        if (running) await stop(running.child, running.completed);
        await waitFor(
          () => rm(root, { recursive: true, force: true }),
          "edits fixture cleanup",
        );
      }
    },
    90000,
  );

  it("preserves the running worker and whole preload cache after a compile failure, then restarts with the repaired generation", async () => {
    const repository = process.cwd();
    const cli = path.join(repository, "dist/cli/index.js");
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-preload-"));
    const selectedPort = await port();
    let running: ReturnType<typeof run> | undefined;
    try {
      const write = async (file: string, content: string) => {
        const target = path.join(root, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content);
      };
      await mkdir(path.join(root, "node_modules"));
      await symlink(
        repository,
        path.join(root, "node_modules/vextjs"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await write(
        "package.json",
        JSON.stringify({
          name: "preload-transaction",
          type: "module",
          dependencies: { vextjs: "2.0.0" },
        }),
      );
      await write(
        "src/config/default.js",
        `export default { port: ${selectedPort}, host: '127.0.0.1', adapter: 'native', frontend: false, logger: { level: 'error' } };`,
      );
      await write(
        "src/routes/index.js",
        `import { defineRoutes } from 'vextjs'; export default defineRoutes(app => { app.get('/health', {}, async (_req, res) => res.json({ value: process.env.VEXT_PRELOAD_FIRST + ':' + process.env.VEXT_PRELOAD_LAST, pid: process.pid })); });`,
      );
      const preload = (name: string, value: string) =>
        `const value: string = ${JSON.stringify(value)}; process.env.${name} = value;`;
      await write(
        "src/preload/01-first.ts",
        preload("VEXT_PRELOAD_FIRST", "old-first"),
      );
      await write(
        "src/preload/02-last.mts",
        preload("VEXT_PRELOAD_LAST", "old-last"),
      );
      running = run(cli, root, [
        "dev",
        "--poll",
        "--poll-interval",
        "50",
        "--debounce",
        "80",
      ]);
      console.log(
        `[CLI preload probe] command=node ${cli} dev --poll --poll-interval 50 --debounce 80 cwd=${root} pid=${running.child.pid} url=http://127.0.0.1:${selectedPort}`,
      );
      const response = async () => {
        const result = await fetch(`http://127.0.0.1:${selectedPort}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        expect(result.status).toBe(200);
        const body = (await result.json()) as {
          data: { value: string; pid: number };
        };
        return body.data;
      };
      let originalPid = 0;
      await waitFor(async () => {
        const current = await response();
        expect(current.value).toBe("old-first:old-last");
        originalPid = current.pid;
      }, "initial preload HTTP");
      const paths = [
        ".vext/preload/01-first.__compiled__.mjs",
        ".vext/preload/02-last.__compiled__.mjs",
      ];
      const before = await Promise.all(
        paths.map((file) => readFile(path.join(root, file), "utf8")),
      );
      await write(
        "src/preload/01-first.ts",
        preload("VEXT_PRELOAD_FIRST", "new-first"),
      );
      await write("src/preload/02-last.mts", "export const broken: = ;");
      await waitFor(async () => {
        expect(running!.output()).toContain(
          "failed to compile TypeScript preload",
        );
      }, "failed preload diagnostics");
      expect(
        await Promise.all(
          paths.map((file) => readFile(path.join(root, file), "utf8")),
        ),
      ).toEqual(before);
      expect(await response()).toEqual({
        value: "old-first:old-last",
        pid: originalPid,
      });
      await write(
        "src/preload/02-last.mts",
        preload("VEXT_PRELOAD_LAST", "new-last"),
      );
      await waitFor(async () => {
        const current = await response();
        expect(current.value).toBe("new-first:new-last");
        expect(current.pid).not.toBe(originalPid);
      }, "repaired preload HTTP");
    } catch (error) {
      throw new Error(`${String(error)}\n${running?.output() ?? ""}`, {
        cause: error,
      });
    } finally {
      if (running) await stop(running.child, running.completed);
      await waitFor(async () => {
        const probe = createServer();
        try {
          probe.listen(selectedPort, "127.0.0.1");
          await once(probe, "listening");
        } finally {
          if (probe.listening)
            await new Promise<void>((resolve) => probe.close(() => resolve()));
        }
      }, "preload fixture port released");
      console.log(
        `[CLI preload probe] closed pid=${running?.child.pid} released port=${selectedPort}`,
      );
      await waitFor(
        () => rm(root, { recursive: true, force: true }),
        "preload fixture handles released",
      );
    }
  }, 45_000);

  it("applies a port change saved while the initial configuration provider is still loading", async () => {
    const repository = process.cwd();
    const cli = path.join(repository, "dist/cli/index.js");
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-startup-save-"));
    const firstPort = await port();
    const nextPort = await port();
    let running: ReturnType<typeof run> | undefined;
    try {
      await mkdir(path.join(root, "src/config"), { recursive: true });
      await mkdir(path.join(root, "src/routes"), { recursive: true });
      await mkdir(path.join(root, "node_modules"));
      await symlink(
        repository,
        path.join(root, "node_modules/vextjs"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await writeFile(
        path.join(root, "package.json"),
        JSON.stringify({
          name: "startup-save",
          type: "module",
          dependencies: { vextjs: "2.0.0" },
        }),
      );
      const config = (selected: number) =>
        `export default { port: ${selected}, host: '127.0.0.1', adapter: 'native', frontend: false, logger: { level: 'error' } };`;
      await writeFile(
        path.join(root, "src/config/default.js"),
        config(firstPort),
      );
      await writeFile(path.join(root, "hold-provider"), "hold");
      await writeFile(
        path.join(root, "src/config/bootstrap.js"),
        `import { appendFileSync, existsSync } from 'node:fs'; import { join } from 'node:path'; import { setTimeout } from 'node:timers/promises'; export default { providers: [{ name: 'wait', required: true, async load(ctx) { appendFileSync(join(ctx.rootDir, 'providers.txt'), 'dev\\n'); while (existsSync(join(ctx.rootDir, 'hold-provider'))) await setTimeout(20); return {}; } }] };`,
      );
      await writeFile(
        path.join(root, "src/routes/index.js"),
        `import { defineRoutes } from 'vextjs'; export default defineRoutes(app => { app.get('/health', {}, async (_req, res) => res.json({ ready: true })); });`,
      );
      running = run(cli, root, ["dev", "--poll", "--poll-interval", "30"]);
      console.log(
        `[CLI startup save probe] command=node ${cli} dev --poll --poll-interval 30 cwd=${root} pid=${running.child.pid} ports=${firstPort},${nextPort}`,
      );
      await waitFor(async () => {
        expect(await readFile(path.join(root, "providers.txt"), "utf8")).toBe(
          "dev\n",
        );
      }, "initial provider reached");
      await writeFile(
        path.join(root, "src/config/default.js"),
        config(nextPort),
      );
      await rm(path.join(root, "hold-provider"));
      await waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${nextPort}/health`, {
          signal: AbortSignal.timeout(1000),
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ data: { ready: true } });
      }, "latest port became ready");
      expect(await readFile(path.join(root, "providers.txt"), "utf8")).toBe(
        "dev\ndev\n",
      );
    } catch (error) {
      throw new Error(
        `${String(error)}\n${running?.output() ?? "not started"}`,
        { cause: error },
      );
    } finally {
      if (running) await stop(running.child, running.completed);
      for (const selected of [firstPort, nextPort])
        await waitFor(async () => {
          const server = createServer();
          try {
            server.listen(selected, "127.0.0.1");
            await once(server, "listening");
          } finally {
            if (server.listening)
              await new Promise<void>((resolve) =>
                server.close(() => resolve()),
              );
          }
        }, `startup probe port ${selected} release`);
      console.log(
        `[CLI startup save probe] exited parent PID ${running?.child.pid}; both ports released`,
      );
      await rm(root, { recursive: true, force: true });
    }
  }, 45_000);

  it("runs two services, rejects competing writers before providers, reloads, and recovers after parent death", async () => {
    const repository = process.cwd();
    const cli = path.join(repository, "dist/cli/index.js");
    expect(existsSync(cli), "Run npm run build before integration tests").toBe(
      true,
    );
    const root = await mkdtemp(path.join(tmpdir(), "vext-cli-owner-"));
    const services: Array<{
      root: string;
      port: number;
      name: string;
      process: ReturnType<typeof run>;
    }> = [];
    const transient: ReturnType<typeof run>[] = [];
    const write = async (project: string, file: string, text: string) => {
      await mkdir(path.dirname(path.join(project, file)), { recursive: true });
      await writeFile(path.join(project, file), text);
    };
    const route = (name: string, value: string) =>
      `import { defineRoutes } from 'vextjs'; export default defineRoutes(app => { app.get('/health', {}, async (_req, res) => { res.json({ service: '${name}', value: '${value}' }); }); });`;
    const health = async (
      service: { port: number; name: string },
      value: string,
    ) => {
      const response = await fetch(`http://127.0.0.1:${service.port}/health`, {
        signal: AbortSignal.timeout(1000),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        data: { service: service.name, value },
      });
    };
    try {
      for (const name of ["a", "b"]) {
        const project = path.join(root, name);
        const selectedPort = await port();
        await write(
          project,
          "package.json",
          JSON.stringify({
            name: `owner-${name}`,
            type: "module",
            dependencies: { vextjs: "2.0.0" },
          }),
        );
        await mkdir(path.join(project, "node_modules"));
        await symlink(
          repository,
          path.join(project, "node_modules/vextjs"),
          process.platform === "win32" ? "junction" : "dir",
        );
        await write(
          project,
          "src/config/default.js",
          `export default { adapter: 'native', host: '127.0.0.1', port: ${selectedPort}, logger: { level: 'error' }, frontend: false };`,
        );
        await write(
          project,
          "src/config/bootstrap.js",
          `import { appendFileSync } from 'node:fs'; import { join } from 'node:path'; export default { providers: [{ name: 'counter', required: true, load(ctx) { appendFileSync(join(ctx.rootDir, 'providers.txt'), ctx.command + '\\n'); return {}; } }] };`,
        );
        await write(project, "src/routes/index.js", route(name, "initial"));
        const running = run(cli, project, [
          "dev",
          "--poll",
          "--poll-interval",
          "50",
        ]);
        services.push({
          root: project,
          port: selectedPort,
          name,
          process: running,
        });
        console.log(
          `[CLI owner probe] command=node ${cli} dev --poll --poll-interval 50 cwd=${project} pid=${running.child.pid} url=http://127.0.0.1:${selectedPort}`,
        );
      }
      await Promise.all(
        services.map((service) =>
          waitFor(
            () => health(service, "initial"),
            `readiness ${service.name}`,
          ),
        ),
      );
      const first = services[0]!;
      for (const command of [["dev"], ["build", "--clean"], ["typegen"]]) {
        const competitor = run(cli, first.root, command);
        transient.push(competitor);
        expect(await competitor.completed, competitor.output()).toBe(1);
        expect(competitor.output()).toContain("VEXT_OWNER_BUSY");
      }
      expect(
        await readFile(path.join(first.root, "providers.txt"), "utf8"),
      ).toBe("dev\n");
      expect(existsSync(path.join(first.root, "dist"))).toBe(false);
      const check = run(cli, first.root, ["typegen", "--check", "--json"]);
      transient.push(check);
      expect(await check.completed, check.output()).toBe(0);
      expect(JSON.parse(check.output()).ok).toBe(true);
      await write(first.root, "src/routes/index.js", route("a", "updated"));
      await waitFor(
        () => health(first, "updated"),
        "hot reload with inherited owner",
      );
      await health(services[1]!, "initial");
      await stop(first.process.child, first.process.completed);
      await waitFor(async () => {
        const server = createServer();
        try {
          server.listen(first.port, "127.0.0.1");
          await once(server, "listening");
        } finally {
          if (server.listening)
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      }, "orphan worker port release");
      const recovered = run(cli, first.root, ["build"]);
      transient.push(recovered);
      expect(await recovered.completed, recovered.output()).toBe(0);
      expect(
        await readFile(path.join(first.root, "providers.txt"), "utf8"),
      ).toBe("dev\nbuild\n");
      await health(services[1]!, "initial");
    } catch (error) {
      throw new Error(
        `${String(error)}\n${services.map((service) => `${service.name}: ${service.process.output()}`).join("\n")}`,
        { cause: error },
      );
    } finally {
      for (const process of transient)
        await stop(process.child, process.completed);
      for (const service of services.reverse()) {
        await stop(service.process.child, service.process.completed);
        await waitFor(async () => {
          const server = createServer();
          try {
            server.listen(service.port, "127.0.0.1");
            await once(server, "listening");
          } finally {
            if (server.listening)
              await new Promise<void>((resolve) =>
                server.close(() => resolve()),
              );
          }
        }, `port ${service.port} cleanup`);
        console.log(
          `[CLI owner probe] exited parent PID ${service.process.child.pid}; port ${service.port} released`,
        );
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});
