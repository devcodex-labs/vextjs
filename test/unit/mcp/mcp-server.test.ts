import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  VEXT_MCP_CAPABILITIES,
  VEXT_MCP_PROMPT_NAMES,
  VEXT_MCP_RECIPES,
  VEXT_MCP_RESOURCE_URIS,
  VEXT_MCP_TOOL_NAMES,
  searchMcpCatalog,
} from "../../../src/assistant/catalog.js";
import { inspectVextProject } from "../../../src/assistant/project-inspector.js";
import { projectAssistantSection } from "../../../src/assistant/section-projection.js";
import { createVextMcpServer } from "../../../src/mcp/server.js";

let rootDir: string | undefined;

afterEach(async () => {
  if (rootDir) await rm(rootDir, { recursive: true, force: true });
  rootDir = undefined;
});

describe("Vext MCP catalog", () => {
  it("keeps the contracted protocol surface counts stable", () => {
    expect(VEXT_MCP_TOOL_NAMES).toHaveLength(7);
    expect(VEXT_MCP_RESOURCE_URIS).toHaveLength(11);
    expect(VEXT_MCP_PROMPT_NAMES).toHaveLength(4);
  });

  it("returns deterministic built-in knowledge matches", () => {
    const result = searchMcpCatalog({ query: "job", limit: 10 });
    expect(result.catalogDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.matches.some((match) => match.id === "fw.jobs.cron")).toBe(
      true,
    );
    expect(result.unknownIds).toEqual([]);
    expect(
      searchMcpCatalog({
        query: "recipes static checks",
        limit: 10,
      }).matches.some((match) => match.id === "guide.mcp.recipes"),
    ).toBe(true);
    const dependency = searchMcpCatalog({
      query: "schema-dsl",
      kinds: ["knowledge"],
      limit: 5,
    });
    expect(dependency.matches[0]).toMatchObject({
      id: "K01",
      kind: "knowledge",
      title: "schema-dsl",
    });
    expect(dependency.matches[0]?.dependency?.reviewedVersions).toEqual([
      "3.0.4",
      "3.0.5",
    ]);
  });

  it("finds official sources, structure contracts and rule strength by semantic ID", () => {
    expect(VEXT_MCP_RECIPES.find((item) => item.id === "RCP-17")).toMatchObject(
      { status: "available" },
    );
    expect(
      VEXT_MCP_CAPABILITIES.find((item) => item.id === "fw.jobs.cron"),
    ).toMatchObject({
      frameworkSupport: "supported",
      sourceRefs: expect.arrayContaining([
        "src/lib/jobs/job-loader.ts",
        "website/docs/en/api/jobs.md",
      ]),
    });
    expect(
      VEXT_MCP_CAPABILITIES.every((item) => item.id.startsWith("fw.")),
    ).toBe(true);
    const result = searchMcpCatalog({
      ids: ["struct.routes", "api.request-validation", "VEXT-ARCH-001"],
    });
    expect(result.unknownIds).toEqual([]);
    expect(result.matches.map((match) => match.id)).toEqual([
      "struct.routes",
      "api.request-validation",
      "VEXT-ARCH-001",
    ]);
    expect(result.matches[2]).toMatchObject({
      level: expect.any(String),
      localizedTitles: { en: expect.any(String), zh: expect.any(String) },
    });
  });
});

describe("Vext MCP project inspector", () => {
  it("inspects a bounded Vext project structure without creating files", async () => {
    rootDir = await createFixtureProject();
    const inspection = await inspectVextProject({
      rootDir,
      frameworkVersion: "2.0.0",
    });
    expect(
      inspection.identity.sourceState,
      inspection.warnings.join("\n"),
    ).toBe("complete");
    expect(inspection.identity.contextRevision).toMatch(/^[a-f0-9]{64}$/);
    expect(inspection.snapshot.sections.config?.state).toBe("known");
    expect(inspection.snapshot.sections.jobs?.state).toBe("known");
    expect(inspection.snapshot.sections.schemas?.defaultPath).toBe(
      "src/schemas",
    );
    expect(inspection.snapshot.sections["shared-types"]?.defaultPath).toBe(
      "src/types/shared",
    );
    expect(inspection.snapshot.sections["server-types"]?.defaultPath).toBe(
      "src/types/server",
    );
    expect(inspection.snapshot.sections["frontend-types"]?.defaultPath).toBe(
      "src/types/frontend",
    );
    expect(
      inspection.snapshot.sections["frontend-components"]?.defaultPath,
    ).toBe("src/frontend/components");
    expect(
      inspection.structureDecisions.find((item) => item.role === "locales")
        ?.defaultPath,
    ).toBe("src/locales");
    expect(inspection.assistant.devMcp).toMatchObject({
      declared: true,
      enabled: true,
      hosts: ["codex"],
      sync: "check",
    });
    expect(inspection.assistant.devMcpSources).toEqual([
      "src/config/default.ts",
    ]);
    expect(inspection.assistant.workspace?.config.services?.[0]).toMatchObject({
      id: "api",
      root: ".",
      sharedPackages: ["models"],
    });
    expect(
      inspection.assistant.workspace?.config.sharedPackages?.[0],
    ).toMatchObject({
      id: "models",
      root: "packages/models",
      kind: "models",
    });
  });
});

describe("Vext MCP server", () => {
  it("returns stable tool failures and public config diagnostics in both result channels", async () => {
    rootDir = await createFixtureProject();
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createVextMcpServer({ rootDir });
    const client = new Client(
      { name: "diagnostics-fixture", version: "1.0.0" },
      { versionNegotiation: { mode: "legacy" } },
    );
    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport),
      ]);
      const example = "sample-unsupported-value";
      const calls = [
        { arguments: { profile: example }, hint: "profile" },
        { arguments: { domain: example }, hint: "domain" },
      ];
      for (const item of calls) {
        const result = await client.callTool({
          name: "vext_project_check",
          arguments: item.arguments,
        });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({
          failure: {
            code: "VEXT_VALIDATION_FAILED",
            action: "correct-input",
            message: expect.stringContaining(item.hint),
          },
        });
        expect(JSON.parse(result.content[0]!.text as string)).toEqual(
          result.structuredContent,
        );
        expect(JSON.stringify(result)).not.toContain(example);
      }
      await writeFile(
        join(rootDir!, "src/config/default.ts"),
        `export default { dev: { mcp: { hosts: ["${example}"] } } };`,
      );
      const check = await client.callTool({
        name: "vext_project_check",
        arguments: { domain: "configuration" },
      });
      expect(check.structuredContent).toMatchObject({
        data: {
          diagnostics: expect.arrayContaining([
            expect.objectContaining({
              code: "VEXT_MCP_CONFIG_INVALID",
              sourceFile: "src/config/default.ts",
              message: expect.stringContaining("hosts"),
              recommendedAction: expect.stringContaining("dev.mcp"),
            }),
          ]),
        },
      });
      expect(JSON.parse(check.content[0]!.text as string)).toEqual(
        check.structuredContent,
      );
      expect(JSON.stringify(check)).not.toContain(example);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("serves tools, resources, prompts, and a real project inspect call", async () => {
    rootDir = await createFixtureProject();
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createVextMcpServer({ rootDir, version: "2.0.0" });
    const client = new Client(
      { name: "vextjs-test-client", version: "1.0.0" },
      { versionNegotiation: { mode: "legacy" } },
    );
    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport),
      ]);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual(
        [...VEXT_MCP_TOOL_NAMES].sort(),
      );
      const resources = await client.listResources();
      expect(
        resources.resources.map((resource) => resource.uri).sort(),
      ).toEqual([...VEXT_MCP_RESOURCE_URIS].sort());
      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((prompt) => prompt.name).sort()).toEqual(
        [...VEXT_MCP_PROMPT_NAMES].sort(),
      );

      const inspect = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "summary" },
      });
      expect(inspect.structuredContent).toMatchObject({ status: "ok" });
      const config = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "config" },
      });
      expect(JSON.stringify(config.structuredContent)).toContain(
        "devMcpSources",
      );
      const services = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "services" },
      });
      expect(services.structuredContent).toMatchObject({
        status: "ok",
        section: "services",
        details: {
          workspaceServices: [
            {
              id: "api",
              root: ".",
              isCurrentRoot: true,
              sharedPackages: [{ id: "models" }],
            },
          ],
        },
      });
      const models = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "models" },
      });
      expect(models.structuredContent).toMatchObject({
        status: "ok",
        section: "models",
        details: {
          sharedModelPackages: [
            {
              id: "models",
              kind: "models",
              sourceExports: { "./user": "src/user.ts" },
              consumers: ["api"],
            },
          ],
        },
      });
      const jobs = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "jobs" },
      });
      expect(jobs.structuredContent).toMatchObject({
        status: "ok",
        section: "jobs",
        details: {
          config: {
            timezone: "UTC",
            redis: { namespace: "billing-test" },
          },
          jobs: [
            {
              name: "billing.closeInvoice",
              sourceFile: "src/jobs/billing/close.ts",
              cron: "0 * * * *",
              timezone: "UTC",
            },
          ],
        },
      });
      expect(JSON.stringify(jobs.structuredContent)).toContain("vext start");
      const knowledge = await client.callTool({
        name: "vext_knowledge_search",
        arguments: { query: "job", limit: 5 },
      });
      expect(JSON.stringify(knowledge.structuredContent)).toContain(
        "fw.jobs.cron",
      );
      const dependencyKnowledge = await client.callTool({
        name: "vext_knowledge_search",
        arguments: {
          query: "monsqlize",
          kinds: ["knowledge"],
          limit: 5,
        },
      });
      expect(JSON.stringify(dependencyKnowledge.structuredContent)).toContain(
        "K05",
      );
      expect(dependencyKnowledge.structuredContent).toMatchObject({
        dependencyContext: { digest: expect.any(String), issue: null },
        matches: expect.arrayContaining([
          expect.objectContaining({
            id: "K05",
            dependency: expect.objectContaining({
              reviewedVersions: ["3.3.0", "3.3.3"],
              applicability: expect.objectContaining({ runtime: "unverified" }),
            }),
          }),
        ]),
      });
      const redisKnowledge = await client.callTool({
        name: "vext_knowledge_search",
        arguments: {
          query: "ioredis",
          kinds: ["knowledge"],
          limit: 5,
        },
      });
      expect(JSON.stringify(redisKnowledge.structuredContent)).toContain("K08");
      const draft = await client.callTool({
        name: "vext_generate_changes",
        arguments: {
          recipeId: "RCP-11",
          name: "Billing Event",
          options: {
            description: "Billing event contract.",
            fields: { id: "string" },
          },
        },
      });
      expect(draft.structuredContent).toMatchObject({
        status: "ok",
        data: { kind: "change-set", verdict: "ready" },
      });
      expect(JSON.stringify(draft.structuredContent)).toContain(
        "src/types/shared/billing-event.d.ts",
      );
      const validateDraft = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          changeSet: (
            draft.structuredContent as { data: { changeSet: unknown } }
          ).data.changeSet,
        },
      });
      expect(validateDraft.structuredContent).toMatchObject({
        status: "ok",
        data: { verdict: "valid", fileCount: 1 },
      });
      const existingFile = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          files: [
            {
              path: "src/routes/hello.ts",
              action: "create",
              encoding: "utf8",
              content: "export {};",
            },
          ],
        },
      });
      expect(existingFile.structuredContent).toMatchObject({
        status: "ok",
        data: { verdict: "invalid" },
      });
      expect(JSON.stringify(existingFile.structuredContent)).toContain(
        "already exists",
      );
      const sharedPackageFile = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          files: [
            {
              path: "packages/models/src/order.ts",
              action: "create",
              encoding: "utf8",
              content: "export interface Order {}\n",
            },
          ],
        },
      });
      expect(sharedPackageFile.structuredContent).toMatchObject({
        status: "ok",
        data: {
          verdict: "valid",
          fileCount: 1,
          files: [
            {
              path: "packages/models/src/order.ts",
              verdict: "valid",
              directory: {
                source: "workspace-shared-package",
                packageId: "models",
              },
            },
          ],
        },
      });
      expect(JSON.stringify(sharedPackageFile.structuredContent)).toContain(
        "Run tests for every workspace service that consumes the changed shared package.",
      );
      const unsupportedDirectory = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          files: [
            {
              path: "storage/notes.md",
              action: "create",
              encoding: "utf8",
              content: "# Notes\n",
            },
          ],
        },
      });
      expect(unsupportedDirectory.structuredContent).toMatchObject({
        status: "ok",
        data: {
          verdict: "invalid",
          files: [{ path: "storage/notes.md", verdict: "invalid" }],
        },
      });
      expect(JSON.stringify(unsupportedDirectory.structuredContent)).toContain(
        "outside supported Vext candidate directories",
      );
      const routeDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: { recipeId: "RCP-01", name: "Account Profile" },
      });
      expect(routeDraft.structuredContent).toMatchObject({
        status: "ok",
        data: { kind: "change-set", verdict: "ready" },
      });
      expect(JSON.stringify(routeDraft.structuredContent)).toContain(
        "src/routes/account-profile.ts",
      );
      expect(JSON.stringify(routeDraft.structuredContent)).toContain(
        "responses",
      );
      const serviceDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: {
          recipeId: "RCP-05",
          name: "Billing Account",
          options: { output: { ok: "boolean", checkedAt: "string" } },
        },
      });
      expect(JSON.stringify(serviceDraft.structuredContent)).toContain(
        "src/types/server/services/billing-account.ts",
      );
      expect(JSON.stringify(serviceDraft.structuredContent)).not.toContain(
        "type Collection",
      );
      const modelDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: { recipeId: "RCP-06", name: "Billing Ledger" },
      });
      expect(JSON.stringify(modelDraft.structuredContent)).toContain(
        "VextModelDefinition",
      );
      const testDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: { recipeId: "RCP-10", name: "Billing Ledger" },
      });
      expect(JSON.stringify(testDraft.structuredContent)).not.toContain(
        "expect(true).toBe(true)",
      );
      const localeDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: {
          recipeId: "RCP-09",
          name: "Checkout Copy",
          options: { module: "order/payment", locale: "zh-CN" },
        },
      });
      expect(JSON.stringify(localeDraft.structuredContent)).toContain(
        "src/frontend/locales/order/payment/zh-CN.json",
      );
      const schemaDraft = await client.callTool({
        name: "vext_generate_changes",
        arguments: { recipeId: "RCP-15", name: "Payment Request" },
      });
      expect(schemaDraft.structuredContent).toMatchObject({
        status: "ok",
        data: { kind: "change-set", verdict: "ready" },
      });
      expect(JSON.stringify(schemaDraft.structuredContent)).toContain(
        "src/schemas/payment-request.ts",
      );
      const invalid = await client.callTool({
        name: "vext_generate_changes",
        arguments: { recipeId: "RCP-01", name: "Billing/Archive" },
      });
      expect(invalid.isError).toBe(true);
      expect(JSON.stringify(invalid.structuredContent)).toContain(
        "VEXT_VALIDATION_FAILED",
      );
      const weakRouteCandidate = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          files: [
            {
              path: "src/routes/weak-route.ts",
              action: "create",
              encoding: "utf8",
              content:
                'import { defineRoutes } from "vextjs";\n\nexport default defineRoutes((app) => {\n  app.get("/", { docs: { summary: "Weak", tags: ["Weak"] } }, (_req, res) => res.json({ ok: true }));\n});\n',
            },
          ],
        },
      });
      expect(weakRouteCandidate.structuredContent).toMatchObject({
        status: "ok",
        data: { verdict: "invalid" },
      });
      expect(JSON.stringify(weakRouteCandidate.structuredContent)).toContain(
        "RouteOptions.responses",
      );
      const placeholderTestCandidate = await client.callTool({
        name: "vext_validate_changes",
        arguments: {
          files: [
            {
              path: "test/unit/placeholder.test.ts",
              action: "create",
              encoding: "utf8",
              content:
                'import { expect, it } from "vitest";\n\nit("placeholder", () => {\n  expect(true).toBe(true);\n});\n',
            },
          ],
        },
      });
      expect(placeholderTestCandidate.structuredContent).toMatchObject({
        status: "ok",
        data: { verdict: "invalid" },
      });
      expect(
        JSON.stringify(placeholderTestCandidate.structuredContent),
      ).toContain("placeholder assertion");
      await writeFile(
        join(rootDir, "src", "routes", "warn.ts"),
        'import { defineRoutes } from "vextjs";\n\nexport default defineRoutes((app) => {\n  app.get("/", { docs: { summary: "Warn", tags: ["Warn"] } }, (_req, res) => res.json({ ok: true }));\n});\n',
      );
      await writeFile(
        join(rootDir, "src", "config", "development.ts"),
        'export default { rateLimit: { enabled: true, store: { type: "redis", url: process.env.VEXT_REDIS_URL ?? process.env.REDIS_URL } } };\n',
      );
      await writeFile(
        join(rootDir, "src", "config", "production.ts"),
        'export default { rateLimit: { enabled: true, store: { type: "redis" } } };\n',
      );
      const projectDiagnostics = await client.callTool({
        name: "vext_project_check",
        arguments: { domain: "route", diagnosticLimit: 10 },
      });
      expect(JSON.stringify(projectDiagnostics.structuredContent)).toContain(
        "VEXT_MCP_ROUTE_RESPONSE_SCHEMA_MISSING",
      );
      expect(JSON.stringify(projectDiagnostics.structuredContent)).toContain(
        "VEXT_MCP_DEPRECATED_DOCS_TAGS",
      );
      const rateLimitDiagnostics = await client.callTool({
        name: "vext_project_check",
        arguments: { domain: "rateLimit", diagnosticLimit: 10 },
      });
      expect(JSON.stringify(rateLimitDiagnostics.structuredContent)).toContain(
        "VEXT_MCP_RATE_LIMIT_REDIS_ENV_REQUIRED",
      );
      const allConfigDiagnostics = await client.callTool({
        name: "vext_project_check",
        arguments: {
          domain: "rateLimit",
          diagnosticLimit: 20,
          configTarget: "all",
        },
      });
      expect(allConfigDiagnostics.structuredContent).toMatchObject({
        status: "ok",
        data: { configTarget: "all" },
      });
      expect(JSON.stringify(allConfigDiagnostics.structuredContent)).toContain(
        "[production] Rate limiting has no proven static Redis target.",
      );
      const stale = await client.callTool({
        name: "vext_project_check",
        arguments: {
          expectedIdentity: {
            projectId: "0".repeat(64),
            contextRevision: "0".repeat(64),
          },
        },
      });
      expect(stale.isError).toBe(true);
      expect(JSON.stringify(stale.structuredContent)).toContain(
        "VEXT_CONTEXT_STALE",
      );
      const workspaceCapability = await client.callTool({
        name: "vext_capability_check",
        arguments: { capability: "fw.project.workspace" },
      });
      expect(workspaceCapability.structuredContent).toMatchObject({
        status: "ok",
        data: { projectState: "enabled" },
      });
      const runtimeCapability = await client.callTool({
        name: "vext_capability_check",
        arguments: { capability: "fw.diagnostics.records" },
      });
      expect(runtimeCapability.structuredContent).toMatchObject({
        status: "ok",
        data: { projectState: "unknown" },
      });
      expect(JSON.stringify(runtimeCapability.structuredContent)).toContain(
        "vext_runtime_inspect",
      );
      const runtimeMissing = await client.callTool({
        name: "vext_runtime_inspect",
        arguments: { section: "summary" },
      });
      expect(runtimeMissing.structuredContent).toMatchObject({
        status: "ok",
        data: { availability: "unavailable", snapshot: null },
      });
      const identity = (
        await inspectVextProject({
          rootDir,
          frameworkVersion: "2.0.0",
        })
      ).identity;
      await mkdir(join(rootDir, ".vext", "runtime"), { recursive: true });
      await writeFile(
        join(rootDir, ".vext", "runtime", "snapshot.json"),
        `${JSON.stringify(
          {
            schemaVersion: 1,
            identity: { contextRevision: identity.contextRevision },
            runtimeIdentity: {
              mode: "development",
              pid: 1234,
              contextRevision: identity.contextRevision,
            },
            updatedAt: "2026-09-13T14:00:00.000Z",
            summary: { state: "ready" },
            workers: [{ id: 1, pid: 1235, state: "ready" }],
            reloads: [{ id: "reload-1", status: "success" }],
            events: [
              { id: "event-1", type: "ready" },
              { id: "event-2", type: "reload" },
            ],
          },
          null,
          2,
        )}\n`,
      );
      const runtimeEvents = await client.callTool({
        name: "vext_runtime_inspect",
        arguments: { section: "events", limit: 1 },
      });
      expect(runtimeEvents.structuredContent).toMatchObject({
        status: "ok",
        data: {
          availability: "legacy",
          runtimeIdentity: null,
          events: [],
          runtimeEvidence: {
            behaviorVerified: false,
            ownership: "unverified",
            liveness: "unverified",
            sourceFreshness: "unverified",
          },
          pageInfo: { nextCursor: null },
          resyncRequired: false,
        },
      });
      const runtimeResource = await client.readResource({
        uri: "vext://runtime/snapshot",
      });
      expect(runtimeResource.contents[0]?.text).toContain(
        '"availability": "legacy"',
      );
      const hostKnowledge = await client.callTool({
        name: "vext_knowledge_search",
        arguments: { ids: ["cli.mcp"] },
      });
      expect(JSON.stringify(hostKnowledge.structuredContent)).toContain(
        "vext mcp sync",
      );
      const resource = await client.readResource({
        uri: "vext://catalog/recipes",
      });
      expect(resource.contents[0]?.text).toContain("RCP-17");
      const structure = await client.readResource({
        uri: "vext://project/structure",
      });
      expect(structure.contents[0]?.text).toContain("workspace");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

async function createFixtureProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "vext-mcp-"));
  await mkdir(join(dir, "src", "config"), { recursive: true });
  await mkdir(join(dir, "src", "routes"), { recursive: true });
  await mkdir(join(dir, "src", "services"), { recursive: true });
  await mkdir(join(dir, "src", "jobs", "billing"), { recursive: true });
  await mkdir(join(dir, "src", "locales", "billing"), { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: "fixture-app",
        version: "1.0.0",
        dependencies: { vextjs: "2.0.0", "@fixture/models": "workspace:*" },
      },
      null,
      2,
    ),
  );
  await writeFile(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "NodeNext" } }),
  );
  await writeFile(
    join(dir, "src", "config", "default.ts"),
    'export default { server: { port: 3000 }, jobs: { timezone: "UTC", redis: { namespace: "billing-test" } }, dev: { mcp: { enabled: true, hosts: ["codex"], sync: "check" } } };\n',
  );
  await mkdir(join(dir, "packages/models/src"), { recursive: true });
  await writeFile(
    join(dir, "packages/models/package.json"),
    JSON.stringify({
      name: "@fixture/models",
      version: "1.0.0",
      exports: { "./user": "./dist/user.js" },
    }),
  );
  await writeFile(
    join(dir, "packages/models/src/user.ts"),
    "export const user = {};",
  );
  await writeFile(
    join(dir, "vext.workspace.jsonc"),
    JSON.stringify(
      {
        schemaVersion: 1,
        hosts: ["codex"],
        services: [{ id: "api", root: ".", sharedPackages: ["models"] }],
        sharedPackages: [
          {
            id: "models",
            root: "packages/models",
            kind: "models",
            sourceExports: { "./user": "src/user.ts" },
          },
        ],
        policyDefaults: { outputLanguage: "zh" },
      },
      null,
      2,
    ),
  );
  await writeFile(
    join(dir, "src", "routes", "hello.ts"),
    "export default app => { app.get('/', { responses: { 200: { ok: 'boolean!' } } }, (req, res) => res.json({ ok: true })); };\n",
  );
  await writeFile(
    join(dir, "src", "jobs", "billing", "close.ts"),
    'import { defineJob } from "vextjs";\n\nexport default defineJob({\n  name: "billing.closeInvoice",\n  description: "Close overdue invoices.",\n  tags: ["billing"],\n  cron: "0 * * * *",\n  timezone: "UTC",\n  async handler() {}\n});\n',
  );
  return dir;
}

it("reports stable Jobs config diagnostics and accepts a corrected public declaration", async () => {
  rootDir = await createFixtureProject();
  const configFile = join(rootDir, "src/config/default.ts");
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createVextMcpServer({ rootDir, version: "2.0.0" });
  const client = new Client(
    { name: "jobs-config-regression", version: "1.0.0" },
    { versionNegotiation: { mode: "legacy" } },
  );
  try {
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    const check = () =>
      client.callTool({
        name: "vext_project_check",
        arguments: { domain: "jobs", configTarget: "production" },
      });
    const invalidTimezone = "Office/Local";
    await writeFile(
      configFile,
      `export default { jobs: { timezone: "${invalidTimezone}" } };`,
    );
    const invalid = await check();
    expect(invalid.isError).toBe(false);
    expect(invalid.structuredContent).toMatchObject({
      status: "ok",
      data: {
        staticVerdict: "invalid",
        runtimeVerified: false,
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: "VEXT_MCP_JOBS_CONFIG_INVALID",
            severity: "error",
            sourceFile: "src/config/default.ts",
            message: "[production] Invalid Jobs configuration.",
            recommendedAction: expect.stringContaining(
              "verify application startup",
            ),
          }),
        ]),
      },
    });
    expect(JSON.parse(invalid.content[0]!.text as string)).toEqual(
      invalid.structuredContent,
    );
    expect(JSON.stringify(invalid)).not.toContain(invalidTimezone);

    await writeFile(
      configFile,
      'export default { jobs: { timezone: "UTC" } };',
    );
    const valid = await check();
    expect(valid.structuredContent).toMatchObject({
      status: "ok",
      data: { staticVerdict: "valid", diagnostics: [], runtimeVerified: false },
    });
  } finally {
    await client.close();
    await server.close();
  }
});

it("uses one unknown Jobs state for public true, false, dynamic and unavailable evidence", async () => {
  rootDir = await createFixtureProject();
  const configFile = join(rootDir, "src/config/default.ts");
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createVextMcpServer({ rootDir, version: "2.0.0" });
  const client = new Client(
    { name: "jobs-state-regression", version: "1.0.0" },
    { versionNegotiation: { mode: "legacy" } },
  );
  const reason =
    "Effective Jobs configuration is unknown. Review the public declarations and static prerequisites, then verify scheduling in the selected deployment.";
  try {
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    for (const [expression, declaredEnabled] of [
      ["true", true],
      ["false", false],
      ["chooseEnabled()", null],
    ] as const) {
      await writeFile(
        configFile,
        `function chooseEnabled() { return true; } export default { jobs: { enabled: ${expression}, timezone: "UTC" } };`,
      );
      const details = await client.callTool({
        name: "vext_project_inspect",
        arguments: { section: "jobs" },
      });
      const capability = await client.callTool({
        name: "vext_capability_check",
        arguments: { capability: "fw.jobs.cron" },
      });
      const readiness = {
        projectState: "unknown",
        runtimeVerified: false,
        reason,
      };
      expect(details.structuredContent).toMatchObject({
        details: {
          config: { declarationScope: "public-source", declaredEnabled },
          jobs: [{ staticTimezone: "UTC", staticCoordinationMode: "auto" }],
          readiness,
        },
      });
      expect(capability.structuredContent).toMatchObject({
        data: {
          projectState: "unknown",
          reason,
          runtimeEvidence: { status: "not-requested", behaviorVerified: false },
        },
      });
      expect(JSON.stringify(details)).not.toContain(
        "project scheduling is disabled",
      );
      if (declaredEnabled === false)
        expect(JSON.stringify(capability.structuredContent)).toContain(
          "declares jobs.enabled as false",
        );
    }

    const unavailable = await inspectVextProject({
      rootDir,
      frameworkVersion: "2.0.0",
      limits: { maxFiles: 1 },
    });
    expect(projectAssistantSection(unavailable, "jobs")).toMatchObject({
      state: "partial",
      items: [],
      metadata: {
        config: null,
        readiness: { projectState: "unknown", runtimeVerified: false, reason },
      },
    });
  } finally {
    await client.close();
    await server.close();
  }
});

it("separates framework support, selected configuration, coverage and runtime evidence", async () => {
  rootDir = await createFixtureProject();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createVextMcpServer({ rootDir, version: "2.1.0" });
  const client = new Client(
    { name: "state-fixture", version: "1.0.0" },
    {
      versionNegotiation: { mode: "legacy" },
    },
  );
  try {
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    const check = (
      capability: string,
      configTarget: "development" | "production" = "production",
    ) =>
      client.callTool({
        name: "vext_capability_check",
        arguments: { capability, configTarget },
      });
    const matched = await check("fw.project.workspace");
    expect(matched.structuredContent).toMatchObject({
      data: {
        projectState: "enabled",
        applicability: "unknown",
        analysisCoverage: "complete",
      },
    });
    await writeFile(
      join(rootDir, "src/config/production.ts"),
      "export default { frontend: { enabled: false } };",
    );
    expect((await check("fw.frontend.render")).structuredContent).toMatchObject(
      {
        data: {
          projectState: "unknown",
          framework: { installation: "not-installed" },
        },
      },
    );
    await mkdir(join(rootDir, "node_modules/vextjs"), { recursive: true });
    await writeFile(
      join(rootDir, "node_modules/vextjs/package.json"),
      '{"name":"vextjs","version":"2.1.0","exports":{".":"./entry.mjs"}}',
    );
    await writeFile(
      join(rootDir, "node_modules/vextjs/entry.mjs"),
      "export const version = '2.1.0';",
    );
    const disabled = await check("fw.frontend.render");
    expect(disabled.structuredContent).toMatchObject({
      data: {
        frameworkSupport: "supported",
        applicability: "unknown",
        projectState: "disabled",
        configTarget: "production",
        framework: {
          knowledgeVersion: "2.1.0",
          declaredRange: "2.0.0",
          installedVersion: "2.1.0",
          installation: "matched",
        },
        runtimeEvidence: { status: "not-requested", behaviorVerified: false },
      },
    });
    const development = await check("fw.frontend.render", "development");
    expect(development.structuredContent).toMatchObject({
      data: {
        projectState: "unknown",
        configTarget: "development",
        analysisCoverage: "complete",
      },
    });
    await writeFile(
      join(rootDir, "src/config/production.ts"),
      "function enabled() { return false; } export default { frontend: { enabled: enabled() } };",
    );
    const dynamic = await check("fw.frontend.render");
    expect(dynamic.structuredContent).toMatchObject({
      data: {
        projectState: "unknown",
        runtimeEvidence: { behaviorVerified: false },
      },
    });
    const services = await check("fw.modules.services");
    expect(services.structuredContent).toMatchObject({
      data: {
        projectState: "not-detected",
        analysisCoverage: "complete",
      },
    });
    expect(JSON.parse(disabled.content[0]!.text as string)).toEqual(
      disabled.structuredContent,
    );
  } finally {
    await client.close();
    await server.close();
  }
});

it("exposes Jobs expected Master IPC prerequisites through real MCP calls", async () => {
  rootDir = await createFixtureProject();
  await writeFile(
    join(rootDir, "src/config/default.ts"),
    "export default {cluster:{enabled:true},jobs:{},rateLimit:{enabled:true}};",
  );
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createVextMcpServer({ rootDir, version: "2.0.0" });
  const client = new Client(
    { name: "jobs-proof", version: "1.0.0" },
    { versionNegotiation: { mode: "legacy" } },
  );
  try {
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    const capability = await client.callTool({
      name: "vext_capability_check",
      arguments: { capability: "fw.jobs.cron" },
    });
    expect(capability.structuredContent).toMatchObject({
      status: "ok",
      data: {
        frameworkSupport: "supported",
        projectState: "unknown",
        analysisCoverage: "complete",
        runtimeEvidence: { status: "not-requested", behaviorVerified: false },
      },
    });
    expect(JSON.stringify(capability.structuredContent)).toContain(
      "Master IPC",
    );
    const rateLimit = await client.callTool({
      name: "vext_capability_check",
      arguments: { capability: "fw.http.rate-limit" },
    });
    expect(rateLimit.structuredContent).toMatchObject({
      data: { projectState: "unknown" },
    });
    const check = await client.callTool({
      name: "vext_project_check",
      arguments: { profile: "standard", configTarget: "production" },
    });
    expect(check.structuredContent).toMatchObject({
      status: "ok",
      data: { staticVerdict: "valid", runtimeVerified: false },
    });
    expect(JSON.stringify(check.structuredContent)).not.toContain(
      "VEXT_MCP_JOBS_CLUSTER_REDIS_REQUIRED",
    );
  } finally {
    await client.close();
    await server.close();
  }
});
