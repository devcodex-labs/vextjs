import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createCodeDocAccessDescriptor } from "../../../src/lib/docs/access/filter.js";
import { normalizeDocsConfig } from "../../../src/lib/docs/normalize-config.js";
import { loadCodeDocs } from "../../../src/lib/docs/sources/code-jsdoc-source.js";
import type { VextDocsConfig } from "../../../src/lib/docs/types.js";
import { modelRenderer } from "./model-renderer-fixture.js";

type ModelsConfig = NonNullable<VextDocsConfig["code"]>["models"];

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vext-model-legacy-"));
  const definition =
    "export default { schema: dsl => dsl({ amount: 'number!' }) }";
  const files: Record<string, string> = {
    "src/models/probe.ts": `/** Probe model. */
export default { collection: 'probe_records', schema: dsl => dsl({ message: 'string!' }) }
/** Probe helper. */
export function describeProbe() {}
/** Probe constant. */
export const PROBE = 'example';`,
    "src/models/billing/invoice.ts": definition,
    "src/models/cn/billing/order.js": definition,
    "src/models/cn/billing/extra/deep.ts": definition,
    "src/models/_private.ts": definition,
    "src/models/ignored.test.ts": definition,
    "src/models/force.model": definition,
    "src/custom/stock.ts": definition,
    "dist/models/built.js": definition,
  };
  for (const [file, source] of Object.entries(files)) {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, source);
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function legacyEvidence(models?: ModelsConfig) {
  async function collect(source: ModelsConfig = models, modelsDir?: string) {
    const document = await loadCodeDocs({
      rootDir: root,
      srcDir: join(root, "dist"),
      modelsDir,
      config: normalizeDocsConfig({ docs: { code: { models: source } } }),
    });
    const { generatedAt, ...contents } = document;
    expect(generatedAt).toEqual(expect.any(String));
    const renderer = modelRenderer();
    return {
      ...contents,
      groups: renderer
        .groupCodeItems(document.items, "model")
        .map(({ id }) => id),
      entries: document.items.map((item) => {
        const acl = createCodeDocAccessDescriptor(item);
        const anchor = renderer.codeAnchorId(item);
        renderer.state.sources = [];
        const link = renderer.linkForAnchor(anchor);
        renderer.state.sources = [{ id: "all" }, { id: "internal" }];
        renderer.state.activeSourceId = "internal";
        renderer.state.view = "model";
        return {
          acl,
          anchor,
          link,
          viewLink: renderer.linkForAnchor(anchor),
          source: renderer.sourceLinkHref(item),
          usage: renderer.createUsageSnippet(item),
        };
      }),
    };
  }

  const defaults = await collect();
  const fromDatabaseDir = await collect(models, "custom");
  const custom = await collect(
    { ...(typeof models === "object" ? models : {}), dir: "custom" },
    "models",
  );
  const filters = await collect({
    ...(typeof models === "object" ? models : {}),
    include: ["**/*.ts", "**/*.model"],
    exclude: ["**/invoice.ts"],
  });
  await rm(join(root, "src"), { recursive: true });
  return {
    defaults,
    fromDatabaseDir,
    custom,
    filters,
    fallback: await collect(),
  };
}

async function expectLegacySnapshot(
  evidence: Awaited<ReturnType<typeof legacyEvidence>>,
) {
  const fixture = new URL(
    "./__snapshots__/model-legacy-v2.1.0.json",
    import.meta.url,
  );
  // Ignore formatting of the fixture itself while comparing JSON property
  // and array order alongside every value.
  const recorded = JSON.parse(await readFile(fixture, "utf8"));
  expect(JSON.stringify(evidence)).toBe(JSON.stringify(recorded));
}

it("matches the v2.1.0 monSQLize Code Docs baseline", async () => {
  const evidence = await legacyEvidence();
  expect(evidence.defaults.entries.map((entry) => entry.acl.id)).toEqual([
    "model:BillingInvoice#default",
    "model:CnBillingOrder#default",
    "model:Probe#default",
    "model:Probe#describeProbe",
    "model:Probe#PROBE",
  ]);
  expect(evidence.defaults.entries[2]?.usage).toContain(
    'app.db.model("probe_records")',
  );
  expect(evidence.filters.items.map((item) => item.id)).toContain(
    "model:Force#default",
  );
  expect(evidence.fallback.items.map((item) => item.sourceFile)).toEqual([
    "models/built.js",
  ]);
  await expectLegacySnapshot(evidence);
});

it("preserves the same v2.1.0 output for the explicit legacy source", async () => {
  const evidence = await legacyEvidence({ parsers: ["monsqlize"] });
  await expectLegacySnapshot(evidence);
});

it("preserves historical search spacing for legacy models and other Code Docs", async () => {
  const { defaults } = await legacyEvidence();
  const probe = defaults.items.find(
    (item) => item.id === "model:Probe#default",
  )!;
  const renderer = modelRenderer();
  function search(kind: string, query: string) {
    renderer.state.query = query;
    return renderer.visibleCodeItems(kind).map(({ id }) => id);
  }
  renderer.state.codeDocs = {
    items: [
      probe,
      {
        id: "plugin:health#setup",
        kind: "plugin",
        title: "Health checks",
        exportName: "activate",
        plugin: { name: "HealthPlugin" },
      },
    ],
  };
  expect(search("model", "probe_records message")).toEqual([probe.id]);
  expect(search("model", "probe_records    message")).toEqual([]);
  expect(search("plugin", "activate    HealthPlugin")).toEqual([
    "plugin:health#setup",
  ]);
  expect(search("plugin", "activate       HealthPlugin")).toEqual([]);
});
