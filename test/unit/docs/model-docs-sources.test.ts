import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createExpressAdapter } from "../../../src/adapters/express/adapter.js";
import { createFastifyAdapter } from "../../../src/adapters/fastify/adapter.js";
import { createHonoAdapter } from "../../../src/adapters/hono/adapter.js";
import { createKoaAdapter } from "../../../src/adapters/koa/adapter.js";
import { createNativeAdapter } from "../../../src/adapters/native/index.js";
import { DEFAULT_CONFIG } from "../../../src/lib/app.js";
import {
  _applyConfigLayer,
  finalizeConfig,
} from "../../../src/lib/config-loader.js";
import { createCodeDocAccessDescriptor } from "../../../src/lib/docs/access/filter.js";
import { normalizeDocsConfig } from "../../../src/lib/docs/normalize-config.js";
import { registerDocsEndpoints } from "../../../src/lib/docs/register-docs-endpoints.js";
import {
  createCodeDocsProvider,
  loadCodeDocs,
} from "../../../src/lib/docs/sources/code-jsdoc-source.js";
import { loadModelCodeDocs } from "../../../src/lib/docs/sources/model-source.js";
import type {
  ModelDocsFile,
  ModelDocsModel,
  ModelDocsParser,
  ModelDocsSourceEntry,
  VextDocsConfig,
} from "../../../src/lib/docs/types.js";
import type { VextApp } from "../../../src/types/app.js";
import { modelRenderer } from "./model-renderer-fixture.js";

vi.mock("node:fs/promises", async (load) => {
  const fs = await load<typeof import("node:fs/promises")>();
  return { ...fs, readFile: vi.fn(fs.readFile), readdir: vi.fn(fs.readdir) };
});

let directory: string;
let root: string;
const warn = vi.fn<(message: string) => void>();

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "vext-declared-models-"));
  root = join(directory, "project");
  await mkdir(join(root, "src"), { recursive: true });
  vi.clearAllMocks();
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function file(path: string, source: string) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, source);
  return target;
}

function config(models: VextDocsConfig["code"] = {}) {
  return normalizeDocsConfig({ docs: { code: models } });
}

function options(
  parsers: readonly ModelDocsSourceEntry[],
  scan: "lazy" | "background" = "lazy",
) {
  return {
    rootDir: root,
    config: config({ models: { parsers }, scan }),
    reportModels: warn,
  };
}

// Test-only format to exercise a parser reading a batch and declaring a model.
function testParser(id = "example") {
  return {
    id,
    include: ["**/*.model", "**/a*.model"],
    parse: vi.fn((files: readonly Readonly<ModelDocsFile>[]) => ({
      models: files.flatMap(({ path, text }) =>
        text.startsWith("declare ")
          ? [
              {
                path,
                name: text.slice(8),
                line: 1,
                parseStatus: "partial" as const,
                fields: [
                  { name: "key", type: "String", mappedName: "column_key" },
                ],
                storage: { name: "mapped_storage" },
              },
            ]
          : [],
      ),
    })),
  } satisfies ModelDocsParser;
}

it("validates before freezing, replaces environment lists and preserves the legacy fields", () => {
  const parser = testParser();
  const initial = {
    openapi: {
      docs: { code: { models: { dir: "legacy", parsers: [{ parser }] } } },
    },
  };
  const finalized = finalizeConfig(_applyConfigLayer({}, initial));
  const models = finalized.openapi.docs?.code?.models;
  expect(typeof models === "object" && Object.isFrozen(models.parsers)).toBe(
    true,
  );
  expect(
    typeof models === "object" && Object.isFrozen(models.parsers?.[0]),
  ).toBe(true);
  const source = typeof models === "object" ? models.parsers?.[0] : undefined;
  expect(typeof source === "object" && Object.isFrozen(source.parser)).toBe(
    true,
  );

  const empty = _applyConfigLayer(_applyConfigLayer({}, initial), {
    openapi: { docs: { code: { models: { parsers: [] } } } },
  });
  expect(finalizeConfig(empty).openapi.docs?.code?.models).toEqual({
    dir: "legacy",
    parsers: [],
  });
  const disabled = _applyConfigLayer(_applyConfigLayer({}, initial), {
    openapi: { docs: { code: { models: false } } },
  });
  expect(finalizeConfig(disabled).openapi.docs?.code?.models).toBe(false);
  expect(config().code.models).toBe(true);
  expect(config({ models: true }).code.models).toBe(true);
  expect(config().code.enabled).toBe("auto");
  for (const parsers of [
    null,
    ["unknown"],
    ["monsqlize", "monsqlize"],
    ["prisma", { parser: "prisma" }],
    [{ parser: { ...parser, id: "prisma" } }],
    [{ parser, id: "UPPER" }],
    [{ parser, root: "../other" }],
    [{ parser, include: ["{keep,../other}/*.model"] }],
    [{ parser, exclude: ["bad[.model"] }],
    [{ parser: { id: "other", include: ["*.ts"], parse: 4 } }],
  ]) {
    expect(() =>
      finalizeConfig({
        openapi: { docs: { code: { enabled: false, models: { parsers } } } },
      }),
    ).toThrow("models.parsers");
  }
});

it("rejects malformed braces and directory-spanning extglobs in each declared source rule list", () => {
  const parser = testParser();
  function finalize(source: ModelDocsSourceEntry) {
    return finalizeConfig(
      _applyConfigLayer(
        {},
        {
          openapi: {
            docs: { code: { enabled: false, models: { parsers: [source] } } },
          },
        },
      ),
    );
  }
  for (const rules of [
    ["**/{keep,other/*.model"],
    ["**/@(.declarations/sub|visible)/*.model"],
    ["**/(@(.declarations/sub)|visible)/*.model"],
  ]) {
    expect(() => finalize({ parser: { ...parser, include: rules } })).toThrow(
      "models.parsers[0].parser.include",
    );
    expect(() => finalize({ parser, include: rules })).toThrow(
      "models.parsers[0].include",
    );
    expect(() => finalize({ parser, exclude: rules })).toThrow(
      "models.parsers[0].exclude",
    );
  }
  expect(() =>
    finalize({ parser, exclude: ["{keep,../other}/*.model"] }),
  ).toThrow("models.parsers[0].exclude");
  expect(() =>
    finalize({
      parser: { ...parser, include: ["**/{keep,{other,third}}/*.model"] },
      include: ["**/*[{].model"],
      exclude: ["**/{spare,unused}.model"],
    }),
  ).not.toThrow();
});

it("discovers both directories using brace alternatives or single-segment extglobs", async () => {
  const hidden = await file(
    "src/models/.declarations/sub/a.model",
    "declare Hidden",
  );
  const visible = await file("src/models/visible/b.model", "declare Visible");
  await file("src/models/.other/sub/c.model", "declare Other");

  for (const pattern of [
    "**/{.declarations/sub,visible}/*.model",
    "**/@(.declarations|visible)/**/*.model",
  ]) {
    vi.clearAllMocks();
    const parser = { ...testParser(), include: [pattern] };
    const docs = await loadCodeDocs(options([{ parser }]));
    expect(docs.items.map((item) => item.id)).toEqual([
      "model:example:Hidden#default",
      "model:example:Visible#default",
    ]);
    expect(vi.mocked(readFile).mock.calls.map(([path]) => path)).toEqual([
      hidden,
      visible,
    ]);
  }
});

it("does no discovery or reads for disabled sources, empty selection, or explicit empty include", async () => {
  const parser = testParser();
  await file("src/models/a.model", "declare A");
  for (const code of [
    { models: false },
    { models: { enabled: false, parsers: [{ parser }] } },
    { models: { parsers: [] } },
    { models: { parsers: [{ parser, include: [] }] } },
    { enabled: false as const, models: { parsers: [{ parser }] } },
  ]) {
    expect(
      (
        await loadCodeDocs({
          rootDir: root,
          config: config(code),
          reportModels: warn,
        })
      ).items,
    ).toEqual([]);
  }
  expect(readdir).not.toHaveBeenCalled();
  expect(readFile).not.toHaveBeenCalled();
  expect(parser.parse).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

it("reads the selected built-in source without falling back to monSQLize", async () => {
  await file("src/models/probe.ts", "export default {}");
  const schema = await file(
    "src/models/schema.prisma",
    "model Example { id Int @id }",
  );
  const docs = await loadCodeDocs(options(["prisma"]));
  expect(docs.items.map((item) => item.id)).toEqual([
    "model:prisma:Example#default",
  ]);
  expect(vi.mocked(readFile).mock.calls.map(([path]) => path)).toEqual([
    schema,
  ]);
  expect(warn).not.toHaveBeenCalled();
});

it("applies both matchers before reads, isolates roots and candidates, and deduplicates real files per source", async () => {
  const parser = testParser();
  const kept = await file("src/entities/a.model", "declare User");
  await file("src/entities/excluded.model", "declare Excluded");
  await file("src/entities/generated.test.model", "declare TestArtifact");
  await file("src/entities/aux.txt", "declare WrongExtension");
  const sibling = await file("src/other/out.model", "declare Sibling");
  const outside = join(directory, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "out.model"), "declare Outside");
  await symlink(outside, join(root, "invalid"), "dir");
  await symlink(outside, join(root, "src/entities/linked-dir.model"), "dir");
  await symlink(sibling, join(root, "src/entities/escape.model"), "file");
  await symlink(kept, join(root, "src/entities/z-alias.model"), "file");

  const entries: ModelDocsSourceEntry[] = [
    { id: "invalid", parser, root: "invalid" },
    {
      id: "customer",
      parser,
      root: "src/entities",
      include: ["**/*"],
      exclude: ["excluded.model"],
    },
    { id: "orders", parser, root: "src/entities", include: ["a.model"] },
  ];
  const docs = await loadCodeDocs({
    ...options(entries),
    config: config({
      models: { dir: "unrelated", include: ["no-match"], parsers: entries },
    }),
  });
  expect(docs.items.map((item) => item.id)).toEqual([
    "model:customer:User#default",
    "model:orders:User#default",
  ]);
  expect(
    parser.parse.mock.calls.map(([files]) => files.map(({ path }) => path)),
  ).toEqual([["a.model"], ["a.model"]]);
  expect(vi.mocked(readdir).mock.calls.map(([path]) => path)).toEqual([
    join(root, "src/entities"),
    join(root, "src/entities"),
  ]);
  expect(vi.mocked(readFile).mock.calls.map(([path]) => path)).toEqual([
    kept,
    kept,
  ]);
  expect(warn.mock.calls.flat()).toEqual(
    expect.arrayContaining([
      "[docs] model source invalid: invalid-root",
      '[docs] model source customer: invalid-file "escape.model"',
      '[docs] model source customer: invalid-file "linked-dir.model"',
    ]),
  );

  const moved = join(root, "src/entities/b.model");
  await rename(kept, moved);
  const updated = await loadCodeDocs(
    options([
      { id: "customer", parser, root: "src/entities", include: ["b.model"] },
    ]),
  );
  expect(updated.items[0]).toMatchObject({
    id: docs.items[0]!.id,
    sourceFile: "src/entities/b.model",
  });
});

it("discovers explicitly matched dot directories without opening other hidden paths", async () => {
  const modelsRoot = join(root, "src/models");
  const publicFile = await file("src/models/public.model", "declare Public");
  const declared = await file(
    "src/models/.declarations/a.model",
    "declare Selected",
  );
  await file(
    "src/models/.declarations/generated.test.model",
    "declare TestArtifact",
  );
  await file("src/models/.declarations/skip.model", "declare Excluded");
  await file("src/models/.declarations/.hidden.model", "declare HiddenFile");
  await file(
    "src/models/.declarations/.nested/b.model",
    "declare HiddenNested",
  );
  await file("src/models/.not-selected/b.model", "declare Unselected");
  const sibling = await file("src/other/out.model", "declare Sibling");
  await symlink(
    dirname(sibling),
    join(modelsRoot, ".declarations/linked.model"),
    "dir",
  );
  await symlink(
    sibling,
    join(modelsRoot, ".declarations/escape.model"),
    "file",
  );

  const defaults = await loadCodeDocs(options([{ parser: testParser() }]));
  expect(defaults.items.map((item) => item.id)).toEqual([
    "model:example:Public#default",
  ]);
  expect(vi.mocked(readdir).mock.calls.map(([path]) => path)).toEqual([
    modelsRoot,
  ]);
  expect(vi.mocked(readFile).mock.calls.map(([path]) => path)).toEqual([
    publicFile,
  ]);

  for (const pattern of [
    ".declarations/*.model",
    "**/{.declarations,.not-selected}/*.model",
  ]) {
    vi.clearAllMocks();
    const parser = { ...testParser(), include: [pattern] };
    const docs = await loadCodeDocs(
      options([
        {
          parser,
          include: [".declarations/*.model"],
          exclude: [".declarations/skip.model"],
        },
      ]),
    );
    expect(docs.items.map((item) => item.id)).toEqual([
      "model:example:Selected#default",
    ]);
    expect(parser.parse.mock.calls[0]?.[0].map(({ path }) => path)).toEqual([
      ".declarations/a.model",
    ]);
    expect(vi.mocked(readdir).mock.calls.map(([path]) => path)).toEqual([
      modelsRoot,
      join(modelsRoot, ".declarations"),
    ]);
    expect(vi.mocked(readFile).mock.calls.map(([path]) => path)).toEqual([
      declared,
    ]);
    expect(warn.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        '[docs] model source example: invalid-file ".declarations/escape.model"',
        '[docs] model source example: invalid-file ".declarations/linked.model"',
      ]),
    );
  }
});

it("projects only allowed shape, drops bad rows and duplicates, and isolates bad envelopes and exceptions", async () => {
  await file("src/models/a.model", "declare User");
  await file("src/models/b.model", "auxiliary file");
  const secret = "synthetic-internal-marker";
  const valid: ModelDocsModel = {
    name: "Order #A/B",
    path: "a.model",
    parseStatus: "partial",
    line: 1,
    primaryKey: ["b", "a"],
    storage: { name: "orders" },
    fields: [{ name: "a", nullable: false }, { name: "b" }],
    indexes: [{ fields: ["a"], unique: false }],
  };
  const parser = {
    ...testParser(),
    parse: () => ({
      models: [
        {
          ...valid,
          runtime: secret,
          fields: [{ name: "a", nullable: false, raw: secret }, { name: "b" }],
        },
        { ...valid, name: "\ud800" },
        { ...valid, name: "Outside", path: "../other.model" },
        { ...valid, name: "InvalidLine", line: 99 },
        { ...valid, name: "Duplicate" },
        { ...valid, name: "Duplicate", path: "b.model" },
        {
          ...valid,
          name: "KnownMissing",
          fields: undefined,
          parseStatus: "unavailable",
        },
      ],
      diagnostics: [
        { code: "partial", path: "a.model", line: 1, message: secret },
      ],
    }),
  } satisfies ModelDocsParser;
  const boom = {
    ...testParser("broken"),
    parse: async () => {
      throw new Error(secret);
    },
  };
  const envelope = {
    ...testParser("bad"),
    parse: () => ({ models: {} }),
  } as unknown as ModelDocsParser;
  const docs = await loadCodeDocs(
    options([
      { id: "billing", parser },
      { parser: boom },
      { parser: envelope },
    ]),
  );
  const item = docs.items.find(
    (entry) => entry.title === "billing / Order #A/B",
  )!;
  expect(docs.items).toHaveLength(2);
  expect(item).toMatchObject({
    id: "model:billing:Order%20%23A%2FB#default",
    sourceLocation: { file: "src/models/a.model", line: 1 },
    model: {
      name: "Order #A/B",
      primaryKey: ["b", "a"],
      fields: [{ name: "a", nullable: false }, { name: "b" }],
    },
  });
  expect(createCodeDocAccessDescriptor(item)).toMatchObject({
    modelKey: "billing:Order%20%23A%2FB",
  });
  expect(JSON.stringify({ docs, warnings: warn.mock.calls })).not.toContain(
    secret,
  );
  expect(warn.mock.calls.flat()).toEqual(
    expect.arrayContaining([
      "[docs] model source billing: invalid-model",
      '[docs] model source billing: duplicate-model "b.model":1',
      "[docs] model source broken: source-failed",
      "[docs] model source bad: source-failed",
    ]),
  );
});

it("keeps lazy reads, partial background snapshots, and legacy whole-load retries", async () => {
  const declared = await file("src/models/entry.model", "declare First");
  await file("src/models/probe.ts", "export default {}");
  const parser = testParser();
  const bad = testParser("bad");
  bad.parse.mockImplementationOnce(() => {
    throw new Error("synthetic");
  });
  const sources: ModelDocsSourceEntry[] = [
    "monsqlize",
    { parser },
    { parser: bad },
    { id: "missing", parser, root: "missing" },
  ];
  const lazy = createCodeDocsProvider(options(sources));
  const bgOptions = options(sources, "background");
  const background = createCodeDocsProvider(bgOptions);
  const first = await background();
  expect(first.items.map((item) => item.id)).toEqual([
    "model:Probe#default",
    "model:example:First#default",
  ]);
  expect(warn.mock.calls.flat()).toContain(
    "[docs] model source missing: missing-root",
  );
  await writeFile(declared, "declare Second");
  expect(await background()).toBe(first);
  expect((await lazy()).items.map((item) => item.id)).toEqual([
    "model:Probe#default",
    "model:example:Second#default",
    "model:bad:Second#default",
  ]);
  expect(
    (await createCodeDocsProvider(bgOptions)()).items.map((item) => item.id),
  ).toContain("model:example:Second#default");

  vi.mocked(readFile).mockRejectedValueOnce(
    new Error("synthetic legacy read failure"),
  );
  const retried = createCodeDocsProvider(
    options(["monsqlize", { parser }], "background"),
  );
  await expect(retried()).rejects.toThrow("synthetic legacy read failure");
  expect((await retried()).items.map((item) => item.id)).toEqual([
    "model:Probe#default",
    "model:example:Second#default",
  ]);
});

it.each([
  ["native", (app: VextApp) => createNativeAdapter({}, app)],
  ["hono", createHonoAdapter],
  ["fastify", (app: VextApp) => createFastifyAdapter({}, app)],
  ["express", (app: VextApp) => createExpressAdapter({}, app)],
  ["koa", (app: VextApp) => createKoaAdapter({}, app)],
] as const)(
  "serves filtered models over %s HTTP and strips the complete parser tree",
  async (_label, createAdapter) => {
    await file(
      "src/models/probe.ts",
      "export default { collection: 'probe_records' }",
    );
    await file("private-root/entry.model", "declare Order #A/B");
    const parser = Object.assign(testParser(), {
      privateMetadata: "synthetic-private-parser-marker",
    });
    const code = {
      scan: "background" as const,
      models: {
        title: "Legacy title",
        parsers: [
          "monsqlize",
          {
            id: "billing",
            parser,
            root: "private-root",
            include: ["entry.model"],
            exclude: ["internal-filter.model"],
          },
        ],
      },
    } satisfies VextDocsConfig["code"];
    const modelId = "model:billing:Order%20%23A%2FB#default";
    const legacyId = "model:Probe#default";

    async function serve(docs: VextDocsConfig) {
      const app = {
        config: DEFAULT_CONFIG,
        logger: { info: vi.fn(), warn, error: vi.fn() },
      } as unknown as VextApp;
      app.adapter = createAdapter(app);
      registerDocsEndpoints(app, { paths: {} }, { rootDir: root, docs });
      return app.adapter.listen(0, "127.0.0.1");
    }

    const builtin = await serve({ code });
    try {
      const body = await (
        await fetch(
          `http://${builtin.host}:${builtin.port}/_vext/docs/code.json`,
        )
      ).json();
      expect(body.items.map((item: { id: string }) => item.id)).toEqual([
        legacyId,
        modelId,
      ]);
    } finally {
      await builtin.close();
    }

    for (const mode of ["off", "visibility-only", "enforce"] as const) {
      const server = await serve({
        code,
        sources: [
          { id: "all", match: "/**", default: true },
          { id: "include", match: "/sdk/**", code: { include: ["billing"] } },
          { id: "exclude", match: "/sdk/**", code: { exclude: [legacyId] } },
          {
            id: "empty",
            match: "/sdk/**",
            code: { include: ["no-such-item"] },
          },
          { id: "default-only", match: "/sdk/**", default: true },
          {
            id: "denied",
            match: "/sdk/**",
            code: { include: ["billing"] },
            access: { visible: false },
          },
        ],
        access: {
          mode,
          resolver: ({ descriptor, request }) =>
            descriptor.kind !== "model" ||
            descriptor.modelKey !== "billing:Order%20%23A%2FB" ||
            request?.headers?.["x-doc-viewer"] === "allowed",
        },
      });
      try {
        const get = (endpoint: string, viewer = "allowed") =>
          fetch(`http://${server.host}:${server.port}/_vext/docs/${endpoint}`, {
            headers: { "x-doc-viewer": viewer },
          });
        const json = (endpoint: string, viewer?: string) =>
          get(endpoint, viewer).then((response) => response.json());
        const exposed = await json("config.json");
        expect(exposed.code.models).toEqual({ title: "Legacy title" });
        expect(
          exposed.sources.map((source: { id: string }) => source.id),
        ).toEqual(["all", "include", "exclude", "empty"]);
        expect(JSON.stringify(exposed)).not.toMatch(
          /private-root|internal-filter|synthetic-private-parser-marker|parsers/u,
        );
        const ids = async (endpoint: string, viewer?: string) =>
          (await json(endpoint, viewer)).items.map(
            (item: { id: string }) => item.id,
          );
        expect(await ids("code.json?source=all", "denied")).toEqual(
          mode === "off" ? [legacyId, modelId] : [legacyId],
        );
        expect(await ids("search.json?source=all", "denied")).toEqual(
          mode === "off" ? [legacyId, modelId] : [legacyId],
        );
        expect(await ids("code.json?source=all")).toEqual([legacyId, modelId]);
        expect(await ids("code.json?source=include")).toEqual([modelId]);
        expect(await ids("code.json?source=exclude")).toEqual([modelId]);
        expect(await ids("code.json?source=empty")).toEqual([]);
        expect((await get("code.json?source=denied")).status).toBe(404);
        expect((await get("menu.json")).status).toBe(404);
      } finally {
        await server.close();
      }
    }
  },
);

it("uses separate anchors, raw labels, location-only display, and visible-model search", async () => {
  const parser = testParser();
  await file("src/models/a.model", "declare Order #A/B");
  await file("src/models/b.model", "declare order #A/B");
  const docs = await loadModelCodeDocs({
    srcDir: join(root, "src"),
    rootDir: root,
    source: config({ models: { parsers: [{ id: "billing", parser }] } }).code
      .models,
  });
  const item = docs[0]!;
  const renderer = modelRenderer();
  const hex = Buffer.from(item.id).toString("hex");
  const legacy = {
    id: "model:Probe#default",
    kind: "model" as const,
    title: "models.Probe",
    sourceFile: `${hex}/probe.ts`,
    sourceLocation: { file: `${hex}/probe.ts`, line: 1 },
  };
  const anchor = renderer.codeAnchorId(item);
  const legacyAnchor = renderer.codeAnchorId(legacy);
  const ids = [
    anchor,
    legacyAnchor,
    renderer.codeAnchorId(docs[1]!),
    ...renderer
      .groupCodeItems([legacy, ...docs], "model")
      .map((section) => section.id),
  ];
  expect(new Set(ids).size).toBe(ids.length);
  expect(anchor).toBe(`vext-docs-declared-model-${hex}`);
  expect(legacyAnchor).toBe("vext-docs-code-model-probe-default");
  for (const sources of [[], [{ id: "all" }, { id: "subset" }]]) {
    renderer.state.sources = sources;
    renderer.state.activeSourceId = "subset";
    renderer.state.view = "model";
    for (const id of [anchor, legacyAnchor]) {
      renderer.window.location = new URL(renderer.linkForAnchor(id));
      expect(renderer.parseHashState().anchor).toBe(id);
    }
  }
  expect(renderer.codeTreePath(item)).toEqual({
    segments: ["billing"],
    leaf: "Order #A/B",
  });
  expect(renderer.sourceLinkHref(item)).toBe("");
  expect(renderer.sourceLinkHref(legacy)).toContain("/_vext/docs/source?file=");
  const rendered = renderer.createCodeItem(item).text;
  expect(rendered).toContain("src/models/a.model:1");
  expect(rendered).toContain("—");
  expect(rendered).toContain("partial");
  expect(rendered).not.toMatch(
    /Open source|Registry key|Required|app\.db\.|\bno\b/u,
  );
  renderer.state.codeDocs = { items: [item, legacy] };
  for (const query of [
    "Order #A/B",
    "String",
    "column_key",
    "mapped_storage",
  ]) {
    renderer.state.query = query;
    expect(renderer.visibleCodeItems("model").map(({ id }) => id)).toEqual([
      item.id,
    ]);
  }
});
