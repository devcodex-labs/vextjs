import { describe, expect, it, vi } from "vitest";
import {
  compileRouteAuthPolicy,
  validateRouteAuthConfig,
} from "../../../src/lib/route-auth-policy.js";
import { _deepMerge } from "../../../src/lib/config-loader.js";
import { projectManagedSecurity } from "../../../src/lib/openapi/managed-security.js";

describe("route auth configuration", () => {
  it.each([
    [true, "config.auth"],
    [null, "config.auth"],
    [[], "config.auth"],
    [{ middleware: "" }, "auth.middleware"],
    [{ middleware: " identity " }, "auth.middleware"],
    [{ middleware: "identity", enabled: true }, "auth.enabled"],
    [{ middleware: "identity", routes: [] }, "auth.routes"],
    [{ middleware: "identity", routes: undefined }, "auth.routes"],
    [{ middleware: "identity", exclude: undefined }, "auth.exclude"],
    [{ middleware: "identity", exclude: [null] }, "auth.exclude[0]"],
    [
      { middleware: "identity", routes: [{ path: "/", method: "GET" }] },
      "auth.routes[0].method",
    ],
    [
      { middleware: "identity", routes: [{ path: "/", methods: [] }] },
      "auth.routes[0].methods",
    ],
    [
      { middleware: "identity", routes: [{ path: "/", methods: undefined }] },
      "auth.routes[0].methods",
    ],
    [
      { middleware: "identity", routes: [{ path: "/", methods: ["TRACE"] }] },
      "auth.routes[0].methods[0]",
    ],
  ])("rejects %j at the relevant config field", (value, location) => {
    expect(() => validateRouteAuthConfig(value)).toThrow(location);
  });

  it.each([
    "",
    " api",
    "api",
    "/api//x",
    "/./x",
    "/a/../x",
    "/a\\b",
    "/api?x",
    "/x#y",
    "/%2f",
    "/(a)",
    "/x/*",
    "/x/**/y",
    "/x/[id]",
    "/x/{id}",
    "/x/:1",
    "/x/:user-id",
    "GET /api",
    "/api/ ",
    /api/,
    () => "/api",
  ])("rejects invalid selector %j", (path) => {
    expect(() =>
      validateRouteAuthConfig({ middleware: "identity", routes: [path] }),
    ).toThrow("auth.routes[0]");
  });

  it("preserves opt-out, root-only matching and merged lists", () => {
    expect(compileRouteAuthPolicy(undefined, vi.fn())).toBeUndefined();
    expect(compileRouteAuthPolicy(false, vi.fn())).toBeUndefined();
    const warn = vi.fn();
    const config = {
      auth: {
        middleware: "identity",
        routes: ["/api/**"],
        exclude: ["/api/login"],
      },
    };
    const override = _deepMerge(config, {
      auth: { routes: ["/"], exclude: [] },
    });
    expect(override.auth).toEqual({
      middleware: "identity",
      routes: ["/"],
      exclude: [],
    });
    const root = compileRouteAuthPolicy(override.auth, warn)!;
    expect(root.resolve("GET", "/", undefined)).toBe(true);
    expect(root.resolve("GET", "/api", undefined)).toBeUndefined();
    expect(_deepMerge(config, { auth: false }).auth).toBe(false);
    const disabled = _deepMerge(config, { auth: false });
    expect(() =>
      validateRouteAuthConfig(
        _deepMerge(disabled, { auth: { exclude: [] } }).auth,
      ),
    ).toThrow("auth.middleware");
    expect(
      compileRouteAuthPolicy({ middleware: "identity" }, warn)?.resolve(
        "GET",
        "/api",
        undefined,
      ),
    ).toBe(true);
    expect(
      compileRouteAuthPolicy(
        { middleware: "identity", exclude: ["/api"] },
        warn,
      )?.resolve("GET", "/api", undefined),
    ).toBe(false);
  });

  it("uses case-folded, segment-bounded templates and the same union/difference in either order", () => {
    const routes = [
      "/API/**",
      "/api/catalog/:id/cost",
      { path: "/**", methods: ["PaTcH"] },
    ];
    const exclude = [
      { path: "/api/catalog/**", methods: ["get", "GET"] },
      "/api/login/",
      { path: "/outside", methods: ["GET"] },
    ];
    for (const selected of [routes, [...routes].reverse()]) {
      for (const removed of [exclude, [...exclude].reverse()]) {
        const policy = compileRouteAuthPolicy(
          { middleware: "identity", routes: selected, exclude: removed },
          vi.fn(),
        )!;
        for (const method of [
          "GET",
          "POST",
          "PUT",
          "PATCH",
          "DELETE",
          "HEAD",
          "OPTIONS",
        ]) {
          expect(
            policy.resolve(method, "/API/catalog/:id/cost/", undefined),
          ).toBe(method !== "GET");
        }
        expect(policy.resolve("GET", "/api", undefined)).toBe(true);
        expect(policy.resolve("GET", "/api2", undefined)).toBeUndefined();
        expect(policy.resolve("GET", "/outside", undefined)).toBeUndefined();
        expect(policy.resolve("PATCH", "/outside", undefined)).toBe(true);
        expect(policy.resolve("PATCH", "/", undefined)).toBe(true);
        expect(policy.resolve("HEAD", "/api/login", undefined)).toBe(false);
        expect(policy.resolve("GET", "/api/catalog/:id/cost", true)).toBe(true);
        expect(policy.resolve("GET", "/api/catalog/:id/cost", false)).toBe(
          false,
        );
        const optional = Object.freeze({
          required: false,
          permissions: ["read"],
        });
        expect(policy.resolve("GET", "/api/catalog/:id/cost", optional)).toBe(
          optional,
        );
      }
    }
  });

  it("locates unused and overridden methods without changing effective protection", () => {
    const warn = vi.fn();
    const policy = compileRouteAuthPolicy(
      {
        middleware: "identity",
        routes: [
          { path: "/api/**", methods: ["GET", "HEAD"] },
          "/api/**",
          "/missing",
        ],
        exclude: [
          { path: "/api/public", methods: ["GET"] },
          { path: "/outside", methods: ["GET"] },
        ],
      },
      warn,
    )!;
    policy.resolve("GET", "/api/public", undefined);
    policy.resolve("GET", "/api/private", undefined);
    policy.resolve("GET", "/outside", undefined);
    policy.resolve("HEAD", "/api/private", false);
    policy.reportDiagnostics();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/routes\[1\].*duplicates.*routes\[0\].*GET/),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /routes\[0\].*partly.*GET \/api\/public.*exclude\[0\]/,
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /routes\[0\].*fully.*HEAD \/api\/private.*explicit route auth/,
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/routes\[2\].*matches no registered route/),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/exclude\[1\].*GET \/outside.*outside auth.routes/),
    );
  });

  it("reports repeated methods and unused root scopes with configuration locations", () => {
    const warn = vi.fn();
    const policy = compileRouteAuthPolicy(
      {
        middleware: "identity",
        routes: [{ path: "/**", methods: ["get", "GET"] }],
      },
      warn,
    )!;
    policy.reportDiagnostics();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/routes\[0\]\.methods\[1\].*duplicates GET/),
    );
    expect(warn).toHaveBeenCalledWith(
      'config.auth.routes[0] matches no registered route at "/**" for GET.',
    );
  });

  it("diagnoses precise parameter renames without treating parameters as glob segments", () => {
    const warn = vi.fn();
    const policy = compileRouteAuthPolicy(
      {
        middleware: "identity",
        routes: ["/org/:orgId/**", "/users/:id", "/docs/**"],
      },
      warn,
    )!;
    expect(policy.resolve("GET", "/org/:orgId", undefined)).toBe(true);
    expect(policy.resolve("GET", "/org/:orgId/users/:user", undefined)).toBe(
      true,
    );
    expect(policy.resolve("GET", "/org/me", undefined)).toBeUndefined();
    expect(policy.resolve("GET", "/docs/*path", undefined)).toBe(true);
    expect(policy.resolve("GET", "/users/me", undefined)).toBeUndefined();
    expect(() =>
      policy.resolve("GET", "/org/:tenant/settings", undefined),
    ).toThrow(/routes\[0\].*parameter.*\/org\/:tenant/);
    expect(() => policy.resolve("POST", "/users/:uid", undefined)).toThrow(
      /routes\[1\].*parameter.*\/users\/:uid/,
    );
    expect(policy.resolve("GET", "/users/:uid", false)).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/parameter names.*\/users\/:uid/),
    );
  });
});

describe("managed OpenAPI security", () => {
  const identity = { name: "identity", source: "apiKey" as const };
  const config = {
    guardSecurityMap: { identity: "key" },
    securitySchemes: {
      key: {
        type: "apiKey" as const,
        in: "header" as const,
        name: "X-Api-Key",
      },
    },
  };
  const route = "GET /private";
  it("preserves explicit and anonymous security and maps optional and required identities", () => {
    const warn = vi.fn();
    expect(
      projectManagedSecurity({ auth: false }, undefined, {}, route, warn),
    ).toEqual([]);
    expect(
      projectManagedSecurity({ auth: true }, identity, config, route, warn),
    ).toEqual([{ key: [] }]);
    expect(
      projectManagedSecurity(
        { auth: { required: false } },
        identity,
        config,
        route,
        warn,
      ),
    ).toEqual([{}, { key: [] }]);
    expect(
      projectManagedSecurity(
        { auth: { required: false, scopes: ["read"] } },
        identity,
        config,
        route,
        warn,
      ),
    ).toEqual([{ key: [] }]);
    expect(
      projectManagedSecurity(
        {
          auth: { security: [{ key: [], other: ["read"] }] },
          docs: { security: [] },
        },
        identity,
        config,
        route,
        warn,
      ),
    ).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("GET /private OpenAPI security override"),
    );
    expect(
      projectManagedSecurity(
        { auth: true },
        { name: "identity" },
        {},
        route,
        warn,
      ),
    ).toEqual([{ bearerAuth: [] }]);
  });

  it("rejects non-Bearer defaults and undefined mappings", () => {
    expect(() =>
      projectManagedSecurity({ auth: true }, identity, {}, route, vi.fn()),
    ).toThrow(/GET \/private.*guardSecurityMap.*apiKey/);
    expect(() =>
      projectManagedSecurity(
        { auth: true },
        identity,
        { guardSecurityMap: { identity: "missing" } },
        route,
        vi.fn(),
      ),
    ).toThrow(/GET \/private.*missing security scheme "missing"/);
    expect(() =>
      projectManagedSecurity(
        { auth: true },
        identity,
        { guardSecurityMap: { identity: "bearerAuth" } },
        route,
        vi.fn(),
      ),
    ).toThrow(/bearerAuth.*does not describe/);
    const session = { name: "session", source: "session" as const };
    const cookie = {
      guardSecurityMap: { session: "sessionCookie" },
      securitySchemes: {
        sessionCookie: {
          type: "apiKey" as const,
          in: "cookie" as const,
          name: "sid",
        },
      },
    };
    expect(
      projectManagedSecurity({ auth: true }, session, cookie, route, vi.fn()),
    ).toEqual([{ sessionCookie: [] }]);
  });
});
