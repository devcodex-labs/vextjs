import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { typegenCommand } from "../../../src/cli/typegen.js";
import {
  DevTypeChecks,
  runDevPreflight,
} from "../../../src/cli/utils/dev-preflight.js";
import { buildProjectIndex } from "../../../src/tooling/project-index/index.js";

const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

const FIXTURES_DIR = join(process.cwd(), "test", "fixtures", "typegen");
const GOLDEN_DIR = join(process.cwd(), "test", "golden", "typegen");
const SERVICE_SUPPORT_FIXTURE = join(
  process.cwd(),
  "test",
  "fixtures",
  "service-support-boundaries",
);

async function makeTreeWritable(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const entryPath = join(root, entry.name);
      if (entry.isDirectory()) await makeTreeWritable(entryPath);
      else await chmod(entryPath, 0o600);
    }),
  );
  await chmod(root, 0o700);
}

async function copyFixtureToTemp(fixtureName: string): Promise<string> {
  const tempRoot = await mkdtemp(
    join(tmpdir(), `vext-typegen-${fixtureName}-`),
  );
  const projectRoot = join(tempRoot, "project");
  await cp(join(FIXTURES_DIR, fixtureName), projectRoot, { recursive: true });
  await makeTreeWritable(projectRoot);
  return projectRoot;
}

async function copyServiceSupportFixtureToTemp(): Promise<string> {
  const projectRoot = await mkdtemp(
    join(tmpdir(), "vext-typegen-service-support-"),
  );
  await cp(join(SERVICE_SUPPORT_FIXTURE, "src"), join(projectRoot, "src"), {
    recursive: true,
  });
  await writeFile(
    join(projectRoot, "package.json"),
    `${JSON.stringify({ name: "service-support-boundaries", type: "module" }, null, 2)}\n`,
  );
  await writeFile(
    join(projectRoot, "tsconfig.json"),
    `${JSON.stringify({ compilerOptions: { module: "NodeNext" } }, null, 2)}\n`,
  );
  await mkdir(join(projectRoot, "src", "config"), { recursive: true });
  await writeFile(
    join(projectRoot, "src", "config", "default.ts"),
    "export default { port: 3000 };\n",
  );
  await makeTreeWritable(projectRoot);
  return projectRoot;
}

async function readNormalized(filePath: string): Promise<string> {
  return (await readFile(filePath, "utf-8")).replace(/\r\n/g, "\n").trimEnd();
}

describe("typegenCommand", () => {
  let projectRoot: string;

  afterEach(async () => {
    consoleLog.mockClear();
    consoleWarn.mockClear();
    consoleError.mockClear();

    if (projectRoot) {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("checks the last save with project tsc, including declarations outside reload events", async () => {
    projectRoot = await mkdtemp(join(tmpdir(), "vext-typegen-last-save-"));
    const write = async (file: string, source: string) => {
      const target = join(projectRoot, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, source);
    };
    await write("package.json", '{"name":"last-save","type":"module"}');
    await write(
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: { skipLibCheck: true, types: [] },
        include: ["shared.d.ts", "src/**/*.ts"],
      }),
    );
    await mkdir(join(projectRoot, "node_modules"));
    await symlink(
      join(process.cwd(), "node_modules/typescript"),
      join(projectRoot, "node_modules/typescript"),
      "junction",
    );
    await write("shared.d.ts", "declare type Shared = boolean;");
    await write(
      "src/types/generated/fixture.d.ts",
      "declare type Generated = boolean;",
    );
    const checks = new DevTypeChecks();
    const save = async (value: string, reason: string) => {
      checks.invalidate();
      await write(
        "src/config/default.ts",
        `const shared: Shared = ${value}; const generated: Generated = ${value}; export default {port:3000};`,
      );
      const result = await runDevPreflight({
        rootDir: projectRoot,
        language: "ts",
        tsDiagnosticsMode: "async",
        checks,
        reason,
      });
      expect(result.typegenOk).toBe(true);
    };
    try {
      await save("true", "initial");
      await save('"wrong"', "last");
      await checks.drain();
      expect(consoleError.mock.calls[0]?.[0]).toContain(
        "2 blocking error(s) after last",
      );
      expect(consoleError.mock.calls[1]?.[0]).toContain("TS2322");
      consoleError.mockClear();
      await save("false", "fixed");
      await checks.drain();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      await checks.drain();
    }
  });

  it("keeps warnings for dynamic definePlugin arguments in dev and typegen", async () => {
    projectRoot = await mkdtemp(join(tmpdir(), "vext-typegen-wrapper-"));
    const sources = {
      "package.json": '{"name":"typegen-wrapper","type":"module"}',
      "src/config/default.ts": "export default { port: 3000 };",
      "src/plugins/conditional.ts":
        'import { definePlugin as wrap } from "vextjs"; export default wrap(Math.random() > 0.5 ? { name: "a" } : { name: "b" });',
      "src/plugins/factory.ts":
        'import { nacosPlugin } from "@devcodex/nacos"; export default nacosPlugin();',
      "src/plugins/local.ts":
        'import { definePlugin } from "vextjs"; function makeLocalPlugin() { return { name: "local" }; } export default definePlugin(makeLocalPlugin());',
      "src/plugins/mixed.ts":
        'import { opentelemetryPlugin } from "@devcodex/opentelemetry/vextjs"; export const appExtensions = {}; export default opentelemetryPlugin();',
    };
    for (const [file, source] of Object.entries(sources)) {
      const target = join(projectRoot, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, source);
    }
    const warning = (file: string) =>
      `Static projection is incomplete: ${join(projectRoot, "src/plugins", file)}`;
    const humanWarnings = [
      ["conditional.ts", "Cannot inspect this plugin or lifecycle shape."],
      ["local.ts", "Cannot inspect this plugin or lifecycle shape."],
      ["mixed.ts", "Cannot read the appExtensions declaration."],
    ];
    const args = ["--root", projectRoot, "--write-manifest"];

    await typegenCommand(args);
    expect
      .soft(consoleWarn.mock.calls)
      .toEqual(
        humanWarnings.map(([file, message]) => [
          expect.stringMatching(
            new RegExp(
              `^\\[vext typegen\\] warning: Static projection is incomplete: src/plugins/${file}:1:\\d+\\. ${message} .+`,
              "u",
            ),
          ),
        ]),
      );
    expect
      .soft(consoleLog)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          `${join(projectRoot, "src/plugins/factory.ts")} (package-style import factory)`,
        ),
      );

    consoleLog.mockClear();
    consoleWarn.mockClear();
    await runDevPreflight({
      rootDir: projectRoot,
      language: "ts",
      reason: "test",
      tsDiagnosticsMode: "skip",
      logTypegenDetails: false,
    });
    expect
      .soft(consoleWarn.mock.calls)
      .toEqual(
        humanWarnings.map(([file, message]) => [
          expect.stringMatching(
            new RegExp(
              `^\\[vext dev\\] typegen warning: Static projection is incomplete: src/plugins/${file}:1:\\d+\\. ${message}$`,
              "u",
            ),
          ),
        ]),
      );
    expect.soft(consoleLog).not.toHaveBeenCalled();

    consoleLog.mockClear();
    consoleWarn.mockClear();
    await typegenCommand([...args, "--check", "--json"]);
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleLog).toHaveBeenCalledTimes(1);
    expect(JSON.parse(consoleLog.mock.calls[0]![0])).toMatchObject({
      ok: true,
      complete: false,
      warnings: ["conditional.ts", "factory.ts", "local.ts", "mixed.ts"].map(
        warning,
      ),
    });
  });

  it("keeps ordered machine warnings distinct from human factory information", async () => {
    projectRoot = await mkdtemp(join(tmpdir(), "vext-typegen-factory-"));
    const serviceLocation = "src/services/dynamic.ts";
    const paths = {
      service: join(projectRoot, serviceLocation),
      factory: join(projectRoot, "src/plugins/factory.ts"),
      mixed: join(projectRoot, "src/plugins/mixed.ts"),
    };
    const sources = {
      "package.json": '{"name":"typegen-factory","type":"module"}',
      "src/config/default.ts": "export default { port: 3000 };",
      [paths.service]:
        "export default class Dynamic { run(key) { return this.app.services[key]; } }",
      [paths.factory]:
        'import make from "unknown-package"; export default make();',
      [paths.mixed]:
        'import { make } from "@scope/plugin/factory"; export const appExtensions = {}; export default make();',
    };
    for (const [file, content] of Object.entries(sources)) {
      const target =
        file === "package.json" || file === "src/config/default.ts"
          ? join(projectRoot, file)
          : file;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    const warn = (file: string) => `Static projection is incomplete: ${file}`;
    const args = ["--root", projectRoot, "--write-manifest"];
    await typegenCommand(args);
    expect(consoleWarn.mock.calls).toEqual([
      [
        expect.stringMatching(
          /^\[vext typegen\] warning: Static projection is incomplete: src\/plugins\/mixed\.ts:1:\d+\. Cannot read the appExtensions declaration\. Export /u,
        ),
      ],
    ]);
    expect(consoleLog).toHaveBeenCalledWith(
      expect.stringContaining(
        `${paths.factory} (package-style import factory)`,
      ),
    );
    const serviceWarnings = [
      ...consoleLog.mock.calls,
      ...consoleWarn.mock.calls,
    ]
      .flat()
      .filter((message) =>
        String(message).replaceAll("\\", "/").includes(serviceLocation),
      );
    expect(serviceWarnings).toHaveLength(1);
    expect(serviceWarnings[0]).toMatch(
      /^\[vext typegen\] warn: Service dependency analysis is incomplete: src\/services\/dynamic\.ts:1:\d+\. Cannot resolve the service key\. Use a static service path when possible\.$/u,
    );
    const index = await buildProjectIndex(projectRoot);
    expect(index.appExtensionProjectionReasons?.get(paths.mixed)).toEqual(
      new Set(["unsupported-app-extensions-declaration", "package-factory"]),
    );

    consoleLog.mockClear();
    consoleWarn.mockClear();
    await typegenCommand([...args, "--check", "--json"]);
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleLog).toHaveBeenCalledTimes(1);
    const result = JSON.parse(consoleLog.mock.calls[0]![0]);
    expect(Object.keys(result)).toEqual([
      "ok",
      "complete",
      "files",
      "diagnostics",
      "warnings",
      "manifest",
    ]);
    expect(result).toMatchObject({
      ok: true,
      complete: false,
      warnings: [warn(paths.service), warn(paths.factory), warn(paths.mixed)],
    });
  });

  it("matches golden outputs for the TypeScript fixture and ignores app.extend outside plugin lifecycles", async () => {
    projectRoot = await copyFixtureToTemp("ts-basic");

    await typegenCommand(["--root", projectRoot, "--write-manifest"]);

    const servicesGenerated = await readNormalized(
      join(projectRoot, ".vext/types/services.generated.d.ts"),
    );
    const appExtensionsGenerated = await readNormalized(
      join(projectRoot, ".vext/types/app-extensions.generated.d.ts"),
    );
    const expectedServices = await readNormalized(
      join(GOLDEN_DIR, "ts-basic", "services.generated.d.ts"),
    );
    const expectedAppExtensions = await readNormalized(
      join(GOLDEN_DIR, "ts-basic", "app-extensions.generated.d.ts"),
    );
    const servicesManifest = await readNormalized(
      join(projectRoot, ".vext/manifest/services.json"),
    );
    const shimGenerated = await readNormalized(
      join(projectRoot, "src/types/generated/index.d.ts"),
    );
    const expectedServicesManifest = await readNormalized(
      join(GOLDEN_DIR, "ts-basic", "services.manifest.json"),
    );

    expect(servicesGenerated).toBe(expectedServices);
    expect(servicesGenerated).toContain(
      '"2026Report": import("../../src/services/2026-report.js").default;',
    );
    expect(servicesGenerated).toContain(
      '"default": import("../../src/services/default.js").default;',
    );
    expect(servicesGenerated).toContain(
      '"stripe.v2": import("../../src/services/payment/stripe.v2.js").default;',
    );
    expect(appExtensionsGenerated).toBe(expectedAppExtensions);
    expect(appExtensionsGenerated).toContain(
      '"dash-key": typeof import("../../src/plugins/mailer.js").appExtensions["dash-key"];',
    );
    expect(appExtensionsGenerated).toContain(
      '"default": typeof import("../../src/plugins/mailer.js").appExtensions["default"];',
    );
    expect(appExtensionsGenerated).toContain(
      '"metrics.v2": typeof import("../../src/plugins/mailer.js").appExtensions["metrics.v2"];',
    );
    expect(appExtensionsGenerated).not.toContain("bad-key");
    const sealedRevision = (await buildProjectIndex(projectRoot)).source.view
      .revision;
    const manifest = JSON.parse(servicesManifest);
    expect(manifest.sourceRevision).toBe(sealedRevision);
    expect(
      JSON.stringify(
        { ...manifest, sourceRevision: "<source-revision>" },
        null,
        2,
      ),
    ).toBe(JSON.stringify(JSON.parse(expectedServicesManifest), null, 2));
    expect(shimGenerated).toContain(".vext/types/services.generated.d.ts");
    expect(shimGenerated).toContain(
      ".vext/types/app-extensions.generated.d.ts",
    );
    expect(appExtensionsGenerated).not.toContain("ignoredOutsideLifecycle");
  });

  it("matches golden outputs for the JavaScript fixture with graceful fallback", async () => {
    projectRoot = await copyFixtureToTemp("js-basic");

    await typegenCommand(["--root", projectRoot]);

    const servicesGenerated = await readNormalized(
      join(projectRoot, ".vext/types/services.generated.d.ts"),
    );
    const appExtensionsGenerated = await readNormalized(
      join(projectRoot, ".vext/types/app-extensions.generated.d.ts"),
    );
    const expectedServices = await readNormalized(
      join(GOLDEN_DIR, "js-basic", "services.generated.d.ts"),
    );
    const expectedAppExtensions = await readNormalized(
      join(GOLDEN_DIR, "js-basic", "app-extensions.generated.d.ts"),
    );

    expect(servicesGenerated).toBe(expectedServices);
    expect(appExtensionsGenerated).toBe(expectedAppExtensions);
    await expect(
      readFile(join(projectRoot, "src/types/generated/index.d.ts"), "utf-8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("indexes only the service owner from the service support boundaries fixture", async () => {
    projectRoot = await copyServiceSupportFixtureToTemp();

    await typegenCommand([
      "--root",
      projectRoot,
      "--services",
      "--write-manifest",
    ]);

    const servicesGenerated = await readNormalized(
      join(projectRoot, ".vext/types/services.generated.d.ts"),
    );
    const servicesManifest = JSON.parse(
      await readFile(
        join(projectRoot, ".vext/manifest/services.json"),
        "utf-8",
      ),
    ) as {
      serviceCount: number;
      services: Array<{ serviceKey: string; fileRelativePath: string }>;
    };

    expect(servicesGenerated).toContain(
      'order: import("../../src/services/order.js").default;',
    );
    expect(servicesGenerated).not.toContain("types/server/services");
    expect(servicesGenerated).not.toContain("types/shared");
    expect(servicesGenerated).not.toContain("constants/services");
    expect(servicesManifest.serviceCount).toBe(1);
    expect(servicesManifest.services).toEqual([
      {
        serviceKey: "order",
        keySegments: ["order"],
        fileRelativePath: "src/services/order.ts",
        importPath: "../../src/services/order.js",
      },
    ]);
  });

  it("falls back to unknown when multiple plugins extend the same key with conflicting types", async () => {
    projectRoot = await copyFixtureToTemp("conflict-case");

    await typegenCommand(["--root", projectRoot, "--app-extensions"]);

    const appExtensionsGenerated = await readNormalized(
      join(projectRoot, ".vext/types/app-extensions.generated.d.ts"),
    );
    const expectedAppExtensions = await readNormalized(
      join(GOLDEN_DIR, "conflict-case", "app-extensions.generated.d.ts"),
    );

    expect(appExtensionsGenerated).toBe(expectedAppExtensions);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Conflicting inferred types for app.extend("shared")',
      ),
    );
  });

  it("fails in --check mode when generated files are stale", async () => {
    projectRoot = await copyFixtureToTemp("ts-basic");
    const generatedFilePath = join(
      projectRoot,
      ".vext/types/services.generated.d.ts",
    );
    await mkdir(dirname(generatedFilePath), { recursive: true });
    await writeFile(generatedFilePath, "// stale file\n", "utf-8");

    await expect(
      typegenCommand(["--root", projectRoot, "--services", "--check"]),
    ).rejects.toThrow(/typegen found blocking issues/);
  });

  it("rejects unknown positional arguments in text mode", async () => {
    await expect(typegenCommand(["extra"])).rejects.toThrow(
      '[vextjs] Unknown argument: "extra"',
    );

    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("rejects unknown positional arguments in JSON mode", async () => {
    await expect(typegenCommand(["--json", "extra"])).rejects.toThrow(
      '[vextjs] Unknown argument: "extra"',
    );

    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("rejects missing and flag-shaped --root values", async () => {
    await expect(typegenCommand(["--root"])).rejects.toThrow(
      '[vextjs] Option "--root" requires a value: <path>',
    );
    await expect(typegenCommand(["-C"])).rejects.toThrow(
      '[vextjs] Option "-C" requires a value: <path>',
    );
    await expect(typegenCommand(["--root", "--json"])).rejects.toThrow(
      '[vextjs] Option "--root" requires a value: <path>; received option-like value "--json"',
    );

    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
