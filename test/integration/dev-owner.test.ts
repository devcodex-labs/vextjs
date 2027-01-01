import { spawn, spawnSync, type ChildProcess } from "node:child_process";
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

async function waitFor(
  assertion: () => Promise<void>,
  label: string,
  timeout = 15_000,
) {
  const deadline = Date.now() + timeout;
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

function run(
  cli: string,
  root: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
) {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: root,
    env,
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
  it("projects dev hints with the current worker configuration", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-dev-hints-"));
    const selected = await port();
    const cli = path.resolve("dist/cli/index.js");
    const write = async (name: string, value: string) => {
      const target = path.join(root, name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, value);
    };
    const config = (mode = "") =>
      `export default { host: "127.0.0.1", adapter: "native", ${mode} };`;
    const getter = 'Cannot infer the app getter type "snapshot".';
    const forward = "Cannot resolve the app.extend key.";
    const diagnostics = (output: string) =>
      output
        .split("\n")
        .filter((line) => line.includes(getter) || line.includes(forward));
    let server: ReturnType<typeof run> | undefined;
    try {
      await write(
        "package.json",
        '{"name":"dev-hints-fixture","type":"module"}',
      );
      await write(
        "node_modules/inner-provider/package.json",
        '{"name":"inner-provider","main":"index.cjs"}',
      );
      await write(
        "node_modules/inner-provider/index.cjs",
        `
        module.exports = function provider(options) { return { setup(app) {
          app.extend("snapshot", { count: options.routing.enabled ? 1 : 0 });
          app.extend("otherValue", 2);
        } }; }
      `,
      );
      await symlink(
        process.cwd(),
        path.join(root, "node_modules/vextjs"),
        "junction",
      );
      await write("src/config/default.js", config());
      await write(
        "src/plugins/wrapper.js",
        `
        import { definePlugin } from "vextjs";
        import provider from "inner-provider";
        export default definePlugin({ name: "wrapper", async setup(app, context) {
          const snapshots = new Map();
          const defaults = { endpoint: "loopback" };
          await Promise.all(["group"].map(async (group, index) => {
            const scoped = Object.create(app, { extend: { value(key, value) {
              if (key === "snapshot") snapshots.set(group, value);
              else app.extend(key, value);
            } } });
            const routing = { enabled: index === 0, group };
            await provider({ ...defaults, routing }).setup(scoped, context);
          }));
          if (!snapshots.size) return;
          app.extend("snapshot", undefined);
          Object.defineProperty(app, "snapshot", { get() { return snapshots.get("group"); } });
        }, onReady(app) {
          Object.defineProperty(app, "other", { get() { return 4; } });
        } });
      `,
      );
      const route = (revision: number) => `
        import { defineRoutes } from "vextjs";
        export default defineRoutes(app => {
          app.get("/probe", {}, async (_req, res) =>
            res.json({ revision: ${revision}, pid: process.pid, count: app.snapshot.count }));
        });
      `;
      await write("src/routes/index.js", route(1));
      const request = async () => {
        const response = await fetch(`http://127.0.0.1:${selected}/probe`);
        expect(response.status).toBe(200);
        const result = (await response.json()) as {
          data: { revision: number; pid: number; count: number };
        };
        return result.data;
      };
      server = run(cli, root, ["dev", "--port", String(selected)]);
      let initialPid: number;
      await waitFor(async () => {
        expect(server!.output(), server!.output()).toContain(
          "[vext dev] ready",
        );
        expect(server!.output()).toMatch(
          /typegen warning: [^\n]*Cannot verify the app getter registration "other"\./,
        );
        const response = await request();
        expect(response).toMatchObject({
          revision: 1,
          count: 1,
          pid: expect.any(Number),
        });
        initialPid = response.pid;
      }, "default config");
      expect(diagnostics(server.output())).toEqual([]);

      await write(
        "src/config/default.js",
        config("dev: { typegenHints: true }"),
      );
      let activePid: number;
      await waitFor(async () => {
        const output = server!.output();
        const lines = diagnostics(output);
        expect(lines).toHaveLength(2);
        expect(lines.every((line) => line.includes("typegen info:"))).toBe(
          true,
        );
        expect(output.match(/cold restart complete/g)).toHaveLength(1);
        const response = await request();
        expect(response).toMatchObject({
          revision: 1,
          count: 1,
          pid: expect.any(Number),
        });
        expect(response.pid).not.toBe(initialPid);
        activePid = response.pid;
      }, "hint config after cold restart");
      await write("src/routes/index.js", route(2));
      await waitFor(async () => {
        expect(await request()).toEqual({
          revision: 2,
          pid: activePid,
          count: 1,
        });
        expect(diagnostics(server!.output())).toHaveLength(4);
      }, "hint config during soft reload");

      await write(
        "src/config/local.js",
        "export default { dev: { typegenHints: false } };",
      );
      await waitFor(async () => {
        const output = server!.output();
        expect(output.match(/cold restart complete/g)).toHaveLength(2);
        expect((await request()).pid).not.toBe(activePid);
      }, "explicit false after cold restart");
      expect(diagnostics(server.output())).toHaveLength(4);

      server.child.kill("SIGINT");
      expect(await server.completed).toBe(0);
      await rm(path.join(root, "src/config/local.js"));
      await write(
        "src/config/default.js",
        'throw new Error("fixture config failure");',
      );
      server = run(cli, root, ["dev", "--port", String(selected)]);
      await waitFor(async () => {
        expect(server!.output()).toContain("fixture config failure");
        const lines = diagnostics(server!.output());
        expect(lines).toHaveLength(2);
        expect(lines.every((line) => line.includes("typegen warning:"))).toBe(
          true,
        );
      }, "replay when the worker has no configuration");
    } finally {
      if (server) await stop(server.child, server.completed);
      await rm(root, { recursive: true, force: true });
    }
  });

  it("withdraws only affected prerenders during rejected dev edits", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-static-pending-"));
    const selected = await port();
    const base = `http://127.0.0.1:${selected}`;
    const write = async (name: string, value: string) => {
      const file = path.join(root, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, value);
    };
    let server: ReturnType<typeof run> | undefined;
    try {
      await write("package.json", '{"name":"pending-static","type":"module"}');
      await mkdir(path.join(root, "node_modules"));
      for (const name of [
        "vextjs",
        "react",
        "react-dom",
        "react-refresh",
        "typescript",
      ]) {
        await symlink(
          name === "vextjs"
            ? process.cwd()
            : path.resolve("node_modules", name),
          path.join(root, "node_modules", name),
          "junction",
        );
      }
      await write(
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: { skipLibCheck: true, strict: true, types: [] },
          include: ["src/check.ts"],
        }),
      );
      const goodTypes = "export const value: number = 1;";
      await write("src/check.ts", goodTypes);
      await write(
        "src/config/default.js",
        `export default {
        adapter:"native",host:"127.0.0.1",port:${selected},middlewares:["identity"],
        session:{enabled:true},auth:{middleware:"identity",routes:["/alpha"]},
        frontend:{enabled:true,seo:{publicOrigin:"https://example.test",sitemap:{}}}
      };`,
      );
      await write(
        "src/middlewares/identity.js",
        'import {auth,defineMiddleware} from "vextjs"; export default defineMiddleware(auth({source:"session", verify(subject){return {subject}}}));',
      );
      await write(
        "src/frontend/pages/_document.html",
        "<!doctype html><html><head>{vext.styles}</head><body>{vext.root}{vext.data}{vext.entry}</body></html>",
      );
      const page = (name: string) =>
        `export default function Page(){return <p>${name}</p>}`;
      await write("src/frontend/pages/alpha.jsx", page("Alpha example"));
      await write("src/frontend/pages/normal.jsx", page("Normal example"));
      const routes = (name: string, locked = false) =>
        `import {defineRoutes} from "vextjs";
        export default defineRoutes(app=>{app.get("/",${
          locked
            ? `{auth:true,frontend:{page:"${name}"}}`
            : `{auth:false,frontend:{page:"${name}",mode:"static"}}`
        },
          (_req,res)=>res.render("${name}"));});`;
      await write("src/routes/alpha.js", routes("alpha"));
      await write("src/routes/normal.js", routes("normal"));
      server = run(path.resolve("dist/cli/index.js"), root, [
        "dev",
        "--port-conflict",
        "error",
        "--poll",
        "--poll-interval",
        "75",
        "--debounce",
        "150",
        "--strict-preflight",
      ]);
      await waitFor(
        async () => expect(server!.output()).toMatch(/\[vext dev\] ready/u),
        "ready",
        35_000,
      );
      const manifest = JSON.parse(
        await readFile(
          path.join(root, ".vext/client/static-manifest.json"),
          "utf8",
        ),
      );
      const artifact = (page: string) =>
        manifest.artifacts.find((item: { page: string }) => item.page === page);
      const alpha = artifact("alpha");
      const normal = artifact("normal");
      const request = async (name: string) => {
        const response = await fetch(base + "/" + name, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        return { status: response.status, text: await response.text() };
      };
      const status = async (names: string[]) =>
        Promise.all(names.map(async (name) => (await request(name)).status));
      const alphaPaths = ["alpha", alpha.html, alpha.data];
      const normalPaths = ["normal", normal.html, normal.data];
      expect(await status(alphaPaths)).toEqual([200, 200, 200]);
      expect(await status(normalPaths)).toEqual([200, 200, 200]);
      expect((await request("sitemap.xml")).text).toContain("/alpha</loc>");
      const checkWithdrawn = async (reason: string) => {
        expect.soft(await status(alphaPaths), reason).toEqual([404, 404, 404]);
        expect.soft(await status(normalPaths), reason).toEqual([200, 200, 200]);
        expect
          .soft((await request("sitemap.xml")).text, reason)
          .not.toContain("/alpha</loc>");
      };
      await Promise.all([
        write("src/check.ts", 'export const value: number = "bad";'),
        rm(path.join(root, "src/frontend/pages/alpha.jsx")),
      ]);
      await waitFor(
        async () => expect(server!.output()).toContain("TS2322"),
        "strict preflight denial",
      );
      await checkWithdrawn("source deleted during strict preflight denial");
      await Promise.all([
        write("src/check.ts", goodTypes),
        write("src/frontend/pages/alpha.jsx", page("Alpha restored")),
      ]);
      await waitFor(async () => {
        const response = await request(alpha.html);
        expect(response.status).toBe(200);
        expect(response.text).toContain("Alpha restored");
      }, "published repair");
      await Promise.all([
        write("src/routes/alpha.js", routes("alpha", true)),
        write("src/frontend/pages/normal.jsx", "export default <invalid;"),
      ]);
      await waitFor(
        async () =>
          expect(server!.output()).toMatch(
            /frontend rebuild failed|file change could not be applied/u,
          ),
        "frontend build denial",
      );
      await checkWithdrawn("route withdrawn during frontend build denial");
      await write("src/frontend/pages/normal.jsx", page("Normal restored"));
      await waitFor(
        async () => expect(await status(alphaPaths)).toEqual([401, 404, 404]),
        "protected route committed",
      );
      expect(await status(normalPaths)).toEqual([200, 200, 200]);
      expect((await request("sitemap.xml")).text).toContain("/normal</loc>");
      server.child.kill("SIGTERM");
      expect(await server.completed).toBe(0);
    } catch (error) {
      throw new Error(server?.output() || "Fixture setup failed.", {
        cause: error,
      });
    } finally {
      if (server) await stop(server.child, server.completed);
      await rm(root, { recursive: true, force: true });
    }
  }, 90_000);

  it.each(["native", "hono", "fastify", "koa", "express"])(
    "contains cold and warm render response failures with %s",
    async (adapter) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-render-"));
      const selected = await port();
      const base = `http://127.0.0.1:${selected}`;
      const write = async (name: string, value: string) => {
        const file = path.join(root, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, value);
      };
      let server: ReturnType<typeof run> | undefined;
      try {
        await write(
          "package.json",
          '{"name":"render-lifecycle","type":"module"}',
        );
        await mkdir(path.join(root, "node_modules"));
        for (const name of ["vextjs", "react", "react-dom", "react-refresh"]) {
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            path.join(root, "node_modules", name),
            "junction",
          );
        }
        await write(
          "src/config/default.js",
          `let writes = new Map();
          export default {
            adapter:${JSON.stringify(adapter)}, host:"127.0.0.1", port:${selected},
            dev:{errorOverlay:{enabled:false}}, frontend:{enabled:true,render:{streaming:"auto"}}, middlewares:["short","after-next","after-headers"],
            session:{enabled:true, store:{
              get(id){return writes.get(id)??null},
              set(id,value){if(value.probe==="reject") throw new Error("fixture commit failed"); writes.set(id,value)},
              delete(id){writes.delete(id)}
            }}
          };`,
        );
        await write(
          "src/frontend/pages/_document.html",
          "<!doctype html><html><head>{vext.styles}</head><body>{vext.root}{vext.data}{vext.entry}</body></html>",
        );
        const page = `export default function Page({value,fail,nested,error}){
          if(fail) throw new Error("fixture shell failed");
          return <main>{value}{nested && <span>{nested.label}</span>}{error && <span>{error.message}</span>}</main>;
        }`;
        for (const name of [
          "index",
          "slow",
          "short",
          "error/default",
          "buffered-html",
          "buffered-json",
          "error/probe-html",
          "error/probe-json",
        ])
          await write(
            `src/frontend/pages/${name}.jsx`,
            page.replace("{value}", `{value??"${name}"}`),
          );
        await write(
          "src/frontend/pages/late.jsx",
          `import { Suspense } from "react";
          export default function Page({disconnect}){
            let ready=false;
            const wait=new Promise(resolve=>setTimeout(()=>{ready=true;resolve()},disconnect?1500:250));
            function Later(){if(!ready)throw wait;throw new Error("fixture after shell")}
            return <main>visible-shell<Suspense fallback={<p>waiting</p>}><Later/></Suspense></main>;
          }`,
        );
        await write(
          "src/middlewares/short.js",
          'import {defineMiddleware} from "vextjs"; export default defineMiddleware((_req,res)=>res.render("short",{value:"short-circuit"}));',
        );
        await write(
          "src/middlewares/after-next.js",
          'import {defineMiddleware} from "vextjs"; export default defineMiddleware(async (_req,res,next)=>{await next(); res.setHeader("X-After-Next","set"); res.render("short",{value:"after-next"})});',
        );
        await write(
          "src/middlewares/after-headers.js",
          'import {defineMiddleware} from "vextjs"; export default defineMiddleware(async (_req,res,next)=>{await next(); res.setHeader("x-after","middleware")});',
        );
        await write(
          "src/routes/index.js",
          `import {defineRoutes} from "vextjs";
          let posts=0;
          export default defineRoutes(app=>{
            const hookCounts = new Map();
            app.hooks.on("response:before", ({ headers, requestId }) => {
              if (!Object.keys(headers).some(name => name.toLowerCase() === "x-header-order")) return;
              const count = (hookCounts.get(requestId) ?? 0) + 1;
              hookCounts.set(requestId, count);
              const order = Object.entries(headers).find(([name])=>name.toLowerCase()==="x-header-order")?.[1];
              return { headers: {"X-Header-Order": "hook", "X-After": "hook", "X-Hook-Input": order, "X-Invalid-Probe": "hook-good", "X-Hook-Count": String(count)} };
            });
            app.get("/saved", async(req,res)=>{
              req.session.probe="saved-session";
              await req.session.save();
              const props={value:"saved-first"};
              res.render("index",props);
              props.value="changed-after-render";
              res.text("duplicate");
            });
            app.get("/dirty", (req,res)=>{
              req.session.probe="dirty-session";
              res.render("index",{value:"dirty-must-not-stream"});
            });
            app.get("/cookie", (req,res)=>res.rawJson({value:req.session.probe}));
            app.get("/commit-error", (req,res)=>{
              req.session.probe="reject";
              res.render("index",{value:"must-not-commit"}, {ssr:false});
            });
            app.get("/shell-error",{session:false}, (_req,res)=>res.render("index",{fail:true}));
            app.get("/late",{session:false}, (_req,res)=>res.render("late"));
            app.get("/disconnect",{session:false}, (_req,res)=>res.render("late",{disconnect:true}));
            app.get("/timeout",{timeout:1,session:false}, (_req,res)=>res.render("slow",{value:"late-shell"}));
            app.get("/caught",{session:false}, (_req,res)=>{
              try {res.render("does-not-exist")} catch(error) {res.text("caught missing page",418)}
            });
            app.post("/once",{session:false},(_req,res)=>{posts++;res.render("index",{value:"post-once"});throw new Error("discard intent")});
            app.get("/health",{session:false},(_req,res)=>res.rawJson({posts,pid:process.pid}));
            ${["html", "json"]
              .map(
                (mode) => `
              app.get("/headers-${mode}",{session:false,middlewares:["after-headers"]},(_req,res)=>{
                res.setHeader("X-Before","before");
                res.setHeader("X-Invalid-Probe","before-invalid");
                const args={headers:{"X-Header-Order":"render","X-Before":"render","X-After":"render"},ssr:false};
                res.render("buffered-${mode}",{value:"header-probe"},args);
                res.setHeader("x-header-order","handler");
                try { res.setHeader("X-Invalid-Probe","invalid\\nheader"); } catch {}
                res.text("duplicate");
              });
              app.get("/error-${mode}",{session:false,middlewares:["after-headers"]},(req,res)=>{
                const args={page:"error/probe-${mode}",props:{value:"error-before",nested:{label:"nested-before"}},headers:{"X-Header-Order":"error","X-After":"render"}};
                const error = Object.assign(new Error("mutable-message-before"), {status:409});
                if (req.query.numeric === "1") res.renderError(409,{...args,message:"numeric-before"});
                else res.renderError(error,args);
                error.message="mutable-message-after";
                error.status=418;
                args.page="error/default";
                args.message="error-after";
                args.props.value="error-after";
                args.props.nested.label="nested-after";
                args.headers["X-Header-Order"]="mutated";
                res.setHeader("x-header-order","handler");
              });
            `,
              )
              .join("\n")}
            app.get("/short",{session:false,middlewares:["short"]}, (_req,res)=>res.text("should-not-run"));
            app.get("/after",{session:false,middlewares:["after-next"]}, ()=>{});
          });`,
        );
        server = run(path.resolve("dist/cli/index.js"), root, [
          "dev",
          "--port-conflict",
          "error",
        ]);
        await waitFor(
          async () =>
            expect(server!.output()).toMatch(/\[vext dev\] ready(?: on | \()/u),
          "ready",
          35_000,
        );
        const request = (route: string, init?: RequestInit) =>
          fetch(base + route, { signal: AbortSignal.timeout(16_000), ...init });
        const check = async (
          route: string,
          status: number,
          body: string,
          init?: RequestInit,
        ) => {
          const response = await request(route, init);
          const text = await response.text();
          expect(
            response.status,
            `${adapter} ${route} ${text.slice(0, 250)}\n${server!.output()}`,
          ).toBe(status);
          expect(text).toContain(body);
          return { response, text };
        };
        const initial = await (await request("/health")).json();
        for (const mode of ["html", "json"]) {
          const headers: Record<string, string> =
            mode === "html"
              ? { accept: "text/html" }
              : {
                  accept: "application/vnd.vext.page+json;v=1",
                  "vext-navigation": "1",
                };
          for (const temperature of ["cold", "warm"]) {
            for (const [route, status, body] of [
              ["/headers-" + mode, 200, "header-probe"],
              ["/error-" + mode, 409, "error-before"],
            ] as const) {
              const observed = await request(route, { headers });
              const text = await observed.text();
              const context = [adapter, mode, temperature, route].join(" ");
              expect.soft(observed.status, context).toBe(status);
              expect
                .soft(text, context)
                .toContain(
                  status === 409 && mode === "json"
                    ? "mutable-message-before"
                    : body,
                );
              expect.soft(text, context).not.toContain("error-after");
              expect.soft(text, context).not.toContain("duplicate");
              expect
                .soft(observed.headers.get("x-header-order"), context)
                .toBe("handler");
              expect
                .soft(observed.headers.get("x-after"), context)
                .toBe("middleware");
              expect
                .soft(observed.headers.get("x-hook-count"), context)
                .toBe("1");
              expect
                .soft(observed.headers.get("x-hook-input"), context)
                .toBe(status === 200 ? "render" : "error");
              if (status === 409) {
                expect.soft(text, context).toContain("mutable-message-before");
                expect
                  .soft(text, context)
                  .not.toContain("mutable-message-after");
                expect
                  .soft(text, context)
                  .not.toContain("Error: mutable-message-before");
              }
              if (status === 200) {
                expect
                  .soft(observed.headers.get("x-invalid-probe"), context)
                  .toBe("hook-good");
                expect
                  .soft(observed.headers.get("x-before"), context)
                  .toBe("render");
              }
              if (status === 409 && mode === "html") {
                expect
                  .soft(text, context)
                  .toContain('data-vext-page="error/probe-html"');
                expect.soft(text, context).toContain("nested-before");
                expect.soft(text, context).not.toContain("nested-after");
              }
            }
          }
          const numeric = await check(
            "/error-" + mode + "?numeric=1",
            409,
            "numeric-before",
            { headers },
          );
          expect(numeric.response.headers.get("x-header-order")).toBe(
            "handler",
          );
        }
        await check("/timeout", 504, "Request Timeout");
        const saved = await check("/saved", 200, "saved-first");
        expect(saved.text).not.toContain("changed-after-render");
        expect(saved.text).not.toContain("duplicate");
        expect(saved.response.headers.get("cache-control")).toContain(
          "no-store",
        );
        const cookie = saved.response.headers.get("set-cookie")?.split(";")[0];
        expect(cookie).toBeTruthy();
        await check("/cookie", 200, "saved-session", {
          headers: { cookie: cookie! },
        });
        await check("/dirty", 500, "Internal Server Error");
        await check("/commit-error", 500, "Internal Server Error");
        await check("/shell-error", 500, "error/default", {
          headers: { accept: "text/html" },
        });
        const late = await request("/late");
        expect(late.status).toBe(200);
        const body = late.body!.getReader();
        let shell = "";
        try {
          while (!shell.includes("visible-shell")) {
            const part = await body.read();
            if (part.done) break;
            shell += Buffer.from(part.value).toString();
          }
          expect(shell).toContain("visible-shell");
          await expect(
            (async () => {
              while (!(await body.read()).done) {
                /* observe the broken stream */
              }
            })(),
          ).rejects.toThrow();
        } finally {
          body.releaseLock();
        }
        await check("/caught", 418, "caught missing page");
        await check("/short", 200, "short-circuit");
        expect(
          (await check("/after", 200, "after-next")).response.headers.get(
            "x-after-next",
          ),
        ).toBe("set");
        const disconnect = new AbortController();
        const abandoned = await request("/disconnect", {
          signal: disconnect.signal,
        });
        expect(abandoned.status).toBe(200);
        disconnect.abort();
        await check("/once", 500, "Internal Server Error", { method: "POST" });
        expect(await (await request("/health")).json()).toEqual({
          ...initial,
          posts: 1,
        });
        server.child.kill("SIGTERM");
        expect(await server.completed, server.output()).toBe(0);
      } catch (error) {
        throw new Error(server?.output() || "Application setup failed.", {
          cause: error,
        });
      } finally {
        if (server) await stop(server.child, server.completed);
        await rm(root, { recursive: true, force: true });
      }
    },
    75_000,
  );

  it.each(["native", "polling"])(
    "observes exact lazy dependencies with %s watching",
    async (mode) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-dev-inputs-"));
      const selected = await port();
      const base = `http://127.0.0.1:${selected}`;
      const write = async (name: string, value: string) => {
        const file = path.join(root, name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, value);
      };
      let server: ReturnType<typeof run> | undefined;
      try {
        await write(
          "package.json",
          '{"name":"observed-inputs","type":"module"}',
        );
        await mkdir(path.join(root, "node_modules"));
        for (const name of ["vextjs", "react", "react-dom", "react-refresh"]) {
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            path.join(root, "node_modules", name),
            "junction",
          );
        }
        await write(
          "src/config/default.js",
          `export default {
          adapter:"native", host:"127.0.0.1", port:${selected},
          frontend:{ enabled:true, alias:{"@outside":"../../cells"} }
        };`,
        );
        await write(
          "src/routes/index.js",
          `import {defineRoutes} from "vextjs";
          import {common} from "../shared.js";
          export default defineRoutes(app=>{
            app.get("/", (_req,res)=>res.render("index"));
            app.get("/b", (_req,res)=>res.render("b"));
            app.get("/api", (_req,res)=>res.rawJson({common,pid:process.pid}));
          });`,
        );
        await write("src/shared.js", 'export const common="initial-common";');
        await write("cells/live.js", 'export const label="initial-cell";');
        await write(
          "src/frontend/pages/_document.html",
          "<!doctype html><html><head>{vext.styles}</head><body>{vext.root}{vext.data}{vext.entry}</body></html>",
        );
        await write(
          "src/frontend/pages/index.jsx",
          `import { label } from "@outside/live";
          import { common } from "../../shared.js";
          export default function Page(){return <main>{label+" "+common}</main>}`,
        );
        await write(
          "src/frontend/pages/b.jsx",
          `import { label } from "@outside/fix/entry";
          export default function Page(){return <main>{label}</main>}`,
        );
        server = run(
          path.resolve("dist/cli/index.js"),
          root,
          [
            "dev",
            "--port-conflict",
            "error",
            ...(mode === "polling" ? ["--poll", "--poll-interval", "75"] : []),
            "--debounce",
            "120",
          ],
          { ...process.env, VEXT_DEV_POLL: mode === "native" ? "0" : "1" },
        );
        await waitFor(
          async () =>
            expect(server!.output()).toMatch(/\[vext dev\] ready(?: on | \()/u),
          "ready",
          35_000,
        );
        const request = (route: string) =>
          fetch(base + route, { signal: AbortSignal.timeout(20_000) });
        const html = async () => {
          const response = await request("/");
          expect(response.status).toBe(200);
          return response.text();
        };
        const api = async () => (await request("/api")).json();
        const pid = (await api()).pid;
        expect(await html()).toContain("initial-cell initial-common");
        await write("cells/swap.tmp", 'export const label="atomic-cell";');
        await rename(
          path.join(root, "cells/swap.tmp"),
          path.join(root, "cells/live.js"),
        );
        await waitFor(
          async () => expect(await html()).toContain("atomic-cell"),
          "external atomic save",
        );
        await write("cells/live.ts", 'export const label="alias-preferred";');
        await waitFor(
          async () => expect(await html()).toContain("alias-preferred"),
          "higher-priority alias",
        );
        await rm(path.join(root, "cells/live.ts"));
        await waitFor(
          async () => expect(await html()).toContain("atomic-cell"),
          "alias fallback",
        );
        await write("src/shared.js", 'export const common="next-common";');
        await waitFor(async () => {
          expect(await html()).toContain("atomic-cell next-common");
          expect(await api()).toEqual({ common: "next-common", pid });
        }, "shared backend and frontend change");
        const before = server.output().length;
        await write(
          "src/frontend/pages/unvisited.jsx",
          "export default <invalid;",
        );
        await waitFor(
          async () =>
            expect(server!.output().slice(before)).toContain(
              "frontend rebuilt",
            ),
          "unvisited page registration",
        );
        expect(await html()).toContain("atomic-cell next-common");
        const failed = await request("/b");
        expect(failed.status).toBe(500);
        await failed.text();
        await write(
          "cells/fix/entry.js",
          'export const label="repaired-missing-import";',
        );
        await waitFor(
          async () => expect(server!.output()).toContain("cells/fix/entry.js"),
          "missing dependency observed",
        );
        await waitFor(async () => {
          const repaired = await request("/b");
          expect(repaired.status).toBe(200);
          expect(await repaired.text()).toContain("repaired-missing-import");
        }, "approval and first successful render after a missing input");
        await mkdir(path.join(root, "cells/moved"));
        await rename(
          path.join(root, "cells/fix/entry.js"),
          path.join(root, "cells/moved/entry.js"),
        );
        await write(
          "src/frontend/pages/b.jsx",
          `import { label } from "@outside/moved/entry";
          export default function Page(){return <main>{label}</main>}`,
        );
        await waitFor(async () => {
          const moved = await request("/b");
          expect(moved.status).toBe(200);
          expect(await moved.text()).toContain("repaired-missing-import");
        }, "cross-directory move");
        await write(
          "cells/moved/entry.js",
          'export const label="changed-after-move";',
        );
        await waitFor(async () => {
          const moved = await request("/b");
          expect(moved.status).toBe(200);
          expect(await moved.text()).toContain("changed-after-move");
        }, "watching new dependency location");
        expect(await api()).toEqual({ common: "next-common", pid });
        server.child.kill("SIGTERM");
        expect(await server.completed, server.output()).toBe(0);
      } catch (error) {
        throw new Error(server?.output() || "Application setup failed.", {
          cause: error,
        });
      } finally {
        if (server) await stop(server.child, server.completed);
        await rm(root, { recursive: true, force: true });
      }
    },
    85_000,
  );

  it.each(["ts", "js"])(
    "prepares only requested pages in the default %s scaffold",
    async (language) => {
      const directory = await mkdtemp(path.join(tmpdir(), "vext-dev-pages-"));
      const root = path.join(directory, "app");
      const cli = path.resolve("dist/cli/index.js");
      const selected = await port();
      const base = `http://127.0.0.1:${selected}`;
      const extension = language === "ts" ? "ts" : "js";
      let server: ReturnType<typeof run> | undefined;
      try {
        const created = spawnSync(
          process.execPath,
          [
            cli,
            "create",
            "app",
            "--skip-install",
            ...(language === "js" ? ["--js"] : []),
          ],
          { cwd: directory, encoding: "utf8", timeout: 15_000 },
        );
        expect(created.status, created.stdout + created.stderr).toBe(0);
        await mkdir(path.join(root, "node_modules"));
        for (const name of [
          "vextjs",
          "typescript",
          "react",
          "react-dom",
          "react-refresh",
          "@types",
        ]) {
          await symlink(
            name === "vextjs"
              ? process.cwd()
              : path.resolve("node_modules", name),
            path.join(root, "node_modules", name),
            "junction",
          );
        }
        const write = (file: string, text: string) =>
          writeFile(path.join(root, file), text);
        await write(
          `src/routes/cells.${extension}`,
          `
          import { defineRoutes } from "vextjs";
          export default defineRoutes(app => {
            app.get("/b", (req, res) => res.render("visited", { marker: req.headers["x-probe"] }));
          });
        `,
        );
        const pageExt = language === "ts" ? "tsx" : "jsx";
        await write(
          `src/frontend/pages/visited.${pageExt}`,
          `export default function B({ marker }${language === "ts" ? ": { marker?: string }" : ""}){return <p>visited-probe-b {marker}</p>}`,
        );
        await write(
          `src/frontend/pages/unvisited.${pageExt}`,
          "export default function C(){return <p>unvisited-probe-c</p>}",
        );
        server = run(cli, root, [
          "dev",
          "--host",
          "127.0.0.1",
          "--port",
          String(selected),
          "--port-conflict",
          "error",
        ]);
        await waitFor(
          async () => {
            expect(server!.output()).toMatch(/\[vext dev\] ready(?: on | \()/);
          },
          "initial Ready",
          30_000,
        );
        const request = async (
          pathname: string,
          marker?: string,
          cancellation?: AbortSignal,
        ) => {
          const timeout = AbortSignal.timeout(20_000);
          const result = await fetch(base + pathname, {
            signal: cancellation
              ? AbortSignal.any([timeout, cancellation])
              : timeout,
            ...(marker ? { headers: { "x-probe": marker } } : {}),
          });
          const body = await result.text();
          expect(result.status, body.slice(0, 1200)).toBe(200);
          return body;
        };
        const manifest = async () =>
          JSON.parse(
            await readFile(
              path.join(root, ".vext/client/render-manifest.json"),
              "utf8",
            ),
          ) as { routeAssets?: { routes: { page: string }[] } };
        const targets = async () =>
          (await manifest()).routeAssets?.routes
            .map((route) => route.page)
            .sort();
        await request("/api/health");
        expect(await targets()).toEqual([]);

        expect(await request("/")).toContain("Vext");
        expect(await targets()).toEqual(["index"]);
        const cancellations = Array.from(
          { length: language === "js" ? 20 : 1 },
          () => new AbortController(),
        );
        const visitors = Promise.allSettled(
          cancellations.map((controller, index) =>
            request("/cells/b", `visitor-${index}-marker`, controller.signal),
          ),
        );
        const cancel =
          language === "js"
            ? setTimeout(() => {
                for (const controller of cancellations.slice(0, 3))
                  controller.abort();
              }, 100)
            : undefined;
        const responses = await Promise.all([visitors, request("/api/health")])
          .then(([results]) => results)
          .finally(() => clearTimeout(cancel));
        for (const [index, response] of responses.entries()) {
          if (language === "js" && index < 3) {
            expect(response.status).toBe("rejected");
            if (response.status === "rejected")
              expect(response.reason.name).toBe("AbortError");
          } else {
            expect(response.status).toBe("fulfilled");
            if (response.status === "fulfilled") {
              expect(response.value).toContain("visited-probe-b");
              expect(response.value).toContain(`visitor-${index}-marker`);
            }
          }
        }
        expect(
          server.output().match(/prepared frontend target visited /gu),
        ).toHaveLength(1);
        expect(await targets()).toEqual(["index", "visited"]);
        const published = await readFile(
          path.join(root, ".vext/client/render-manifest.json"),
          "utf8",
        );
        expect(await request("/?again=1")).toContain("Vext");
        expect(
          await readFile(
            path.join(root, ".vext/client/render-manifest.json"),
            "utf8",
          ),
        ).toBe(published);
        server.child.kill("SIGTERM");
        expect(await server.completed).toBe(0);
      } finally {
        if (server) await stop(server.child, server.completed);
        await rm(directory, { recursive: true, force: true });
      }
    },
    45_000,
  );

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
          "src/plugins",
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
          file("src/plugins/close-proof.js"),
          `import {definePlugin} from "vextjs";
          import {appendFile} from "node:fs/promises";
          export default definePlugin({name:"close-proof", setup(app){
            app.hooks.on("app:close", async ({phase}) => {
              if (phase === "after") await appendFile(${JSON.stringify(file("closed-workers.txt"))}, process.pid + "\\n");
            });
          }});`,
        );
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
        const slow = await new Promise<import("node:http").IncomingMessage>(
          (resolve, reject) => {
            get(base + "/__vext/dev/events", { agent: false }, (response) => {
              response.pause();
              resolve(response);
            }).once("error", reject);
          },
        );
        expect(slow.statusCode).toBe(200);
        server.child.kill("SIGTERM");
        try {
          expect(await server.completed, server.output()).toBe(0);
        } finally {
          slow.destroy();
        }
        expect(
          [...(await restartResult), ...(await shutdownResult)],
          server.output(),
        ).toEqual([
          { status: "fulfilled", value: "retry: 500\n\n" },
          { status: "fulfilled", value: "retry: 500\n\n" },
        ]);
        expect(
          (await readFile(file("closed-workers.txt"), "utf8"))
            .trim()
            .split("\n")
            .map(Number),
        ).toEqual([first.pid, (after as { pid: number }).pid]);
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
        if (!ts) {
          // The timed edit assertions below exercise a previously visited page.
          const firstPage = await fetch(base + "/app/", {
            signal: AbortSignal.timeout(20_000),
          });
          expect(firstPage.status).toBe(200);
          expect(await firstPage.text()).toContain("first-view");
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
