import {
  mkdtemp,
  mkdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  inspectVextProject,
  getInspectionSources,
} from "../../../src/assistant/project-inspector.js";
import { collectAssistantSources } from "../../../src/tooling/project-index/analysis-source.js";
import { resolveAssistantRoles } from "../../../src/tooling/project-index/roles.js";
import { projectStaticConfig } from "../../../src/tooling/project-index/config-projection.js";
import { projectAssistantSection } from "../../../src/assistant/section-projection.js";
import { runDoctor } from "../../../src/tooling/doctor/index.js";

let root: string;
let parent: string;
const externalRoots: string[] = [];
async function put(file: string, content: string) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), content);
}
beforeEach(async () => {
  parent = await realpath(tmpdir());
  root = await mkdtemp(join(parent, "vext-mcp-source-"));
  await put(
    "package.json",
    '{"name":"source-fixture","dependencies":{"vextjs":"2.0.0"}}',
  );
  await put("src/config/default.ts", "export default {};");
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(dirname(await realpath(root))).toBe(parent);
  await rm(root, { recursive: true, force: true });
  for (const target of externalRoots.splice(0)) {
    expect(dirname(await realpath(target))).toBe(parent);
    await rm(target, { recursive: true, force: true });
  }
});
const inspect = (limits?: { maxFiles?: number }) =>
  inspectVextProject({ rootDir: root, frameworkVersion: "2.0.0", limits });

describe("MCP source evidence", () => {
  it("rejects files added after directory discovery instead of sealing a missing route", async () => {
    await put("src/routes/existing.ts", "export default app => {};");
    const open = fs.openSync;
    let added = false;
    vi.spyOn(fs, "openSync").mockImplementation(((
      ...args: Parameters<typeof fs.openSync>
    ) => {
      if (!added && String(args[0]) === join(root, "package.json")) {
        added = true;
        fs.writeFileSync(
          join(root, "src/routes/late.ts"),
          "export default app => {};",
        );
      }
      return Reflect.apply(open, fs, args);
    }) as typeof fs.openSync);
    await expect(
      collectAssistantSources(root, resolveAssistantRoles()),
    ).rejects.toMatchObject({ code: "VEXT_SOURCE_CHANGED" });
    expect(added).toBe(true);
  });

  it("inherits a declared ancestor workspace without reading a peer service's source", async () => {
    await put(
      "vext.workspace.json",
      JSON.stringify({
        schemaVersion: 1,
        services: [
          { id: "api", root: "apps/api", sharedPackages: ["models"] },
          { id: "peer", root: "apps/peer" },
        ],
        sharedPackages: [
          {
            id: "models",
            root: "packages/models",
            kind: "models",
            sourceExports: { ".": "src/index.ts" },
          },
        ],
        policyDefaults: { commentLanguage: "zh" },
      }),
    );
    await put(
      "apps/api/package.json",
      JSON.stringify({
        name: "api",
        dependencies: { vextjs: "2.0.0", "@fixture/models": "workspace:*" },
      }),
    );
    const approvedModels = join(root, "workspace-models");
    await put(
      "apps/api/src/config/default.ts",
      `export default ${JSON.stringify({ database: { models: { dir: approvedModels } } })};`,
    );
    await put("workspace-models/order.ts", "export default { name: 'order' };");
    await put(
      "apps/peer/src/services/private.ts",
      "throw new Error('not this service');",
    );
    await put(
      "packages/models/package.json",
      JSON.stringify({
        name: "@fixture/models",
        version: "1.0.0",
        exports: { ".": "./dist/index.js" },
      }),
    );
    await put("packages/models/src/index.ts", "export const model = {};");
    const project = await inspectVextProject({
      rootDir: join(root, "apps/api"),
      frameworkVersion: "2.0.0",
    });
    expect(project.identity.sourceState).toBe("complete");
    expect(project.assistant.workspace?.rootDir).toBe(root);
    expect(project.snapshot.sections.models).toMatchObject({
      state: "known",
      readRootId: "configured-models",
      fileCount: 1,
    });
    expect(
      getInspectionSources(project)?.record("configured-models", "order.ts"),
    ).toBeDefined();
    expect(
      project.structureDecisions.find((decision) => decision.role === "models")
        ?.editable,
    ).toBe(false);
    expect(getInspectionSources(project)?.roots()).toContainEqual(
      expect.objectContaining({
        packageName: "@fixture/models",
        sourceExports: { ".": "src/index.ts" },
      }),
    );
    expect(
      getInspectionSources(project)
        ?.list()
        .some((file) => file.path.includes("private.ts")),
    ).toBe(false);
    await put(
      "packages/models/package.json",
      JSON.stringify({
        name: "@fixture/models",
        version: "1.0.0",
        exports: { "./other": "./dist/index.js" },
      }),
    );
    expect(
      (
        await inspectVextProject({
          rootDir: join(root, "apps/api"),
          frameworkVersion: "2.0.0",
        })
      ).identity.sourceState,
    ).toBe("partial");
  });

  it("does not silently adopt defaults from an invalid workspace policy", async () => {
    await put(
      "vext.workspace.json",
      JSON.stringify({
        schemaVersion: 1,
        policyDefaults: { commentLanguage: 12 },
      }),
    );
    expect((await inspect()).identity.sourceState).toBe("partial");
  });

  it("adopts configured models, locale and frontend paths without evaluating unrelated expressions", async () => {
    await put(
      "src/config/default.ts",
      "export default { database: { models: { dir: '../domain/models' }, uri: process.env.MONGO_URI }, locale: { directory: 'translations' }, frontend: { root: 'web', componentsDir: '../ui', pages: { dir: 'screens', document: '../templates/document.html' } } };",
    );
    await put("domain/models/post.ts", "export default { name: 'post' };");
    await put("translations/blog/detail/en.json", '{"title":"Post"}');
    await put(
      "ui/Button.tsx",
      "export default function Button() { return null; }",
    );
    await put("templates/document.html", "<html><body></body></html>");
    await put(
      "web/screens/index.tsx",
      "export default function Page() { return null; }",
    );
    const project = await inspect();
    expect(project.identity.sourceState).toBe("complete");
    expect(project.snapshot.sections.models).toMatchObject({
      resolvedPath: "domain/models",
      fileCount: 1,
    });
    expect(project.snapshot.sections.locales).toMatchObject({
      resolvedPath: "translations",
      fileCount: 1,
    });
    expect(project.snapshot.sections["frontend-components"]).toMatchObject({
      resolvedPath: "ui",
      fileCount: 1,
    });
    expect(project.snapshot.sections["frontend-pages"]).toMatchObject({
      resolvedPath: "web/screens",
      fileCount: 1,
    });
  });

  it("keeps an out-of-scope configured directory unread while retaining public project sources", async () => {
    const target = await mkdtemp(join(parent, "vext-mcp-declared-models-"));
    externalRoots.push(target);
    await writeFile(
      join(target, "post.ts"),
      "export default { name: 'post' };",
    );
    await put(
      "src/config/default.ts",
      `export default ${JSON.stringify({ database: { models: { dir: target } } })};`,
    );
    await put("src/routes/index.ts", "export default app => {};");
    const opens = vi.spyOn(fs, "openSync");
    const before = await inspect();
    expect(before.identity.sourceState).toBe("partial");
    expect(before.snapshot.sections.models).toMatchObject({
      fileCount: 0,
      state: "unknown",
    });
    expect(before.snapshot.sections.routes).toMatchObject({ fileCount: 1 });
    expect(
      opens.mock.calls.filter(([file]) => file === join(target, "post.ts")),
    ).toHaveLength(0);
    expect(
      opens.mock.calls.filter(
        ([file]) => file === join(root, "src/routes/index.ts"),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("does not grant external-root status to an undeclared default-directory link", async () => {
    const target = await mkdtemp(join(parent, "vext-mcp-undeclared-models-"));
    externalRoots.push(target);
    await symlink(
      target,
      join(root, "src/models"),
      process.platform === "win32" ? "junction" : "dir",
    );
    expect((await inspect()).identity.sourceState).toBe("partial");
    await put(
      "src/config/default.ts",
      "export default { database: { models: { dir: 'models' } } };",
    );
    expect((await inspect()).snapshot.sections.models?.state).toBe("unknown");
  });

  it("skips synthetic local and environment files in both MCP passes while Doctor retains local layers", async () => {
    await put("src/config/default.ts", "export default { port: 4100 };");
    await put("src/config/local.ts", "export default { port: 4200 };");
    await put("src/config/settings.private.ts", "export default {};");
    await put("src/utils/.env.fixture.json", "{}");
    await put("src/utils/.env-fixture.json", "{}");
    await put("src/services/local.ts", "export default () => ({});");
    await put("src/utils/private/labels.ts", "export const status = 'ready';");
    await put("src/utils/format.private.ts", "export const label = 'ready';");
    await put(
      "src/routes/index.ts",
      "import { defineRoutes } from 'vextjs'; export default defineRoutes(app => {});",
    );
    const opens = vi.spyOn(fs, "openSync");
    const mcp = await inspect();
    const view = getInspectionSources(mcp)!;
    expect(
      projectStaticConfig(view, { publicOnly: true }).field("port").value,
    ).toBe(4100);
    for (const file of [
      "src/services/local.ts",
      "src/utils/private/labels.ts",
      "src/utils/format.private.ts",
    ])
      expect(view.record("project", file)).toBeDefined();
    for (const file of [
      "src/config/local.ts",
      "src/config/settings.private.ts",
      "src/utils/.env.fixture.json",
      "src/utils/.env-fixture.json",
    ])
      expect(
        opens.mock.calls.filter(([name]) => name === join(root, file)),
      ).toHaveLength(0);
    expect(
      opens.mock.calls.filter(
        ([name]) => name === join(root, "src/config/default.ts"),
      ).length,
    ).toBeGreaterThan(1);
    expect(
      opens.mock.calls.filter(
        ([name]) => name === join(root, "src/routes/index.ts"),
      ).length,
    ).toBeGreaterThan(0);
    opens.mockClear();
    await runDoctor({ rootDir: root, target: "all" });
    expect(
      opens.mock.calls.filter(
        ([name]) => name === join(root, "src/config/local.ts"),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("counts reads of the managed diagnostic manifest and skips other generated files", async () => {
    const manifest = ".vext/manifest/services.json";
    const excluded = [
      ".vext/manifest/services.tmp",
      ".vext/manifest/notes.json",
      ".vext/notes.json",
    ];
    await put(manifest, '{"complete":false}');
    for (const file of excluded) await put(file, "{}");
    const opens = vi.spyOn(fs, "openSync");
    const project = await inspect();
    expect(project.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "VEXT_MCP_SERVICE_DEPENDENCY_ANALYSIS_INCOMPLETE",
        sourceFile: manifest,
        recommendedAction: expect.stringContaining("Doctor"),
      }),
    );
    const reads = Object.fromEntries(
      [manifest, ...excluded].map((file) => [
        file,
        opens.mock.calls.filter(([name]) => name === join(root, file)).length,
      ]),
    );
    expect(reads).toEqual({
      [manifest]: 1,
      ".vext/manifest/services.tmp": 0,
      ".vext/manifest/notes.json": 0,
      ".vext/notes.json": 0,
    });
    console.info("MCP managed diagnostic file opens", reads);
  });

  it("does not claim a baseline when a loader directory is dynamic or default config is missing", async () => {
    await put(
      "src/config/default.ts",
      "export default { locale: { directory: process.env.LOCALES } };",
    );
    expect((await inspect()).identity.sourceState).toBe("partial");
  });

  it("includes declarations, private modules and behavior tests excluded by runtime convention loaders", async () => {
    await put(
      "src/types/server/services/blog.d.ts",
      "export interface Blog { id: string }",
    );
    await put("src/utils/_internal.ts", "export const value = 1;");
    await put("test/unit/blog.test.ts", "export const caseName = 'blog';");
    const view = await collectAssistantSources(root, resolveAssistantRoles());
    expect(view.list().map((item) => item.path)).toEqual(
      expect.arrayContaining([
        "src/types/server/services/blog.d.ts",
        "src/utils/_internal.ts",
        "test/unit/blog.test.ts",
      ]),
    );
  });

  it("does not invalidate source identity when generated output or mutable storage changes", async () => {
    const before = await inspect();
    await put(".vext/runtime/snapshot.json", '{"state":"ready"}');
    await put("dist/routes.js", "generated");
    await put("storage/uploads/data.txt", "mutable");
    expect((await inspect()).identity.contextRevision).toBe(
      before.identity.contextRevision,
    );
  });

  it("marks a budget-limited collection incomplete without a reusable revision", async () => {
    const result = await inspect({ maxFiles: 1 });
    expect(result.identity.sourceState).toBe("partial");
    expect(result.identity.contextRevision).toBeNull();
    expect(result.warnings.join(" ")).toContain(
      "Source inventory is incomplete",
    );
    await expect(
      collectAssistantSources(root, resolveAssistantRoles(), {
        limits: { maxFiles: 1 },
      }),
    ).rejects.toMatchObject({ code: "VEXT_SOURCE_LIMIT" });
  });

  it("preserves policy-selected directories even before the directory exists", async () => {
    await put(
      "vext.workspace.json",
      JSON.stringify({
        schemaVersion: 1,
        policyDefaults: { roles: { services: "src/domain/services" } },
      }),
    );
    const section = (await inspect()).snapshot.sections.services!;
    expect(section).toMatchObject({
      resolvedPath: "src/domain/services",
      actualPath: null,
      defaultPath: "src/services",
    });
  });

  it("includes declared shared source but does not index another app's business source", async () => {
    await put(
      "vext.workspace.json",
      JSON.stringify({
        schemaVersion: 1,
        services: [{ id: "api", root: "apps/api", sharedPackages: ["models"] }],
        sharedPackages: [
          {
            id: "models",
            root: "packages/models",
            kind: "models",
            sourceExports: { ".": "src/index.ts" },
          },
        ],
      }),
    );
    await put(
      "apps/api/package.json",
      JSON.stringify({
        name: "api",
        dependencies: { "@fixture/models": "workspace:*" },
      }),
    );
    await put(
      "packages/models/package.json",
      JSON.stringify({
        name: "@fixture/models",
        version: "1.0.0",
        exports: { ".": "./dist/index.js" },
      }),
    );
    await put("apps/api/src/services/blog.ts", "export const version = 1;");
    await put("packages/models/src/index.ts", "export const version = 1;");
    const before = await inspect();
    expect(before.identity.sourceState).toBe("complete");
    await put("packages/models/src/index.ts", "export const version = 2;");
    const sharedEdit = await inspect();
    expect(sharedEdit.identity.contextRevision).not.toBe(
      before.identity.contextRevision,
    );
    await put("apps/api/src/services/blog.ts", "export const version = 2;");
    expect((await inspect()).identity.contextRevision).toBe(
      sharedEdit.identity.contextRevision,
    );
  });

  it("separates feature placement, Loader registration and ownership", async () => {
    await put(
      "vext.workspace.json",
      JSON.stringify({
        schemaVersion: 1,
        services: [{ id: "api", root: "." }],
        policyDefaults: { roles: { routes: "src/modules/billing" } },
      }),
    );
    await put(
      "src/modules/billing/list.ts",
      'import { defineRoutes } from "vextjs"; export default defineRoutes(app => { app.get("/", (req, res) => res.json({ ok: true })); });',
    );
    await put(
      "src/routes/invoices.ts",
      'export { default } from "../modules/billing/list.js";',
    );
    const project = await inspect();
    const structure = projectAssistantSection(project, "structure");
    expect(structure.items).toHaveLength(48);
    expect(
      structure.items.find((item) => item.role === "routes"),
    ).toMatchObject({
      placementPath: "src/modules/billing",
      loaderPath: "src/routes",
      owner: "api",
      contract: { id: "struct.routes" },
    });
    expect(structure.metadata.specialFiles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "struct.file.package-preload" }),
        expect.objectContaining({ id: "struct.file.frontend-layout" }),
      ]),
    );
    const routes = projectAssistantSection(project, "routes");
    expect(routes.items).toHaveLength(1);
    expect(routes.items[0]).toMatchObject({
      loaderFile: "src/routes/invoices.ts",
      definitionFile: "src/modules/billing/list.ts",
      path: "/invoices",
      owner: "api",
    });
    await put(
      "src/routes/invoices/index.ts",
      'import { defineRoutes } from "vextjs"; export default defineRoutes(app => { app.get("/", (req, res) => res.json({ ok: true })); });',
    );
    const conflicting = projectAssistantSection(await inspect(), "routes");
    expect(conflicting.state).toBe("partial");
    expect(conflicting.items.map((item) => item.loaderFile)).toEqual([
      "src/routes/invoices.ts",
      "src/routes/invoices/index.ts",
    ]);
  });

  it("uses the selected configuration layout for models, frontend files and locales", async () => {
    await put(
      "src/config/default.ts",
      'export default { database: { models: { dir: "models-dev" } }, frontend: { enabled: true, root: "src/ui", i18n: { source: "strings" }, styles: { entry: "styles/main.css" } } };',
    );
    await put(
      "src/config/production.ts",
      'export default { database: { models: { dir: "models-prod" } }, frontend: { i18n: { source: "production-strings" } } };',
    );
    await put(
      "src/models-prod/commerce/invoice.ts",
      'export default { collection: "invoices", key: "InvoiceAlias", schema: {} };',
    );
    await put(
      "src/models-dev/local.ts",
      'export default { collection: "localRows", schema: {} };',
    );
    await put(
      "src/ui/pages/billing/index.tsx",
      "export default function Page() { return null; }",
    );
    await put(
      "src/ui/pages/billing/layout.tsx",
      "export default function Layout() { return null; }",
    );
    await put(
      "src/ui/components/card.tsx",
      "export default function Card() { return null; }",
    );
    await put(
      "src/ui/pages/error/404.tsx",
      "export default function Page() { return null; }",
    );
    await put("src/ui/styles/main.css", ":root { color: black; }");
    await put("src/ui/production-strings/en.json", '{"title":"Billing"}');
    await put(
      "src/routes/billing.ts",
      'import { defineRoutes } from "vextjs"; export default defineRoutes(app => { app.get("/", (req, res) => res.render("billing/index")); });',
    );
    const development = await inspect();
    expect(development.snapshot.sections.models?.loaderPath).toBe(
      "src/models-dev",
    );
    expect(development.snapshot.sections["frontend-locales"]?.loaderPath).toBe(
      "src/ui/strings",
    );
    const production = await inspectVextProject({
      rootDir: root,
      frameworkVersion: "2.1.0",
      configTarget: "production",
    });
    expect(production.snapshot.sections.models?.loaderPath).toBe(
      "src/models-prod",
    );
    const models = projectAssistantSection(production, "models");
    expect(models.items).toHaveLength(1);
    expect(models.items[0]).toMatchObject({
      model: {
        state: "known",
        registryKey: "CommerceInvoice",
        alias: "InvoiceAlias",
        collection: "invoices",
        database: "commerce",
        pool: null,
      },
    });
    const frontend = projectAssistantSection(production, "frontend");
    expect(frontend.metadata).toMatchObject({
      localeDirectory: "src/ui/production-strings",
      generatedEntry: ".vext/generated/frontend/browser-entry.tsx",
    });
    expect(frontend.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceFile: "src/ui/pages/billing/index.tsx",
          frontendRole: "page",
          urlOwner: "route",
        }),
        expect.objectContaining({
          frontendRole: "layout",
          renderId: "billing",
        }),
        expect.objectContaining({
          frontendRole: "ordinary-source",
          sourceFile: "src/ui/components/card.tsx",
        }),
        expect.objectContaining({
          frontendRole: "error-page",
          renderId: "error/404",
        }),
        expect.objectContaining({ frontendRole: "frontend-style-entry" }),
        expect.objectContaining({ frontendRole: "locale-source" }),
      ]),
    );
    expect(
      projectAssistantSection(production, "routes").items[0],
    ).toMatchObject({
      path: "/billing",
      render: { pageIds: ["billing/index"], dynamic: false },
    });
  });

  it("rejects escaped linked directories without reading the linked content", async () => {
    // Windows junctions do not need symlink privilege; the target is an existing ancestor outside this fixture.
    await symlink(
      parent,
      join(root, "src", "external"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const result = await inspect();
    expect(result.identity.sourceState).toBe("partial");
    expect(result.identity.contextRevision).toBeNull();
    expect(result.warnings.join(" ")).toContain("remain inside");
  });

  it("fails cancellation before discovery", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      collectAssistantSources(root, resolveAssistantRoles(), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "VEXT_SOURCE_CANCELLED" });
  });
});
