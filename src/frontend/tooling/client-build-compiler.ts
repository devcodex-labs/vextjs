import type * as esbuild from "esbuild";
import type { DevBuildContexts } from "./dev-build-contexts.js";
import { setImmediate as nextEventLoopTurn } from "node:timers/promises";
import { withProjectOwner } from "../../lib/project/owner.js";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  parseSourceSyntax,
  walkSourceSyntax,
} from "../../lib/source-syntax.js";
import { existsSync, statSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import fg from "../../lib/safe-glob.js";
import { fileURLToPath } from "node:url";
import type {
  ResolvedVextFrontendConfig,
  VextFrontendManifest,
  VextFrontendManifestAsset,
  VextFrontendMessagesManifest,
  VextFrontendMode,
  VextFrontendRouteAssetsManifest,
  VextFrontendRenderManifest,
  VextFrontendStaticArtifact,
  VextFrontendUserConfig,
} from "../contract/types.js";
import { resolveFrontendConfig } from "./config-resolver.js";
import { createClientContractArtifacts } from "./client-contract-writer.js";
import {
  type FrontendRegistryEntries,
  type FrontendRenderRegistryResult,
  createFrontendRenderRegistryArtifacts,
} from "./render-registry-writer.js";
import { buildFrontendDeployManifestFromCandidates } from "../deploy/manifest.js";
import { getFrontendContentType } from "../deploy/content-type.js";
import { createSha256, createSriSha256 } from "../deploy/integrity.js";
import {
  frontendInputPath,
  readFrontendInputFingerprint,
} from "../../lib/dev/frontend-inputs.js";
import { STABLE_FRONTEND_GENERATED_AT } from "../contract/metadata.js";
import {
  FRONTEND_INTERNAL_FILES,
  FRONTEND_PUBLIC_MANIFEST,
  type FrontendPublicManifest,
} from "../public-artifacts.js";
import {
  assertFrontendBudgets,
  buildFrontendSizeReport,
  type MeasureAssetCompression,
} from "./size-report.js";
import {
  buildFrontendRouteAssets,
  collectBrowserStaticImports,
  collectOutputClosure,
  collectStaticOutputClosure,
} from "./route-assets.js";
import { createJscssBuildDefines } from "./jscss-extractor.js";
import { buildRouteIndex } from "../../tooling/project-index/scan-routes.js";
import { createRouteId } from "../contract/schema-ir.js";
import {
  createStaticFrontendArtifacts,
  resolveStaticPage,
} from "./static-artifact-writer.js";
import { createFrontendMediaArtifacts } from "./media-artifact-writer.js";
import { createFrontendSeoArtifacts } from "./seo-artifact-writer.js";
import type { ArtifactCandidate } from "../../lib/project/artifact-transaction.js";
import type { DevRouteManifestPayload } from "../../lib/dev/route-manifest.js";
import type { DevBrowserTargetVersion } from "../runtime/dev-events.js";
import { ArtifactDraft } from "../../lib/project/artifact-draft.js";
import { withArtifactGroupTransaction } from "../../lib/project/artifact-transaction.js";
import { createArtifactDraftPlugin } from "../../lib/build/artifact-draft-plugin.js";
import { evaluateGeneratedModule } from "../../lib/build/generated-module.js";
import {
  createFrontendRendererWithAssets,
  resolveLayoutIds,
  type FrontendRendererAssets,
} from "../runtime/renderer.js";
import {
  assertPathInside,
  assertRealPathInside,
  assertExplicitOutputDirectory,
  isPathInside as isPathInsideBoundary,
  physicalPath,
} from "../../lib/path-boundary.js";

/** Immutable per-target assets returned only after the dev transaction commits. */
export interface DevFrontendTargetArtifacts {
  files: readonly ArtifactCandidate[];
  publicFiles: readonly string[];
  browser: VextFrontendManifest;
  routes: VextFrontendRouteAssetsManifest["routes"];
  assets: FrontendRendererAssets;
  inputs: readonly string[];
  fingerprints: ReadonlyMap<string, string | null>;
  modules: ReadonlyMap<string, DevBrowserModule>;
}

interface DevBrowserModule {
  url: string;
  files: readonly ArtifactCandidate[];
  assets: readonly VextFrontendManifestAsset[];
  inputs: readonly string[];
  staticImports: ReadonlyMap<string, readonly string[]>;
}

export interface DevFrontendBrowserRuntime {
  files: readonly ArtifactCandidate[];
  publicFiles: readonly string[];
  manifest: VextFrontendManifest;
  modules: ReadonlyMap<string, string>;
  styleFiles: readonly string[];
  styleInputs: readonly string[];
  staticImports: ReadonlyMap<string, readonly string[]>;
}

export interface DevFrontendGeneration {
  buildId: string;
  registry: FrontendRegistryEntries;
  target?: { id: string; entries: FrontendRegistryEntries };
  retained: readonly DevFrontendTargetArtifacts[];
  retired?: ReadonlyMap<string, ArtifactCandidate>;
  browserRuntime?: DevFrontendBrowserRuntime;
  contexts?: DevBuildContexts;
  changedFiles?: ReadonlySet<string>;
  routeManifest?: DevRouteManifestPayload;
  prepareOnly?: boolean;
  assertCurrent?: () => void | Promise<void>;
  assertRevision?: () => void;
  verify?: readonly ReadonlyMap<string, string | null>[];
  observeInputs?: (inputs: ReadonlyMap<string, string | null>) => Promise<void>;
  measureAsset?: MeasureAssetCompression;
}

export interface BuildFrontendClientOptions {
  rootDir: string;
  config: VextFrontendUserConfig | undefined;
  mode: VextFrontendMode;
  signal?: AbortSignal;
  /** Require source-level auth: false for each public prerender candidate. */
  requireExplicitStaticAuth?: boolean;
}

export interface BuildFrontendClientResult {
  skipped: boolean;
  config: ResolvedVextFrontendConfig;
  manifestPath?: string;
  deployManifestPath?: string;
  renderManifestPath?: string;
  messagesManifestPath?: string;
  serverRendererPath?: string;
  generatedDir?: string;
  contractPath?: string;
  modulePath?: string;
  staticManifestPath?: string;
  mediaManifestPath?: string;
  seoArtifactPaths?: string[];
  routeCount?: number;
  warnings: string[];
  devTarget?: DevFrontendTargetArtifacts;
  devMetadata?: DevFrontendMetadata;
  devBrowserRuntime?: DevFrontendBrowserRuntime;
  devRetiredFiles?: ReadonlySet<string>;
  devStaticPages?: readonly string[];
  devContractDigest?: string;
  devUpdates?: DevBrowserTargetVersion[];
}

export interface DevFrontendMetadata extends FrontendRendererAssets {
  prerenders: readonly (VextFrontendStaticArtifact & {
    routeSource?: string;
  })[];
  sitemapFiles: readonly string[];
}

export async function buildFrontendClient(
  options: BuildFrontendClientOptions,
): Promise<BuildFrontendClientResult> {
  const config = resolveFrontendConfig(options.config, {
    rootDir: options.rootDir,
    mode: options.mode,
  });
  if (!config.enabled) {
    return { skipped: true, config, warnings: [] };
  }

  return buildResolvedFrontendClient(options, config);
}

/** Internal entry for Dev after resolving config before loading this module. */
export function buildResolvedFrontendClient(
  options: BuildFrontendClientOptions,
  config: ResolvedVextFrontendConfig,
  assertBeforeTransaction?: () => void,
  development?: DevFrontendGeneration,
): Promise<BuildFrontendClientResult> {
  return withProjectOwner(
    options.rootDir,
    options.mode === "development" ? "dev" : "build",
    [config.outDir, ".vext"],
    () => {
      assertBeforeTransaction?.();
      return buildFrontendClientOwned(options, config, development);
    },
  );
}

async function buildFrontendClientOwned(
  options: BuildFrontendClientOptions,
  config: ResolvedVextFrontendConfig,
  development?: DevFrontendGeneration,
): Promise<BuildFrontendClientResult> {
  const outputs = [
    {
      outDir: path.join(options.rootDir, ".vext/generated/frontend"),
      producer: "frontend-generated",
    },
    { outDir: config.outDir, producer: "frontend" },
    ...(development?.routeManifest
      ? [
          {
            outDir: path.join(options.rootDir, ".vext/manifest"),
            producer: "route-manifest",
          },
        ]
      : []),
  ];
  return withArtifactGroupTransaction(
    { rootDir: options.rootDir, outputs },
    async (transaction) => {
      const draft = new ArtifactDraft(options.rootDir, outputs);
      try {
        options.signal?.throwIfAborted();
        const fingerprints = new Map<string, string | null>();
        let result: BuildFrontendClientResult;
        try {
          result = await createFrontendClientArtifacts(
            options,
            config,
            draft,
            development,
            fingerprints,
          );
        } catch (error) {
          // A missing import can be repaired outside the original watch roots.
          await development?.observeInputs?.(fingerprints).catch(() => {});
          throw error;
        }
        if (result.devTarget) await development?.observeInputs?.(fingerprints);
        await development?.assertCurrent?.();
        options.signal?.throwIfAborted();
        // Child Owner approval can yield to invalidation after the build.
        const assertPublishable = development
          ? () => {
              options.signal?.throwIfAborted();
              development.assertRevision?.();
              if (result.devTarget)
                assertFrontendInputsUnchanged(
                  config.projectRoot,
                  result.devTarget.fingerprints,
                );
              for (const fingerprints of development.verify ?? [])
                assertFrontendInputsUnchanged(config.projectRoot, fingerprints);
            }
          : undefined;
        if (!development?.prepareOnly) {
          if (development?.routeManifest)
            draft.add({
              path: path.join(options.rootDir, ".vext/manifest/routes.json"),
              contents: `${JSON.stringify(development.routeManifest, null, 2)}\n`,
            });
          await transaction.commit(
            draft
              .updates()
              .map((update) =>
                update.producer === "route-manifest"
                  ? { ...update, mode: "merge" }
                  : update,
              ),
            assertPublishable,
          );
        } else {
          assertPublishable?.();
        }
        return result;
      } finally {
        draft.close();
      }
    },
  );
}

async function createFrontendClientArtifacts(
  options: BuildFrontendClientOptions,
  config: ResolvedVextFrontendConfig,
  draft: ArtifactDraft,
  development: DevFrontendGeneration | undefined,
  fingerprints: Map<string, string | null>,
): Promise<BuildFrontendClientResult> {
  const target = development?.target;
  const compile = !development || Boolean(target);
  const generatedDir = path.join(options.rootDir, ".vext/generated/frontend");
  const targetDir = target && path.join(generatedDir, target.id);
  if (targetDir) {
    config = {
      ...config,
      entry: path.join(targetDir, "browser-entry.tsx"),
      build: {
        ...config.build,
        server: {
          ...config.build.server,
          outFile: path.join(
            path.dirname(config.build.server.outFile),
            target!.id + ".cjs",
          ),
        },
      },
    };
  }
  const retained = development?.retained ?? [];
  let browserRuntime = development?.browserRuntime;
  const modules = new Map<string, DevBrowserModule>();
  for (const { modules: existing } of retained) {
    for (const [source, module] of existing) {
      if (!module.inputs.some((file) => development?.changedFiles?.has(file)))
        modules.set(source, module);
    }
  }
  for (const file of browserRuntime?.files ?? []) draft.add(file);
  for (const previous of retained) {
    for (const file of previous.files) draft.add(file);
  }

  assertExplicitOutputDirectory(
    options.rootDir,
    config.outDir,
    "config.frontend.outDir",
  );
  assertPathInside(
    config.outDir,
    config.build.server.outFile,
    "config.frontend.build.server.outFile",
  );

  const publicFiles = existsSync(config.publicDir)
    ? await fg("**/*", {
        cwd: config.publicDir,
        onlyFiles: true,
        dot: true,
        followSymbolicLinks: false,
      })
    : [];
  for (const file of publicFiles) {
    const source = path.join(config.publicDir, file);
    assertRealPathInside(options.rootDir, source, "frontend public source");
    const entry = await lstat(source);
    if (!entry.isFile() || entry.isSymbolicLink())
      throw new Error(
        `[vextjs] frontend public source must be a regular file: ${file}`,
      );
    draft.add({
      path: path.join(config.outDir, file),
      contents: await readFile(source),
      source,
    });
  }

  const registryArtifacts = compile
    ? await createFrontendRenderRegistryArtifacts(
        {
          rootDir: options.rootDir,
          config,
          mode: options.mode,
          signal: options.signal,
        },
        target?.entries,
        targetDir,
        Boolean(target),
        Boolean(browserRuntime),
      )
    : undefined;
  const registry = registryArtifacts?.result ?? {
    ...development!.registry,
    generatedDir,
    registryPath: path.join(generatedDir, "page-registry.ts"),
    runtimePath: path.join(generatedDir, "vext-runtime.tsx"),
    browserEntryPath: config.entry,
    serverEntryPath: path.join(generatedDir, "server-renderer.ts"),
    jscss: { files: [], cssText: "" },
    warnings: [],
  };
  for (const file of registryArtifacts?.files ?? []) draft.add(file);
  const boundaryInputs =
    target && registry.targetEntryPath
      ? await collectDevBrowserBoundaries(
          config,
          target.entries,
          modules,
          fingerprints,
        )
      : [];
  if (registry.targetEntryPath && boundaryInputs.length) {
    const file = registry.targetEntryPath;
    const imports = boundaryInputs.map((source) => {
      const relative = path
        .relative(path.dirname(file), source)
        .replace(/\\/gu, "/");
      return `() => import(${JSON.stringify(relative.startsWith(".") ? relative : "./" + relative)})`;
    });
    draft.add(
      {
        path: file,
        contents:
          draft.read(file).toString("utf-8") +
          `\nexport const __vextBoundaries = [${imports.join(", ")}];\n`,
      },
      { replace: true },
    );
  }
  if (compile && config.build.diagnostics.leakScan) {
    await assertRegistrySourcesHaveNoServerLeaks(
      config,
      options.rootDir,
      registry,
    );
  }

  if (compile && !draft.has(config.entry) && !existsSync(config.entry)) {
    throw new Error(
      `[vextjs] frontend entry not found: ${path.relative(options.rootDir, config.entry)}`,
    );
  }

  const contractArtifacts = await createClientContractArtifacts(
    {
      rootDir: options.rootDir,
      outDir: config.outDir,
    },
    development?.routeManifest,
  );
  let staticAuth = contractArtifacts.staticAuth;
  if (
    options.requireExplicitStaticAuth &&
    options.mode === "development" &&
    contractArtifacts.contract.routes.some(
      (route) => route.freshness?.mode === "static",
    )
  ) {
    // The dev manifest describes the running adapter. A runtime false is
    // insufficient proof that the source explicitly authorizes public files.
    const routes = await buildRouteIndex(options.rootDir);
    staticAuth = Object.fromEntries(
      routes.flatMap((route) =>
        route.staticAuth
          ? [[createRouteId(route.method, route.path), route.staticAuth]]
          : [],
      ),
    );
  }
  if (options.requireExplicitStaticAuth) {
    for (const route of contractArtifacts.contract.routes) {
      if (route.freshness?.mode !== "static") continue;
      const state =
        staticAuth?.[createRouteId(route.method, route.path)] ?? "unknown";
      if (state !== "public") {
        throw new Error(
          `[vextjs] static route ${route.method} ${route.path} requires an explicit, statically known auth: false (source auth: ${state}). Set auth: false for a public page or use dynamic rendering.`,
        );
      }
    }
  }

  const contract = config.apiClient.enabled
    ? contractArtifacts.result
    : undefined;
  if (config.apiClient.enabled)
    for (const file of contractArtifacts.files) draft.add(file);
  const nodePaths = resolveFrontendNodePaths(options.rootDir);

  const runtimeEntries =
    targetDir && !browserRuntime
      ? createDevBrowserRuntimeEntries(config, targetDir)
      : undefined;
  for (const file of runtimeEntries?.values() ?? []) draft.add(file);
  const browserEntryPoints = [
    ...(target
      ? [
          registry.targetEntryPath,
          ...(browserRuntime ? [] : [config.entry, registry.vendorEntryPath]),
        ]
      : [config.entry, registry.vendorEntryPath]),
    ...[...(runtimeEntries?.values() ?? [])].map(({ path: file }) => file),
  ].filter((entryPoint): entryPoint is string => Boolean(entryPoint));
  assertBrowserExternalRuntimeMappings(config);
  const { SharedFrontendImports } = compile
    ? await import("./shared-imports.js")
    : { SharedFrontendImports: undefined };
  const sharedImports = SharedFrontendImports
    ? new SharedFrontendImports(config)
    : undefined;
  const esbuild = compile ? await import("esbuild") : undefined;
  const observeInputs = target
    ? devFrontendInputObserver(config, fingerprints)
    : undefined;
  const browserOptions = {
    write: false,
    entryPoints: browserEntryPoints,
    bundle: true,
    platform: "browser",
    format: "esm",
    target: config.build.client.target,
    outdir: config.build.client.outDir,
    publicPath: getAssetBase(config),
    entryNames: path.posix.join(
      config.build.client.assetsDir,
      config.build.client.entryNames,
    ),
    chunkNames: path.posix.join(
      config.build.client.assetsDir,
      config.build.client.chunkNames,
    ),
    assetNames: path.posix.join(
      config.build.client.assetsDir,
      config.build.client.assetNames,
    ),
    sourcemap: config.build.client.sourcemap,
    minify: config.build.client.minify,
    splitting: config.build.client.splitting,
    metafile: true,
    external: config.build.client.external,
    jsx: "automatic",
    loader: {
      ".png": "file",
      ".jpg": "file",
      ".jpeg": "file",
      ".gif": "file",
      ".webp": "file",
      ".svg": "file",
      ".ico": "file",
      ".woff": "file",
      ".woff2": "file",
      ".ttf": "file",
      ".eot": "file",
      ".css": "css",
    },
    define: {
      "process.env.NODE_ENV":
        options.mode === "production" ? '"production"' : '"development"',
      ...createJscssBuildDefines(config),
    },
    plugins: [
      observeInputs,
      browserRuntime
        ? browserRuntimeImports(browserRuntime, config, modules)
        : undefined,
      createArtifactDraftPlugin(draft),
      sharedImports?.browserAssetsPlugin(),
      sharedImports?.cssPlugin(true),
      createReactRefreshRegistrationPlugin(
        config,
        options.rootDir,
        options.mode,
      ),
      createFrontendResolverPlugin(config, options.rootDir),
    ].filter((plugin): plugin is esbuild.Plugin => Boolean(plugin)),
    nodePaths,
    logLevel: "warning",
  } satisfies esbuild.BuildOptions;
  const buildResult =
    development?.contexts && browserRuntime && registry.targetEntryPath
      ? await development.contexts.build(
          "browser",
          browserOptions,
          registry.targetEntryPath,
          draft,
          options.signal,
        )
      : await esbuild?.build(browserOptions);
  for (const file of buildResult?.outputFiles ?? []) draft.add(file);
  if (buildResult) sharedImports?.captureAssetOutputs(buildResult.metafile);
  if (config.build.diagnostics.leakScan) {
    assertBrowserMetafileHasNoServerLeaks(
      config,
      options.rootDir,
      buildResult?.metafile,
    );
  }

  options.signal?.throwIfAborted();
  const serverOptions = {
    write: false,
    entryPoints: [registry.serverEntryPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: config.build.server.target,
    outfile: config.build.server.outFile,
    sourcemap: config.build.server.sourcemap,
    minify: config.build.server.minify,
    splitting: false,
    metafile: true,
    jsx: "automatic",
    external: config.build.server.external,
    define: {
      "process.env.NODE_ENV":
        options.mode === "production" ? '"production"' : '"development"',
      ...createJscssBuildDefines(config),
    },
    plugins: [
      observeInputs,
      createArtifactDraftPlugin(draft),
      sharedImports?.serverAssetsPlugin(),
      sharedImports?.cssPlugin(false),
      createFrontendServerResolverPlugin(config),
    ].filter((plugin): plugin is esbuild.Plugin => Boolean(plugin)),
    nodePaths,
    logLevel: "warning",
  } satisfies esbuild.BuildOptions;
  const serverBuildResult =
    development?.contexts && target
      ? await development.contexts.build(
          "server",
          serverOptions,
          registry.serverEntryPath,
          draft,
          options.signal,
        )
      : await esbuild?.build(serverOptions);
  for (const file of serverBuildResult?.outputFiles ?? []) draft.add(file);
  if (target) {
    for (const file of [
      ...Object.keys(buildResult?.metafile?.inputs ?? {}),
      ...Object.keys(serverBuildResult?.metafile?.inputs ?? {}),
      ...(registry.jscss.inputs ?? []),
      ...(browserRuntime?.styleInputs ?? []),
    ])
      observeFrontendInput(config, fingerprints, path.resolve(file));
  }

  const builtManifest = await attachManifestAssetMetadata(
    config,
    buildManifest(config, buildResult?.metafile, options.mode),
    (file) => draft.read(file),
  );
  const browserOutput = new Map(
    (target ? (buildResult?.outputFiles ?? []) : []).map(
      ({ path, contents }) => [path, { path, contents }],
    ),
  );
  if (runtimeEntries && buildResult) {
    browserRuntime = collectDevBrowserRuntime(
      config,
      draft,
      builtManifest,
      buildResult.metafile,
      browserOutput,
      runtimeEntries,
      registry.jscss,
      registry.vendorEntryPath,
    );
  }
  const borrowed = new Map<string, DevBrowserModule>();
  const targetModules =
    buildResult && target
      ? collectDevBrowserModules(
          config,
          draft,
          builtManifest,
          buildResult.metafile,
          browserOutput,
          boundaryInputs,
          modules,
        )
      : new Map<string, DevBrowserModule>();
  const referenced = new Set(
    Object.values(buildResult?.metafile?.outputs ?? {}).flatMap((output) =>
      output.imports
        .filter((entry) => entry.external)
        .map((entry) => entry.path),
    ),
  );
  for (const [source, module] of modules) {
    if (referenced.has(module.url)) borrowed.set(source, module);
  }
  const borrowedFiles = [...borrowed.values()].flatMap((entry) => entry.files);
  const localManifest = browserRuntime
    ? mergeBrowserManifests(browserRuntime.manifest, [
        builtManifest,
        {
          ...builtManifest,
          entrypoints: [],
          assets: [...borrowed.values()].flatMap((entry) => entry.assets),
        },
      ])
    : builtManifest;
  const targetOutput =
    registry.targetEntryPath && buildResult
      ? Object.entries(buildResult.metafile.outputs).find(
          ([, output]) =>
            output.entryPoint &&
            path.resolve(output.entryPoint) === registry.targetEntryPath,
        )
      : undefined;
  const manifestPath = path.join(config.outDir, "manifest.json");
  if (options.signal) {
    // Asset compression is synchronous. Allow pending shutdown IO to reach
    // the dev operation queue before starting the next compression batch.
    await nextEventLoopTurn();
    options.signal.throwIfAborted();
  }
  const routeAssets = await buildFrontendRouteAssets(
    {
      rootDir: options.rootDir,
      config,
      manifest: localManifest,
      metafile: buildResult?.metafile,
      ...(targetOutput && buildResult
        ? {
            dev: {
              targetEntry: toPublicAssetPath(config, targetOutput[0]),
              imports: new Map([
                ...(browserRuntime?.staticImports ?? []),
                ...[...borrowed.values()].flatMap((module) => [
                  ...module.staticImports,
                ]),
                ...collectBrowserStaticImports(
                  config,
                  buildResult.metafile,
                  Object.keys(buildResult.metafile.outputs),
                ),
              ]),
              borrowedSources: new Map(
                [...borrowed].map(([source, module]) => [source, module.url]),
              ),
            },
          }
        : {}),
      registry: !compile
        ? { ...registry, pages: [] }
        : target
          ? {
              ...registry,
              pages: [
                ...registry.pages,
                ...registry.errorPages.map((page) => ({
                  ...page,
                  routePath: "/" + page.id,
                })),
              ],
            }
          : registry,
    },
    (file) => draft.read(file),
    development?.measureAsset,
  );
  if (targetOutput) {
    const styles = localManifest.assets
      .filter((asset) => asset.path.endsWith(".css"))
      .map((asset) => asset.path);
    for (const route of routeAssets.routes) {
      route.styles = [...new Set([...styles, ...route.styles])];
    }
  }
  const manifestRouteAssets = config.build.diagnostics.performanceReport
    ? routeAssets
    : stripRouteAssetPerformanceMetrics(routeAssets);
  const buildId =
    development?.buildId ??
    createBuildId({
      manifest: localManifest,
      mode: options.mode,
      registry,
      routeAssets: manifestRouteAssets,
    });
  const renderManifest = buildRenderManifest({
    config,
    registry,
    buildId,
    manifestPath,
    mode: options.mode,
    rootDir: options.rootDir,
    routeAssets: manifestRouteAssets,
  });
  const renderManifestPath = path.join(config.outDir, "render-manifest.json");
  const publishedRoutes = {
    ...manifestRouteAssets,
    routes: [
      ...retained.flatMap((item) => item.routes),
      ...manifestRouteAssets.routes,
    ],
  };
  const manifest = retained.length
    ? mergeBrowserManifests(
        localManifest,
        retained.map((item) => item.browser),
      )
    : localManifest;
  const publishedRenderManifest = development
    ? {
        ...renderManifest,
        pages: development.registry.pages,
        layouts: development.registry.layouts,
        errorPages: development.registry.errorPages,
        i18n: { ...renderManifest.i18n, locales: development.registry.locales },
        routeAssets: publishedRoutes,
      }
    : renderManifest;
  const messagesManifest = buildMessagesManifest({
    config,
    registry,
    buildId,
  });
  const messagesManifestPath = path.join(
    config.outDir,
    "messages-manifest.json",
  );
  draft.add({
    path: manifestPath,
    contents: `${JSON.stringify(manifest, null, 2)}\n`,
  });
  draft.add({
    path: renderManifestPath,
    contents: `${JSON.stringify(publishedRenderManifest, null, 2)}\n`,
  });
  draft.add({
    path: messagesManifestPath,
    contents: `${JSON.stringify(messagesManifest, null, 2)}\n`,
  });
  const documentSource = await readDocumentSource(config);
  const template = renderIndexHtml(config, localManifest, documentSource);
  const devTemplateVersion = target
    ? createHash("sha256").update(documentSource).digest("hex")
    : undefined;
  draft.add(
    { path: path.join(config.outDir, "index.html"), contents: template },
    { replace: true },
  );
  const mediaPlan = await createFrontendMediaArtifacts({
    rootDir: options.rootDir,
    config,
    mode: options.mode,
  });
  const mediaArtifacts = mediaPlan.result;
  for (const file of mediaPlan.files) draft.add(file);
  let serverRenderer: FrontendRendererAssets["serverRenderer"] | undefined;
  const serverCandidate =
    compile && development
      ? (serverBuildResult?.outputFiles.find(
          (file) => file.path === config.build.server.outFile,
        )?.contents ?? draft.read(config.build.server.outFile))
      : undefined;
  const renderAssets: FrontendRendererAssets = {
    manifest: renderManifest,
    mediaManifest: mediaArtifacts.manifest,
    template,
    devTemplateVersion,
    serverRendererPath: config.build.server.outFile,
    ...(target && serverCandidate
      ? {
          devVersion: createHash("sha256")
            .update(serverCandidate)
            .update(JSON.stringify(manifestRouteAssets.routes))
            .update(devTemplateVersion!)
            .digest("hex"),
        }
      : {}),
    get serverRenderer() {
      if (!compile)
        throw new Error("[vext dev] Render target has not been prepared.");
      return (serverRenderer ??= evaluateGeneratedModule<
        FrontendRendererAssets["serverRenderer"]
      >(
        serverCandidate ?? draft.read(config.build.server.outFile),
        config.build.server.outFile,
      ));
    },
  };
  const renderer = createFrontendRendererWithAssets(
    { rootDir: options.rootDir, config, mode: options.mode },
    () => {
      if (!development) void renderAssets.serverRenderer;
      return renderAssets;
    },
  );
  const staticTargets = new Map<string, FrontendRendererAssets>();
  const staticPages = new Set<string>();
  if (development) {
    for (const route of contractArtifacts.contract.routes) {
      if (route.freshness?.mode !== "static") continue;
      const page = resolveStaticPage(route, publishedRenderManifest);
      const layoutIds = resolveLayoutIds(
        publishedRenderManifest,
        page,
        config.render.layout,
      );
      staticPages.add(page);
      const assets = [
        ...(target ? [renderAssets] : []),
        ...retained.map((item) => item.assets),
      ].find(
        (asset) =>
          asset.manifest.pages.some((entry) => entry.id === page) &&
          JSON.stringify(asset.manifest.layouts.map((entry) => entry.id)) ===
            JSON.stringify(layoutIds),
      );
      if (assets) staticTargets.set(page, assets);
    }
  }
  const staticPlan = await createStaticFrontendArtifacts({
    rootDir: options.rootDir,
    config,
    mode: options.mode,
    contract: development
      ? {
          ...contractArtifacts.contract,
          routes: contractArtifacts.contract.routes.filter(
            (route) =>
              route.freshness?.mode === "static" &&
              staticTargets.has(
                resolveStaticPage(route, publishedRenderManifest),
              ),
          ),
        }
      : contractArtifacts.contract,
    renderManifest: publishedRenderManifest,
    renderer: development
      ? {
          ...renderer,
          renderPage: (page, ...args) =>
            createFrontendRendererWithAssets(
              { rootDir: options.rootDir, config, mode: options.mode },
              () => staticTargets.get(page)!,
            ).renderPage(page, ...args),
        }
      : renderer,
    explicitPublicAuth: options.requireExplicitStaticAuth,
    signal: options.signal,
  });
  const staticArtifacts = staticPlan.result;
  for (const file of staticPlan.files)
    draft.add(file, {
      replace: path.relative(config.outDir, file.path) === "index.html",
    });
  const seoPlan = await createFrontendSeoArtifacts({
    rootDir: options.rootDir,
    config,
    staticArtifacts: staticArtifacts.artifacts,
    signal: options.signal,
    contract: contractArtifacts.contract,
  });
  const seoArtifacts = seoPlan.result;
  for (const file of seoPlan.files) {
    if (draft.has(file.path))
      throw new Error(
        `[vextjs] SEO output conflicts with an existing public/build file: ${path.relative(config.outDir, file.path)}`,
      );
    draft.add(file);
  }
  const serverFiles = new Set(
    [
      ...Object.keys(serverBuildResult?.metafile?.outputs ?? {}),
      ...retained.flatMap((item) =>
        item.files
          .filter((file) => /\.cjs(?:\.map)?$/u.test(file.path))
          .map((file) => file.path),
      ),
    ]
      .map((file) => toProjectRelativePath(config.outDir, path.resolve(file)))
      .map((file) =>
        process.platform === "win32" ? file.toLowerCase() : file,
      ),
  );
  const publicCandidates = [
    "index.html",
    ...publicFiles,
    ...(browserRuntime?.publicFiles ?? []),
    ...retained.flatMap((item) => item.publicFiles),
    ...Object.keys(buildResult?.metafile?.outputs ?? {}).map((file) =>
      toProjectRelativePath(config.outDir, path.resolve(file)),
    ),
    ...mediaArtifacts.manifest.images.flatMap((image) =>
      image.variants.map((variant) => variant.file),
    ),
    ...mediaArtifacts.manifest.fonts.map((font) => font.file),
    ...staticArtifacts.artifacts.flatMap((artifact) =>
      artifact.data ? [artifact.html, artifact.data] : [artifact.html],
    ),
    ...seoArtifacts.artifacts.map((artifact) => artifact.file),
  ];
  const retiredFiles = new Set<string>();
  if (development?.retired?.size) {
    const active = new Set(publicCandidates);
    const max = config.build.budgets.maxTotalBytes;
    let available =
      max > 0
        ? max -
          [...active].reduce(
            (bytes, file) =>
              bytes + draft.read(path.join(config.outDir, file)).length,
            0,
          )
        : Infinity;
    // These files still belong to the frontend scope and count in its report.
    for (const [relative, candidate] of development.retired) {
      const size = Buffer.byteLength(candidate.contents);
      if (active.has(relative) || size > available) continue;
      draft.add(candidate);
      publicCandidates.push(relative);
      retiredFiles.add(relative);
      available -= size;
    }
  }
  for (const file of publicCandidates) {
    const identity = process.platform === "win32" ? file.toLowerCase() : file;
    if (
      serverFiles.has(identity) ||
      FRONTEND_INTERNAL_FILES.has(file.toLowerCase())
    ) {
      throw new Error(
        `[vextjs] public frontend artifact conflicts with a private build output: ${file}`,
      );
    }
  }
  const publicManifest: FrontendPublicManifest = {
    schemaVersion: 1,
    kind: "frontend-public-manifest",
    buildId,
    files: [...new Set(publicCandidates)].sort(),
  };
  draft.add({
    path: path.join(config.outDir, FRONTEND_PUBLIC_MANIFEST),
    contents: `${JSON.stringify(publicManifest, null, 2)}\n`,
  });

  const deployManifest = await buildFrontendDeployManifestFromCandidates(
    {
      rootDir: options.rootDir,
      config,
      mode: options.mode,
      browserManifest: manifest,
      buildId,
    },
    {
      files: draft
        .files()
        .filter((file) => isPathInside(file, config.outDir))
        .map((file) => toProjectRelativePath(config.outDir, file)),
      publicFiles: publicManifest.files,
      read: (file) => draft.read(file),
    },
  );
  if (options.signal) {
    await nextEventLoopTurn();
    options.signal.throwIfAborted();
  }
  const sizeReport = await buildFrontendSizeReport(
    {
      config,
      deployManifest,
      routes: development ? publishedRoutes.routes : routeAssets.routes,
    },
    (file) => draft.read(file),
    development?.measureAsset,
  );
  assertFrontendBudgets(config, sizeReport);
  if (config.build.diagnostics.sizeReport) {
    const persistedSizeReport = config.build.diagnostics.performanceReport
      ? sizeReport
      : stripSizeReportRouteMetrics(sizeReport);
    draft.add({
      path: path.join(config.outDir, "size-report.json"),
      contents: `${JSON.stringify(persistedSizeReport, null, 2)}\n`,
    });
  }
  const deployManifestPath = path.join(config.outDir, "deploy-manifest.json");
  draft.add({
    path: deployManifestPath,
    contents: `${JSON.stringify(deployManifest, null, 2)}\n`,
  });

  return {
    skipped: false,
    config,
    manifestPath,
    deployManifestPath,
    renderManifestPath,
    messagesManifestPath,
    ...(compile ? { serverRendererPath: config.build.server.outFile } : {}),
    generatedDir: registry.generatedDir,
    contractPath: contract?.contractPath,
    modulePath: contract?.modulePath,
    staticManifestPath: staticArtifacts.manifestPath,
    mediaManifestPath: mediaArtifacts.manifestPath,
    seoArtifactPaths: seoArtifacts.artifacts.map((artifact) => artifact.file),
    routeCount: contract?.routeCount,
    warnings: [
      ...(buildResult?.warnings ?? []).map((item) => item.text),
      ...(serverBuildResult?.warnings ?? []).map((item) => item.text),
      ...registry.warnings,
      ...(contract?.warnings ?? []),
    ],
    ...(development
      ? {
          devMetadata: {
            manifest: publishedRenderManifest,
            publicFiles: new Set(publicManifest.files),
            prerenders: staticArtifacts.artifacts.map((artifact) => {
              const source = contractArtifacts.routes.find(
                (route) => route.routeId === artifact.routeId,
              )?.source;
              return {
                ...artifact,
                ...(source
                  ? { routeSource: path.resolve(options.rootDir, source) }
                  : {}),
              };
            }),
            sitemapFiles: seoArtifacts.artifacts
              .filter(({ contentType }) =>
                contentType.startsWith("application/xml"),
              )
              .map(({ file }) => file),
            mediaManifest: renderAssets.mediaManifest,
            template,
            serverRendererPath: renderAssets.serverRendererPath,
            get serverRenderer() {
              return renderAssets.serverRenderer;
            },
          },
          devBrowserRuntime: browserRuntime,
          devRetiredFiles: retiredFiles,
          devStaticPages: [...staticPages],
          devContractDigest: contractArtifacts.contract.digest,
        }
      : {}),
    ...(target
      ? {
          devTarget: {
            files: [
              ...(registryArtifacts?.files ?? []),
              ...browserOutput.values(),
              ...(serverBuildResult?.outputFiles ?? []).map(
                ({ path, contents }) => ({ path, contents }),
              ),
              ...borrowedFiles,
            ],
            publicFiles: [
              ...Object.keys(buildResult?.metafile?.outputs ?? {}),
              ...borrowedFiles.map((file) => file.path),
            ].map((file) =>
              toProjectRelativePath(config.outDir, path.resolve(file)),
            ),
            browser: localManifest,
            routes: manifestRouteAssets.routes,
            assets: renderAssets,
            inputs: [
              ...new Set(
                [
                  ...Object.keys(buildResult?.metafile?.inputs ?? {}),
                  ...Object.keys(serverBuildResult?.metafile?.inputs ?? {}),
                  ...registry.jscss.files,
                  ...[...borrowed.values()].flatMap((entry) => entry.inputs),
                  ...fingerprints.keys(),
                ].map((file) => path.resolve(file)),
              ),
            ],
            modules: new Map([...targetModules, ...borrowed]),
            fingerprints,
          },
        }
      : {}),
  };
}

function assertFrontendInputsUnchanged(
  root: string,
  fingerprints: ReadonlyMap<string, string | null>,
): void {
  for (const [file, expected] of fingerprints) {
    if (
      !frontendInputPath(root, file) ||
      readFrontendInputFingerprint(file) !== expected
    )
      throw new Error(
        `[vext dev] Frontend input changed during preparation: ${file}`,
      );
  }
}

function observeFrontendInput(
  config: ResolvedVextFrontendConfig,
  fingerprints: Map<string, string | null>,
  file: string,
): string | null | undefined {
  if (
    !frontendInputPath(config.projectRoot, file) ||
    isPathInside(file, config.outDir)
  )
    return undefined;
  if (!fingerprints.has(file))
    fingerprints.set(file, readFrontendInputFingerprint(file));
  return fingerprints.get(file);
}

function devFrontendInputObserver(
  config: ResolvedVextFrontendConfig,
  fingerprints: Map<string, string | null>,
): esbuild.Plugin {
  return {
    name: "vext-dev-frontend-inputs",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (!args.importer || args.namespace !== "file") return;
        const candidate = resolveImportCandidate(
          config,
          args.path,
          args.importer,
        );
        if (!candidate || !frontendInputPath(config.projectRoot, candidate))
          return;
        for (const file of moduleResolutionCandidates(candidate)) {
          if (observeFrontendInput(config, fingerprints, file)) break;
        }
        return undefined;
      });
      build.onLoad({ filter: /.*/ }, (args) => {
        if (args.namespace === "file" || args.namespace === "vext-compiled-css")
          observeFrontendInput(config, fingerprints, args.path);
        return undefined;
      });
    },
  };
}

function createDevBrowserRuntimeEntries(
  config: ResolvedVextFrontendConfig,
  directory: string,
): Map<string, ArtifactCandidate> {
  const require = createRequire(path.join(config.projectRoot, "package.json"));
  const entries = new Map<string, ArtifactCandidate>();
  const packages = [
    "react",
    "react/jsx-runtime",
    "react/jsx-dev-runtime",
    "react-dom",
    "react-dom/client",
    "react-refresh/runtime",
    "vextjs/frontend",
  ];
  for (const specifier of packages) {
    if (config.build.client.external.includes(specifier)) continue;
    if (
      specifier === "react-refresh/runtime" &&
      !(config.dev.hot && config.dev.fastRefresh)
    )
      continue;
    const from = JSON.stringify(specifier);
    const contents =
      specifier === "vextjs/frontend"
        ? `export * from ${from};\n`
        : `import value from ${from};\nexport default value;\nexport const { ${Object.keys(
            require(specifier),
          )
            .filter(
              (name) => /^[$A-Z_a-z][$\w]*$/u.test(name) && name !== "default",
            )
            .join(", ")} } = value;\n`;
    entries.set(specifier, {
      path: path.join(
        directory,
        "runtime-" + specifier.replaceAll("/", "-") + ".js",
      ),
      contents,
    });
  }
  return entries;
}

function collectDevBrowserRuntime(
  config: ResolvedVextFrontendConfig,
  draft: ArtifactDraft,
  manifest: VextFrontendManifest,
  metafile: esbuild.Metafile,
  outputs: ReadonlyMap<string, ArtifactCandidate>,
  entries: ReadonlyMap<string, ArtifactCandidate>,
  jscss: FrontendRenderRegistryResult["jscss"],
  vendor?: string,
): DevFrontendBrowserRuntime {
  const entryNames = new Map(
    [...entries].map(([specifier, file]) => [file.path, specifier]),
  );
  const modules = new Map<string, string>();
  const roots: string[] = [];
  for (const [file, output] of Object.entries(metafile.outputs)) {
    if (!output.entryPoint) continue;
    const entry = path.resolve(output.entryPoint);
    const name = entryNames.get(entry);
    if (name) modules.set(name, toPublicAssetPath(config, file));
    if (name || entry === config.entry || entry === vendor) roots.push(file);
  }
  const published = new Set(collectStaticOutputClosure(metafile, roots));
  for (const file of published) {
    const css = metafile.outputs[file]?.cssBundle;
    if (css) {
      for (const dependency of collectStaticOutputClosure(metafile, [css]))
        published.add(dependency);
    }
  }
  const files = collectDevBrowserFiles(published, draft, outputs);
  const assetUrls = new Set(
    [...published].map((file) => toPublicAssetPath(config, file)),
  );
  return {
    modules,
    styleFiles: jscss.files,
    styleInputs: jscss.inputs ?? [],
    files,
    publicFiles: files.map(({ path: file }) =>
      toProjectRelativePath(config.outDir, file),
    ),
    manifest: {
      ...manifest,
      assets: manifest.assets.filter((asset) => assetUrls.has(asset.path)),
    },
    staticImports: collectBrowserStaticImports(config, metafile, published),
  };
}

/** Share the validated output bytes between all closures in this build. */
function collectDevBrowserFiles(
  closure: Iterable<string>,
  draft: ArtifactDraft,
  outputs: ReadonlyMap<string, ArtifactCandidate>,
): ArtifactCandidate[] {
  const files: ArtifactCandidate[] = [];
  for (const file of closure) {
    for (const name of [path.resolve(file), path.resolve(file + ".map")]) {
      const emitted = outputs.get(name);
      if (emitted) files.push(emitted);
      else if (draft.has(name))
        files.push({ path: name, contents: draft.read(name) });
    }
  }
  return files;
}

function mergeBrowserManifests(
  primary: VextFrontendManifest,
  others: readonly VextFrontendManifest[],
): VextFrontendManifest {
  return {
    ...primary,
    entrypoints: [
      ...new Set([
        ...primary.entrypoints,
        ...others.flatMap((manifest) => manifest.entrypoints),
      ]),
    ],
    assets: [
      ...new Map(
        [
          ...primary.assets,
          ...others.flatMap((manifest) => manifest.assets),
        ].map((asset) => [asset.path, asset]),
      ).values(),
    ].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

async function collectDevBrowserBoundaries(
  config: ResolvedVextFrontendConfig,
  entries: FrontendRegistryEntries,
  existing: ReadonlyMap<string, DevBrowserModule>,
  fingerprints: Map<string, string | null>,
): Promise<string[]> {
  const pages = new Set(
    [...entries.pages, ...entries.errorPages].map((item) =>
      path.resolve(config.projectRoot, item.file),
    ),
  );
  const layouts = entries.layouts.map((item) =>
    path.resolve(config.projectRoot, item.file),
  );
  const candidates = new Set<string>();
  const seen = new Set<string>();
  const work = [...pages, ...layouts];
  while (work.length) {
    const file = physicalPath(work.pop()!);
    if (seen.has(file) || existing.has(file)) continue;
    seen.add(file);
    if (!pages.has(file)) candidates.add(file);
    const imports = new Set<string>();
    const program = parseSourceSyntax(file, await readFile(file, "utf-8"));
    walkSourceSyntax(program, (node) => {
      if (
        node.type === "ImportDeclaration" &&
        (node.importKind === "type" ||
          (node.specifiers.length > 0 &&
            node.specifiers.every(
              (specifier) =>
                specifier.type === "ImportSpecifier" &&
                specifier.importKind === "type",
            )))
      ) {
        const candidate = resolveImportCandidate(
          config,
          node.source.value,
          file,
        );
        if (candidate) {
          for (const input of moduleResolutionCandidates(candidate))
            observeFrontendInput(config, fingerprints, input);
        }
        return;
      }
      if (
        node.type === "ImportDeclaration" &&
        node.importKind !== "type" &&
        (node.specifiers.length === 0 ||
          node.specifiers.some(
            (specifier) =>
              specifier.type !== "ImportSpecifier" ||
              specifier.importKind !== "type",
          ))
      ) {
        imports.add(node.source.value);
      } else if (
        (node.type === "ExportNamedDeclaration" ||
          node.type === "ExportAllDeclaration") &&
        node.exportKind !== "type" &&
        node.source
      ) {
        imports.add(node.source.value);
      } else if (
        node.type === "ImportExpression" &&
        node.source.type === "Literal" &&
        typeof node.source.value === "string"
      ) {
        imports.add(node.source.value);
      }
    });
    for (const request of imports) {
      const resolved = devBrowserSource(config, request, file);
      if (resolved) work.push(resolved);
    }
  }
  return [...candidates].sort();
}

function devBrowserSource(
  config: ResolvedVextFrontendConfig,
  request: string,
  importer: string,
): string | undefined {
  const candidate = resolveImportCandidate(config, request, importer);
  if (
    !candidate ||
    !frontendInputPath(config.projectRoot, candidate) ||
    classifyBrowserBoundaryLeak(candidate, config.projectRoot)
  )
    return;
  const resolved = physicalPath(resolveExistingModulePath(candidate));
  if (
    frontendInputPath(config.projectRoot, resolved) &&
    /\.(?:[jt]sx?|m[jt]s)$/u.test(resolved) &&
    existsSync(resolved)
  )
    return resolved;
}

function collectDevBrowserModules(
  config: ResolvedVextFrontendConfig,
  draft: ArtifactDraft,
  manifest: VextFrontendManifest,
  metafile: esbuild.Metafile,
  outputs: ReadonlyMap<string, ArtifactCandidate>,
  boundaries: readonly string[],
  borrowedModules: ReadonlyMap<string, DevBrowserModule>,
): Map<string, DevBrowserModule> {
  const selection = new Set(boundaries);
  const byUrl = new Map(
    [...borrowedModules.values()].map((module) => [module.url, module]),
  );
  const result = new Map<string, DevBrowserModule>();
  for (const [file, output] of Object.entries(metafile.outputs)) {
    if (!output.entryPoint || !file.endsWith(".js")) continue;
    const entry = physicalPath(path.resolve(output.entryPoint));
    if (!selection.has(entry)) continue;
    const closure = collectOutputClosure(metafile, [file], true);
    const dependencies = new Set<DevBrowserModule>();
    for (const name of closure) {
      for (const reference of metafile.outputs[name]?.imports ?? []) {
        const dependency = reference.external && byUrl.get(reference.path);
        if (dependency) dependencies.add(dependency);
      }
    }
    const urls = new Set(
      closure.map((name) => toPublicAssetPath(config, name)),
    );
    result.set(entry, {
      url: toPublicAssetPath(config, file),
      files: [
        ...collectDevBrowserFiles(closure, draft, outputs),
        ...[...dependencies].flatMap((dependency) => dependency.files),
      ],
      assets: [
        ...manifest.assets.filter((asset) => urls.has(asset.path)),
        ...[...dependencies].flatMap((dependency) => dependency.assets),
      ],
      staticImports: new Map([
        ...[...dependencies].flatMap((dependency) => [
          ...dependency.staticImports,
        ]),
        ...collectBrowserStaticImports(config, metafile, closure),
      ]),
      inputs: [
        ...new Set([
          ...closure
            .flatMap((name) =>
              Object.keys(metafile.outputs[name]?.inputs ?? {}),
            )
            .map((name) => path.resolve(name)),
          ...[...dependencies].flatMap((dependency) => dependency.inputs),
        ]),
      ],
    });
  }
  return result;
}

function browserRuntimeImports(
  runtime: DevFrontendBrowserRuntime,
  config: ResolvedVextFrontendConfig,
  modules: ReadonlyMap<string, DevBrowserModule>,
): esbuild.Plugin {
  return {
    name: "vext-dev-browser-runtime",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const entry = runtime.modules.get(args.path);
        if (entry) return { path: entry, external: true };
        if (
          args.kind === "entry-point" ||
          !args.importer ||
          !isPathInside(args.importer, config.projectRoot)
        )
          return undefined;
        const source = devBrowserSource(config, args.path, args.importer);
        const existing = source && modules.get(source);
        if (existing) return { path: existing.url, external: true };
        return undefined;
      });
    },
  };
}

function createReactRefreshRegistrationPlugin(
  config: ResolvedVextFrontendConfig,
  rootDir: string,
  mode: VextFrontendMode,
): esbuild.Plugin | undefined {
  if (
    mode !== "development" ||
    config.framework !== "react" ||
    !config.dev.hot ||
    !config.dev.fastRefresh
  ) {
    return undefined;
  }

  return {
    name: "vext-react-refresh-register",
    setup(build) {
      build.onLoad({ filter: /\.[jt]sx$/ }, async (args) => {
        if (!isPathInside(args.path, config.root)) {
          return undefined;
        }

        const source = await readFile(args.path, "utf-8");
        const registrations = collectRefreshRegistrations(
          source,
          args.path,
          rootDir,
        );
        if (registrations.length === 0) {
          return undefined;
        }

        const loader = args.path.endsWith(".tsx") ? "tsx" : "jsx";
        return {
          loader,
          contents:
            'import * as __VEXT_REFRESH_RUNTIME__ from "react-refresh/runtime";\n' +
            source +
            "\n" +
            renderRefreshRegistrations(registrations),
        };
      });
    },
  };
}

function collectRefreshRegistrations(
  source: string,
  filePath: string,
  rootDir: string,
): string[] {
  const names = new Set<string>();
  const patterns = [
    /export\s+default\s+function\s+([A-Z][A-Za-z0-9_$]*)/gu,
    /export\s+default\s+class\s+([A-Z][A-Za-z0-9_$]*)/gu,
    /export\s+function\s+([A-Z][A-Za-z0-9_$]*)/gu,
    /export\s+class\s+([A-Z][A-Za-z0-9_$]*)/gu,
    /export\s+const\s+([A-Z][A-Za-z0-9_$]*)\s*=/gu,
    /export\s+default\s+([A-Z][A-Za-z0-9_$]*)\s*;?/gu,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) names.add(match[1]);
    }
  }

  const moduleId = toProjectRelativePath(rootDir, filePath);
  return [...names].map((name) => `${moduleId} ${name}:${name}`);
}

function renderRefreshRegistrations(registrations: string[]): string {
  const lines = registrations.map((entry) => {
    const [id, name] = entry.split(":");
    return `  __vextRefreshRegister(${name}, ${JSON.stringify(id)});`;
  });
  return `if (typeof window !== "undefined") {
  const __vextRefreshRegister =
    globalThis.$RefreshReg$ ??
    ((type, id) => __VEXT_REFRESH_RUNTIME__.register(type, id));
${lines.join("\n")}
}`;
}

function buildManifest(
  config: ResolvedVextFrontendConfig,
  metafile: esbuild.Metafile | undefined,
  mode: VextFrontendMode,
): VextFrontendManifest {
  const outputs = Object.entries(metafile?.outputs ?? {});
  const assets: VextFrontendManifestAsset[] = outputs
    .filter(([filePath]) => !filePath.endsWith(".map"))
    .map(([filePath, output]) => {
      const relativePath = toPublicAssetPath(config, filePath);
      const entryPoint = output.entryPoint
        ? toProjectRelativePath(config.outDir, path.resolve(filePath))
        : undefined;
      return {
        path: relativePath,
        bytes: output.bytes,
        entry: Boolean(output.entryPoint),
        entryPoint,
        source: "bundle" as const,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    schemaVersion: 1,
    kind: "frontend-manifest",
    generatedAt: STABLE_FRONTEND_GENERATED_AT,
    mode,
    publicPath: getAssetBase(config),
    indexHtml: joinPublicPath(config.publicPath, "index.html"),
    entrypoints: assets
      .filter((asset) => asset.entry)
      .sort((a, b) => {
        const aMain = isBrowserEntrypoint(config, a);
        const bMain = isBrowserEntrypoint(config, b);
        if (aMain !== bMain) return aMain ? -1 : 1;
        return a.path.localeCompare(b.path);
      })
      .map((asset) => asset.path),
    assets,
  };
}

async function attachManifestAssetMetadata(
  config: ResolvedVextFrontendConfig,
  manifest: VextFrontendManifest,
  readAsset: (file: string) => Buffer | Promise<Buffer>,
): Promise<VextFrontendManifest> {
  const assets = await Promise.all(
    manifest.assets.map(async (asset) => {
      const filePath = publicAssetPathToFile(config, asset.path);
      const content = await readAsset(filePath);
      return {
        ...asset,
        sha256: createSha256(content),
        integrity: createSriSha256(content),
        contentType: getFrontendContentType(filePath),
      };
    }),
  );
  return { ...manifest, assets };
}

function buildRenderManifest(input: {
  config: ResolvedVextFrontendConfig;
  registry: FrontendRenderRegistryResult;
  buildId: string;
  manifestPath: string;
  mode: VextFrontendMode;
  routeAssets: VextFrontendRouteAssetsManifest;
  rootDir: string;
}): VextFrontendRenderManifest {
  return {
    schemaVersion: 1,
    kind: "frontend-render-manifest",
    buildId: input.buildId,
    generatedAt: STABLE_FRONTEND_GENERATED_AT,
    mode: input.mode,
    framework: input.config.framework,
    root: toProjectRelativePath(input.rootDir, input.config.root),
    publicPath: input.config.publicPath,
    assetBaseUrl: input.config.deploy.assetBaseUrl,
    indexHtml: "index.html",
    browserManifest: toProjectRelativePath(
      input.config.outDir,
      input.manifestPath,
    ),
    serverRenderer: toProjectRelativePath(
      input.config.outDir,
      input.config.build.server.outFile,
    ),
    pages: input.registry.pages,
    layouts: input.registry.layouts,
    errorPages: input.registry.errorPages,
    i18n: {
      enabled: input.config.i18n.enabled,
      defaultLocale: input.config.i18n.defaultLocale,
      locales: input.registry.locales,
    },
    diagnostics: {
      metafile: input.config.build.diagnostics.metafile,
      sizeReport: input.config.build.diagnostics.sizeReport,
      performanceReport: input.config.build.diagnostics.performanceReport,
      leakScan: input.config.build.diagnostics.leakScan,
    },
    routeAssets: input.routeAssets,
  };
}

function buildMessagesManifest(input: {
  config: ResolvedVextFrontendConfig;
  registry: FrontendRenderRegistryResult;
  buildId: string;
}): VextFrontendMessagesManifest {
  return {
    schemaVersion: 1,
    kind: "frontend-messages-manifest",
    buildId: input.buildId,
    generatedAt: STABLE_FRONTEND_GENERATED_AT,
    defaultLocale: input.config.i18n.defaultLocale,
    locales: input.registry.locales,
  };
}

function stripRouteAssetPerformanceMetrics(
  routeAssets: VextFrontendRouteAssetsManifest,
): VextFrontendRouteAssetsManifest {
  return {
    schemaVersion: routeAssets.schemaVersion,
    routes: routeAssets.routes.map(
      ({
        initialJsBytes: _initialJsBytes,
        initialJsGzipBytes: _initialJsGzipBytes,
        initialJsBrotliBytes: _initialJsBrotliBytes,
        appOwnedInitialJsBrotliBytes: _appOwnedInitialJsBrotliBytes,
        ...route
      }) => route,
    ),
  };
}

function stripSizeReportRouteMetrics(
  report: Awaited<ReturnType<typeof buildFrontendSizeReport>>,
): Awaited<ReturnType<typeof buildFrontendSizeReport>> {
  const { routes: _routes, ...sanitizedReport } = report;
  return sanitizedReport;
}

function toPublicAssetPath(
  config: ResolvedVextFrontendConfig,
  filePath: string,
): string {
  const relative = toProjectRelativePath(config.outDir, filePath);
  return joinPublicPath(getAssetBase(config), relative);
}

function publicAssetPathToFile(
  config: ResolvedVextFrontendConfig,
  assetPath: string,
): string {
  const base = getAssetBase(config);
  if (!assetPath.startsWith(base)) {
    throw new Error(
      `[vextjs] frontend asset path is outside public base: ${assetPath}`,
    );
  }
  return path.join(config.outDir, assetPath.slice(base.length));
}

function isBrowserEntrypoint(
  config: ResolvedVextFrontendConfig,
  asset: VextFrontendManifestAsset,
): boolean {
  const prefix = joinPublicPath(
    getAssetBase(config),
    `${config.build.client.assetsDir}/browser-entry`,
  );
  return asset.path.startsWith(prefix);
}

function joinPublicPath(publicPath: string, relativePath: string): string {
  const trimmed = relativePath.replace(/^\/+/, "");
  return `${publicPath}${trimmed}`;
}

function getAssetBase(config: ResolvedVextFrontendConfig): string {
  return config.deploy.assetBaseUrl ?? config.publicPath;
}

function resolveFrontendNodePaths(rootDir: string): string[] {
  return [
    path.join(rootDir, "node_modules"),
    path.resolve("node_modules"),
  ].filter(
    (dir, index, dirs) => dirs.indexOf(dir) === index && existsSync(dir),
  );
}

function toProjectRelativePath(baseDir: string, filePath: string): string {
  return path
    .relative(physicalPath(baseDir), physicalPath(filePath))
    .replace(/\\/g, "/");
}

function isPathInside(filePath: string, parentDir: string): boolean {
  return isPathInsideBoundary(physicalPath(parentDir), physicalPath(filePath));
}

function createBuildId(input: {
  manifest: VextFrontendManifest;
  mode: VextFrontendMode;
  registry: FrontendRenderRegistryResult;
  routeAssets: VextFrontendRouteAssetsManifest;
}): string {
  const digest = createHash("sha256")
    .update(
      stableStringify({
        manifest: input.manifest,
        mode: input.mode,
        pages: input.registry.pages,
        layouts: input.registry.layouts,
        errorPages: input.registry.errorPages,
        locales: input.registry.locales,
        routeAssets: input.routeAssets,
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return `vext-${digest}`;
}

function stableStringify(value: unknown): string {
  if (value === undefined) {
    return "null";
  }
  if (!value || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}

async function readDocumentSource(
  config: ResolvedVextFrontendConfig,
): Promise<string> {
  return existsSync(config.indexHtml)
    ? readFile(config.indexHtml, "utf-8")
    : defaultDocumentSource;
}

const defaultDocumentSource =
  '<!doctype html>\n<html lang="en">\n<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Vext</title>{vext.styles}</head>\n<body>{vext.root}{vext.data}{vext.entry}</body>\n</html>\n';

export async function readDevDocumentUpdate(
  config: ResolvedVextFrontendConfig,
): Promise<
  (previous: DevFrontendTargetArtifacts) => DevFrontendTargetArtifacts
> {
  const bytes = await readFile(config.indexHtml).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    },
  );
  const source = bytes?.toString("utf-8") ?? defaultDocumentSource;
  const fingerprint = bytes && createHash("sha256").update(bytes).digest("hex");
  const templateVersion = createHash("sha256").update(source).digest("hex");
  return (previous) => {
    const original = previous.assets;
    const fingerprints = new Map(previous.fingerprints).set(
      config.indexHtml,
      fingerprint ?? null,
    );
    // Copy the lazy renderer accessor without loading it or retaining a chain
    // of snapshots across consecutive template saves.
    const assets = Object.defineProperties(
      {} as FrontendRendererAssets,
      Object.getOwnPropertyDescriptors(original),
    );
    assets.manifest = { ...original.manifest };
    assets.template = renderIndexHtml(config, previous.browser, source);
    assets.devTemplateVersion = templateVersion;
    if (original.devTemplateVersion !== templateVersion)
      assets.devVersion = createHash("sha256")
        .update(original.devVersion ?? "")
        .update(templateVersion)
        .digest("hex");
    return { ...previous, fingerprints, assets };
  };
}

function renderIndexHtml(
  config: ResolvedVextFrontendConfig,
  manifest: VextFrontendManifest,
  template: string,
): string {
  const entryScript = manifest.entrypoints[0];
  const entryAsset = manifest.assets.find(
    (asset) => asset.path === entryScript,
  );
  const entryAttrs = entryAsset ? renderAssetAttrs(config, entryAsset) : "";
  const externalRuntimeTags = renderExternalRuntimeTags(config);
  const scriptTag = entryScript
    ? `<script type="module" src="${entryScript}"${entryAttrs} data-vext-entry></script>`
    : "";
  const rootTag = '<div id="root" data-vext-root></div>';
  const dataTag =
    '<script type="application/json" id="__VEXT_DATA__" data-vext-data>{}</script>';
  const styleTags = manifest.assets
    .filter((asset) => asset.path.endsWith(".css"))
    .map(
      (asset) =>
        `<link rel="stylesheet" href="${asset.path}"${renderAssetAttrs(
          config,
          asset,
        )} data-vext-style>`,
    )
    .join("\n");
  let output = template;
  let stylesInjected = false;
  if (output.includes("{vext.styles}")) {
    output = output.replaceAll("{vext.styles}", styleTags);
    stylesInjected = true;
  } else if (styleTags && output.includes("</head>")) {
    output = output.replace("</head>", `  ${styleTags}\n</head>`);
    stylesInjected = true;
  }
  if (
    externalRuntimeTags &&
    !output.includes("{vext.head}") &&
    output.includes("</head>")
  ) {
    output = output.replace("</head>", `  ${externalRuntimeTags}\n</head>`);
  }

  output = renderDocumentLangPlaceholder(output, config)
    .replaceAll("{vext.head}", externalRuntimeTags)
    .replaceAll("{vext.root}", rootTag)
    .replaceAll("{vext.data}", dataTag);

  if (output.includes("{vext.entry}")) {
    return output.replaceAll("{vext.entry}", scriptTag);
  }
  if (output.includes("</body>")) {
    const bodyAssets = [stylesInjected ? "" : styleTags, scriptTag]
      .filter(Boolean)
      .join("\n");
    return output.replace("</body>", `  ${bodyAssets}\n</body>`);
  }
  return `${output}\n${[styleTags, scriptTag].filter(Boolean).join("\n")}\n`;
}

function renderDocumentLangPlaceholder(
  template: string,
  config: ResolvedVextFrontendConfig,
): string {
  const htmlLangAttribute = /<html\b([^>]*?)\slang=(["'])[^"']*\2([^>]*)>/iu;
  const htmlWithoutLang = /<html\b((?:(?!\slang=)[^>])*)>/iu;
  const tokenLangAttribute = /\s+lang=(["'])\{vext\.lang\}\1/giu;
  if (!config.i18n.htmlLang) {
    return template
      .replace(tokenLangAttribute, "")
      .replaceAll("{vext.lang}", "");
  }

  const lang =
    config.i18n.defaultLocale === "inherit" ? "" : config.i18n.defaultLocale;
  const langAttribute = escapeAttribute(lang);
  return template
    .replace(
      htmlLangAttribute,
      `<html$1 lang="${langAttribute}" data-vext-lang$3>`,
    )
    .replace(htmlWithoutLang, `<html lang="${langAttribute}" data-vext-lang$1>`)
    .replace(tokenLangAttribute, ` lang="${langAttribute}" data-vext-lang`)
    .replaceAll("{vext.lang}", langAttribute);
}

function renderAssetAttrs(
  config: ResolvedVextFrontendConfig,
  asset: VextFrontendManifestAsset,
): string {
  const attrs: string[] = [];
  if (config.deploy.crossOrigin) {
    attrs.push(`crossorigin="${config.deploy.crossOrigin}"`);
  }
  if (config.deploy.integrity && asset.integrity) {
    attrs.push(`integrity="${asset.integrity}"`);
  }
  return attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

function renderExternalRuntimeTags(config: ResolvedVextFrontendConfig): string {
  const entries = Object.entries(config.build.client.externalRuntime);
  if (entries.length === 0) return "";
  const importMap = {
    imports: Object.fromEntries(
      entries.map(([specifier, runtime]) => [specifier, runtime.url]),
    ),
  };
  const preloadTags = entries
    .map(([, runtime]) => {
      const attrs = [
        'rel="modulepreload"',
        `href="${runtime.url}"`,
        runtime.crossOrigin || config.deploy.crossOrigin
          ? `crossorigin="${runtime.crossOrigin ?? config.deploy.crossOrigin}"`
          : undefined,
        runtime.integrity ? `integrity="${runtime.integrity}"` : undefined,
      ]
        .filter(Boolean)
        .join(" ");
      return `<link ${attrs} data-vext-external-runtime>`;
    })
    .join("\n");
  return [
    `<script type="importmap" data-vext-external-runtime>${JSON.stringify(importMap)}</script>`,
    preloadTags,
  ]
    .filter(Boolean)
    .join("\n");
}

function assertBrowserExternalRuntimeMappings(
  config: ResolvedVextFrontendConfig,
): void {
  const reactRuntimeSpecifiers = new Set([
    "react",
    "react-dom",
    "react-dom/client",
    "react/jsx-runtime",
    "react/jsx-dev-runtime",
  ]);
  const missing = config.build.client.external.filter(
    (specifier) =>
      reactRuntimeSpecifiers.has(specifier) &&
      !config.build.client.externalRuntime[specifier],
  );
  if (missing.length === 0) return;
  throw new Error(
    [
      "[vextjs] frontend browser external runtime mapping is incomplete.",
      `Externalized modules: ${missing.join(", ")}`,
      "Browser external modules are not bundled; Vext must write import map URLs for them.",
      "Add mappings under config.frontend.build.client.externalRuntime, for example:",
      '  externalRuntime: { react: "https://cdn.example.com/react.mjs" }',
    ].join("\n"),
  );
}

const FRONTEND_RESOLVE_EXTENSIONS = [
  ".tsx",
  ".jsx",
  ".ts",
  ".js",
  ".css",
  ".json",
];

async function assertRegistrySourcesHaveNoServerLeaks(
  config: ResolvedVextFrontendConfig,
  rootDir: string,
  registry: FrontendRenderRegistryResult,
): Promise<void> {
  const entries = [
    ...registry.pages,
    ...registry.layouts,
    ...registry.errorPages,
  ];
  for (const entry of entries) {
    const sourcePath = path.resolve(rootDir, entry.file);
    const source = await readFile(sourcePath, "utf-8");
    for (const importPath of findImportSpecifiers(source)) {
      const candidate = resolveImportCandidate(config, importPath, sourcePath);
      if (!candidate) continue;
      const leak = classifyBrowserBoundaryLeak(candidate, rootDir);
      if (leak) {
        throw new Error(formatBoundaryLeakError(leak, rootDir, sourcePath));
      }
    }
  }
}

function findImportSpecifiers(source: string): string[] {
  const specifiers = new Set<string>();
  const patterns = [
    /\b(?:import|export)\s*(?:[^'"]*?\s+from\s*)?["']([^"']+)["']/gu,
    /import\s*\(\s*["']([^"']+)["']\s*\)/gu,
    /require\s*\(\s*["']([^"']+)["']\s*\)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier) specifiers.add(specifier);
    }
  }
  return [...specifiers];
}

function resolveImportCandidate(
  config: ResolvedVextFrontendConfig,
  importPath: string,
  importer: string,
): string | undefined {
  if (importPath.startsWith("node:")) return importPath;
  const runtimeTarget = resolveVextFrontendRuntimeImport(config, importPath);
  if (runtimeTarget) return runtimeTarget;
  const aliasTarget = resolveAliasImport(config, importPath);
  if (aliasTarget) return aliasTarget;
  if (importPath.startsWith(".") || path.isAbsolute(importPath)) {
    return path.isAbsolute(importPath)
      ? importPath
      : path.resolve(path.dirname(importer), importPath);
  }
  return undefined;
}

function createFrontendResolverPlugin(
  config: ResolvedVextFrontendConfig,
  rootDir: string,
): esbuild.Plugin {
  return {
    name: "vext-frontend-resolver",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const runtimeTarget = resolveVextFrontendRuntimeImport(
          config,
          args.path,
        );
        if (runtimeTarget) {
          return { path: runtimeTarget };
        }

        if (args.path.startsWith("node:")) {
          if (config.build.diagnostics.leakScan) {
            return {
              errors: [
                {
                  text: formatBoundaryLeakError(
                    {
                      filePath: args.path,
                      reason: "Node.js builtin module",
                    },
                    rootDir,
                    args.importer,
                  ),
                },
              ],
            };
          }
          return undefined;
        }

        const aliasTarget = resolveAliasImport(config, args.path);
        if (aliasTarget) {
          const leak = classifyBrowserBoundaryLeak(aliasTarget, rootDir);
          if (leak && config.build.diagnostics.leakScan) {
            return {
              errors: [
                {
                  text: formatBoundaryLeakError(leak, rootDir, args.importer),
                },
              ],
            };
          }
          return { path: resolveExistingModulePath(aliasTarget) };
        }

        if (
          args.path.startsWith(".") ||
          path.isAbsolute(args.path) ||
          args.path.includes("\\")
        ) {
          const candidate = path.isAbsolute(args.path)
            ? args.path
            : path.resolve(args.resolveDir, args.path);
          const leak = classifyBrowserBoundaryLeak(candidate, rootDir);
          if (leak && config.build.diagnostics.leakScan) {
            return {
              errors: [
                {
                  text: formatBoundaryLeakError(leak, rootDir, args.importer),
                },
              ],
            };
          }
        }

        return undefined;
      });
    },
  };
}

function createFrontendServerResolverPlugin(
  config: ResolvedVextFrontendConfig,
): esbuild.Plugin {
  return {
    name: "vext-frontend-server-resolver",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const runtimeTarget = resolveVextFrontendRuntimeImport(
          config,
          args.path,
        );
        if (runtimeTarget) {
          return { path: runtimeTarget };
        }
        const aliasTarget = resolveAliasImport(config, args.path);
        if (aliasTarget) {
          return { path: resolveExistingModulePath(aliasTarget) };
        }
        return undefined;
      });
    },
  };
}

function resolveVextFrontendRuntimeImport(
  config: ResolvedVextFrontendConfig,
  importPath: string,
): string | undefined {
  if (importPath === "vextjs/frontend/navigation-runtime") {
    return resolveVextNavigationRuntimeModule();
  }
  if (importPath === "vextjs/frontend/locale-runtime") {
    const sourcePath = fileURLToPath(
      new URL("../../lib/i18n/messages.ts", import.meta.url),
    );
    return existsSync(sourcePath)
      ? sourcePath
      : fileURLToPath(new URL("../../lib/i18n/messages.js", import.meta.url));
  }
  if (importPath === "vextjs/frontend/media-runtime") {
    return resolveVextMediaRuntimeModule();
  }
  if (importPath === "vextjs/frontend/api-client-runtime") {
    return resolveVextApiClientRuntimeModule();
  }
  if (importPath === "vextjs/frontend") {
    return path.join(path.dirname(config.entry), "vext-runtime.tsx");
  }
  if (importPath === "vextjs/style") {
    return resolveVextStyleModule();
  }
  return undefined;
}

function resolveVextNavigationRuntimeModule(): string {
  const sourcePath = fileURLToPath(
    new URL("../runtime/navigation.ts", import.meta.url),
  );
  if (existsSync(sourcePath)) return sourcePath;
  return fileURLToPath(new URL("../runtime/navigation.js", import.meta.url));
}

function resolveVextMediaRuntimeModule(): string {
  const sourcePath = fileURLToPath(
    new URL("../media/index.ts", import.meta.url),
  );
  if (existsSync(sourcePath)) return sourcePath;
  return fileURLToPath(new URL("../media/index.js", import.meta.url));
}

function resolveVextApiClientRuntimeModule(): string {
  const sourcePath = fileURLToPath(
    new URL("../contract/api-client.ts", import.meta.url),
  );
  if (existsSync(sourcePath)) return sourcePath;
  return fileURLToPath(new URL("../contract/api-client.js", import.meta.url));
}

function resolveVextStyleModule(): string {
  const sourcePath = fileURLToPath(
    new URL("../style/index.ts", import.meta.url),
  );
  if (existsSync(sourcePath)) return sourcePath;
  return fileURLToPath(new URL("../style/index.js", import.meta.url));
}

function resolveAliasImport(
  config: ResolvedVextFrontendConfig,
  importPath: string,
): string | undefined {
  for (const [alias, target] of Object.entries(config.alias)) {
    if (importPath === alias) return target;
    if (importPath.startsWith(`${alias}/`)) {
      return path.join(target, importPath.slice(alias.length + 1));
    }
  }
  return undefined;
}

function resolveExistingModulePath(filePath: string): string {
  return (
    moduleResolutionCandidates(filePath).find((file) =>
      statSync(file, { throwIfNoEntry: false })?.isFile(),
    ) ?? filePath
  );
}

function moduleResolutionCandidates(file: string): string[] {
  const substitutions =
    file.endsWith(".js") || file.endsWith(".jsx")
      ? [file.replace(/\.jsx?$/u, ".ts"), file.replace(/\.jsx?$/u, ".tsx")]
      : file.endsWith(".mjs")
        ? [file.replace(/\.mjs$/u, ".mts")]
        : file.endsWith(".cjs")
          ? [file.replace(/\.cjs$/u, ".cts")]
          : [];
  return [
    file,
    ...substitutions,
    ...FRONTEND_RESOLVE_EXTENSIONS.map((extension) => file + extension),
    ...FRONTEND_RESOLVE_EXTENSIONS.map((extension) =>
      path.join(file, `index${extension}`),
    ),
  ];
}

function assertBrowserMetafileHasNoServerLeaks(
  config: ResolvedVextFrontendConfig,
  rootDir: string,
  metafile: esbuild.Metafile | undefined,
): void {
  if (!metafile || !config.build.diagnostics.leakScan) return;
  for (const inputPath of Object.keys(metafile.inputs)) {
    const leak = classifyBrowserBoundaryLeak(path.resolve(inputPath), rootDir);
    if (leak) {
      throw new Error(formatBoundaryLeakError(leak, rootDir));
    }
  }
}

function classifyBrowserBoundaryLeak(
  filePath: string,
  rootDir: string,
): { filePath: string; reason: string } | undefined {
  if (filePath.startsWith("node:")) {
    return { filePath, reason: "Node.js builtin module" };
  }

  const normalized = toProjectRelativePath(rootDir, path.resolve(filePath));
  const serverDirectories = ["src/routes", "src/services", "src/config"];
  const directory = serverDirectories.find(
    (candidate) =>
      normalized === candidate || normalized.startsWith(`${candidate}/`),
  );
  if (directory) {
    return {
      filePath,
      reason: `server-only directory ${directory}/**`,
    };
  }

  if (/(^|\/)[^/]+\.server\.[cm]?[jt]sx?$/u.test(normalized)) {
    return {
      filePath,
      reason: "server-only *.server.* module",
    };
  }

  return undefined;
}

function formatBoundaryLeakError(
  leak: { filePath: string; reason: string },
  rootDir: string,
  importer?: string,
): string {
  const fileLabel = leak.filePath.startsWith("node:")
    ? leak.filePath
    : toProjectRelativePath(rootDir, path.resolve(leak.filePath));
  const importerLabel = importer
    ? `\nImporter: ${toProjectRelativePath(rootDir, path.resolve(importer))}`
    : "";
  return [
    `[vextjs] Frontend boundary leak: browser bundle imported "${fileLabel}" (${leak.reason}).`,
    "你跨越了前后端物理边界：浏览器入口、页面和公共组件不能直接 import src/routes/**、src/services/**、src/config/**、node:* 或 *.server.*。",
    "请把服务端数据读取放到 route handler / service 调用链中，再通过 res.render(page, props, options) 传给页面。",
    importerLabel,
  ]
    .filter(Boolean)
    .join("\n");
}
