import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { normalizeDocsConfig } from "../../../src/lib/docs/normalize-config.js";
import { loadCodeDocs } from "../../../src/lib/docs/sources/code-jsdoc-source.js";
import type {
  ModelDocsParseResult,
  ModelDocsParser,
  ModelDocsSourceEntry,
} from "../../../src/lib/docs/types.js";
import { sequelizeModelParser } from "../../fixtures/docs-models/sequelize-parser.js";

const fixtures = fileURLToPath(
  new URL("../../fixtures/docs-models", import.meta.url),
);

async function write(root: string, path: string, text: string) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text);
  return target;
}

function options(
  rootDir: string,
  parsers: readonly ModelDocsSourceEntry[],
  reportModels?: (message: string) => void,
) {
  return {
    rootDir,
    config: normalizeDocsConfig({ docs: { code: { models: { parsers } } } }),
    reportModels,
  };
}

it("uses actual JS define and TS class init declarations beside Prisma and monSQLize", async () => {
  const root = await mkdtemp(join(tmpdir(), "vext-mixed-models-"));
  const warn = vi.fn();
  try {
    await cp(join(fixtures, "prisma"), join(root, "prisma"), {
      recursive: true,
    });
    await cp(join(fixtures, "sequelize"), join(root, "src/entities"), {
      recursive: true,
    });
    await write(
      root,
      "src/entities/ignored.js",
      'sequelize.define("Ignored", { id: DataTypes.INTEGER });',
    );
    await write(
      root,
      "src/models/user.ts",
      'export default { collection: "legacy_users" };',
    );
    const sources: ModelDocsSourceEntry[] = [
      "monsqlize",
      { parser: "prisma", root: "prisma", exclude: ["audit.prisma"] },
      {
        id: "billing",
        parser: sequelizeModelParser,
        root: "src/entities",
        exclude: ["ignored.js"],
      },
    ];
    const load = () => loadCodeDocs(options(root, sources, warn));
    const docs = await load();
    expect(docs.items.map((item) => item.id)).toEqual([
      "model:User#default",
      "model:prisma:User#default",
      "model:prisma:Account#default",
      "model:billing:Invoice#default",
      "model:billing:User#default",
      "model:billing:user#default",
    ]);
    expect(docs.items[0]?.model).toMatchObject({ registryKey: "legacy_users" });
    expect(docs.items[3]).toMatchObject({
      sourceLocation: { file: "src/entities/invoice.ts" },
      model: {
        name: "Invoice",
        parserId: "sequelize",
        parseStatus: "complete",
        storage: { name: "invoices", kind: "table" },
        primaryKey: ["invoiceNumber"],
        fields: [
          { name: "invoiceNumber", type: "INTEGER" },
          {
            name: "total",
            type: "DECIMAL",
            nullable: false,
            mappedName: "amount",
          },
        ],
      },
    });
    expect(docs.items[4]).toMatchObject({
      sourceLocation: { file: "src/entities/users.js", line: 6 },
      model: {
        name: "User",
        sourceId: "billing",
        parseStatus: "complete",
        storage: { name: "billing_users", kind: "table" },
        primaryKey: ["userKey"],
        fields: [
          { name: "userKey", type: "INTEGER", mappedName: "user_key" },
          {
            name: "email",
            type: "STRING",
            nullable: false,
            mappedName: "email_addr",
          },
        ],
      },
    });
    expect(docs.items[5]?.model).toMatchObject({
      name: "user",
      parseStatus: "partial",
      fields: [
        { name: "tag", type: "STRING", nullable: true },
        { name: "dynamicField" },
      ],
    });
    expect(docs.items[5]?.model).not.toHaveProperty("primaryKey");
    expect(JSON.stringify(docs)).not.toMatch(
      /createdAt|updatedAt|MUST_NOT_EXECUTE|runtimeFields|runtimeName/u,
    );
    expect(warn.mock.calls.flat()).toEqual([
      expect.stringMatching(
        /^\[docs\] model source billing: unrecognized "users.js":\d+$/u,
      ),
      expect.stringMatching(
        /^\[docs\] model source billing: partial "users.js":\d+$/u,
      ),
    ]);

    const userFile = join(root, "src/entities/users.js");
    const js = await readFile(userFile, "utf8");
    await writeFile(
      userFile,
      js
        .replace('"User"', '"Customer"')
        .replace("email:", "contact:")
        .replace("DataTypes.STRING(320)", "DataTypes.TEXT")
        .replace('"email_addr"', '"contact_addr"')
        .replace('"billing_users"', '"billing_customers"'),
    );
    const revised = await load();
    expect(
      revised.items.some(({ id }) => id === "model:billing:User#default"),
    ).toBe(false);
    expect(
      revised.items.find(({ id }) => id === "model:billing:Customer#default")
        ?.model,
    ).toMatchObject({
      storage: { name: "billing_customers" },
      fields: expect.arrayContaining([
        expect.objectContaining({
          name: "contact",
          type: "TEXT",
          mappedName: "contact_addr",
        }),
      ]),
    });
    await writeFile(userFile, "export const noModel = true;");
    const deleted = await load();
    expect(
      deleted.items
        .filter(({ id }) => id.startsWith("model:billing:"))
        .map(({ id }) => id),
    ).toEqual(["model:billing:Invoice#default"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("skips a local object helper with a define method and a Sequelize-like name", async () => {
  const result = await sequelizeModelParser.parse([
    {
      path: "helper.js",
      text: `
        const sequelize = {
          define(name, properties) { return Object.keys(properties); }
        };
        const DataTypes = { STRING: "ordinary label" };
        export const helper = sequelize.define("Helper", { label: DataTypes.STRING });
      `,
    },
  ]);
  expect(result).toEqual({ models: [], diagnostics: [] });
});

it("projects descriptor shapes for a TypeORM compound key and two Mongoose models sharing a schema", async () => {
  // Data contract examples only. These libraries have no parser in this test.
  const root = await mkdtemp(join(tmpdir(), "vext-external-descriptors-"));
  try {
    const path = "descriptors.json";
    const mongooseFields = [
      { name: "article", type: "ObjectId", kind: "relation" },
    ] as const;
    const result = {
      models: [
        {
          name: "Membership",
          path,
          parseStatus: "complete",
          storage: { kind: "table", name: "memberships" },
          fields: [{ name: "tenant" }, { name: "account" }],
          primaryKey: ["tenant", "account"],
        },
        {
          name: "AuditLog",
          path,
          parseStatus: "partial",
          storage: { kind: "table", name: "audit_log" },
          fields: [{ name: "id", type: "uuid" }],
          primaryKey: ["id"],
        },
        {
          name: "Draft",
          path,
          parseStatus: "partial",
          storage: { kind: "collection", name: "drafts" },
          fields: mongooseFields,
        },
        {
          name: "Published",
          path,
          parseStatus: "partial",
          storage: { kind: "collection", name: "publications" },
          fields: mongooseFields,
        },
      ],
    } satisfies ModelDocsParseResult;
    await write(root, `external/${path}`, JSON.stringify(result));
    const parser: ModelDocsParser = {
      id: "descriptors",
      include: [path],
      parse: ([file]) => JSON.parse(file!.text) as ModelDocsParseResult,
    };
    const docs = await loadCodeDocs(
      options(root, [{ parser, root: "external" }]),
    );
    expect(docs.items.map(({ id }) => id)).toEqual([
      "model:descriptors:AuditLog#default",
      "model:descriptors:Draft#default",
      "model:descriptors:Membership#default",
      "model:descriptors:Published#default",
    ]);
    expect(docs.items[2]?.model).toMatchObject({
      primaryKey: ["tenant", "account"],
    });
    expect(docs.items[1]?.model).toMatchObject({
      storage: { name: "drafts" },
      fields: mongooseFields,
    });
    expect(docs.items[3]?.model).toMatchObject({
      storage: { name: "publications" },
      fields: mongooseFields,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
