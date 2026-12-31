import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { bootstrap } from "../dist/lib/bootstrap.js";

if (process.argv[2] === "--probe-host" && process.send) {
  const runtime = await bootstrap(process.argv[3]);
  process.once("message", async () => {
    await runtime.serverHandle.close();
    await runtime.internals.shutdown(undefined, { skipExit: true });
    process.disconnect();
  });
  process.send(runtime.serverHandle.port);
}

async function startProbeHost(root, profile) {
  const worker = fork(fileURLToPath(import.meta.url), ["--probe-host", root], {
    env: { ...process.env, ...(profile ? { VEXT_CONFIG: profile } : {}) },
  });
  // A fresh process has the same module lifecycle as an actual production restart.
  const exited = once(worker, "exit");
  const [port] = await Promise.race([
    once(worker, "message"),
    exited.then(([code]) => {
      throw new Error(
        `Frontend auth fixture exited before readiness (${code})`,
      );
    }),
  ]);
  return {
    port,
    async close() {
      worker.send("close");
      const [code] = await exited;
      assert.equal(code, 0);
    },
  };
}

const NAVIGATION = {
  Accept: "application/vnd.vext.page+json;v=1",
  "Vext-Navigation": "1",
};
const ROUTES = `
  app.get("/app/login", { docs: { summary: "Login page" } }, (req,res) =>
    res.render("index", { path: "login page" }));
  app.get("/app/submit-only", {}, (req,res) => res.render("index", { path: "private GET" }));
  app.post("/app/submit-only", {}, (_req,res) => res.json({ accepted: true }));
  app.post("/app/login", {}, async (req,res) => {
    req.session.userId = req.body.user === "bob" ? "bob" : "alice";
    res.json({ loggedIn: true });
  });
  app.post("/app/logout", {}, async (req,res) => {
    await req.session.destroy();
    res.json({ loggedOut: true });
  });
  app.get("/app/account", {
    auth: { roles: ["member"] },
    frontend: { page: "index", revalidate: 5 },
    cache: { ttl: 60000, allowCookieCache: true, vary: ["accept", "vext-navigation"] },
  }, (req,res) => {
    const props = { path: "account:" + req.auth.subject };
    if (req.headers.accept === "application/json") return res.json(props);
    return res.render("index", props);
  });
  app.get("/app/admin", { auth: { roles: ["admin"] } },
    (_req,res) => res.render("index", { path: "private admin" }));
  app.get("/app/optional", { auth: { required: false }, docs: { summary: "Optional account" } },
    (req,res) => res.json({ user: req.auth.subject ?? null }));
  app.get("/app/prerender-proof", STATIC_OPTIONS,
    (_req,res) => res.render("index", { path: "dynamic route" }));
`;

export async function probeFrontendRouteAuth({
  browser,
  repository,
  root,
  output,
  write,
}) {
  const configFile = "src/config/default.mjs";
  const routeFile = "src/routes/index.mjs";
  const appConfig = await readFile(path.join(root, configFile), "utf8");
  const original = await readFile(path.join(root, routeFile), "utf8");
  const authConfig = appConfig
    .replace(
      "    port:",
      `    middlewares: ["identity"],
    session: { enabled: true, name: "vext.sid" },
    auth: {
      middleware: "identity",
      routes: ["/app/account", "/app/admin", "/app/optional", "/app/login", "/app/submit-only", "/app/spa/**", "/app/prerender-proof"],
      exclude: ["/app/login", {path:"/app/submit-only", methods:["POST"]}, "/app/prerender-proof"],
    },
    port:`,
    )
    .replace(
      "frontend: { enabled: true,",
      'frontend: { enabled: true, spaFallback: { enabled: true, scopes: [{ basePath: "/app/spa", page: "index" }] },',
    )
    .replace(
      "openapi: { enabled: true,",
      `openapi: { enabled: true,
      guardSecurityMap: { identity: "sessionCookie" },
      securitySchemes: { sessionCookie: { type: "apiKey", in: "cookie", name: "vext.sid" } },`,
    );
  await write(configFile, authConfig);
  await write(
    "src/middlewares/identity.mjs",
    `import { auth, defineMiddleware } from "vextjs";
export default defineMiddleware(auth({ source: "session", verify(subject) { return { subject, roles: ["member"] }; } }));`,
  );

  const pageFile = "src/frontend/pages/index.tsx";
  const pageSource = await readFile(path.join(root, pageFile), "utf8");
  await write(
    pageFile,
    pageSource.replace(
      "</main>",
      `
    <Link id="managed-account" href="/app/account">Managed account</Link>
    <button id="managed-fetcher" onClick={() => fetcher.load("/app/account")}>Load account</button>
    <output id="managed-fetch-error">{fetcher.error?.message ?? ""}</output>
  </main>`,
    ),
  );
  const baseRoutes = original.replaceAll(
    '{ frontend: { page: "index", mode: "static" } }',
    '{ auth: false, frontend: { page: "index", mode: "static" } }',
  );
  const renderRoutes = (options) =>
    baseRoutes.replace(
      /\n\}\);$/u,
      `${ROUTES.replace("STATIC_OPTIONS", options)}\n});`,
    );
  const staticPage = 'frontend: { page: "index", mode: "static" }';
  const build = async (label, profile) => {
    const result = spawnSync(
      process.execPath,
      [
        path.join(repository, "dist/cli/index.js"),
        "build",
        ...(profile ? ["--config", profile] : []),
      ],
      {
        cwd: root,
        env: { ...process.env, NODE_ENV: "production" },
        encoding: "utf8",
        timeout: 60000,
      },
    );
    const log = result.stdout + result.stderr;
    await writeFile(path.join(output, `auth-build-${label}.log`), log);
    return { result, log };
  };

  for (const [label, routeOptions, outside] of [
    ["excluded", `{ ${staticPage} }`, false],
    ["outside", `{ ${staticPage} }`, true],
    ["required", `{ auth: true, ${staticPage} }`, false],
    ["optional", `{ auth: { required: false }, ${staticPage} }`, false],
    ["unknown", `{ auth: (() => false)(), ${staticPage} }`, false],
  ]) {
    await write(
      configFile,
      outside
        ? authConfig.replace(', "/app/prerender-proof"],', "],")
        : authConfig,
    );
    await write(routeFile, renderRoutes(routeOptions));
    const { result, log } = await build(label);
    assert.notEqual(result.status, 0, log);
    assert.match(
      log,
      /GET \/app\/prerender-proof requires an explicit, statically known auth: false/u,
    );
    await assert.rejects(
      access(path.join(root, "dist/client/app/prerender-proof/index.html")),
      { code: "ENOENT" },
    );
  }

  await write(configFile, authConfig);
  await write(routeFile, renderRoutes(`{ auth: false, ${staticPage} }`));
  const approved = await build("explicit");
  assert.equal(approved.result.status, 0, approved.log);
  const outDir = path.join(root, "dist/client");
  const staticManifest = JSON.parse(
    await readFile(path.join(outDir, "static-manifest.json"), "utf8"),
  );
  const artifact = staticManifest.artifacts.find(
    (candidate) => candidate.routePath === "/app/prerender-proof",
  );
  assert.equal(artifact.explicitPublicAuth, true);
  assert.ok(artifact.data);
  const publicManifest = JSON.parse(
    await readFile(path.join(outDir, "public-manifest.json"), "utf8"),
  );
  assert.ok(
    publicManifest.files.includes(artifact.html) &&
      publicManifest.files.includes(artifact.data),
  );
  const deployManifest = await readFile(
    path.join(outDir, "deploy-manifest.json"),
    "utf8",
  );
  assert.ok(
    deployManifest.includes(artifact.html) &&
      deployManifest.includes(artifact.data),
  );

  let runtime;
  let bearer;
  const alice = await browser.newContext();
  const bob = await browser.newContext();
  const closeRuntime = async () => {
    if (!runtime) return;
    await runtime.close();
    runtime = undefined;
  };
  try {
    runtime = await startProbeHost(root);
    const base = `http://127.0.0.1:${runtime.port}`;
    const page = await alice.newPage();
    assert.equal((await page.goto(base + "/app/account")).status(), 401);
    assert.equal((await page.goto(base + "/app/login")).status(), 200);
    assert.equal((await page.reload()).status(), 200);
    assert.equal(
      (await alice.request.get(base + "/app/submit-only")).status(),
      401,
    );
    assert.equal(
      (await alice.request.post(base + "/app/submit-only")).status(),
      200,
    );
    assert.equal(
      (
        await alice.request.get(base + "/app/account", { headers: NAVIGATION })
      ).status(),
      401,
    );
    const aliceSession = await alice.request.post(base + "/app/login", {
      form: { user: "alice" },
    });
    const bobSession = await bob.request.post(base + "/app/login", {
      form: { user: "bob" },
    });
    assert.equal(aliceSession.status(), 200);
    assert.equal(bobSession.status(), 200);

    const results = await Promise.all([
      page.goto(base + "/app/account"),
      bob.request.get(base + "/app/account", { headers: NAVIGATION }),
      alice.request.get(base + "/app/account", {
        headers: { Accept: "application/json" },
      }),
    ]);
    for (const response of results) {
      assert.equal(response.status(), 200);
      assert.equal(response.headers()["cache-control"], "private, no-store");
    }
    assert.match(await page.locator("#path").innerText(), /account:alice/u);
    const pageData = await results[1].json();
    assert.equal(pageData.result.props.path, "account:bob");
    assert.equal(pageData.cache.noStore, true);
    assert.equal((await results[2].json()).data.path, "account:alice");
    assert.equal((await page.goto(base + "/app/admin")).status(), 403);
    assert.equal(
      (await alice.request.post(base + "/app/logout")).status(),
      200,
    );
    assert.equal((await page.goto(base + "/app/account")).status(), 401);
    assert.equal(
      (await alice.request.get(base + "/app/optional")).status(),
      200,
    );

    await page.goto(base + "/app/login", { waitUntil: "networkidle" });
    await page.locator('body[data-hydrated="yes"]').waitFor();
    const deniedFetcher = page.waitForResponse(
      (response) =>
        response.url() === base + "/app/account" && response.status() === 401,
    );
    await page.locator("#managed-fetcher").click();
    await deniedFetcher;
    await page
      .locator("#managed-fetch-error")
      .filter({ hasText: /requires a document response|permission changed/u })
      .waitFor();
    assert.equal(page.url(), base + "/app/login");

    // The same browser signs in as a different user after it previously rendered Alice.
    assert.equal(
      (
        await alice.request.post(base + "/app/login", { form: { user: "bob" } })
      ).status(),
      200,
    );
    const navigationResponse = () =>
      page.waitForResponse(
        (response) =>
          response.url() === base + "/app/account" &&
          response
            .request()
            .headers()
            .accept?.includes("application/vnd.vext.page+json"),
      );
    const prefetched = navigationResponse();
    await page.locator("#managed-account").hover();
    const prefetchedResponse = await prefetched;
    assert.equal(prefetchedResponse.status(), 200);
    assert.equal(
      (await prefetchedResponse.json()).result.props.path,
      "account:bob",
    );
    const navigated = navigationResponse();
    await page.locator("#managed-account").click();
    assert.equal((await navigated).status(), 200);
    await page.locator("#path").filter({ hasText: "account:bob" }).waitFor();

    assert.equal((await fetch(base + "/app/" + artifact.html)).status, 200);
    assert.equal((await fetch(base + "/app/" + artifact.data)).status, 200);
    assert.equal((await fetch(base + "/app/robots.txt")).status, 200);
    const spa = await fetch(base + "/app/spa/dashboard", {
      headers: { Accept: "text/html" },
    });
    assert.equal(spa.status, 200);
    assert.match(spa.headers.get("content-type"), /text\/html/u);
    assert.doesNotMatch(await spa.text(), /account:alice|account:bob/u);
    const specResponse = await fetch(base + "/openapi.json");
    const spec = await specResponse.json();
    assert.deepEqual(spec.paths["/app/login"].get.security, []);
    assert.deepEqual(spec.paths["/app/account"].get.security, [
      { sessionCookie: [] },
    ]);
    assert.deepEqual(spec.paths["/app/optional"].get.security, [
      {},
      { sessionCookie: [] },
    ]);
    await page.goto(base + "/docs#view=backend-api", {
      waitUntil: "networkidle",
    });
    await page.locator("#vext-docs-search").fill("Optional account");
    await page
      .getByRole("button", { name: "GET /app/optional", exact: true })
      .click();
    const docsPage = page.locator("#vext-docs-operation-get-app-optional");
    await docsPage
      .getByText("optional auth: sessionCookie", { exact: true })
      .waitFor();
    assert.equal(await docsPage.locator(".vext-docs-tryout").count(), 1);
    assert.equal(
      await page.locator('#vext-docs-auth input[type="password"]').count(),
      0,
    );
    await page.locator("#vext-docs-search").clear();
    await page
      .getByRole("button", { name: "GET /app/admin", exact: true })
      .click();
    const pageDocs = page.locator("#vext-docs-operation-get-app-admin");
    await pageDocs.waitFor();
    assert.equal(await pageDocs.locator(".vext-docs-tryout").count(), 0);
    // Release Chromium connections to the Session fixture before closing its HTTP listener.
    await Promise.all([alice.close(), bob.close()]);
    await closeRuntime();

    // Exercise stale, previously build-approved files while runtime policy changes.
    await write(
      routeFile,
      renderRoutes('{ auth: true, frontend: { page: "index" } }'),
    );
    runtime = await startProbeHost(root);
    const changed = `http://127.0.0.1:${runtime.port}`;
    assert.equal((await fetch(changed + "/app/prerender-proof")).status, 401);
    assert.equal((await fetch(changed + "/app/" + artifact.html)).status, 404);
    assert.equal((await fetch(changed + "/app/" + artifact.data)).status, 404);
    assert.equal((await fetch(changed + "/app/robots.txt")).status, 200);
    await closeRuntime();
    const rebuilt = await build("dynamic");
    assert.equal(rebuilt.result.status, 0, rebuilt.log);
    await assert.rejects(access(path.join(outDir, artifact.html)), {
      code: "ENOENT",
    });
    await assert.rejects(access(path.join(outDir, artifact.data)), {
      code: "ENOENT",
    });
    const cleaned = JSON.parse(
      await readFile(path.join(outDir, "public-manifest.json"), "utf8"),
    );
    assert.ok(
      !cleaned.files.includes(artifact.html) &&
        !cleaned.files.includes(artifact.data),
    );

    await write(
      "src/config/bearer.mjs",
      `export default {
      middlewares: ["browserIdentity"],
      auth: { middleware: "browserIdentity" },
      session: { enabled: false },
      openapi: {
        guardSecurityMap: { browserIdentity: "browserBearer" },
        securitySchemes: { browserBearer: { type: "http", scheme: "bearer" } },
      },
    };`,
    );
    await write(
      "src/middlewares/browserIdentity.mjs",
      `import { auth, defineMiddleware } from "vextjs";
export default defineMiddleware(auth({ verify(credential) {
  return credential === "synthetic-browser-token" ? { subject: "browser", roles: ["member"] } : null;
} }));`,
    );
    const profile = await build("bearer-profile", "bearer");
    assert.equal(profile.result.status, 0, profile.log);
    runtime = await startProbeHost(root, "bearer");
    const headerOrigin = `http://127.0.0.1:${runtime.port}`;
    bearer = await browser.newContext();
    const bearerPage = await bearer.newPage();
    await bearerPage.addInitScript(() =>
      localStorage.setItem("token", "synthetic-browser-token"),
    );
    const direct = await bearerPage.goto(headerOrigin + "/app/account");
    assert.equal(direct.status(), 401);
    assert.equal(direct.request().headers().authorization, undefined);
    const explicit = await bearerPage.evaluate(async () => {
      const response = await fetch("/app/account", {
        headers: {
          Accept: "application/json",
          Authorization: "Bearer " + localStorage.getItem("token"),
        },
      });
      return { status: response.status, body: await response.json() };
    });
    assert.equal(explicit.status, 200);
    assert.equal(explicit.body.data.path, "account:browser");
  } finally {
    await Promise.all([alice.close(), bob.close(), bearer?.close()]);
    await closeRuntime();
  }
}
