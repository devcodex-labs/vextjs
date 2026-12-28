import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { auth } from "../../src/lib/auth.js";
import {
  defineMiddleware,
  defineMiddlewareFactory,
} from "../../src/lib/define-middleware.js";
import { defineRoutes } from "../../src/lib/define-routes.js";
import * as routeAuthPolicy from "../../src/lib/route-auth-policy.js";
import {
  allocatePort,
  cleanupE2EProject,
  createE2EProject,
  e2eRequest,
  startE2EApp,
  stopE2EApp,
  type E2EApp,
  type E2EProject,
} from "./helpers.js";

const ADAPTERS = ["native", "fastify", "express", "koa", "hono"] as const;
const routes = `
const { defineRoutes, state } = fixture;
const shared = Object.freeze({
  responses: { 200: { schema: { marker: "string" } } },
});
const identity = (req, res) => res.json({ user: req.auth.subject ?? null });
export default defineRoutes((app) => {
  app.get("/api/login", {}, identity);
  app.post("/api/login", {}, identity);
  app.get("/api/catalog/:id/cost", {}, identity);
  app.delete("/api/catalog/:id/cost", {}, identity);
  app.get("/api/catalog/explicit", { auth: true }, identity);
  app.get("/api/catalog/optional", { auth: { required: false } }, identity);
  app.get("/api/catalog/admin", { auth: { required: false, roles: ["admin"] } }, identity);
  app.get("/api/catalog/permission", { auth: { permissions: ["read"] } }, identity);
  app.get("/api/scope", { auth: { scopes: ["read"], check: (_req, auth) => auth.subject === "admin" } }, identity);
  app.get("/api/private", {}, (req, res) => {
    state.handlers++;
    return identity(req, res);
  });
  app.get("/api/shared", shared, (_req, res) => res.json({ marker: "get", hidden: true }));
  app.head("/api/shared", shared, (_req, res) => res.json({ marker: "head" }));
  app.get("/api/implicit", {}, identity);
  app.get("/api/implicit-public", { auth: false }, identity);
  app.get("/api/anonymous", { auth: false, middlewares: ["business"] }, identity);
  app.get("/api/auto-order", { middlewares: ["business"] }, identity);
  app.get("/api/string-reference", { middlewares: ["business", "identity"] }, identity);
  app.get("/api/manual", { middlewares: ["business", { name: "identity", options: { suffix: "chosen" } }] }, identity);
  app.get("/api/outside-opt-in", { auth: true }, identity);
  app.get("/outside", { middlewares: ["business", "identity"] }, identity);
  app.get("/outside-opt-in", { auth: true }, identity);
  app.options("/api/preflight", {}, identity);
  app.options("/api/business-options", { override: { cors: { enabled: false } } }, identity);
  app.get("/api/cache", { auth: { roles: ["admin"] }, middlewares: ["business"], cache: {
    ttl: 60000, key: "shared",
    condition(req) {
      if (req.headers["x-preview"] === "yes") req.headers.cookie = "preview=yes";
      return true;
    },
  } }, async (req, res) => {
    const invocation = ++state.cacheHandlers;
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (req.auth.subject === "cookie-response")
      res.setHeader("Set-Cookie", "test-invocation=" + invocation);
    return identity(req, res);
  });
  app.get("/api/optional-cache", { auth: { required: false }, cache: { ttl: 60000, key: "shared" } }, identity);
  app.get("/api/cache-callbacks", { cache: {
    ttl: 60000,
    condition(req) {
      state.cacheCallbacks.push("condition");
      return req.headers["x-test-cache"] !== "condition-false";
    },
    key(req) {
      state.cacheCallbacks.push("key");
      return req.headers["x-test-cache"] === "empty-key" ? "" : "callbacks";
    },
    partitionKey(req) {
      state.cacheCallbacks.push("partitionKey");
      if (req.headers["x-test-cache"]) throw new Error("partition must be skipped");
      return req.auth.subject;
    },
  } }, (req, res) => {
    state.cacheCallbacks.push("handler");
    return identity(req, res);
  });
  app.get("/api/no-identity-cache", { cache: { ttl: 60000, allowAuthorizationCache: true } }, (req, res) => {
    state.noIdentityHandlers++;
    return identity(req, res);
  });
  app.get("/api/hidden", { docs: { hidden: true } }, identity);
  app.get("/api/docs-override", { docs: { security: [] } }, identity);
});
`;

describe.each(ADAPTERS)("route auth via real %s HTTP", (adapter) => {
  let project: E2EProject | undefined;
  let app: E2EApp | undefined;
  let fixtureKey: symbol | undefined;

  afterEach(async () => {
    try {
      if (app) await stopE2EApp(app);
    } finally {
      if (project) await cleanupE2EProject(project);
      if (fixtureKey) Reflect.deleteProperty(globalThis, fixtureKey);
      vi.restoreAllMocks();
    }
  });

  it("applies the registered policy once and keeps the HTTP, cache and OpenAPI behavior aligned", async () => {
    const state = {
      parses: 0,
      verifies: 0,
      handlers: 0,
      cacheHandlers: 0,
      cacheCallbacks: [] as string[],
      noIdentityHandlers: 0,
    };
    const makeIdentity = (options?: Record<string, unknown>) => {
      const parse = auth({
        verify(credential) {
          state.verifies++;
          if (credential === "provider-error")
            throw new Error("synthetic provider failure");
          if (credential === "expired" || credential === "invalid") return null;
          if (credential === "missing-subject") return {};
          if (credential === "grants" || credential === "grants-reordered") {
            const forward = credential === "grants";
            return {
              subject: "grant-user",
              roles: forward ? ["admin", "reader"] : ["reader", "admin"],
              scopes: forward ? ["read", "write"] : ["write", "read"],
            };
          }
          if (credential === "grants-reduced") {
            return {
              subject: "grant-user",
              roles: ["admin"],
              scopes: ["read"],
            };
          }
          const subject = options?.suffix
            ? `${credential}-${options.suffix}`
            : credential;
          if (credential === "assert-user")
            return { subject, assert: () => {} };
          if (credential === "broken-permissions") return { subject };
          return {
            subject,
            roles: credential === "staff" ? ["staff"] : ["admin"],
            scopes: ["read"],
            can: () => credential !== "staff",
          };
        },
      });
      return defineMiddleware(async (req, res, next) => {
        state.parses++;
        await parse(req, res, next);
      });
    };
    const label = `vext-route-auth-${adapter}-${allocatePort()}`;
    fixtureKey = Symbol.for(label);
    Reflect.set(globalThis, fixtureKey, {
      defineRoutes,
      state,
      identity: defineMiddlewareFactory(makeIdentity),
      business: defineMiddleware(async (req, res, next) => {
        res.setHeader("X-Business", "ran");
        res.setHeader(
          "X-Business-Identity",
          req.auth.isAuthenticated ? "present" : "anonymous",
        );
        await next();
        if (req.headers["x-late-cache"] === "set") {
          res.setHeader("Cache-Control", "public, max-age=1200");
          res.setHeader("X-Late-Cache", "ran");
        }
      }),
    });

    project = await createE2EProject({
      adapter,
      port: allocatePort(),
      extraConfig: {
        middlewares: ["identity", "business"],
        auth: {
          middleware: "identity",
          routes: ["/api/**", "/api/catalog/:id/cost"],
          exclude: [
            { path: "/api/catalog/**", methods: ["GET"] },
            { path: "/api/login", methods: ["POST"] },
            { path: "/api/shared", methods: ["HEAD"] },
            "/outside",
          ],
        },
        openapi: {
          enabled: true,
          guardSecurityMap: { identity: "bearerAuth" },
        },
      },
    });
    const source = join(project.rootDir, "src");
    await mkdir(join(source, "middlewares"));
    const fixture = `const fixture = globalThis[Symbol.for(${JSON.stringify(label)})];\n`;
    await Promise.all([
      writeFile(
        join(source, "middlewares", "identity.mjs"),
        fixture + "export default fixture.identity;",
      ),
      writeFile(
        join(source, "middlewares", "business.mjs"),
        fixture + "export default fixture.business;",
      ),
      writeFile(join(source, "routes", "index.mjs"), fixture + routes),
    ]);
    const compile = routeAuthPolicy.compileRouteAuthPolicy;
    const resolvedPolicies: Array<ReturnType<typeof vi.fn>> = [];
    vi.spyOn(routeAuthPolicy, "compileRouteAuthPolicy").mockImplementation(
      (...args) => {
        const policy = compile(...args);
        if (!policy) return policy;
        const resolve = vi.fn(policy.resolve);
        resolvedPolicies.push(resolve);
        return { ...policy, resolve };
      },
    );
    app = await startE2EApp(project);
    expect(resolvedPolicies).toHaveLength(1);
    const registrations = resolvedPolicies[0]!.mock.calls.length;
    expect(registrations).toBeGreaterThan(0);
    const request = (
      path: string,
      token?: string,
      method = "GET",
      headers = {},
    ) =>
      e2eRequest(`${app!.baseUrl}${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
      });

    expect((await request("/api/private")).status).toBe(401);
    expect(state).toMatchObject({ parses: 1, verifies: 0, handlers: 0 });
    expect((await request("/api/private", "admin")).body).toMatchObject({
      data: { user: "admin" },
    });
    expect(state).toMatchObject({ parses: 2, verifies: 1, handlers: 1 });
    expect(
      (
        await request("/api/private", undefined, "GET", {
          Authorization: "Malformed",
        })
      ).status,
    ).toBe(401);
    expect(state.verifies).toBe(1);
    expect((await request("/api/private", "invalid")).status).toBe(401);
    expect((await request("/api/private", "expired")).status).toBe(401);
    expect((await request("/api/private", "provider-error")).status).toBe(500);
    expect(state).toMatchObject({ parses: 6, verifies: 4, handlers: 1 });

    for (const token of [undefined, "invalid", "provider-error"]) {
      const publicPage = await request("/api/anonymous", token);
      expect(publicPage).toMatchObject({
        status: 200,
        headers: { "x-business": "ran" },
        body: { data: { user: null } },
      });
    }
    expect(state).toMatchObject({ parses: 6, verifies: 4 });
    expect(
      (await request("/api/catalog/42/cost", "provider-error")).status,
    ).toBe(200);
    expect(
      (await request("/api/catalog/42/cost", undefined, "DELETE")).status,
    ).toBe(401);
    expect((await request("/api/catalog/explicit")).status).toBe(401);
    expect((await request("/api/catalog/explicit", "admin")).status).toBe(200);
    expect((await request("/api/login")).status).toBe(401);
    expect((await request("/api/login", "provider-error", "POST")).status).toBe(
      200,
    );
    expect((await request("/outside-opt-in")).status).toBe(401);
    expect((await request("/api/hidden")).status).toBe(401);
    expect((await request("/api/docs-override")).status).toBe(401);

    const beforeManual = state.parses;
    expect(await request("/api/manual", "admin")).toMatchObject({
      headers: { "x-business-identity": "anonymous" },
      body: { data: { user: "admin-chosen" } },
    });
    expect(
      (await request("/api/string-reference", "admin")).headers[
        "x-business-identity"
      ],
    ).toBe("anonymous");
    expect(
      (await request("/api/auto-order", "admin")).headers[
        "x-business-identity"
      ],
    ).toBe("present");
    expect((await request("/outside", "admin")).body).toMatchObject({
      data: { user: "admin" },
    });
    expect(state.parses - beforeManual).toBe(4);

    expect((await request("/api/catalog/optional")).body).toMatchObject({
      data: { user: null },
    });
    expect(
      (await request("/api/catalog/optional", "admin")).body,
    ).toMatchObject({ data: { user: "admin" } });
    expect((await request("/api/catalog/optional", "invalid")).status).toBe(
      401,
    );
    expect((await request("/api/catalog/admin")).status).toBe(401);
    expect((await request("/api/catalog/admin", "staff")).status).toBe(403);
    expect(
      (await request("/api/catalog/permission", "assert-user")).status,
    ).toBe(200);
    expect(
      (await request("/api/catalog/permission", "broken-permissions")).status,
    ).toBe(500);
    expect((await request("/api/catalog/permission", "staff")).status).toBe(
      403,
    );
    expect((await request("/api/scope")).status).toBe(401);
    expect((await request("/api/scope", "staff")).status).toBe(403);
    expect((await request("/api/scope", "admin")).status).toBe(200);

    expect((await request("/api/shared", undefined, "HEAD")).status).toBe(200);
    expect((await request("/api/shared")).status).toBe(401);
    expect((await request("/api/shared", "admin")).body).toMatchObject({
      data: { marker: "get" },
    });
    const implicitPublic = await request(
      "/api/implicit-public",
      undefined,
      "HEAD",
    );
    expect((await request("/api/implicit", undefined, "HEAD")).status).toBe(
      implicitPublic.status === 404 ? 404 : 401,
    );
    expect((await request("/api/implicit", "admin", "HEAD")).status).toBe(
      implicitPublic.status,
    );
    expect((await request("/api/absent")).status).toBe(404);
    expect(
      (await request("/api/business-options", undefined, "OPTIONS")).status,
    ).toBe(401);
    expect(
      (await request("/api/business-options", "admin", "OPTIONS")).status,
    ).toBe(200);
    expect(
      (
        await request("/api/preflight", undefined, "OPTIONS", {
          Origin: "https://test.invalid",
          "Access-Control-Request-Method": "GET",
        })
      ).status,
    ).toBe(204);

    const store = app.result.app.cache._getResponseCache().getStore();
    const reads = vi.spyOn(store, "get");
    const writes = vi.spyOn(store, "set");
    const cache = (token?: string) => request("/api/cache", token);
    expect((await cache("admin")).headers).toMatchObject({
      "x-cache": "MISS",
      "cache-control": "private, no-store",
    });
    expect((await cache("admin")).headers).toMatchObject({
      "x-cache": "HIT",
      "cache-control": "private, no-store",
    });
    expect(state.cacheHandlers).toBe(1);
    const readsBeforeDenied = reads.mock.calls.length;
    expect((await cache()).status).toBe(401);
    expect((await cache("invalid")).status).toBe(401);
    expect((await cache("staff")).status).toBe(403);
    expect(reads.mock.calls.length).toBe(readsBeforeDenied);
    const simultaneous = await Promise.all([
      cache("second"),
      cache("second"),
      cache("third"),
    ]);
    expect(simultaneous.map((result) => result.body)).toEqual([
      expect.objectContaining({ data: { user: "second" } }),
      expect.objectContaining({ data: { user: "second" } }),
      expect.objectContaining({ data: { user: "third" } }),
    ]);
    expect(state.cacheHandlers).toBe(3);
    expect(writes.mock.calls.map(([key]) => key)).toEqual(
      Array.from({ length: 3 }, () => expect.stringMatching(/^[a-f0-9]{64}$/)),
    );

    const readsBeforePreview = reads.mock.calls.length;
    const writesBeforePreview = writes.mock.calls.length;
    expect(
      (await request("/api/cache", "admin", "GET", { "X-Preview": "yes" }))
        .headers,
    ).toMatchObject({
      "x-cache": "MISS",
      "cache-control": "private, no-store",
    });
    expect(reads.mock.calls.length).toBe(readsBeforePreview);
    expect(writes.mock.calls.length).toBe(writesBeforePreview);

    expect((await cache("grants")).headers["x-cache"]).toBe("MISS");
    expect((await cache("grants-reordered")).headers["x-cache"]).toBe("HIT");
    expect((await cache("grants-reduced")).headers["x-cache"]).toBe("MISS");
    expect((await cache("grants")).headers["x-cache"]).toBe("HIT");

    const writesBeforeCookie = writes.mock.calls.length;
    const cacheHandlersBeforeCookie = state.cacheHandlers;
    const cookieResponses = await Promise.all([
      cache("cookie-response"),
      cache("cookie-response"),
    ]);
    for (const response of cookieResponses) {
      expect(response.status).toBe(200);
      expect(response.headers["x-cache"]).toBe("MISS");
      expect(response.headers["cache-control"]).toBe("private, no-store");
    }
    expect(
      cookieResponses
        .flatMap((response) => response.headers["set-cookie"])
        .sort(),
    ).toEqual([
      `test-invocation=${cacheHandlersBeforeCookie + 1}`,
      `test-invocation=${cacheHandlersBeforeCookie + 2}`,
    ]);
    expect(writes.mock.calls.length).toBe(writesBeforeCookie);

    const readsBeforeBypass = reads.mock.calls.length;
    await Promise.all([
      request("/api/no-identity-cache", "missing-subject"),
      request("/api/no-identity-cache", "missing-subject"),
    ]);
    expect(state.noIdentityHandlers).toBe(2);
    expect(reads.mock.calls.length).toBe(readsBeforeBypass);
    expect((await request("/api/optional-cache")).body).toMatchObject({
      data: { user: null },
    });
    expect((await request("/api/optional-cache", "admin")).body).toMatchObject({
      data: { user: "admin" },
    });
    expect((await request("/api/optional-cache", "staff")).body).toMatchObject({
      data: { user: "staff" },
    });
    expect((await request("/api/optional-cache")).body).toMatchObject({
      data: { user: null },
    });

    expect(
      (await request("/api/cache", "admin", "GET", { "X-Late-Cache": "set" }))
        .headers,
    ).toMatchObject({
      "x-cache": "HIT",
      "cache-control": "private, no-store",
      "x-late-cache": "ran",
    });

    for (const [scenario, expectedCalls] of [
      ["condition-false", ["condition", "handler"]],
      ["empty-key", ["condition", "key", "handler"]],
    ] as const) {
      const before = [reads.mock.calls.length, writes.mock.calls.length];
      state.cacheCallbacks.length = 0;
      const skipped = await request("/api/cache-callbacks", "admin", "GET", {
        "X-Test-Cache": scenario,
      });
      expect.soft(skipped, scenario).toMatchObject({
        status: 200,
        body: { data: { user: "admin" } },
        headers: { "cache-control": "private, no-store" },
      });
      expect.soft(state.cacheCallbacks, scenario).toEqual(expectedCalls);
      expect
        .soft([reads.mock.calls.length, writes.mock.calls.length], scenario)
        .toEqual(before);
    }
    for (const cacheState of ["MISS", "HIT"]) {
      state.cacheCallbacks.length = 0;
      const cached = await request("/api/cache-callbacks", "admin");
      expect.soft(cached, cacheState).toMatchObject({
        status: 200,
        headers: {
          "x-cache": cacheState,
          "cache-control": "private, no-store",
        },
      });
      expect
        .soft(state.cacheCallbacks, cacheState)
        .toEqual(
          cacheState === "MISS"
            ? ["condition", "key", "partitionKey", "handler"]
            : ["condition", "key", "partitionKey"],
        );
    }

    let hookCacheControl = "public, max-age=600";
    app.result.app.hooks.on("response:before", () => ({
      headers: {
        "Cache-Control": hookCacheControl,
        "X-Response-Hook": "ran",
      },
    }));
    expect((await cache("admin")).headers).toMatchObject({
      "x-cache": "HIT",
      "cache-control": "private, no-store",
      "x-response-hook": "ran",
    });
    expect((await cache("hook-user")).headers).toMatchObject({
      "x-cache": "MISS",
      "cache-control": "private, no-store",
    });
    expect((await cache("hook-user")).headers["x-cache"]).toBe("HIT");
    expect(
      (await request("/api/no-identity-cache", "missing-subject")).headers,
    ).toMatchObject({
      "x-cache": "MISS",
      "cache-control": "private, no-store",
    });
    expect((await request("/api/anonymous")).headers["cache-control"]).toBe(
      hookCacheControl,
    );
    hookCacheControl = "no-store";
    const writesBeforeNoStore = writes.mock.calls.length;
    for (let index = 0; index < 2; index++) {
      const response = await cache("no-store-user");
      expect(response.headers).toMatchObject({ "x-cache": "MISS" });
      expect(response.headers["cache-control"]).toMatch(/no-store/u);
    }
    expect(writes.mock.calls.length).toBe(writesBeforeNoStore);

    const spec = await request("/openapi.json");
    expect(spec.status).toBe(200);
    expect(spec.body).toMatchObject({
      paths: {
        "/api/login": {
          get: { security: [{ bearerAuth: [] }] },
          post: { security: [] },
        },
        "/api/catalog/{id}/cost": {
          get: { security: [] },
          delete: { security: [{ bearerAuth: [] }] },
        },
        "/api/catalog/optional": {
          get: { security: [{}, { bearerAuth: [] }] },
        },
        "/api/catalog/admin": { get: { security: [{ bearerAuth: [] }] } },
        "/api/shared": {
          get: { security: [{ bearerAuth: [] }] },
          head: { security: [] },
        },
        "/api/docs-override": { get: { security: [] } },
        "/outside": { get: { security: [{ bearerAuth: [] }] } },
      },
    });
    expect(spec.body).not.toHaveProperty(["paths", "/api/hidden"]);
    expect(spec.body).not.toHaveProperty(["paths", "/api/implicit", "head"]);
    expect(resolvedPolicies[0]!.mock.calls).toHaveLength(registrations);
  });
});
