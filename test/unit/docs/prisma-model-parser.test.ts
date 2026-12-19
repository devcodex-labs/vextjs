import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { createNativeAdapter } from "../../../src/adapters/native/index.js";
import { DEFAULT_CONFIG } from "../../../src/lib/app.js";
import { registerDocsEndpoints } from "../../../src/lib/docs/register-docs-endpoints.js";
import { prismaModelParser } from "../../../src/lib/docs/sources/prisma-model-parser.js";
import type { VextCodeDocsDocument } from "../../../src/lib/docs/types.js";
import type { VextApp } from "../../../src/types/app.js";

it("publishes three Prisma declarations from the whole batch in the route-free all view", async () => {
  const root = await mkdtemp(join(tmpdir(), "vext-prisma-models-"));
  const warn = vi.fn();
  try {
    await cp(
      fileURLToPath(
        new URL("../../fixtures/docs-models/prisma", import.meta.url),
      ),
      join(root, "prisma"),
      { recursive: true },
    );
    const app = {
      config: DEFAULT_CONFIG,
      logger: { info: vi.fn(), warn, error: vi.fn() },
    } as unknown as VextApp;
    app.adapter = createNativeAdapter({}, app);
    registerDocsEndpoints(
      app,
      { paths: {} },
      {
        rootDir: root,
        docs: {
          code: { models: { parsers: [{ parser: "prisma", root: "prisma" }] } },
        },
      },
    );
    const server = await app.adapter.listen(0, "127.0.0.1");
    try {
      const response = await fetch(
        `http://${server.host}:${server.port}/_vext/docs/code.json`,
      );
      expect(response.status).toBe(200);
      const docs: VextCodeDocsDocument = await response.json();
      expect(docs.items.map((item) => item.id)).toEqual([
        "model:prisma:User#default",
        "model:prisma:Account#default",
        "model:prisma:Audit#default",
      ]);
      const [user, account, audit] = docs.items;
      expect(user).toMatchObject({
        sourceLocation: { file: "prisma/accounts.prisma", line: 3 },
        model: {
          sourceId: "prisma",
          parserId: "prisma",
          name: "User",
          parseStatus: "complete",
          storage: { name: 'customer"accounts', kind: "table" },
          primaryKey: ["id"],
          fields: [
            {
              name: "id",
              type: "Int",
              kind: "scalar",
              nullable: false,
              isList: false,
              mappedName: "user_id",
              hasDefault: true,
            },
            {
              name: "name",
              type: "String",
              nullable: true,
              nativeType: "VarChar",
              hasDefault: false,
            },
            {
              name: "tier",
              type: "Tier",
              enum: ["FREE", "PAID"],
              hasDefault: true,
            },
            { name: "tags", type: "String", nullable: false, isList: true },
            { name: "note", type: "String", hasDefault: true },
            {
              name: "entries",
              type: "Account",
              kind: "relation",
              isList: true,
            },
          ],
        },
      });
      expect(account).toMatchObject({
        model: {
          parseStatus: "complete",
          primaryKey: ["number", "userId"],
          fields: expect.arrayContaining([
            {
              name: "user",
              type: "User",
              kind: "relation",
              nullable: false,
              isList: false,
              hasDefault: false,
            },
          ]),
          indexes: [
            { fields: ["label"], unique: true },
            { fields: ["userId"], unique: false },
            { fields: ["userId", "label"], unique: true },
          ],
        },
      });
      expect(audit).toMatchObject({
        sourceLocation: { file: "prisma/audit.prisma", line: 1 },
        model: {
          fields: expect.arrayContaining([
            expect.objectContaining({ name: "tier", enum: ["FREE", "PAID"] }),
          ]),
        },
      });
      expect(user?.model).not.toHaveProperty("registryKey");
      expect(user?.model).not.toHaveProperty("usage");
      expect(JSON.stringify({ docs, warnings: warn.mock.calls })).not.toMatch(
        /DOCS_FAKE_|autoincrement\(\)|now\(\)|env\(/u,
      );
      expect(warn).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("documents a MongoDB mapping, native type and cross-file composite without guessing a storage kind", async () => {
  const types = { path: "types.prisma", text: "type Address { city String }" };
  const models = {
    path: "places.prisma",
    text: `
    model Place {
      id String @id @default(auto()) @map("_id") @db.ObjectId
      address Address?
      previous Address[]
      @@map("places")
    }
  `,
  };
  const datasource = (provider: string) => ({
    path: "schema.prisma",
    text: `datasource db { provider = ${provider} }`,
  });
  const mongo = await prismaModelParser.parse([
    models,
    types,
    datasource('"mongodb"'),
  ]);
  expect(mongo.diagnostics).toEqual([]);
  expect(mongo.models).toMatchObject([
    {
      name: "Place",
      storage: { name: "places", kind: "collection" },
      fields: [
        {
          name: "id",
          type: "String",
          nativeType: "ObjectId",
          mappedName: "_id",
          hasDefault: true,
        },
        { name: "address", kind: "composite", nullable: true },
        { name: "previous", kind: "composite", nullable: false, isList: true },
      ],
    },
  ]);
  for (const provider of ['env("DOCS_PROVIDER")', '"other"']) {
    const result = await prismaModelParser.parse([
      models,
      types,
      datasource(provider),
    ]);
    expect(result.models[0]?.storage).toStrictEqual({ name: "places" });
  }
});

it("keeps reliable metadata through local damage and skips a guessed declaration boundary", async () => {
  const result = await prismaModelParser.parse([
    {
      path: "one.prisma",
      text: [
        "model Partial {",
        "  id Int @id",
        "  unknown MissingType",
        "  value String @default(",
        "}",
        "model Recovered { id Int @id }",
        "model Unavailable { ??? }",
        "model { id Int @id }",
        "model Trailing {",
        "  id Int @id",
        "  model NestedGhost",
        "  {",
        "    fake String",
        "  }",
      ].join("\r\n"),
    },
    { path: "two.prisma", text: "model Separate { id Int @id }" },
    {
      path: "three.prisma",
      text: `
      model Indexed {
        a Int
        b Int
        @@index([a(sort: Desc), b])
        @@unique([absent])
      }
    `,
    },
  ]);
  expect(
    result.models.map(({ name, parseStatus }) => [name, parseStatus]),
  ).toEqual([
    ["Partial", "partial"],
    ["Recovered", "complete"],
    ["Unavailable", "unavailable"],
    ["Trailing", "partial"],
    ["Separate", "complete"],
    ["Indexed", "partial"],
  ]);
  expect(result.models[0]).toMatchObject({
    primaryKey: ["id"],
    fields: [
      expect.objectContaining({ name: "id" }),
      expect.objectContaining({ name: "unknown", type: "MissingType" }),
      expect.objectContaining({ name: "value" }),
    ],
  });
  expect(result.models[0]?.fields?.[1]).not.toHaveProperty("kind");
  expect(result.models[0]?.fields?.[2]).not.toHaveProperty("hasDefault");
  expect(result.models[1]?.fields).toEqual([
    expect.objectContaining({ name: "id", type: "Int" }),
  ]);
  expect(result.models[2]?.fields).toBeUndefined();
  expect(result.models[3]).toMatchObject({
    primaryKey: ["id"],
    fields: [expect.objectContaining({ name: "id", type: "Int" })],
  });
  expect(result.models[5]?.primaryKey).toBeUndefined();
  expect(result.models[5]?.indexes).toEqual([
    { fields: ["a", "b"], unique: false },
  ]);
  expect(result.diagnostics).toContainEqual({
    code: "parse-failed",
    path: "one.prisma",
    line: 8,
  });
});
