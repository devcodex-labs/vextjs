import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { brotliCompressSync, gzipSync } from "node:zlib";

export async function probeDevFrontendTargets(
  browser,
  repository,
  adapter = "native",
  scenario = "workflow",
) {
  const directory = await mkdtemp(path.join(tmpdir(), "vext-dev-browser-"));
  const write = async (name, text) => {
    const file = path.join(directory, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  const probe = net.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const base = `http://127.0.0.1:${probe.address().port}`;
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  let worker;
  let exited;
  let page;
  let otherPage;
  let quietPage;
  let output = "";
  const documents = [];
  const errors = [];
  const scripts = [];
  try {
    await write("package.json", '{"name":"vext-dev-browser","type":"module"}');
    await mkdir(path.join(directory, "node_modules"));
    for (const name of ["vextjs", "react", "react-dom", "react-refresh"]) {
      await symlink(
        name === "vextjs"
          ? repository
          : path.join(repository, "node_modules", name),
        path.join(directory, "node_modules", name),
        "junction",
      );
    }
    await write(
      "src/config/default.js",
      `export default {
      adapter:${JSON.stringify(adapter)}, host:"127.0.0.1", port:${port},
      openapi:{enabled:true}, frontend:{enabled:true,apiClient:true,i18n:{enabled:true,defaultLocale:"en-US"}${scenario === "budget" ? ",build:{budgets:{maxRouteInitialJsBrotliBytes:230000}}" : ""}}
    };`,
    );
    await write(
      "src/routes/index.js",
      `import { defineRoutes } from "vextjs";
      export default defineRoutes(app => {
        app.get("/", (_req,res) => res.render("index"));
        app.get("/b", (_req,res) => res.render("detail"));
        app.get("/quiet", {frontend:{hydration:"none"}}, (_req,res) => res.render("quiet"));
        app.get("/favicon.ico", (_req,res) => res.status(204).text(""));
        app.get("/api/health", {auth:false,docs:{operationId:"oldProbe"}},
          (_req,res) => res.json({pid:process.pid,value:1}));
      });
    `,
    );
    await write(
      "src/frontend/pages/_document.html",
      "<!doctype html><html><head>{vext.styles}</head><body>{vext.root}{vext.data}{vext.entry}</body></html>",
    );
    await write(
      "src/frontend/pages/shared.js",
      'import {createContext} from "react"; export const Shared = createContext("missing"); export const loadLater = () => import("../pieces/later.js");',
    );
    await write(
      "src/frontend/pages/layout.jsx",
      `import {useState} from "react";
      import {Shared} from "./shared.js";
      export default function Layout({children}) {
        const [state,setState] = useState(0);
        return <Shared.Provider value="provided"><section><button id="layout-counter" onClick={()=>setState(state+1)}>{state}</button>{children}</section></Shared.Provider>;
      }`,
    );
    await write(
      "src/frontend/pieces/later.js",
      'export const message = "shared delayed response";',
    );
    await write(
      "src/frontend/pieces/state.mjs",
      "let value = 0; export const bump = () => ++value; export const peek = () => value;",
    );
    await write(
      "src/frontend/locales/en-US.js",
      'export default { hello: "hello" };',
    );
    const source = (
      label,
      href,
      sdk = false,
    ) => `import {Link} from "vextjs/frontend";
      import {useContext, useState} from "react";
      import {Shared, loadLater} from "./shared.js";
      import {bump, peek} from "../pieces/state.mjs";
      ${sdk ? 'import {contract} from "../../../.vext/client/api.generated.ts";' : ""}
      export default function Page(){const [state,setState]=useState(""); return <main><h1>${label}</h1><span id="shared-state">{useContext(Shared)}</span>${sdk ? '<span id="sdk-operation">{contract.routes.find((route) => route.path === "/api/health").operationId}</span>' : ""}<button id="bump-module" onClick={() => setState(String(bump()))}>bump</button><button id="read-module" onClick={() => setState(String(peek()))}>read</button><button id="load-later" onClick={async () => { try { setState((await loadLater()).message); } catch { setState("delayed import failed"); } }}>load later</button><output id="module-value">{state}</output><Link id="switch-page" href="${href}" prefetch="none">switch</Link><Link id="abandoned-page" href="/b?race=abandoned" prefetch="none">abandoned</Link><Link id="latest-page" href="/?race=latest" prefetch="none">latest</Link></main>}
    `;
    await write("src/frontend/pages/index.jsx", source("page A", "/b"));
    const detail = source("page B", "/");
    if (scenario === "budget") {
      const contents = Array.from({ length: 3400 }, (_, index) =>
        createHash("sha256").update(String(index)).digest("hex"),
      ).join("");
      await write(
        "src/frontend/pieces/large.js",
        "export const sample = " + JSON.stringify(contents),
      );
      await write(
        "src/frontend/pages/detail.jsx",
        'import {sample} from "../pieces/large.js";\n' +
          detail.replace(
            "</main>",
            "<data value={sample}>budget fixture</data></main>",
          ),
      );
    } else {
      await write("src/frontend/pages/detail.jsx", detail);
    }
    await write(
      "src/frontend/pages/quiet.jsx",
      "export default function Quiet(){return <main>quiet SSR</main>}",
    );
    await write(
      "src/frontend/pages/unvisited.jsx",
      "export default function C(){return <p>unvisited</p>}",
    );
    worker = spawn(
      process.execPath,
      [
        path.join(repository, "dist/cli/index.js"),
        "dev",
        "--port-conflict",
        "error",
        "--poll",
        "--poll-interval",
        "75",
        "--debounce",
        "120",
      ],
      { cwd: directory, stdio: ["ignore", "pipe", "pipe"] },
    );
    exited = once(worker, "close");
    for (const stream of [worker.stdout, worker.stderr])
      stream.on("data", (chunk) => {
        output = (output + chunk).slice(-32_000);
      });
    const deadline = performance.now() + 35_000;
    while (
      !/\[vext dev\] ready(?: on | \()/u.test(output) &&
      worker.exitCode === null &&
      performance.now() < deadline
    )
      await delay(75);
    assert.match(output, /\[vext dev\] ready(?: on | \()/u);
    const read = async (file) =>
      JSON.parse(await readFile(path.join(directory, ".vext", file), "utf8"));
    const renderManifest = () => read("client/render-manifest.json");
    const targets = async () =>
      (await renderManifest()).routeAssets.routes
        .map((item) => item.page)
        .sort();
    const health = async () => {
      const response = await fetch(base + "/api/health");
      assert.equal(response.status, 200);
      const body = await response.json();
      return body.data ?? body;
    };
    const original = await health();
    assert.equal(original.value, 1);
    const operation = async (file) =>
      (await read(file)).routes.find((route) => route.path === "/api/health")
        .operationId;
    assert.equal(await operation("client/client-contract.json"), "oldProbe");
    assert.deepEqual(await targets(), []);
    const checkInitialAssets = async (route, pageName) => {
      const coldDocument = await browser.newPage();
      const loaded = new Set();
      try {
        coldDocument.on("request", (request) => {
          if (
            request.resourceType() === "script" &&
            request.url().startsWith(base)
          )
            loaded.add(new URL(request.url()).pathname);
        });
        await coldDocument.goto(base + route);
        await coldDocument.locator('[data-vext-hydration="done"]').waitFor();
        const sizes = { raw: 0, gzip: 0, brotli: 0 };
        for (const pathname of loaded) {
          const bytes = await readFile(
            path.join(directory, ".vext/client", pathname),
          );
          sizes.raw += bytes.length;
          sizes.gzip += gzipSync(bytes).length;
          sizes.brotli += brotliCompressSync(bytes).length;
        }
        const target = (await renderManifest()).routeAssets.routes.find(
          (item) => item.page === pageName,
        );
        assert.deepEqual(
          {
            raw: target.initialJsBytes,
            gzip: target.initialJsGzipBytes,
            brotli: target.initialJsBrotliBytes,
          },
          sizes,
          JSON.stringify({
            route,
            loaded: [...loaded],
            reported: target,
            observed: sizes,
          }),
        );
        return sizes;
      } finally {
        await coldDocument.close();
      }
    };
    if (scenario === "reverse") {
      const b = await checkInitialAssets("/b", "detail");
      const a = await checkInitialAssets("/", "index");
      return {
        case: "B then A budget matches cold browser loads",
        status: "PASS",
        a,
        b,
      };
    }
    if (scenario === "budget") {
      const initial = await fetch(base);
      assert.equal(initial.status, 200);
      await initial.text();
      const response = await fetch(base + "/b", {
        headers: { accept: "application/json" },
      });
      const body = await response.text();
      assert.equal(response.status, 500, body.slice(0, 500));
      assert.match(
        output,
        /budget exceeded[\s\S]*detail.*maxRouteInitialJsBrotliBytes/u,
      );
      assert.deepEqual(await targets(), ["index"]);
      const a = await checkInitialAssets("/", "index");
      return {
        case: "B budget blocks its publication while A stays available",
        status: "PASS",
        a,
        ceiling: 230000,
      };
    }
    page = await browser.newPage();
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents.push(request.url());
      if (request.resourceType() === "script") scripts.push(request.url());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(base);
    await page.locator('[data-vext-hydration="done"]').waitFor();
    assert.deepEqual(await targets(), ["index"]);
    await page.locator("#layout-counter").click();
    await page.waitForFunction(
      () => document.querySelector("#layout-counter")?.textContent === "1",
    );
    await page.locator("#bump-module").click();
    await page.waitForFunction(
      () => document.querySelector("#module-value")?.textContent === "1",
    );
    await page.locator("#switch-page").click();
    await page.getByRole("heading", { name: "page B" }).waitFor();
    await page.locator("#read-module").click();
    await page.waitForFunction(
      () => document.querySelector("#module-value")?.textContent !== "",
    );
    const moduleStateInB = await page.locator("#module-value").textContent();
    assert.deepEqual(await targets(), ["detail", "index"]);
    assert.equal(await page.locator("#layout-counter").textContent(), "1");
    assert.equal(await page.locator("#shared-state").textContent(), "provided");
    await page.locator("#switch-page").click();
    await page.getByRole("heading", { name: "page A" }).waitFor();
    assert.equal(await page.locator("#layout-counter").textContent(), "1");
    assert.deepEqual(documents, [base + "/"]);
    await checkInitialAssets("/", "index");
    await checkInitialAssets("/b", "detail");
    const previous = (await renderManifest()).routeAssets.routes;
    const beforeMixed = output.length;
    const oldRoutes = await readFile(
      path.join(directory, "src/routes/index.js"),
      "utf8",
    );
    await Promise.all([
      write(
        "src/frontend/pages/detail.jsx",
        source("page B edited", "/", true),
      ),
      write(
        "src/routes/index.js",
        oldRoutes.replace("oldProbe", "newProbe").replace("value:1", "value:2"),
      ),
    ]);
    const untilEdited = performance.now() + 25_000;
    while (performance.now() < untilEdited) {
      try {
        if (
          (await health()).value === 2 &&
          (await operation("client/client-contract.json")) === "newProbe"
        )
          break;
      } catch {
        /* The adapter may be briefly paused during commit. */
      }
      await delay(120);
    }
    assert.deepEqual(await health(), { ...original, value: 2 });
    assert.equal(await operation("manifest/routes.json"), "newProbe");
    assert.equal(await operation("client/client-contract.json"), "newProbe");
    assert.equal(await operation("client/route-contract.json"), "newProbe");
    assert.match(
      await readFile(
        path.join(directory, ".vext/client/api.generated.ts"),
        "utf8",
      ),
      /"operationId": "newProbe"/u,
    );
    const mixedHtml = await (await fetch(base + "/b")).text();
    assert.match(mixedHtml, /id="sdk-operation">newProbe</u);

    assert.equal(
      (await (await fetch(base + "/openapi.json")).json()).paths["/api/health"]
        .get.operationId,
      "newProbe",
    );
    assert.match(
      output.slice(beforeMixed),
      /detail\.jsx[\s\S]*routes[\\/]index\.js|routes[\\/]index\.js[\s\S]*detail\.jsx/u,
    );
    const routesAfter = (await renderManifest()).routeAssets.routes;
    assert.deepEqual(
      routesAfter.find((route) => route.page === "index"),
      previous.find((route) => route.page === "index"),
    );
    await page.locator("#switch-page").click();
    await page
      .getByRole("heading", { name: "page B edited" })
      .waitFor({ timeout: 12_000 });
    assert.equal(
      await page.locator("#sdk-operation").textContent(),
      "newProbe",
    );
    assert.equal(await page.locator("#shared-state").textContent(), "provided");
    assert.deepEqual(documents, [base + "/"]);
    assert.deepEqual(
      errors.filter((error) => !error.includes("favicon")),
      [],
    );
    otherPage = await browser.newPage();
    await otherPage.addInitScript(() => {
      const NativeEventSource = window.EventSource;
      // Disconnect only this tab's SSE transport while preserving its document,
      // React tree, browser module cache and normal HTTP client.
      window.EventSource = class {
        source;
        listeners = [];
        constructor(url, options) {
          const connect = () => {
            this.source = new NativeEventSource(url, options);
            this.source.addEventListener("vext", (event) => {
              const frame = JSON.parse(event.data);
              window.__vextLastFrame = frame;
              if (frame.snapshot)
                window.__vextReplay = () => {
                  for (const [name, listener] of this.listeners)
                    if (name === "vext") listener(event);
                };
            });
            for (const [name, listener] of this.listeners)
              this.source.addEventListener(name, listener);
          };
          window.__vextDisconnect = () => this.source.close();
          window.__vextReconnect = connect;
          connect();
        }
        addEventListener(name, listener) {
          this.listeners.push([name, listener]);
          this.source.addEventListener(name, listener);
        }
      };
    });
    await otherPage.goto(base);
    await otherPage.locator('[data-vext-hydration="done"]').waitFor();
    const overlay = "#__vext_dev_error_overlay__";
    await write("src/frontend/pages/detail.jsx", "export default <invalid;");
    await page.locator(overlay).waitFor();
    await page.getByRole("heading", { name: "page B edited" }).waitFor();
    assert.equal(await otherPage.locator(overlay).count(), 0);
    assert.match(await (await fetch(base + "/b")).text(), /page B edited/u);
    await write(
      "src/frontend/pages/detail.jsx",
      source("page B repaired", "/"),
    );
    await page.getByRole("heading", { name: "page B repaired" }).waitFor();
    await page.locator(overlay).waitFor({ state: "detached" });
    assert.equal(await otherPage.locator(overlay).count(), 0);
    await otherPage.getByRole("heading", { name: "page A" }).waitFor();
    assert.deepEqual(documents, [base + "/"]);
    const navigations = [];
    otherPage.on("request", (request) => {
      if (request.headers()["vext-navigation"] === "1")
        navigations.push(request.url());
    });
    const oldEntry = await otherPage.evaluate(() => {
      const payload = JSON.parse(
        document.getElementById("__VEXT_DATA__").textContent,
      );
      return payload.assets.find((url) => /target-entry-/.test(url));
    });
    assert.ok(oldEntry);
    const previousEntry = await (await fetch(new URL(oldEntry, base))).text();
    await otherPage.evaluate(() => window.__vextDisconnect());
    await write(
      "src/frontend/pages/index.jsx",
      source("page A offline edit", "/b"),
    );
    const untilSaved = performance.now() + 20_000;
    while (performance.now() < untilSaved) {
      const response = await fetch(base);
      if ((await response.text()).includes("page A offline edit")) break;
      await delay(100);
    }
    assert.match(await (await fetch(base)).text(), /page A offline edit/u);
    await write("src/frontend/pages/detail.jsx", source("page B after A", "/"));
    await page.getByRole("heading", { name: "page B after A" }).waitFor();
    assert.equal(
      await otherPage.getByRole("heading", { name: "page A" }).count(),
      1,
    );
    const oldResponse = await fetch(new URL(oldEntry, base));
    assert.equal(oldResponse.status, 200);
    assert.equal(await oldResponse.text(), previousEntry);
    await otherPage.evaluate(() => window.__vextReconnect());
    await otherPage
      .getByRole("heading", { name: "page A offline edit" })
      .waitFor();
    await otherPage.evaluate(() => {
      window.__vextReplay();
      window.__vextReplay();
    });
    await delay(300);
    assert.deepEqual(navigations, [base + "/"]);
    const documentPath = "src/frontend/pages/_document.html";
    const initialTemplate = await readFile(
      path.join(directory, documentPath),
      "utf8",
    );
    const templateAssets = (await renderManifest()).routeAssets.routes;
    const offlineDocuments = [];
    otherPage.on("request", (request) => {
      if (request.resourceType() === "document")
        offlineDocuments.push(request.url());
    });
    await otherPage.evaluate(() => window.__vextDisconnect());
    const beforeTemplateDocuments = documents.length;
    await write(
      documentPath,
      initialTemplate.replace(
        "<body>",
        '<body><span id="template-marker">new document template</span>',
      ),
    );
    await page.locator("#template-marker").waitFor({ timeout: 12_000 });
    assert.equal(documents.length, beforeTemplateDocuments + 1);
    assert.deepEqual(
      (await renderManifest()).routeAssets.routes,
      templateAssets,
    );
    assert.equal(await otherPage.locator("#template-marker").count(), 0);
    await otherPage.evaluate(() => window.__vextReconnect());
    await otherPage.locator("#template-marker").waitFor({ timeout: 12_000 });
    await otherPage.waitForFunction(
      () => typeof window.__vextReplay === "function",
    );
    await otherPage.evaluate(() => {
      window.__vextReplay();
      window.__vextReplay();
    });
    await delay(300);
    assert.equal(documents.length, beforeTemplateDocuments + 1);
    assert.deepEqual(offlineDocuments, [base + "/"]);
    const gate = () => {
      let resolve, reject;
      const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { promise, resolve, reject };
    };
    async function editTemplateDuringNavigation({
      url,
      click,
      marker,
      cancel,
    }) {
      // Hold a real response with the previous template version.
      const source = await readFile(path.join(directory, documentPath), "utf8");
      const assets = (await renderManifest()).routeAssets.routes;
      const sequence = await otherPage.evaluate(
        () => window.__vextLastFrame.sequence,
      );
      const firstDocument = offlineDocuments.length;
      const pending = gate();
      const release = gate();
      const finished = gate();
      const hold = async (route) => {
        if (route.request().headers()["vext-navigation"] !== "1") {
          await route.continue();
          return;
        }
        try {
          const response = await route.fetch();
          pending.resolve();
          await release.promise;
          await route.fulfill({ response });
        } catch (error) {
          pending.reject(error);
          if (!cancel) throw error;
        } finally {
          finished.resolve();
        }
      };
      await otherPage.route(url, hold);
      await otherPage.locator(click).click();
      const unchangedUrl = otherPage.url();
      try {
        await Promise.race([
          pending.promise,
          delay(12_000, undefined, { ref: false }).then(() => {
            throw new Error("Expected the navigation response to be held");
          }),
        ]);
        await write(
          documentPath,
          source.replace(
            "</body>",
            `<span id="${marker}">template during navigation</span></body>`,
          ),
        );
        await page.locator("#" + marker).waitFor({ timeout: 12_000 });
        await otherPage.waitForFunction(
          (last) => window.__vextLastFrame.sequence > last,
          sequence,
        );
        assert.equal(otherPage.url(), unchangedUrl);
        if (cancel) await otherPage.locator("#latest-page").click();
      } finally {
        release.resolve();
      }
      const destination = cancel ? base + "/?race=latest" : url;
      await otherPage.waitForURL(destination);
      await otherPage.locator("#" + marker).waitFor({ timeout: 12_000 });
      await finished.promise;
      await otherPage.unroute(url, hold);
      await otherPage.waitForFunction(
        () => typeof window.__vextReplay === "function",
      );
      await otherPage.evaluate(() => {
        window.__vextReplay();
        window.__vextReplay();
        window.__vextDisconnect();
        window.__vextReconnect();
      });
      await delay(300);
      assert.equal(otherPage.url(), destination);
      assert.deepEqual(offlineDocuments.slice(firstDocument), [destination]);
      assert.deepEqual((await renderManifest()).routeAssets.routes, assets);
    }
    await editTemplateDuringNavigation({
      url: base + "/b",
      click: "#switch-page",
      marker: "template-race",
    });
    await otherPage.locator("#switch-page").click();
    await otherPage.waitForURL(base + "/");
    await editTemplateDuringNavigation({
      url: base + "/b?race=abandoned",
      click: "#abandoned-page",
      marker: "template-cancel",
      cancel: true,
    });
    quietPage = await browser.newPage();
    const quietStreams = [];
    quietPage.on("request", (request) => {
      if (request.url().endsWith("/__vext/dev/events"))
        quietStreams.push(request.url());
    });
    await quietPage.goto(base + "/quiet");
    await quietPage.getByText("quiet SSR").waitFor();
    assert.deepEqual(quietStreams, []);
    assert.equal(await quietPage.locator("#__VEXT_DATA__").count(), 0);

    let expiry;
    if (process.env.VEXT_VERIFY_DEV_ASSET_EXPIRY === "1") {
      const url = new URL(oldEntry, base);
      const pathname = path.join(directory, ".vext/client", url.pathname);
      await access(pathname);
      const expires = performance.now() + 75_000;
      let status;
      while (performance.now() < expires) {
        const response = await fetch(url);
        status = response.status;
        await response.text();
        if (status === 404) break;
        await delay(500);
      }
      assert.equal(status, 404);
      await assert.rejects(
        async () => {
          for (;;) {
            await access(pathname);
            if (performance.now() >= expires) return;
            await delay(300);
          }
        },
        { code: "ENOENT" },
      );
      expiry = {
        status,
        removedFromDisk: true,
        bytes: Buffer.byteLength(previousEntry),
      };
    }
    const currentEntry = (await renderManifest()).routeAssets.routes
      .find((route) => route.page === "index")
      .scripts.find((url) => /target-entry-/.test(url));
    assert.ok(currentEntry);
    assert.equal((await fetch(new URL(currentEntry, base))).status, 200);
    await rm(path.join(directory, "src/frontend/pages/index.jsx"));
    const untilRevoked = performance.now() + 12_000;
    let oldStatus = 200;
    while (performance.now() < untilRevoked && oldStatus === 200) {
      const response = await fetch(new URL(currentEntry, base));
      oldStatus = response.status;
      await response.text();
      if (oldStatus === 200) await delay(100);
    }
    assert.equal(oldStatus, 404);
    if (process.env.VEXT_VERIFY_DEV_ASSET_EXPIRY === "1") await delay(61_000);
    const delayedScripts = [];
    page.on("response", (response) => {
      if (response.request().resourceType() === "script")
        delayedScripts.push([response.url(), response.status()]);
    });
    await page.locator("#load-later").click();
    await page.waitForFunction(() =>
      /shared delayed response|delayed import failed/u.test(
        document.querySelector("#module-value")?.textContent ?? "",
      ),
    );
    const delayedValueInB = await page.locator("#module-value").textContent();
    assert.deepEqual(
      { moduleStateInB, delayedValueInB },
      {
        moduleStateInB: "1",
        delayedValueInB: "shared delayed response",
      },
      JSON.stringify(delayedScripts),
    );

    return {
      case: "Dev target isolation, mixed commit, retired assets and template edits through navigation",
      status: "PASS",
      adapter,
      expiry,
    };
  } catch (error) {
    throw new Error(output + JSON.stringify({ documents, scripts, errors }), {
      cause: error,
    });
  } finally {
    await page?.close();
    await otherPage?.close();
    await quietPage?.close();
    if (worker?.exitCode === null) worker.kill("SIGTERM");
    if (exited) await exited;
    await rm(directory, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.VEXT_BROWSER_EXECUTABLE,
    args: ["--no-sandbox"],
  });
  try {
    const repository = fileURLToPath(new URL("../", import.meta.url));
    const adapters = process.argv.slice(2);
    for (const adapter of adapters.length ? adapters : ["native"]) {
      try {
        console.log(
          JSON.stringify(
            await probeDevFrontendTargets(
              browser,
              repository,
              adapter,
              process.env.VEXT_DEV_BROWSER_SCENARIO,
            ),
          ),
        );
      } catch (error) {
        console.error(adapter, error);
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
}
