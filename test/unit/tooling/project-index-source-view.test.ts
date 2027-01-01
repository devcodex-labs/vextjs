import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runLocalTsc } from "../../../src/cli/utils/local-tsc.js";
import {
  buildProjectIndex,
  buildProjectIndexFromSourceView,
  isAppExtensionHint,
} from "../../../src/tooling/project-index/index.js";
import {
  analyzeServiceDependencies,
  analyzeIndexedServiceDependencies,
} from "../../../src/tooling/diagnostics/service-deps.js";
import { collectProjectSources } from "../../../src/tooling/project-index/source-input.js";
import {
  createSourceView,
  overlaySourceView,
} from "../../../src/tooling/source-view/view.js";
import {
  createTypegenDrafts,
  runTypegen,
} from "../../../src/tooling/typegen/index.js";

const roots: string[] = [];

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vext-index-source-"));
  roots.push(root);
  return root;
}

function write(root: string, file: string, source: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, source);
}

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  for (const root of roots.splice(0)) {
    const real = fs.realpathSync.native(root);
    expect(path.dirname(real)).toBe(fs.realpathSync.native(os.tmpdir()));
    expect(path.basename(real).startsWith("vext-index-source-")).toBe(true);
    fs.rmSync(real, { recursive: true, force: true });
  }
});

describe("project index source views", () => {
  it.each([
    [
      "factory.ts",
      'import { make } from "third-party"; export default make();',
      "package-factory",
    ],
    [
      "factory.ts",
      'import { make as factory } from "@scope/package/subpath"; export default factory();',
      "package-factory",
    ],
    [
      "factory.js",
      'import factory from "workspace-style"; export default factory();',
      "package-factory",
    ],
    [
      "factory.ts",
      'import type factory from "pkg"; export default factory();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import { type factory } from "pkg"; export default factory();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import factory from "pkg"; const factory = () => ({}); export default factory();',
      "ambiguous-factory-binding",
    ],
    [
      "factory.ts",
      'import factory from "pkg"; ({ factory } = override); export default factory();',
      "ambiguous-factory-binding",
    ],
    [
      "factory.ts",
      'import factory from "pkg"; export default enabled ? factory() : {};',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import factory from "pkg"; export default factory?.();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import * as pkg from "pkg"; export default pkg["factory"]();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import factory from "./local.js"; export default factory();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      'import factory from "#alias"; export default factory();',
      "opaque-plugin-export",
    ],
    [
      "factory.ts",
      "const factory = () => ({}); export default factory();",
      "opaque-plugin-export",
    ],
    ["factory.ts", "export default unboundFactory();", "opaque-plugin-export"],
  ])(
    "records the projection reason from sealed syntax (%s, %s)",
    (file, source, reason) => {
      const root = fixture();
      const relative = `src/plugins/${file}`;
      const view = createSourceView({
        roots: [{ id: "project", realPath: root, kind: "service" }],
        rolePolicyVersion: "test-project-roots-v1",
        files: [
          {
            rootId: "project",
            path: relative,
            role: "plugin",
            bytes: Buffer.from(source),
          },
        ],
      });
      const index = buildProjectIndexFromSourceView(root, view);
      const filePath = path.join(root, relative);
      expect(index.appExtensionIncompleteFiles).toEqual([filePath]);
      expect(index.appExtensionProjectionReasons?.get(filePath)).toEqual(
        new Set([reason]),
      );
      expect(index.appExtensions).toEqual([]);
    },
  );

  it("uses AST keys for nested declarations and actual lifecycle registrations only", async () => {
    const root = fixture();
    write(
      root,
      "src/plugins/probe.ts",
      `
import { defineAppExtensions as declare, definePlugin as plugin } from "vextjs";
// export const appExtensions = defineAppExtensions<{ fake: string }>();
export const appExtensions = declare<{ nested: { data: { count: number } }; after: string }>();
function setup(app) { app.extend("outside", 1); }
export default plugin({ name: "probe", setup(app) {
  const value = { text: "fakeMethod() { app.extend('imaginary', false) }" };
  app.extend("actual", value);
} });`,
    );
    const index = await buildProjectIndex(root);
    expect(index.appExtensions.map((item) => item.propertyKey)).toEqual([
      "actual",
      "after",
      "nested",
    ]);
    expect(
      index.appExtensions.find((item) => item.propertyKey === "actual")
        ?.inferredTypeText,
    ).toBe("{ text: string; }");
    expect(index.appExtensionIncompleteFiles).toEqual([]);
  });

  it("keeps conditional/computed registration incomplete without executing plugin code", async () => {
    const root = fixture();
    const file = "src/plugins/dynamic.ts";
    write(
      root,
      file,
      `import { definePlugin } from "vextjs";
throw new Error("must not execute");
export default definePlugin({ name: "dynamic", setup(app) {
  if (process.env.EXTRA) app.extend("conditional", true);
  app.extend(process.env.KEY, 1);
} });`,
    );
    const index = await buildProjectIndex(root);
    expect(index.appExtensionIncompleteFiles).toEqual([path.join(root, file)]);
    expect(index.appExtensions).toEqual([
      expect.objectContaining({
        propertyKey: "conditional",
        confidence: "low",
        inferredTypeText: "unknown",
        optional: true,
      }),
    ]);
  });

  it("preserves explicit property and method modifiers and suppresses same-plugin inference for those keys", async () => {
    const root = fixture();
    write(
      root,
      "src/plugins/projection.ts",
      `
      import { defineAppExtensions, definePlugin } from "vextjs";
      interface Remote { readonly id: string }
      declare const someKey: string;
      export const appExtensions = defineAppExtensions<{
        readonly remoteConfig?: Remote;
        refresh?(): void;
        ["non-standard"]?: Remote | undefined;
        42?: string;
        "73"?: number | undefined;
      }>();
      export default definePlugin({ name: "projection", setup(app) {
        // @ts-expect-error The explicit declaration rejects the inferred boolean value.
        app.extend("remoteConfig", false);
        app.extend(someKey, 1);
      } });
    `,
    );
    const index = await buildProjectIndex(root);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    const generated = draft.files[0]!.content;
    expect(generated).toContain(
      'readonly remoteConfig?: Required<typeof import("../../src/plugins/projection.js").appExtensions>["remoteConfig"];',
    );
    expect(generated).toContain(
      'refresh?: Required<typeof import("../../src/plugins/projection.js").appExtensions>["refresh"];',
    );
    expect(generated).toContain('"non-standard"?: Required<');
    expect(generated).toContain('"42"?: Required<');
    expect(generated).toContain('"73"?: Required<');
    expect(generated).not.toContain("VextAppGetterFallbacks");
    expect(draft.complete).toBe(false);
    expect(index.appExtensionProjectionReasons?.values().next().value).toEqual(
      new Set(["dynamic-app-extension"]),
    );

    const repo = process.cwd();
    const nodeModules = path.join(root, "node_modules");
    fs.mkdirSync(nodeModules);
    fs.symlinkSync(repo, path.join(nodeModules, "vextjs"), "junction");
    fs.symlinkSync(
      path.join(repo, "node_modules/typescript"),
      path.join(nodeModules, "typescript"),
      "junction",
    );
    write(root, "package.json", '{"type":"module"}');
    const generatedFile = path.relative(root, draft.files[0]!.filePath);
    write(root, generatedFile, generated);
    write(
      root,
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          module: "NodeNext",
          target: "ES2022",
          strict: true,
          exactOptionalPropertyTypes: true,
          skipLibCheck: false,
          types: ["node"],
          typeRoots: [path.join(repo, "node_modules/@types")],
        },
        files: [generatedFile, "consumer.ts"],
      }),
    );
    write(
      root,
      "consumer.ts",
      `
      import type { VextApp } from "vextjs";
      declare const app: VextApp;
      const numeric: string | undefined = app[42];
      const quotedNumeric: number | undefined = app["73"];
      const id: string | undefined = app.remoteConfig?.id;
      app.refresh?.();
      // @ts-expect-error The method may be absent.
      app.refresh();
      // @ts-expect-error Numeric key 42 does not accept an explicit undefined.
      app["42"] = undefined;
      app[42] = "active";
      app[73] = 1;
      app["73"] = undefined;
      // @ts-expect-error A quoted numeric key still has a numeric value type.
      app[73] = "wrong";
      app["non-standard"] = { id: "ready" };
      app["non-standard"] = undefined;
      // @ts-expect-error The optional extension is readonly.
      app.remoteConfig = { id: "changed" };
    `,
    );
    const compiled = await runLocalTsc(root, { pretty: false });
    expect(compiled.exitCode, compiled.output).toBe(0);
  });

  it.each(["js", "ts"])(
    "projects an adjacent getter placeholder with scoped forwarding in %s",
    async (extension) => {
      const root = fixture();
      const file = `src/plugins/projection.${extension}`;
      const parameters =
        extension === "ts" ? "key: string, value: unknown" : "key, value";
      const cast = extension === "ts" ? " as typeof app" : "";
      const plugin = `
      import { definePlugin } from "vextjs";
      import makePlugin from "infrastructure";
      export default definePlugin({ name: "projection", async setup(app, context) {
        const snapshots = new Map();
        for (const group of app.config.groups) {
          const scopedApp = Object.create(app, { extend: { value(${parameters}) {
            if (key === "remoteConfig") snapshots.set(group, value);
            else app.extend(key, value);
          } } })${cast};
          await makePlugin(group).setup(scopedApp, context);
        }
        if (!snapshots.size) return;
        const merged = combine(snapshots);
        app.extend("remoteConfig", undefined);
        Object.defineProperty(app, "remoteConfig", { get() { return merged; } });
      } });
    `;
      write(root, file, plugin);
      const index = await buildProjectIndex(root);
      const options = {
        generateAppExtensions: true,
        generateServices: false,
        writeManifest: true,
      };
      const draft = createTypegenDrafts(index, options);
      expect(draft.files[0]!.content).toContain(
        'interface VextAppGetterFallbacks {\n  remoteConfig?: unknown;\n}\n\ndeclare module "vextjs" {\n  interface VextApp extends VextAppGetterFallbacks {\n  }',
      );
      expect(draft.complete).toBe(false);
      expect(
        index.appExtensionProjectionIssues?.get(path.join(root, file)),
      ).toEqual([
        expect.objectContaining({
          reason: "dynamic-app-extension",
          detail: "dynamic-key",
        }),
        expect.objectContaining({
          reason: "low-confidence-app-extension",
          detail: "getter",
          propertyKey: "remoteConfig",
        }),
      ]);
      const manifest = JSON.parse(draft.manifest!.content);
      expect(manifest.appExtensions).toEqual([
        {
          propertyKey: "remoteConfig",
          inferredTypeText: "unknown",
          pluginRelativePaths: [file],
          sourceKinds: ["setup"],
          confidence: "low",
          conflict: false,
        },
      ]);
      expect(createTypegenDrafts(index, options)).toEqual(draft);

      if (extension === "ts") {
        write(
          root,
          file,
          plugin.replace(
            "import { definePlugin }",
            "import { defineAppExtensions, definePlugin }",
          ) +
            "export const appExtensions = defineAppExtensions<{ readonly remoteConfig?: Record<string, any> }>();",
        );
        const explicit = await buildProjectIndex(root);
        const declared = createTypegenDrafts(explicit, options);
        expect(declared.files[0]!.content).toContain(
          "readonly remoteConfig?: Required<",
        );
        expect(declared.files[0]!.content).not.toContain(
          "VextAppGetterFallbacks",
        );
        expect(declared.complete).toBe(false);
        expect(
          explicit.appExtensionProjectionReasons?.get(path.join(root, file)),
        ).toEqual(new Set(["dynamic-app-extension"]));
      } else {
        write(
          root,
          "src/plugins/second.js",
          'export default { setup(app) { app.extend("remoteConfig", 42); } };',
        );
        const conflict = createTypegenDrafts(
          await buildProjectIndex(root),
          options,
        );
        expect(conflict.files[0]!.content).toContain("remoteConfig: unknown;");
        expect(conflict.files[0]!.content).not.toContain(
          "VextAppGetterFallbacks",
        );
        expect(conflict.warnings[0]).toContain(
          'Conflicting inferred types for app.extend("remoteConfig")',
        );
      }
    },
  );

  it.each([
    [
      "recursive registration",
      "relay(ctx.dynamicKey, transform(value));",
      false,
    ],
    ["passed self-reference", "save(relay);", false],
    ["returned self-reference", "return relay;", false],
    ["ordinary named function", "save(value);", true],
    ["shadowed name", "const relay = save; relay(value);", true],
  ] as const)(
    "classifies a named forwarding method with %s",
    async (_, intercept, hint) => {
      const root = fixture();
      const file = "src/plugins/named-forwarder.js";
      write(
        root,
        file,
        `
      import make from "pkg";
      export default { async setup(app, ctx) {
        const scoped = Object.create(app, { extend: { value: function relay(key, value) {
          if (key === "special") { ${intercept} }
          else app.extend(key, value);
        } } });
        await make().setup(scoped, ctx);
      } };
    `,
      );
      const index = await buildProjectIndex(root);
      const issues = index.appExtensionProjectionIssues?.get(
        path.join(root, file),
      );
      expect(issues).toEqual([
        expect.objectContaining({
          reason: "dynamic-app-extension",
          detail: "dynamic-key",
        }),
      ]);
      expect(issues?.map(isAppExtensionHint)).toEqual([hint]);
    },
  );

  it.each([
    ["adjacent spread", "", true],
    ["unused local data", "const unused = { enabled: false };", true],
    [
      "factory configuration",
      "const options = index === 0 ? { naming: { group, enabled: true } } : { naming: undefined };",
      true,
    ],
    [
      "multiple local constants",
      "const primary = index === 0; const options = { primary };",
      true,
    ],
    ["proxy alias", "const options = scoped;", false],
    [
      "proxy captured in a closure",
      "const options = { getProxy: () => scoped };",
      false,
    ],
    ["receiver alias", "const options = app;", false],
    ["setup context alias", "const options = ctx;", false],
    ["provider binding alias", "const options = make;", false],
    ["call that receives the proxy", "const options = prepare(scoped);", false],
    ["call with unknown effects", "const options = prepare();", false],
    [
      "assignment in an initializer",
      "const options = (overrides.enabled = true);",
      false,
    ],
    ["unproven spread", "const options = { ...overrides };", false],
    ["unproven member read", "const options = overrides.naming;", false],
    [
      "accessor definition",
      "const options = { get naming() { return true; } };",
      false,
    ],
    ["computed key", "const options = { [group]: true };", false],
    ["destructuring", "const { naming: options } = overrides;", false],
    ["standalone mutation", "overrides.enabled = true;", false],
    ["control flow", "if (group) return;", false],
    ["async interval", "const options = await prepare();", false],
    ["mutable declaration", "let options = {};", false],
    [
      "setup in another scope",
      "const options = {}; { await make({ ...options }).setup(scoped, ctx); }",
      false,
    ],
  ] as const)(
    "classifies interposed proxy configuration with %s",
    async (_, interposed, hint) => {
      const root = fixture();
      const file = "src/plugins/configured-forwarder.ts";
      const options = interposed.includes("options =")
        ? "options"
        : "overrides";
      write(
        root,
        file,
        `
      import make from "pkg";
      export default { async setup(app, ctx) {
        const snapshots = new Map();
        const overrides = { enabled: false };
        await Promise.all(["a", "b"].map(async (group, index) => {
          const scoped = Object.create(app, { extend: { value(key, value) {
            if (key === "special") snapshots.set(group, value);
            else app.extend(key, value);
          } } });
          ${interposed}
          ${interposed.includes(".setup(") ? "" : `await make({ ...overrides, ...${options} }).setup(scoped, ctx);`}
        }));
        if (!snapshots.size) return;
        app.extend("special", undefined);
        Object.defineProperty(app, "special", { get() { return snapshots; } });
      } };
    `,
      );
      const index = await buildProjectIndex(root);
      const issues =
        index.appExtensionProjectionIssues?.get(path.join(root, file)) ?? [];
      expect(
        issues
          .filter((issue) => issue.detail === "dynamic-key")
          .map(isAppExtensionHint),
      ).toEqual([hint]);
      expect(
        createTypegenDrafts(index, {
          generateAppExtensions: true,
          generateServices: false,
          writeManifest: true,
        }).complete,
      ).toBe(false);
    },
  );

  it.each([
    ["nested callback", "else app.extend(label, payload);", "", true],
    [
      "local provider",
      "else return app.extend(label, payload);",
      "local",
      true,
    ],
    [
      "intercept then return",
      "if (label === 'intercepted') { snapshots.set(group, payload); return; } app.extend(label, payload);",
      "early",
      true,
    ],
    [
      "unconditional function",
      "return app.extend(label, payload);",
      "function",
      true,
    ],
    ["unconditional arrow", "app.extend(label, payload);", "arrow", true],
    ["changed key", "else app.extend(label + group, payload);", "", false],
    ["changed value", "else app.extend(label, transform(payload));", "", false],
    [
      "reassigned value",
      "else { payload = transform(payload); app.extend(label, payload); }",
      "",
      false,
    ],
    [
      "property mutation",
      "else { payload.count++; app.extend(label, payload); }",
      "",
      false,
    ],
    ["swapped arguments", "else app.extend(payload, label);", "", false],
    [
      "shadowed parameter",
      "else { const label = group; app.extend(label, payload); }",
      "",
      false,
    ],
    ["shadowed provider", "else app.extend(label, payload);", "shadow", false],
    ["proxy escape", "else app.extend(label, payload);", "escape", false],
    ["different scope", "else app.extend(label, payload);", "deferred", false],
    ["active registration", "else app.extend(label, payload);", "direct", true],
  ] as const)(
    "classifies forwarding per issue for %s",
    async (_, forward, variant, classified) => {
      const root = fixture();
      const file = "src/plugins/projection.ts";
      const body = ["early", "function", "arrow"].includes(variant)
        ? forward
        : `if (label === "intercepted") snapshots.set(group, payload); ${forward}`;
      const method =
        variant === "function"
          ? `value: function(label, payload) { ${body} }`
          : variant === "arrow"
            ? `value: (label, payload) => { ${body} }`
            : `value(label, payload) { ${body} }`;
      write(
        root,
        file,
        `
      import { definePlugin as plugin } from "vextjs";
      import { provider as make } from "some-provider/subpath";
      export default plugin({ name: "projection", async setup(app, context) {
        const snapshots = new Map();
        await Promise.all(groups.map(async (group) => {
          ${variant === "shadow" ? "const make = choose(group);" : ""}
          ${variant === "local" ? "const instance = make(group);" : ""}
          const scoped = Object.create(app, { extend: { ${method} } }) as typeof app;
          ${
            variant === "deferred"
              ? "await later(() => make(group).setup(scoped, context));"
              : variant === "local"
                ? "await instance.setup(scoped, context);"
                : "await make(group).setup(scoped, context);"
          }
          ${variant === "escape" ? "keep(scoped);" : ""}
        }));
        ${variant === "direct" ? "app.extend(app.config.key, 1);" : ""}
        if (!snapshots.size) return;
        app.extend("intercepted", undefined);
        Object.defineProperty(app, "intercepted", { get() { return snapshots; } });
      } });
    `,
      );
      const index = await buildProjectIndex(root);
      const issues =
        index.appExtensionProjectionIssues?.get(path.join(root, file)) ?? [];
      const dynamic = issues.filter(({ detail }) => detail === "dynamic-key");
      expect(dynamic.map(isAppExtensionHint)).toEqual(
        variant === "direct" ? [true, false] : [classified],
      );
      if (variant === "" && classified)
        expect(
          issues
            .filter(({ detail }) => detail === "getter")
            .map(isAppExtensionHint),
        ).toEqual([true]);
      if (variant === "direct")
        expect(
          issues
            .filter(({ detail }) => detail === "getter")
            .map(isAppExtensionHint),
        ).toEqual([false]);
      expect(
        createTypegenDrafts(index, {
          generateAppExtensions: true,
          generateServices: false,
          writeManifest: true,
        }).complete,
      ).toBe(false);
    },
  );

  it("warns when a proxy with its own extend can reach the original app", async () => {
    const root = fixture();
    const file = "src/plugins/projection.js";
    write(
      root,
      file,
      `
      export default { setup(app) {
        const a = Object.create(app, { extend: { value() {} } });
        Object.getPrototypeOf(a).extend("hidden", 1);
      } };
    `,
    );
    const index = await buildProjectIndex(root);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    expect(draft.complete).toBe(false);
    expect(draft.files[0]!.content).not.toContain("hidden");
    expect(
      index.appExtensionProjectionIssues?.get(path.join(root, file)),
    ).toEqual([
      expect.objectContaining({
        reason: "dynamic-app-extension",
        detail: "app-escape",
      }),
    ]);
  });

  it("keeps instance field registrations optional and static field registrations required", async () => {
    const root = fixture();
    const file = "src/plugins/projection.js";
    write(
      root,
      file,
      `
      export default { setup(app) {
        class NeverInstantiated {
          field = app.extend("instanceOnly", 1);
          static field = app.extend("classStatic", "ready");
        }
      } };
    `,
    );
    const index = await buildProjectIndex(root);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    expect(draft.files[0]!.content).toContain("instanceOnly?: unknown;");
    expect(draft.files[0]!.content).toContain("classStatic: string;");
    expect(
      index.appExtensionProjectionIssues?.get(path.join(root, file)),
    ).toEqual([
      expect.objectContaining({
        reason: "low-confidence-app-extension",
        detail: "conditional",
        propertyKey: "instanceOnly",
      }),
    ]);
  });

  it("falls back to unknown when an unpaired getter replaces a registered value", async () => {
    const root = fixture();
    const file = "src/plugins/projection.js";
    write(
      root,
      file,
      `
      export default { setup(app) {
        app.extend("x", 1);
        Object.defineProperty(app, "x", { get() { return "replacement"; } });
      } };
    `,
    );
    const index = await buildProjectIndex(root);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    expect(draft.complete).toBe(false);
    expect(draft.files[0]!.content).toContain("x: unknown;");
    expect(draft.files[0]!.content).not.toContain("VextAppGetterFallbacks");
    expect(
      index.appExtensionProjectionIssues?.get(path.join(root, file)),
    ).toEqual([
      expect.objectContaining({
        reason: "dynamic-app-extension",
        detail: "getter",
        propertyKey: "x",
      }),
    ]);
  });

  it.each([
    [
      "bare getter",
      "",
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "different key",
      'app.extend("extra", undefined);',
      'Object.defineProperty(app, "other", { get() { return value; } });',
    ],
    [
      "existing value",
      'app.extend("extra", {});',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "intervening statement",
      'app.extend("extra", undefined); app.extra = {};',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "spread descriptor",
      'app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { ...descriptor, get() { return value; } });',
    ],
    [
      "descriptor alias",
      'app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", descriptor);',
    ],
    [
      "conditional block",
      'if (flag) { app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } }); }',
    ],
    [
      "shadowed Object",
      'const Object = api; app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "shadowed undefined",
      'const undefined = 1; app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "shadowed app",
      'withApp((app) => { app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } }); });',
    ],
    [
      "modified Object method",
      'Object.defineProperty = api; app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "multiple registrations",
      'app.extend("extra", 1); app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "unrestricted forwarding",
      'app.extend(dynamicKey, value); app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "inherited extend",
      'use(Object.create(app, {})); app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "proxy method can use the inherited receiver",
      'use(Object.create(app, { extend: { value(key, value) { this.__proto__.extend(key, value); } } })); app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
    [
      "a guard on mutable captured state",
      'if (sharedKey !== "extra") { changeKey(); app.extend(sharedKey, value); } app.extend("extra", undefined);',
      'Object.defineProperty(app, "extra", { get() { return value; } });',
    ],
  ])(
    "does not infer a getter fallback for %s",
    async (_name, before, after) => {
      const root = fixture();
      write(
        root,
        "src/plugins/projection.js",
        `let sharedKey = getKey(); function changeKey() { sharedKey = "extra"; }
        export default { setup(app) { ${before} ${after} } };`,
      );
      const index = await buildProjectIndex(root);
      const draft = createTypegenDrafts(index, {
        generateAppExtensions: true,
        generateServices: false,
      });
      expect(draft.files[0]!.content).not.toContain("VextAppGetterFallbacks");
      if (_name === "shadowed app") expect(index.appExtensions).toEqual([]);
      else expect(draft.complete).toBe(false);
    },
  );

  it("handles finite static keys, branch coverage and property reads without treating local app bindings as registrations", async () => {
    const root = fixture();
    const file = "src/plugins/projection.ts";
    write(
      root,
      file,
      `
      export default { setup(app) {
        log(app.config.nacos);
        const key = "cast";
        (app as any)["extend"](key, true);
        { const key = "block"; app.extend(key, 1); }
        ((app) => app.extend("parameter", true))(other);
        if (flag) { const app = other; app.extend("shadow", 1); }
        if (flag) { enum app { marker } app.extend("enumShadow", 1); }
        if (flag) app.extend("both", 1);
        else { app.extend("both", 2); }
        flag && app.extend("short", false);
        if (flag) return;
        app.extend("afterReturn", true);
      } };
    `,
    );
    const index = await buildProjectIndex(root);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    expect(
      index.appExtensionProjectionReasons?.get(path.join(root, file)),
    ).toEqual(new Set(["low-confidence-app-extension"]));
    expect(index.appExtensions.map((entry) => entry.propertyKey)).toEqual([
      "afterReturn",
      "block",
      "both",
      "both",
      "cast",
      "short",
    ]);
    for (const entry of [
      "afterReturn?: unknown;",
      "block: number;",
      "both: number;",
      "cast: boolean;",
      "short?: unknown;",
    ])
      expect(draft.files[0]!.content).toContain(entry);
  });

  it("reports app escapes and method extraction without including source values", async () => {
    const root = fixture();
    const file = "src/plugins/projection.js";
    write(
      root,
      file,
      [
        "export default { setup(app) {",
        '  log(app.config.nacos); consume({ app, sample: "sensitive sample value" });',
        '  const extend = app["extend"];',
        "  consume(app);",
        '  app.extend(variable, "sensitive sample value");',
        "} };",
      ].join("\r\n"),
    );
    const index = await buildProjectIndex(root);
    const issues = index.appExtensionProjectionIssues?.get(
      path.join(root, file),
    );
    expect(
      issues?.map(({ line, column, detail }) => [line, column, detail]),
    ).toEqual([
      [2, 36, "app-escape"],
      [3, 18, "extend-reference"],
      [4, 11, "app-escape"],
      [5, 14, "dynamic-key"],
    ]);
    expect(JSON.stringify(issues)).not.toContain("sensitive sample value");
  });

  it("retains the indexed service generation when disk changes before dependency analysis", async () => {
    const root = fixture();
    write(
      root,
      "src/services/a.ts",
      "export default class A { constructor(private app: any) {} get() { return this.app.services.b; } }\n",
    );
    write(root, "src/services/b.ts", "export default class B {}\n");
    const index = await buildProjectIndex(root);
    write(
      root,
      "src/services/b.ts",
      "export default class B { constructor(private app: any) {} get() { return this.app.services.a; } }\n",
    );
    const report = await analyzeServiceDependencies(root, { index });
    expect([...report.graph.get("a")!]).toEqual(["b"]);
    expect([...report.graph.get("b")!]).toEqual([]);
    expect(report.diagnostics.some((item) => item.level === "error")).toBe(
      false,
    );
  });

  it("does not generate service keys from NodeNext declaration files", async () => {
    const root = fixture();
    write(root, "src/services/actual.mts", "export default class Actual {}\n");
    write(
      root,
      "src/services/ambient.d.mts",
      "declare const value: unknown; export default value;\n",
    );
    write(
      root,
      "src/services/ambient.d.cts",
      "declare const value: unknown; export default value;\n",
    );
    const index = await buildProjectIndex(root);
    expect(index.serviceEntries.map((entry) => entry.serviceKey)).toEqual([
      "actual",
    ]);
    expect(index.serviceEntries[0]?.importPath).toContain("actual.mjs");
  });

  it("projects service and plugin overlays into typegen candidates with no file I/O", async () => {
    const root = fixture();
    write(
      root,
      "src/services/a.ts",
      "export default class A { constructor(private app: any) {} get() { return this.app.services.b; } }\n",
    );
    write(root, "src/services/b.ts", "export default class B {}\n");
    write(
      root,
      "src/plugins/extra.ts",
      "import { defineAppExtensions } from 'vextjs'; export const appExtensions = defineAppExtensions<{ before: string }>();\n",
    );
    const base = await collectProjectSources(root, ["service", "plugin"]);
    const next = overlaySourceView(base, [
      {
        kind: "replace",
        rootId: "project",
        path: "src/services/a.ts",
        expectedSha256: base.record("project", "src/services/a.ts")!.sha256,
        bytes: Buffer.from(
          "export default class A { constructor(private app: any) {} get() { return this.app.services.c; } }\n",
        ),
      },
      {
        kind: "delete",
        rootId: "project",
        path: "src/services/b.ts",
        expectedSha256: base.record("project", "src/services/b.ts")!.sha256,
      },
      {
        kind: "create",
        rootId: "project",
        path: "src/services/c.ts",
        role: "service",
        bytes: Buffer.from("export default class C {}\n"),
      },
      {
        kind: "replace",
        rootId: "project",
        path: "src/plugins/extra.ts",
        expectedSha256: base.record("project", "src/plugins/extra.ts")!.sha256,
        bytes: Buffer.from(
          "import { defineAppExtensions } from 'vextjs'; export const appExtensions = defineAppExtensions<{ after: number }>();\n",
        ),
      },
    ]);
    write(root, "src/plugins/extra.ts", "unrelated disk contents");
    const open = vi.spyOn(fs, "openSync").mockImplementation(() => {
      throw new Error("unexpected open");
    });
    const read = vi.spyOn(fs, "readFileSync").mockImplementation(() => {
      throw new Error("unexpected read");
    });
    const readAsync = vi
      .spyOn(fsPromises, "readFile")
      .mockImplementation(async () => {
        throw new Error("unexpected async read");
      });
    syncBuiltinESMExports();
    const original = buildProjectIndexFromSourceView(root, base);
    const candidate = buildProjectIndexFromSourceView(root, next);
    expect(original.serviceEntries.map((entry) => entry.serviceKey)).toEqual([
      "a",
      "b",
    ]);
    expect(original.appExtensions.map((entry) => entry.propertyKey)).toEqual([
      "before",
    ]);
    expect(candidate.serviceEntries.map((entry) => entry.serviceKey)).toEqual([
      "a",
      "c",
    ]);
    expect(candidate.appExtensions.map((entry) => entry.propertyKey)).toEqual([
      "after",
    ]);
    const options = {
      generateServices: true,
      generateAppExtensions: true,
      writeManifest: true,
    };
    const draft = createTypegenDrafts(candidate, options);
    expect(draft.files).toHaveLength(3);
    expect(draft.files[0]?.content).toContain("c: import(");
    expect(draft.files[0]?.content).not.toContain("b: import(");
    expect(draft.files[1]?.content).toContain("after:");
    expect(
      JSON.parse(String(draft.manifest?.content)).dependencies.edges,
    ).toEqual([{ from: "a", to: "c" }]);
    expect(createTypegenDrafts(candidate, options)).toEqual(draft);
    expect(open).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(readAsync).not.toHaveBeenCalled();
  });

  it("isolates a registered root and custom module directories in a shared view", () => {
    const root = fixture();
    const other = fixture();
    const directory = "modules/订单 管理/services";
    const view = createSourceView({
      roots: [
        { id: "first", realPath: root, kind: "service" },
        { id: "second", realPath: other, kind: "service" },
      ],
      rolePolicyVersion: "test-project-roots-v1",
      files: [
        {
          rootId: "first",
          path: directory + "/payment/stripe.mts",
          role: "service",
          bytes: Buffer.from("export default class Stripe {}\n"),
        },
        {
          rootId: "second",
          path: "src/services/unrelated.ts",
          role: "service",
          bytes: Buffer.from("export default class Unrelated {}\n"),
        },
      ],
    });
    const index = buildProjectIndexFromSourceView(root, view, {
      rootId: "first",
      directories: { service: directory },
    });
    expect(index.source.view).toBe(view);
    expect(index.source.rootId).toBe("first");
    expect(index.serviceEntries.map((entry) => entry.serviceKey)).toEqual([
      "payment.stripe",
    ]);
    expect(index.serviceEntries[0]?.importPath).toContain(
      "modules/订单 管理/services/payment/stripe.mjs",
    );
    expect([...analyzeIndexedServiceDependencies(index).graph.keys()]).toEqual([
      "payment.stripe",
    ]);
    expect(() =>
      buildProjectIndexFromSourceView(root, view, { rootId: "first" }),
    ).toThrow();
  });

  it("does not emit unbound local types or attest app aliases as complete", async () => {
    const root = fixture();
    write(
      root,
      "src/plugins/extra.ts",
      `import { definePlugin } from "vextjs";
      interface Local { value: number }
      export default definePlugin({ setup(app) {
        app.extend("local", { get(value: Local): Local { return value; } });
        const alias = app;
        alias.extend("hidden", 1);
      } });`,
    );
    const index = await buildProjectIndex(root);
    expect(index.appExtensionIncompleteFiles).toEqual([
      path.join(root, "src/plugins/extra.ts"),
    ]);
    expect(index.appExtensions).toEqual([
      expect.objectContaining({
        propertyKey: "local",
        inferredTypeText: "unknown",
        confidence: "low",
      }),
    ]);
    const draft = createTypegenDrafts(index, {
      generateAppExtensions: true,
      generateServices: false,
    });
    expect(draft.complete).toBe(false);
    expect(draft.files.map((file) => file.content).join("\n")).not.toContain(
      "value: Local",
    );
    expect(fs.existsSync(path.join(root, ".vext"))).toBe(false);
  });

  it.each([
    "mutate(value)",
    "mutate({ wrapper: value })",
    "const wrapper = { value }; mutate(wrapper)",
  ])(
    "does not attest an escaped plugin extension value: %s",
    async (mutation) => {
      const root = fixture();
      write(
        root,
        "src/plugins/escape.ts",
        `import { definePlugin } from "vextjs"; export default definePlugin({ setup(app) { const value = { name: "before" }; ${mutation}; app.extend("extra", value); } });`,
      );
      const index = await buildProjectIndex(root);
      expect(index.appExtensions).toEqual([
        expect.objectContaining({
          propertyKey: "extra",
          inferredTypeText: "unknown",
          confidence: "low",
        }),
      ]);
      expect(
        createTypegenDrafts(index, {
          generateAppExtensions: true,
          generateServices: false,
        }).complete,
      ).toBe(false);
    },
  );

  it("reads each source once during actual typegen and never executes project modules", async () => {
    const root = fixture();
    write(
      root,
      "src/services/a.ts",
      "throw new Error('Do not execute sources'); export default class A { constructor(private app: any) {} get() { return this.app.services.b; } }\n",
    );
    write(root, "src/services/b.ts", "export default class B {}\n");
    write(
      root,
      "src/plugins/extra.ts",
      "import { defineAppExtensions } from 'vextjs'; throw new Error('Do not execute plugins'); export const appExtensions = defineAppExtensions<{ extra: number }>();\n",
    );
    const counts = new Map(
      ["src/services/a.ts", "src/services/b.ts", "src/plugins/extra.ts"].map(
        (file) => [path.resolve(root, file), 0],
      ),
    );
    const actualOpen = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (typeof file === "string") {
        const target = path.resolve(file);
        if (counts.has(target)) counts.set(target, counts.get(target)! + 1);
      }
      return actualOpen(file, flags, mode);
    });
    syncBuiltinESMExports();
    const result = await runTypegen({
      rootDir: root,
      generateServices: true,
      generateAppExtensions: true,
      writeManifest: true,
    });
    expect(result.ok).toBe(true);
    expect([...counts.values()]).toEqual([1, 1, 1]);
    expect(
      fs.readFileSync(
        path.join(root, ".vext/types/app-extensions.generated.d.ts"),
        "utf8",
      ),
    ).toContain("extra:");
  });

  it("rejects index entries absent from their candidate view instead of falling back to disk", async () => {
    const root = fixture();
    write(root, "src/services/a.ts", "export default class A {}\n");
    const index = await buildProjectIndex(root);
    const view = overlaySourceView(index.source.view, [
      {
        kind: "delete",
        rootId: "project",
        path: "src/services/a.ts",
        expectedSha256: index.source.view.record(
          "project",
          "src/services/a.ts",
        )!.sha256,
      },
    ]);
    expect(() =>
      analyzeIndexedServiceDependencies({
        ...index,
        source: { ...index.source, view },
      }),
    ).toThrow(expect.objectContaining({ code: "VEXT_SOURCE_UNVERIFIED" }));
    expect(fs.existsSync(path.join(root, "src/services/a.ts"))).toBe(true);
  });

  it("preserves selective generation without creating files or ownership state", async () => {
    const root = fixture();
    write(root, "src/services/a.ts", "export default class A {}\n");
    const index = await buildProjectIndex(root);
    const service = createTypegenDrafts(index, {
      generateServices: true,
      generateAppExtensions: false,
      generateShim: false,
    });
    expect(service.files).toHaveLength(1);
    expect(service.manifest).toBeUndefined();
    const manifest = createTypegenDrafts(index, {
      generateServices: false,
      generateAppExtensions: false,
      writeManifest: true,
    });
    expect(manifest.files).toEqual([]);
    expect(manifest.manifest?.producer).toBe("service-manifest");
    const empty = createTypegenDrafts(index, {
      generateServices: false,
      generateAppExtensions: false,
    });
    expect(empty.files).toEqual([]);
    expect(empty.manifest).toBeUndefined();
    expect(fs.existsSync(path.join(root, ".vext"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/types"))).toBe(false);
  });
});
