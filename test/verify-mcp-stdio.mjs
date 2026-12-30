import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const cli = join(repoRoot, "dist", "cli", "index.js");
const marker = "synthetic-private-metadata";
let rootDir;

try {
  rootDir = await mkdtemp(join(tmpdir(), "vext-mcp-stdio-"));
  await mkdir(join(rootDir, "src", "config"), { recursive: true });
  await mkdir(join(rootDir, "src", "jobs"), { recursive: true });
  await mkdir(join(rootDir, "src", "services"), { recursive: true });
  await writeFile(
    join(rootDir, "package.json"),
    JSON.stringify(
      {
        name: "stdio-fixture",
        version: "1.0.0",
        dependencies: { vextjs: "2.0.0" },
        scripts: { test: `echo ${marker}` },
      },
      null,
      2,
    ),
  );
  await writeFile(
    join(rootDir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "NodeNext" } }),
  );
  await writeFile(
    join(rootDir, "src", "config", "default.ts"),
    `export default { server: { port: 3000 }, cache: { redis: { password: "${marker}" } } };\n`,
  );
  await writeFile(
    join(rootDir, "src", "config", "local.ts"),
    "export default { server: { port: 4100 } };\n",
  );
  await writeFile(
    join(rootDir, "src", "services", "lookup.ts"),
    "export default class Lookup { constructor(private app: any) {} run(name: string) { return this.app.services[name].run(); } }\n",
  );
  const rejectedRoot = spawnSync(
    process.execPath,
    [cli, "mcp", "--root", join(rootDir, marker)],
    {
      cwd: rootDir,
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  assert.equal(rejectedRoot.status, 2);
  assert.equal(rejectedRoot.stdout, "");
  assert.match(rejectedRoot.stderr, /MCP startup failed/u);
  assert.ok(!rejectedRoot.stderr.includes(marker));

  const client = new Client(
    { name: "vextjs-stdio-verify", version: "1.0.0" },
    { versionNegotiation: { mode: "legacy" } },
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", "--root", rootDir],
    cwd: rootDir,
    stderr: "pipe",
  });

  try {
    await client.connect(transport);
    let stderr = "";
    transport.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const tools = await client.listTools();
    if (tools.tools.length !== 7)
      throw new Error(`Expected 7 tools, received ${tools.tools.length}.`);
    const resources = await client.listResources();
    if (resources.resources.length !== 11)
      throw new Error(
        `Expected 11 resources, received ${resources.resources.length}.`,
      );
    const prompts = await client.listPrompts();
    if (prompts.prompts.length !== 4)
      throw new Error(
        `Expected 4 prompts, received ${prompts.prompts.length}.`,
      );
    const inspect = await client.callTool({
      name: "vext_project_inspect",
      arguments: { section: "summary" },
    });
    const text = inspect.content?.[0]?.text ?? "";
    if (!text.includes("stdio-fixture"))
      throw new Error(
        "Inspect result did not include fixture package identity.",
      );
    const inspectServices = await client.callTool({
      name: "vext_project_inspect",
      arguments: { section: "serviceDependencies" },
    });
    const serviceDiagnostic =
      inspectServices.structuredContent?.details?.diagnostics?.find(
        (item) => item.level === "warn",
      );
    assert.match(
      serviceDiagnostic?.message ?? "",
      /src\/services\/lookup\.ts:1:\d+.*Cannot resolve the service key/u,
    );
    assert.ok(!serviceDiagnostic.message.includes(await realpath(rootDir)));
    const knowledge = await client.callTool({
      name: "vext_knowledge_search",
      arguments: { query: "Job", limit: 5 },
    });
    if (!JSON.stringify(knowledge).includes("fw.jobs.cron"))
      throw new Error("Knowledge search did not return Job capability.");
    const dependencyKnowledge = await client.callTool({
      name: "vext_knowledge_search",
      arguments: { query: "schema-dsl", kinds: ["knowledge"], limit: 5 },
    });
    if (!JSON.stringify(dependencyKnowledge).includes("K01"))
      throw new Error("Knowledge search did not return schema-dsl knowledge.");
    const inspectConfig = await client.callTool({
      name: "vext_project_inspect",
      arguments: { section: "config" },
    });
    assert.ok(
      inspectConfig.structuredContent.items.some(
        (item) => item.field === "server.port" && item.value === 3000,
      ),
    );
    const scripts = await client.callTool({
      name: "vext_project_inspect",
      arguments: { section: "scripts" },
    });
    assert.ok(
      scripts.structuredContent.items.some((item) => item.name === "test"),
    );
    const draft = await client.callTool({
      name: "vext_generate_changes",
      arguments: { recipeId: "RCP-01", name: "Inventory" },
    });
    assert.equal(draft.structuredContent.data.verdict, "ready");
    assert.equal(
      draft.structuredContent.data.changeSet.files[0].path,
      "src/routes/inventory.ts",
    );
    const candidate = await client.callTool({
      name: "vext_validate_changes",
      arguments: {
        profile: "syntax",
        files: [
          {
            path: "src/locales/fixture.json",
            content: `invalid fixture ${marker}`,
          },
        ],
      },
    });
    assert.equal(candidate.structuredContent.data.verdict, "invalid");
    assert.match(
      JSON.stringify(candidate.structuredContent.data.diagnostics),
      /Invalid candidate syntax/u,
    );
    const prompt = await client.getPrompt({
      name: "diagnose-vext-project",
      arguments: { symptom: marker },
    });
    const manifest = await client.readResource({
      uri: "vext://project/snapshot",
    });
    const runtimeDir = join(rootDir, ".vext", "runtime", "snapshots");
    const instanceId = randomUUID();
    const time = new Date().toISOString();
    await mkdir(runtimeDir, { recursive: true });
    await writeFile(
      join(runtimeDir, instanceId + ".json"),
      JSON.stringify({
        schemaVersion: 2,
        runtimeIdentity: {
          instanceId,
          projectId: inspect.structuredContent.identity.projectId,
          rootDir: await realpath(rootDir),
          mode: "development",
          pid: 1234,
          startedAt: time,
          sourceRevision: null,
        },
        updatedAt: time,
        summary: { state: "ready", port: 3000, details: marker },
        workers: [],
        reloads: [],
        events: [{ type: "startup-failed", error: marker }],
      }),
    );
    const runtime = await client.callTool({
      name: "vext_runtime_inspect",
      arguments: { section: "events" },
    });
    assert.equal(
      runtime.structuredContent.data.items[0].type,
      "startup-failed",
    );
    const runtimeResource = await client.readResource({
      uri: "vext://runtime/snapshot",
    });
    assert.equal(
      JSON.parse(runtimeResource.contents[0].text).data.snapshot.summary.port,
      3000,
    );
    const rejected = await client.callTool({
      name: "vext_capability_check",
      arguments: { capability: marker },
    });
    assert.equal(rejected.isError, true);
    const invalidToolInput = await client.callTool({
      name: "vext_project_check",
      arguments: { profile: marker },
    });
    assert.equal(invalidToolInput.isError, true);
    assert.equal(
      invalidToolInput.structuredContent.failure.code,
      "VEXT_VALIDATION_FAILED",
    );
    assert.match(
      invalidToolInput.structuredContent.failure.message,
      /profile/u,
    );
    assert.deepEqual(
      JSON.parse(invalidToolInput.content[0].text),
      invalidToolInput.structuredContent,
    );
    for (const result of [
      inspect,
      inspectConfig,
      scripts,
      draft,
      candidate,
      prompt,
      manifest,
      runtime,
      runtimeResource,
      rejected,
      invalidToolInput,
    ])
      assert.ok(!JSON.stringify(result).includes(marker));
    assert.ok(!stderr.includes(marker));
    console.log(
      "MCP stdio verified: 7 tools, 11 resources, 4 prompts; public facts and safe tool, resource, prompt and CLI error output.",
    );
  } finally {
    await client.close();
  }
} finally {
  if (rootDir) await rm(rootDir, { recursive: true, force: true });
}
