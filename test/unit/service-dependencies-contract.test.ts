import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { transform } from "esbuild";
import { collectServiceDependencies } from "../../src/lib/service-dependencies.js";
import { analyzeServiceDependencies } from "../../src/tooling/diagnostics/service-deps.js";
import { createApp, DEFAULT_CONFIG } from "../../src/lib/app.js";
import { loadServices } from "../../src/lib/service-loader.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
const collect = (source: string) =>
  collectServiceDependencies(
    source,
    "service.ts",
    "a",
    new Set(["a", "b", "payment.stripe"]),
  );

describe("service injection binding contract", () => {
  it.each([false, true])(
    "checks loaded service facades without hiding cycles (cycle=%s)",
    async (cycle) => {
      const root = await mkdtemp(join(tmpdir(), "vext-service-facade-"));
      roots.push(root);
      await mkdir(join(root, "services"), { recursive: true });
      await mkdir(join(root, "features"), { recursive: true });
      await writeFile(join(root, "package.json"), '{"type":"module"}');
      await writeFile(
        join(root, "services", "a.js"),
        'export { default } from "../features/a.js";',
      );
      await writeFile(
        join(root, "features", "a.js"),
        "export default class A { constructor(app) { this.app = app; } run() { return this.app.services.b.run(); } }",
      );
      await writeFile(
        join(root, "services", "b.js"),
        cycle
          ? "export default class B { constructor(app) { this.app = app; } run() { return this.app.services.a.run(); } }"
          : "export default class B { run() { return 42; } }",
      );
      const { app } = createApp(DEFAULT_CONFIG);
      const warn = vi.spyOn(app.logger, "warn");
      if (cycle)
        await expect(
          loadServices(app, join(root, "services"), { rootDir: root }),
        ).rejects.toThrow(/Circular dependency/);
      else {
        await loadServices(app, join(root, "services"), { rootDir: root });
        expect((app.services.a as { run(): number }).run()).toBe(42);
      }
      expect(warn.mock.calls.flat().join(" ")).not.toContain("incomplete");
    },
  );

  it.each([
    "export default class A { constructor(private application: any) {} run() { return this.application.services.b.run(); } }",
    "export default class A { constructor(application) { this.backend = application; } run() { const alias = this.backend; return alias.services.b.run(); } }",
    "export default function A(application) { this.run = () => application.services.b.run(); }",
    "export default class A { constructor(private api: any) {} run = () => this.api.services.b.run(); }",
  ])("tracks injected app aliases: %s", async (source) => {
    expect([...collect(source).dependencies]).toEqual(["b"]);
    expect(collect(source).incomplete).toBe(false);
    const compiled = await transform(source, {
      loader: "ts",
      format: "cjs",
      target: "node20",
    });
    expect([...collect(compiled.code).dependencies]).toEqual(["b"]);
    expect(collect(compiled.code).incomplete).toBe(false);
  });

  it.each([
    "export default class A { run() { const app = { services: { b: 1 } }; return app.services.b; } }",
    "export default class A { constructor(app) { this.app = app; } run() { const app = { services: { b: 1 } }; return app.services.b; } }",
    "/* app.services.b.run() */ export default class A { run() { return 'this.app.services.b.run()'; } }",
  ])(
    "does not invent a dependency from unrelated names or text: %s",
    (source) => {
      expect([...collect(source).dependencies]).toEqual([]);
      expect(collect(source).incomplete).toBe(false);
    },
  );

  it.each([
    "export default class A { constructor(app) { this.app = app; } run(name) { return this.app.services[name]; } }",
    "export default class A { run(app) { return app.services.b; } }",
    "export default class A { constructor(app) { this.app = app; } run() { function nested() { return this.app.services.b; } return nested(); } }",
    "export default class A { constructor(app) { app = other; this.app = app; } run() { return this.app.services.b; } }",
    "export default class A { constructor(app) { wireServices(app); } }",
    "import ExternalService from './external.js'; export default ExternalService;",
  ])("keeps unsupported or dynamic provenance incomplete: %s", (source) => {
    expect(collect(source).incomplete).toBe(true);
    expect([...collect(source).dependencies]).toEqual([]);
  });

  it("resolves a namespace prefix with a statically known bracket key", () => {
    const result = collect(
      'export default class A { constructor(app) { this.api = app; } run() { return this.api.services["payment"].stripe.charge(); } }',
    );
    expect([...result.dependencies]).toEqual(["payment.stripe"]);
    expect(result.incomplete).toBe(false);
  });

  it.each(["local-object", "comment", "renamed-cycle", "ordinary"])(
    "runtime Loader and Doctor agree for %s",
    async (kind) => {
      const root = await mkdtemp(join(tmpdir(), "vext-service-binding-"));
      roots.push(root);
      const directory = join(root, "src/services");
      await mkdir(directory, { recursive: true });
      await writeFile(join(root, "package.json"), '{"type":"module"}');
      for (const [key, dependency] of [
        ["a", "b"],
        ["b", "a"],
      ]) {
        const source =
          kind === "local-object"
            ? `export default class Service { run() { const app = { services: { ${dependency}: { value: 42 } } }; return app.services.${dependency}.value; } }`
            : kind === "comment"
              ? `/* app.services.${dependency}.run() */ export default class Service { run() { return 42; } }`
              : `export default class Service { constructor(application) { this.application = application; } run() { return ${kind === "ordinary" && key === "b" ? "42" : `this.application.services.${dependency}.run()`}; } }`;
        await writeFile(join(directory, `${key}.mjs`), source);
      }
      const report = await analyzeServiceDependencies(root);
      const { app } = createApp(DEFAULT_CONFIG);
      const warn = vi.spyOn(app.logger, "warn");
      if (kind === "renamed-cycle") {
        expect(report.diagnostics.some((item) => item.level === "error")).toBe(
          true,
        );
        await expect(
          loadServices(app, directory, { rootDir: root }),
        ).rejects.toThrow(/Circular dependency/);
      } else {
        expect(report.diagnostics.some((item) => item.level === "error")).toBe(
          false,
        );
        await loadServices(app, directory, { rootDir: root });
        expect((app.services.a as { run(): number }).run()).toBe(42);
      }
      expect(report.incompleteFiles).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    },
  );
});

describe("same-module service helpers", () => {
  const service = (helper: string, call = "readScene(this.app, name)") =>
    `${helper}
    export default class A {
      constructor(private app: any) {}
      run(name: string) { return ${call}; }
    }`;

  it.each([
    [
      "function readScene(app, name) { return app.remoteConfig.storage.scenes[name] }",
      false,
      [],
    ],
    ["const readScene = (app, name) => app.config[name]", false, []],
    ["function readScene(app) { return app.services.b.run() }", false, ["b"]],
    [
      "function readScene(app) { return app.services['payment'].stripe.charge() }",
      false,
      ["payment.stripe"],
    ],
    ["function readScene(app, name) { return app.services[name] }", true, []],
    ["function readScene(app) { return other(app) }", true, []],
    ["function readScene(app) { return readScene(app) }", true, []],
    ["function readScene(app) { return app }", true, []],
    ["function readScene(app) { return app[name] }", true, []],
    ["function readScene(app) { app = other; return app.config }", true, []],
    [
      "function readScene(app) { return app.config } readScene = other",
      true,
      [],
    ],
    ["const readScene = custom((app) => app.config, 'readScene')", true, []],
    ["import { readScene } from './other.js'", true, []],
  ] as const)("resolves only proven calls: %s", (helper, incomplete, edges) => {
    const result = collect(service(helper));
    expect(result.incomplete).toBe(incomplete);
    expect([...result.dependencies]).toEqual(edges);
  });

  it.each([
    [
      "const {remoteConfig} = this.app; return read(remoteConfig)",
      "app.services.b.run()",
      [],
      false,
    ],
    [
      "const {services: s} = this.app; return read(s)",
      "app.b.run()",
      ["b"],
      false,
    ],
    ["return read(this.app.services as any)", "app.b.run()", ["b"], false],
    ["return read(this.app)", "app.services.b.run({})", ["b"], true],
    [
      "return read(this.app)",
      "app.services.b.run(app.remoteConfig.foo)",
      ["b"],
      true,
    ],
    [
      "const local = (value) => value.services.b.run(); return local(this.app)",
      "app.config",
      ["b"],
      false,
    ],
    [
      "const {[name]: dynamic} = this.app; return read(dynamic)",
      "app.services.b.run()",
      [],
      true,
    ],
  ] as const)(
    "tracks projections without inventing app aliases: %s / %s",
    async (body, expr, edges, incomplete) => {
      const source = `function read(app) { return ${expr} }
    export default class A {constructor(private app: any) {} run(name) { ${body} }}`;
      const cjs = await transform(source, {
        loader: "ts",
        format: "cjs",
        minify: false,
        keepNames: true,
      });
      for (const input of [source, cjs.code]) {
        const result = collect(input);
        expect([...result.dependencies]).toEqual(edges);
        expect(result.incomplete).toBe(incomplete);
      }
    },
  );

  it("resolves service namespace arguments without guessing shadowed callees", () => {
    const helper = "function readScene(services) { return services.b.run() }";
    const result = collect(service(helper, "readScene(this.app.services)"));
    expect(result.incomplete).toBe(false);
    expect([...result.dependencies]).toEqual(["b"]);
    const shadowed = collect(
      service(helper, "((readScene) => readScene(this.app))(name)"),
    );
    expect(shadowed.incomplete).toBe(true);
    expect([...shadowed.dependencies]).toEqual([]);
  });

  it.each([false, true])(
    "retains keepNames arrow helpers after CJS compilation (minify=%s)",
    async (minify) => {
      const root = await mkdtemp(join(tmpdir(), "vext-helper-arrow-"));
      roots.push(root);
      const dir = join(root, "services");
      await mkdir(dir);
      const code = service("const readScene = (app) => app.services.b.run()");
      for (const [key, src] of Object.entries({
        a: code,
        b: service("", "this.app.services.a.run()"),
      })) {
        const js = await transform(src, {
          loader: "ts",
          format: "cjs",
          minify,
          keepNames: true,
        });
        await writeFile(join(dir, key + ".js"), js.code);
      }
      const { app } = createApp(DEFAULT_CONFIG);
      await expect(loadServices(app, dir, { rootDir: root })).rejects.toThrow(
        /Circular dependency/,
      );
    },
  );

  it.each([false, true])(
    "blocks a helper cycle in typegen and loaded CJS (minify=%s)",
    async (minify) => {
      const root = await mkdtemp(join(tmpdir(), "vext-helper-cycle-"));
      roots.push(root);
      const dir = join(root, "src/services");
      const out = join(root, "dist/services");
      await mkdir(dir, { recursive: true });
      await mkdir(out, { recursive: true });
      await writeFile(join(root, "package.json"), '{"type":"commonjs"}');
      for (const [key, code] of Object.entries({
        a: service("function readScene(app) { return app.services.b.run({}) }"),
        b: service("", "this.app.services.a.run()"),
      })) {
        await writeFile(join(dir, key + ".ts"), code);
        await writeFile(
          join(out, key + ".js"),
          (
            await transform(code, {
              loader: "ts",
              format: "cjs",
              minify,
              target: "node20",
              keepNames: true,
            })
          ).code,
        );
      }
      const report = await analyzeServiceDependencies(root);
      expect(report.diagnostics).toContainEqual(
        expect.objectContaining({
          level: "error",
          relatedKeys: ["a", "b", "a"],
        }),
      );
      const { app } = createApp(DEFAULT_CONFIG);
      await expect(loadServices(app, out, { rootDir: root })).rejects.toThrow(
        /Circular dependency/,
      );
    },
  );
});
