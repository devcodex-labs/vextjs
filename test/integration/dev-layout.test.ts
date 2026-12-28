import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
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
import { pathToFileURL } from "node:url";
import path, { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { acquireProjectOwner } from "../../src/lib/project/owner.js";
import { classifyChange } from "../../src/lib/dev/change-classifier.js";
import { e2eRequest } from "../e2e/helpers.js";

async function availablePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No TCP address");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

async function stopWorker(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    if (child.connected) child.send({ type: "shutdown" });
    else child.kill();
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

async function operation(
  child: ChildProcess,
  kind: "reload" | "frontend-rebuild",
  files: { path: string; type: "add" | "modify" | "delete" }[],
): Promise<Record<string, unknown>> {
  const requestId = randomUUID();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };
    const fail = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onExit = () =>
      fail(new Error("Worker exited without operation result"));
    const onMessage = (value: unknown) => {
      if (!value || typeof value !== "object") return;
      const message = value as Record<string, unknown>;
      if (
        message.type !== "dev-operation-result" ||
        message.requestId !== requestId
      )
        return;
      cleanup();
      resolve(message);
    };
    const timer = setTimeout(
      () => fail(new Error("Worker operation result timed out")),
      10_000,
    );
    child.on("message", onMessage);
    child.once("exit", onExit);
    child.send(
      { type: "dev-operation", requestId, operation: kind, files },
      (error) => {
        if (error) fail(error);
      },
    );
  });
}

async function assertPortReleased(port: number): Promise<void> {
  const server = createServer();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

async function waitForText(url: string, expected: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  let last = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      last = `${response.status} ${await response.text()}`;
      if (last === `200 ${expected}`) return;
    } catch (error) {
      // 编译期间的单次超时仍受外层总时限约束，不能提前结束轮询。
      last = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Expected ${expected} at ${url}; last response: ${last}`);
}

describe("built dev worker with dynamic directory configuration", () => {
  it.each(["startup", "HMR"])(
    "drains an in-flight %s frontend build after IPC shutdown",
    async (phase) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-draft-"));
      const port = await availablePort();
      const owner = await acquireProjectOwner(root, "dev");
      const file = (name: string) => path.join(root, name);
      const write = (name: string, value: string) =>
        writeFile(file(name), value);
      const manifest = file(".vext/client/manifest.json");
      const script = "src/frontend/hold.style.ts";
      // JSCSS runs asynchronously inside the real frontend transaction.
      const hold = `import {existsSync} from 'node:fs';
      import {setTimeout} from 'node:timers/promises';
      console.log("draft-wait",process.hrtime.bigint());
      while(!existsSync("shutdown-received")) await setTimeout(10);
      console.log("draft-release",process.hrtime.bigint());`;
      let child: ChildProcess | undefined;
      let output = "";
      const messages: string[] = [];
      try {
        for (const dir of ["node_modules", "src/config", "src/frontend/pages"])
          await mkdir(file(dir), { recursive: true });
        await write("package.json", '{"name":"dev-draft","type":"module"}');
        for (const name of ["vextjs", "react", "react-dom", "react-refresh"])
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            file("node_modules/" + name),
            "junction",
          );
        await write(
          "src/config/default.js",
          `import {writeFileSync} from "node:fs";
        process.on("message",m=>{
          if(m.type==="shutdown") {
            console.log("draft-shutdown",process.hrtime.bigint());
            writeFileSync("shutdown-received","yes");
          }
        });
        export default {host:"127.0.0.1",port:${port},adapter:"native",frontend:{enabled:true,apiClient:false,entry:"src/frontend/main.ts"}};`,
        );
        await write("src/frontend/main.ts", "document.title='ready';");
        await write(
          "src/frontend/pages/_document.html",
          "<html><body>{vext.root}{vext.data}{vext.entry}</body></html>",
        );
        if (phase === "startup") await write(script, hold);
        const worker = (child = fork(
          path.resolve("dist/lib/dev/dev-entry.js"),
          [],
          {
            cwd: root,
            execArgv: [],
            silent: true,
            env: {
              ...process.env,
              NODE_ENV: "development",
              VEXT_ROOT: root,
              VEXT_DEV_MODE: "1",
              VEXT_DEV_OWNER_REQUIRED: "1",
            },
          },
        ));
        const timeout = { signal: AbortSignal.timeout(25000) };
        const closed = once(worker, "close", timeout);
        let sent = false;
        let sentAt = 0;
        worker.stdout!.on("data", (data) => {
          output += data;
          if (!sent && output.includes("draft-wait")) {
            sent = true;
            sentAt = performance.now();
            worker.send({ type: "shutdown" });
          }
        });
        worker.stderr!.on("data", (data) => {
          output += data;
        });
        worker.on("message", (m: { type: string }) => {
          messages.push(m.type);
          if (m.type === "owner-request")
            worker.send({ type: "owner-grant", grant: owner.createGrant() });
        });
        let previous = "";
        if (phase === "HMR") {
          while (!messages.includes("ready")) {
            await Promise.race([
              once(worker, "message", timeout),
              closed.then(() => {
                throw new Error(output);
              }),
            ]);
          }
          previous = await readFile(manifest, "utf8");
          await write(script, hold);
          const reply = await operation(worker, "frontend-rebuild", [
            { path: script, type: "add" },
          ]);
          console.log("[draft reply]", reply);
          expect(reply).toMatchObject({
            success: false,
            error: expect.stringContaining("canceled"),
          });
        }
        const [code, signal] = await closed;
        const shutdownMs = performance.now() - sentAt;
        console.log(
          "[draft]",
          phase,
          worker.pid,
          messages,
          code,
          signal,
          output,
        );
        expect([code, signal], output).toEqual([0, null]);
        expect(output).toMatch(/draft-wait[\s\S]+draft-shutdown/u);
        expect(output).not.toContain("frontend rebuilt:");
        if (phase === "startup") {
          expect(messages).not.toContain("ready");
          // The JSCSS thread may be terminated before its next polling tick.
          expect(await readFile(file("shutdown-received"), "utf8")).toBe("yes");
          expect(output).toContain("worker startup canceled");
          // Shutdown was handled in the draft, before commit.
          expect(existsSync(manifest)).toBe(false);
          expect(shutdownMs).toBeLessThan(5000);
        } else {
          expect(await readFile(manifest, "utf8")).toBe(previous);
        }
        expect(existsSync(file(".vext/freshness/v1/transaction.json"))).toBe(
          false,
        );
        await assertPortReleased(port);
      } finally {
        if (child) await stopWorker(child);
        await owner.release();
        const next = await acquireProjectOwner(root, "dev");
        await next.release();
        await rm(root, { recursive: true, force: true });
      }
    },
    35000,
  );

  // Hold the first dev import during evaluation. Waiting inside a Node loader
  // callback can block the worker from processing IPC on some Node versions.
  it.each(["cancel", "reject", "cancel and reject"])(
    "handles %s during the first frontend compiler import",
    async (mode) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-import-"));
      const port = await availablePort();
      const owner = await acquireProjectOwner(root, "dev");
      const entry = path.resolve("dist/lib/dev/dev-entry.js");
      let child: ChildProcess | undefined;
      let output = "";
      const messages: string[] = [];
      try {
        await mkdir(path.join(root, "src/config"), { recursive: true });
        await writeFile(
          path.join(root, "package.json"),
          '{"name":"dev-import","type":"module"}',
        );
        await writeFile(
          path.join(root, "src/config/default.js"),
          `export default {host:"127.0.0.1",port:${port},adapter:"native",frontend:true};`,
        );
        await writeFile(
          path.join(root, "loader.mjs"),
          `
          let target;
          export async function resolve(specifier, context, next) {
            const result = await next(specifier,context);
            if (context.parentURL?.endsWith("/dev/frontend-client-build.js") &&
                result.url.endsWith("/tooling/client-build-compiler.js")) target=result.url;
            return result;
          }
          export async function load(url, context, next) {
            const result = await next(url, context);
            if (url !== target) return result;
            if (${mode === "reject"}) throw new Error("test compiler import rejected");
            const gate = new URL("./wait.mjs",import.meta.url);
            return {...result, source:String(result.source)+"\\nawait import("+JSON.stringify(gate.href)+");"};
          }`,
        );
        await writeFile(
          path.join(root, "wait.mjs"),
          `
          // dev-entry installed its shutdown listener before requesting the grant.
          await new Promise(done => {
            process.once("message",msg=>{
              if(msg.type!=="shutdown") throw new Error("unexpected IPC");
              console.log("shutdown-delivered",process.hrtime.bigint());
              done();
            });
            console.log("waiting-import",process.hrtime.bigint());
          });
          console.log("release-import",process.hrtime.bigint());
          if (${mode.includes("reject")}) throw new Error("test compiler import rejected");`,
        );
        const setup = path.join(root, "gate.mjs");
        await writeFile(
          setup,
          `
          import {register} from "node:module";
          register("./loader.mjs",import.meta.url);`,
        );
        const worker = (child = fork(entry, [], {
          cwd: root,
          execArgv: ["--import", pathToFileURL(setup).href],
          silent: true,
          env: {
            ...process.env,
            VEXT_ROOT: root,
            VEXT_DEV_OWNER_REQUIRED: "1",
            VEXT_DEV_MODE: "1",
            NODE_ENV: "development",
          },
        }));
        worker.on("message", (message: { type: string }) => {
          messages.push(message.type);
          if (message.type === "owner-request")
            worker.send({ type: "owner-grant", grant: owner.createGrant() });
        });
        let sent = false;
        worker.stdout!.on("data", (chunk) => {
          output += chunk;
          if (
            !sent &&
            mode.includes("cancel") &&
            output.includes("waiting-import")
          ) {
            sent = true;
            worker.send({ type: "shutdown" });
          }
        });
        worker.stderr!.on("data", (chunk) => {
          output += chunk;
        });
        const [code, signal] = await once(worker, "close", {
          signal: AbortSignal.timeout(20000),
        }).catch((cause: unknown) => {
          throw new Error(JSON.stringify({ output, messages }), { cause });
        });
        console.log(
          "[worker import]",
          mode,
          worker.pid,
          messages,
          code,
          output,
        );
        expect(signal).toBeNull();
        expect(messages).toContain("watch-layout");
        expect(messages).not.toContain("ready");
        if (mode.includes("cancel"))
          expect(output).toMatch(
            /waiting-import.*\nshutdown-delivered.*\nrelease-import/u,
          );
        expect(code, output).toBe(mode.includes("reject") ? 1 : 0);
        expect(output).toContain(
          mode.includes("reject")
            ? "test compiler import rejected"
            : "worker startup canceled",
        );
        expect(existsSync(path.join(root, ".vext/client/manifest.json"))).toBe(
          false,
        );
        expect(
          existsSync(path.join(root, ".vext/freshness/v1/transaction.json")),
        ).toBe(false);
        await assertPortReleased(port);
      } finally {
        if (child) await stopWorker(child);
        await owner.release();
        const next = await acquireProjectOwner(root, "dev");
        await next.release();
        await rm(root, { recursive: true, force: true });
      }
    },
    30000,
  );

  it.each(process.platform === "win32" ? ["IPC"] : ["IPC", "SIGTERM"])(
    "closes an API-only worker once during onReady via %s",
    async (mode) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-ready-"));
      const port = await availablePort();
      let worker: ChildProcess | undefined;
      try {
        await mkdir(path.join(root, "src/config"), { recursive: true });
        await mkdir(path.join(root, "src/plugins"));
        await writeFile(path.join(root, "package.json"), '{"type":"module"}');
        await writeFile(
          path.join(root, "src/config/default.js"),
          `export default {host:"127.0.0.1",port:${port},adapter:"native",frontend:false}`,
        );
        await writeFile(
          path.join(root, "src/plugins/lifecycle.js"),
          `export default {name:"lifecycle",setup(app){
            app.onReady(async()=>{
              await new Promise(done=>{
                process.once("${mode === "IPC" ? "message" : "SIGTERM"}",()=>done());
                console.log("enter-ready");
              });
              console.log("leave-ready");
            });
            app.onClose(()=>{console.log("closed-once")});
          }};`,
        );
        const loader = `export function resolve(s,c,next) {
          if(s.endsWith("/client-build-compiler.js")) throw new Error("API loaded frontend compiler");
          return next(s,c);
        }`;
        const setup = `import {register} from "node:module";register("data:text/javascript,${encodeURIComponent(loader)}");`;
        const child = (worker = fork(
          path.resolve("dist/lib/dev/dev-entry.js"),
          [],
          {
            cwd: root,
            silent: true,
            execArgv: [
              "--import",
              "data:text/javascript," + encodeURIComponent(setup),
            ],
            env: {
              ...process.env,
              VEXT_ROOT: root,
              VEXT_DEV_MODE: "1",
              VEXT_DEV_OWNER_REQUIRED: "0",
              NODE_ENV: "development",
            },
          },
        ));
        const messages: string[] = [];
        child.on("message", (m: { type: string }) => messages.push(m.type));
        let output = "";
        let sent = false;
        child.stdout!.on("data", (chunk) => {
          output += chunk;
          if (!sent && output.includes("enter-ready")) {
            sent = true;
            if (mode === "IPC") child.send({ type: "shutdown" });
            else child.kill("SIGTERM");
          }
        });
        child.stderr!.on("data", (chunk) => {
          output += chunk;
        });
        const exit = await once(child, "close", {
          signal: AbortSignal.timeout(15000),
        });
        expect(exit, output).toEqual([0, null]);
        expect(output).toMatch(/enter-ready.*leave-ready.*closed-once/su);
        expect(output.match(/closed-once/gu)).toHaveLength(1);
        expect(messages).not.toContain("ready");
        expect(existsSync(path.join(root, ".vext/client/manifest.json"))).toBe(
          false,
        );
        await assertPortReleased(port);
        const next = await acquireProjectOwner(root, "dev");
        await next.release();
      } finally {
        if (worker) await stopWorker(worker);
        await rm(root, { recursive: true, force: true });
      }
    },
    25000,
  );

  it.each(["shutdown", "disconnect", "invalid grant", "missing grant"])(
    "handles %s during the owner handshake without starting work",
    async (action) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-grant-"));
      const child = fork(path.resolve("dist/lib/dev/dev-entry.js"), [], {
        cwd: root,
        execArgv: [],
        env: { ...process.env, VEXT_ROOT: root, VEXT_DEV_OWNER_REQUIRED: "1" },
        silent: true,
      });
      const messages: unknown[] = [];
      let output = "";
      child.stdout?.on("data", (data) => (output += data));
      child.stderr?.on("data", (data) => (output += data));
      child.on("message", (message) => {
        messages.push(message);
        if (messages.length !== 1) return;
        if (action === "disconnect") child.disconnect();
        else if (action === "shutdown") child.send({ type: "shutdown" });
        else if (action === "missing grant")
          child.send({ type: "owner-grant" });
        else child.send({ type: "owner-grant", grant: {} });
      });
      try {
        // Parent-initiated IPC disconnect and process exit are separate events.
        const timeout = { signal: AbortSignal.timeout(15_000) };
        const [[code, signal]] = await Promise.all([
          once(child, "exit", timeout),
          once(child.stdout!, "end", timeout),
          once(child.stderr!, "end", timeout),
        ]);
        expect(messages).toEqual([{ type: "owner-request" }]);
        expect(signal).toBeNull();
        expect(code, output).toBe(action === "shutdown" ? 0 : 1);
        expect(output).toContain(
          action === "shutdown"
            ? "startup canceled by shutdown"
            : action === "disconnect"
              ? "parent disconnected before owner grant"
              : "Invalid parent writer grant",
        );
        expect(existsSync(path.join(root, ".vext"))).toBe(false);
      } finally {
        await stopWorker(child);
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it("evaluates providers once, excludes browser sources and rebuilds configured static files over HTTP", async () => {
    const repository = process.cwd();
    const entry = path.join(repository, "dist/lib/dev/dev-entry.js");
    expect(
      existsSync(entry),
      "Run npm run build before runtime integration tests",
    ).toBe(true);
    const root = await mkdtemp(path.join(tmpdir(), "vext-dev-layout-"));
    const port = await availablePort();
    let child: ChildProcess | undefined;
    let output = "";
    try {
      const write = async (file: string, content: string) => {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), content);
      };
      await write(
        "package.json",
        JSON.stringify({ name: "dev-layout-fixture", type: "module" }),
      );
      await mkdir(path.join(root, "node_modules"));
      await symlink(
        repository,
        path.join(root, "node_modules/vextjs"),
        "junction",
      );
      for (const name of ["react", "react-dom"]) {
        await symlink(
          path.join(repository, "node_modules", name),
          path.join(root, "node_modules", name),
          "junction",
        );
      }
      await write(
        "src/config/default.ts",
        `export default { port: ${port}, host: "127.0.0.1", adapter: "native", locale: { default: "en-US", supported: ["en-US", "zh-CN"] }, logger: { level: "error" } };`,
      );
      await write(
        "src/config/bootstrap.ts",
        `
        import { appendFileSync } from "node:fs";
        import { join } from "node:path";
        export default { providers: [{ name: "layout", required: true, load(ctx) {
          appendFileSync(join(ctx.rootDir, "provider.jsonl"), JSON.stringify({ command: ctx.command, isBuilt: ctx.isBuilt, configDir: ctx.configDir }) + "\\n");
          return { frontend: { enabled: true, root: "src/web", publicDir: "static", entry: "src/web/main.ts", apiClient: false } };
        } }] };
      `,
      );
      await write(
        "src/routes/index.ts",
        `import { defineRoutes } from "vextjs";
        export default defineRoutes(app => { app.get("/health", {}, async (_req, res) => { res.json({ status: "ok" }); }); });`,
      );
      await write(
        "src/routes/localized.ts",
        `import { defineRoutes } from "vextjs"; export default defineRoutes(app => { app.get("/", { docs: { hidden: true } }, req => req.app.throw("order.payment.denied")); });`,
      );
      const localeFile = "src/locales/order/payment/en-US.json";
      const locale = (message: string) =>
        JSON.stringify({
          "order.payment.denied": { code: 40901, message, statusCode: 409 },
        });
      await write(localeFile, locale("initial message"));
      await write("src/web/main.ts", 'document.body.dataset.ready = "yes";');
      await write(
        "src/web/pages/_document.html",
        "<!doctype html><html><head></head><body>{vext.root}{vext.data}{vext.entry}</body></html>",
      );
      await write("static/robots.txt", "User-agent: *");

      child = fork(entry, [], {
        cwd: root,
        execArgv: [],
        env: {
          ...process.env,
          NODE_ENV: "development",
          VEXT_ROOT: root,
          VEXT_CONFIG: "development",
          VEXT_PORT: String(port),
          VEXT_HOST: "127.0.0.1",
          VEXT_DEV_MODE: "1",
        },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      console.log(
        `[dev layout probe] command=node ${entry} cwd=${root} pid=${child.pid} url=http://127.0.0.1:${port}`,
      );
      child.stdout?.on("data", (data) => {
        output = (output + String(data)).slice(-20_000);
      });
      child.stderr?.on("data", (data) => {
        output = (output + String(data)).slice(-20_000);
      });
      const messages: Record<string, unknown>[] = [];
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => done(new Error(`Worker readiness timeout: ${output}`)),
          20_000,
        );
        const onExit = (code: number | null) =>
          done(new Error(`Worker exited ${code}: ${output}`));
        const onMessage = (value: unknown) => {
          if (!value || typeof value !== "object") return;
          const message = value as Record<string, unknown>;
          messages.push(message);
          if (message.type === "ready") done();
        };
        const done = (error?: Error) => {
          clearTimeout(timer);
          child!.off("exit", onExit);
          child!.off("message", onMessage);
          error ? reject(error) : resolve();
        };
        child!.on("message", onMessage);
        child!.once("exit", onExit);
      });
      expect(
        messages.filter((message) => message.type === "watch-layout"),
      ).toHaveLength(1);
      expect(
        messages.find((message) => message.type === "watch-layout")?.layout,
      ).toMatchObject({
        frontendDirectories: expect.arrayContaining(["src/web", "static"]),
      });
      const providerCalls = (
        await readFile(path.join(root, "provider.jsonl"), "utf8")
      )
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(providerCalls).toEqual([
        {
          command: "dev",
          isBuilt: false,
          configDir: path.join(root, "src/config"),
        },
      ]);
      expect(existsSync(path.join(root, ".vext/dev/web/main.js"))).toBe(false);
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ data: { status: "ok" } });
      const localized = async (language = "en-US") => {
        const response = await fetch(`http://127.0.0.1:${port}/localized`, {
          headers: { "accept-language": language },
        });
        return { status: response.status, body: await response.json() };
      };
      expect(await localized()).toMatchObject({
        status: 409,
        body: { code: 40901, message: "initial message" },
      });
      await write(localeFile, locale("updated message"));
      expect(
        await operation(child, "reload", [
          { path: localeFile, type: "modify" },
        ]),
      ).toMatchObject({ success: true });
      expect(await localized()).toMatchObject({
        body: { message: "updated message" },
      });
      await write(localeFile, "{invalid json");
      expect(
        await operation(child, "reload", [
          { path: localeFile, type: "modify" },
        ]),
      ).toMatchObject({ success: false, requestedColdRestart: false });
      expect(await localized()).toMatchObject({
        body: { message: "updated message" },
      });
      await write(localeFile, locale("recovered message"));
      expect(
        await operation(child, "reload", [
          { path: localeFile, type: "modify" },
        ]),
      ).toMatchObject({ success: true });
      expect(await localized()).toMatchObject({
        body: { message: "recovered message" },
      });
      const chineseFile = "src/locales/order/payment/zh-CN.json";
      await write(chineseFile, locale("付款被拒绝"));
      expect(
        await operation(child, "reload", [{ path: chineseFile, type: "add" }]),
      ).toMatchObject({ success: true });
      expect(await localized("zh-CN")).toMatchObject({
        body: { message: "付款被拒绝" },
      });
      await rm(path.join(root, chineseFile));
      expect(
        await operation(child, "reload", [
          { path: chineseFile, type: "delete" },
        ]),
      ).toMatchObject({ success: true });
      expect(await localized("zh-CN")).toMatchObject({
        body: { message: "recovered message" },
      });
      expect(
        existsSync(
          path.join(root, ".vext/dev/locales/order/payment/zh-CN.json"),
        ),
      ).toBe(false);
      await waitForText(`http://127.0.0.1:${port}/robots.txt`, "User-agent: *");
      await write("static/robots.txt", "User-agent: *\nDisallow: /private");
      child.send({
        type: "frontend-rebuild",
        files: [{ path: "static/robots.txt", type: "modify" }],
      });
      await waitForText(
        `http://127.0.0.1:${port}/robots.txt`,
        "User-agent: *\nDisallow: /private",
      );
      await write("static/robots.txt", "User-agent: *\nAllow: /");
      const rebuilt = await operation(child, "frontend-rebuild", [
        { path: "static/robots.txt", type: "modify" },
      ]);
      expect(rebuilt.success).toBe(true);
      expect(
        await (await fetch(`http://127.0.0.1:${port}/robots.txt`)).text(),
      ).toBe("User-agent: *\nAllow: /");
      const frontendManifestPath = path.join(
        root,
        ".vext/client/manifest.json",
      );
      const lastFrontend = await readFile(frontendManifestPath, "utf8");
      await write("src/web/main.ts", "export const = invalid;");
      await write("static/robots.txt", "recovered frontend");
      const frontendFailed = await operation(child, "frontend-rebuild", [
        { path: "src/web/main.ts", type: "modify" },
        { path: "static/robots.txt", type: "modify" },
      ]);
      expect(frontendFailed.success).toBe(false);
      expect(await readFile(frontendManifestPath, "utf8")).toBe(lastFrontend);
      expect(
        await (await fetch(`http://127.0.0.1:${port}/robots.txt`)).text(),
      ).toBe("User-agent: *\nAllow: /");
      await write(
        "src/web/main.ts",
        'document.body.dataset.ready = "recovered";',
      );
      const frontendRecovered = await operation(child, "frontend-rebuild", [
        { path: "src/web/main.ts", type: "modify" },
      ]);
      expect(frontendRecovered.success).toBe(true);
      expect(await readFile(frontendManifestPath, "utf8")).not.toBe(
        lastFrontend,
      );
      expect(
        await (await fetch(`http://127.0.0.1:${port}/robots.txt`)).text(),
      ).toBe("recovered frontend");
      const route = (status: string) =>
        `import { defineRoutes } from 'vextjs'; export default defineRoutes(app => { app.get('/health', {}, async (_req, res) => { res.json({ status: '${status}' }); }); });`;
      await write("src/routes/index.ts", route("updated"));
      const reloaded = await operation(child, "reload", [
        { path: "src/routes/index.ts", type: "modify" },
      ]);
      expect(reloaded.success).toBe(true);
      expect(
        await (await fetch(`http://127.0.0.1:${port}/health`)).json(),
      ).toMatchObject({ data: { status: "updated" } });
      await write("src/routes/index.ts", "export default <invalid;");
      const failed = await operation(child, "reload", [
        { path: "src/routes/index.ts", type: "modify" },
      ]);
      expect(failed).toMatchObject({
        success: false,
        requestedColdRestart: false,
      });
      expect(
        await (await fetch(`http://127.0.0.1:${port}/health`)).json(),
      ).toMatchObject({ data: { status: "updated" } });
      await write("src/routes/index.ts", route("manual-full"));
      const full = await operation(child, "reload", [
        { path: "src/", type: "modify" },
      ]);
      expect(full.success).toBe(true);
      expect(
        await (await fetch(`http://127.0.0.1:${port}/health`)).json(),
      ).toMatchObject({ data: { status: "manual-full" } });
      expect(
        (await readFile(path.join(root, "provider.jsonl"), "utf8"))
          .trim()
          .split("\n"),
      ).toHaveLength(1);
    } catch (error) {
      throw new Error(
        `${error instanceof Error ? error.message : error}\n${output}`,
        { cause: error },
      );
    } finally {
      if (child) {
        await stopWorker(child);
        expect(child.exitCode, output).toBe(0);
      }
      await assertPortReleased(port);
      console.log(
        `[dev layout probe] closed pid=${child?.pid} released port=${port}`,
      );
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  }, 35_000);

  it("runs custom-directory jobs in dev and reloads their imported dependencies through a cold restart", async () => {
    const repository = process.cwd();
    const entry = path.join(repository, "dist/lib/dev/dev-entry.js");
    const root = await mkdtemp(path.join(tmpdir(), "vext-dev-jobs-"));
    const port = await availablePort();
    let child: ChildProcess | undefined;
    let output = "";
    const messages: Record<string, unknown>[] = [];
    const write = async (file: string, source: string) => {
      const target = path.join(root, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, source);
    };
    const start = async () => {
      child = fork(entry, [], {
        cwd: root,
        execArgv: [],
        env: {
          ...process.env,
          NODE_ENV: "development",
          VEXT_CONFIG: "development",
          VEXT_ROOT: root,
          VEXT_PORT: String(port),
          VEXT_HOST: "127.0.0.1",
          VEXT_DEV_MODE: "1",
        },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      child.stdout?.on("data", (data) => {
        output = (output + String(data)).slice(-20000);
      });
      child.stderr?.on("data", (data) => {
        output = (output + String(data)).slice(-20000);
      });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Jobs worker readiness timeout: ${output}`)),
          15000,
        );
        child!.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child!.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`Jobs worker exited ${code}: ${output}`));
        });
        child!.on("message", (value) => {
          if (!value || typeof value !== "object") return;
          const message = value as Record<string, unknown>;
          messages.push(message);
          if (message.type === "ready") {
            clearTimeout(timer);
            resolve();
          }
        });
      });
      return child!;
    };
    try {
      await mkdir(path.join(root, "node_modules"));
      await symlink(
        repository,
        path.join(root, "node_modules/vextjs"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await write(
        "package.json",
        JSON.stringify({
          name: `dev-jobs-${randomUUID()}`,
          type: "module",
          dependencies: { vextjs: "2.0.0" },
        }),
      );
      await write(
        "src/config/default.js",
        `export default { server: { host: "127.0.0.1", port: ${port} }, adapter: "native", frontend: false, openapi: { enabled: false }, logger: { level: "error" }, jobs: { dir: "tasks" } };`,
      );
      await write(
        "src/routes/index.js",
        `import { defineRoutes } from "vextjs"; export default defineRoutes(app => { app.get("/job-value", {}, (_req, res) => res.text(process.env.VEXT_SCHEDULED_PROBE || "waiting")); });`,
      );
      await write("src/utils/job-value.js", `export const value = "v1";`);
      await write(
        "src/tasks/heartbeat.js",
        `import { defineJob } from "vextjs"; import { value } from "../utils/job-value.js"; export default defineJob({ cron: "* * * * * *", handler() { process.env.VEXT_SCHEDULED_PROBE = value; } });`,
      );
      const first = await start();
      await waitForText(`http://127.0.0.1:${port}/job-value`, "v1");
      await write("src/utils/job-value.js", `export const value = "v2";`);
      expect(
        await operation(first, "reload", [
          { path: "src/utils/job-value.js", type: "modify" },
        ]),
      ).toMatchObject({ success: false, requestedColdRestart: true });
      expect(messages).toContainEqual(
        expect.objectContaining({
          type: "request-cold-restart",
          reason: "scheduled job dependency changed",
        }),
      );
      await stopWorker(first);
      const second = await start();
      expect(second.pid).not.toBe(first.pid);
      await waitForText(`http://127.0.0.1:${port}/job-value`, "v2");
    } catch (error) {
      throw new Error(`${String(error)}\n${output}`, { cause: error });
    } finally {
      if (child) await stopWorker(child);
      await assertPortReleased(port);
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  }, 35_000);
});

it("refreshes identity, routes, policies, cache and OpenAPI across dev swaps and configuration restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "vext-auth-reload-"));
  let worker: ChildProcess | undefined;
  const startWorker = async (rootDir: string) => {
    const child = fork(path.resolve("dist/lib/dev/dev-entry.js"), [], {
      cwd: rootDir,
      env: {
        ...process.env,
        NODE_ENV: "development",
        VEXT_ROOT: rootDir,
        VEXT_DEV_OWNER_REQUIRED: "0",
      },
      execArgv: [],
    });
    worker = child;
    await Promise.race([
      new Promise<void>((resolve) =>
        child.on("message", (event) => {
          if (
            event &&
            typeof event === "object" &&
            "type" in event &&
            event.type === "ready"
          )
            resolve();
        }),
      ),
      once(child, "exit").then(([code]) => {
        throw new Error(`Auth probe worker exited before readiness: ${code}`);
      }),
    ]);
  };
  const save = async (file: string, source: string) => {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, source);
    return target;
  };
  const config = (port: number, excluded = false) => `
    export default {
      adapter: "native", host: "127.0.0.1", port: ${port}, logger: { level: "silent" },
      middlewares: ["identity"], openapi: { enabled: true },
      auth: { middleware: "identity", ${excluded ? 'exclude: ["/item"]' : ""} }
    };
  `;
  const identity = (label: string, source = "bearer") => `
    import { auth, defineMiddleware } from "vextjs";
    export default defineMiddleware(auth({ source: ${JSON.stringify(source)}, verify() {
      return { subject: ${JSON.stringify(label)}, roles: ["member"] };
    } }));
  `;
  const routes = (options: string, label: string, added = false) => `
    import { defineRoutes } from "vextjs";
    export default defineRoutes((app) => {
      app.get("/item", ${options}, (req,res) => res.json({ who: req.auth.subject ?? null, label: ${JSON.stringify(label)} }));
      ${added ? 'app.get("/added", {}, (_req,res) => res.json({ added: true }));' : ""}
    });
  `;

  try {
    const port = await availablePort();
    await save(
      "package.json",
      '{"name":"route-auth-dev-probe","version":"0.0.0","type":"module"}',
    );
    await mkdir(join(root, "node_modules"));
    await symlink(path.resolve("."), join(root, "node_modules/vextjs"), "dir");
    const configFile = await save("src/config/default.mjs", config(port));
    const identityFile = await save(
      "src/middlewares/identity.mjs",
      identity("first"),
    );
    const routeFile = await save(
      "src/routes/index.mjs",
      routes("{ cache: 60000 }", "one"),
    );
    await startWorker(root);
    const request = (pathname: string, authorized = false) =>
      e2eRequest(
        `http://127.0.0.1:${port}${pathname}`,
        authorized ? { headers: { Authorization: "Bearer synthetic" } } : {},
      );
    const openapi = async () => (await request("/openapi.json")).body;
    const reload = (...files: string[]) =>
      operation(
        worker!,
        "reload",
        files.map((file) => ({
          path: relative(root, file),
          type: "modify" as const,
        })),
      );

    expect((await request("/item")).status).toBe(401);
    expect((await request("/item", true)).body).toMatchObject({
      data: { who: "first", label: "one" },
    });
    expect((await request("/item", true)).headers["x-cache"]).toBe("HIT");
    expect(await openapi()).toMatchObject({
      paths: { "/item": { get: { security: [{ bearerAuth: [] }] } } },
    });

    await save("src/middlewares/identity.mjs", identity("second"));
    await save(
      "src/routes/index.mjs",
      routes("{ auth: false, cache: 60000 }", "two", true),
    );
    const swapped = await reload(identityFile, routeFile);
    expect(swapped.success, swapped.error).toBe(true);
    expect((await request("/item", true)).body).toMatchObject({
      data: { who: null, label: "two" },
    });
    expect((await request("/added")).status).toBe(401);
    expect((await request("/added", true)).status).toBe(200);
    expect(await openapi()).toMatchObject({
      paths: { "/item": { get: { security: [] } } },
    });

    await save(
      "src/routes/index.mjs",
      routes('{ auth: { roles: ["admin"] }, cache: 60000 }', "three"),
    );
    expect(await reload(routeFile)).toMatchObject({ success: true });
    expect((await request("/item")).status).toBe(401);
    expect((await request("/item", true)).status).toBe(403);
    expect((await request("/added", true)).status).toBe(404);
    expect(await openapi()).not.toHaveProperty(["paths", "/added"]);

    await save("src/middlewares/identity.mjs", identity("rejected", "apiKey"));
    expect(await reload(identityFile)).toMatchObject({
      success: false,
      requestedColdRestart: true,
    });
    expect((await request("/item", true)).status).toBe(403);
    expect(await openapi()).toMatchObject({
      paths: { "/item": { get: { security: [{ bearerAuth: [] }] } } },
    });

    await save("src/middlewares/identity.mjs", identity("second"));
    await save("src/routes/index.mjs", routes("{ cache: 60000 }", "recovered"));
    if (worker) await stopWorker(worker);
    worker = undefined;
    await startWorker(root);
    expect((await request("/item", true)).body).toMatchObject({
      data: { who: "second", label: "recovered" },
    });

    await writeFile(configFile, config(port, true));
    expect(classifyChange(relative(root, configFile))).toMatchObject({
      action: "cold",
    });
    if (worker) await stopWorker(worker);
    worker = undefined;
    await startWorker(root);
    expect((await request("/item")).body).toMatchObject({
      data: { who: null, label: "recovered" },
    });
    expect(await openapi()).toMatchObject({
      paths: { "/item": { get: { security: [] } } },
    });
  } finally {
    if (worker) await stopWorker(worker);
    await rm(root, { recursive: true, force: true });
  }
});
