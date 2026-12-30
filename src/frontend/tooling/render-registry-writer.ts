import { existsSync } from "node:fs";
import path from "node:path";
import fg from "../../lib/safe-glob.js";
import { scanLocaleSources } from "../../lib/i18n/catalog.js";
import type {
  ResolvedVextFrontendConfig,
  VextFrontendErrorPageRegistryEntry,
  VextFrontendLayoutRegistryEntry,
  VextFrontendLocaleRegistryEntry,
  VextFrontendMode,
  VextFrontendPageRegistryEntry,
} from "../contract/types.js";
import {
  createJscssArtifacts,
  type ExtractJscssResult,
} from "./jscss-extractor.js";
import type { ArtifactCandidate } from "../../lib/project/artifact-transaction.js";

export interface WriteFrontendRenderRegistryOptions {
  rootDir: string;
  config: ResolvedVextFrontendConfig;
  mode: VextFrontendMode;
  signal?: AbortSignal;
}

export interface FrontendRenderRegistryResult {
  generatedDir: string;
  browserEntryPath: string;
  targetEntryPath?: string;
  serverEntryPath: string;
  runtimePath: string;
  registryPath: string;
  vendorEntryPath?: string;
  jscss: ExtractJscssResult;
  pages: VextFrontendPageRegistryEntry[];
  layouts: VextFrontendLayoutRegistryEntry[];
  errorPages: VextFrontendErrorPageRegistryEntry[];
  locales: VextFrontendLocaleRegistryEntry[];
  warnings: string[];
}

export type FrontendRegistryEntries = Pick<
  FrontendRenderRegistryResult,
  "pages" | "layouts" | "errorPages" | "locales"
>;

export async function scanFrontendRegistry(
  options: Pick<WriteFrontendRenderRegistryOptions, "rootDir" | "config">,
): Promise<FrontendRegistryEntries> {
  const [pages, layouts, errorPages, locales] = await Promise.all([
    scanPages(options.rootDir, options.config),
    scanLayouts(options.rootDir, options.config),
    scanErrorPages(options.rootDir, options.config),
    options.config.i18n.enabled
      ? scanLocales(options.rootDir, options.config)
      : Promise.resolve([]),
  ]);
  return { pages, layouts, errorPages, locales };
}

export async function createFrontendRenderRegistryArtifacts(
  options: WriteFrontendRenderRegistryOptions,
  entries?: FrontendRegistryEntries,
  outputDirectory = resolveGeneratedDir(options.rootDir, options.config),
  devTarget = false,
  reuseStyles = false,
): Promise<{
  result: FrontendRenderRegistryResult;
  files: ArtifactCandidate[];
}> {
  const generatedDir = outputDirectory;

  const registryInput = entries ?? (await scanFrontendRegistry(options));

  const registryPath = path.join(generatedDir, "page-registry.ts");
  const runtimePath = path.join(generatedDir, "vext-runtime.tsx");
  const browserEntryPath = path.join(generatedDir, "browser-entry.tsx");
  const targetEntryPath = devTarget
    ? path.join(generatedDir, "target-entry.ts")
    : undefined;
  const vendorEntryPath =
    options.config.build.vendorChunks.enabled &&
    options.config.build.vendorChunks.packages.length > 0
      ? path.join(
          generatedDir,
          `${options.config.build.vendorChunks.entryName}.ts`,
        )
      : undefined;
  const serverEntryPath = path.join(generatedDir, "server-renderer.ts");
  const jscssArtifacts = reuseStyles
    ? { artifacts: [], result: { files: [], cssText: "", cssPath: undefined } }
    : await createJscssArtifacts({
        rootDir: options.rootDir,
        generatedDir,
        config: options.config,
        signal: options.signal,
        captureInputs: devTarget,
      });
  const jscss = jscssArtifacts.result;

  const files: ArtifactCandidate[] = [
    ...jscssArtifacts.artifacts,
    { path: registryPath, contents: renderRegistryModule(registryInput) },
    { path: runtimePath, contents: renderRuntimeModule() },
    {
      path: browserEntryPath,
      contents: renderBrowserEntryModule(
        options.mode,
        options.config,
        generatedDir,
        options.rootDir,
        registryInput,
        jscss.cssPath,
        devTarget,
      ),
    },
    {
      path: serverEntryPath,
      contents: renderServerRendererModule(
        options.mode,
        generatedDir,
        options.rootDir,
        options.config.i18n.defaultLocale,
        registryInput,
      ),
    },
  ];
  if (targetEntryPath) {
    files.push({
      path: targetEntryPath,
      contents: `${renderModuleLoaders(generatedDir, options.rootDir, registryInput)}
export const vextDevTarget = {
  pageModules, layoutModules, errorPageModules, localeModules,
  layouts: ${JSON.stringify(registryInput.layouts)},
};
`,
    });
  }
  if (vendorEntryPath) {
    files.push({
      path: vendorEntryPath,
      contents: renderVendorEntryModule(
        options.config.build.vendorChunks.packages,
      ),
    });
  }

  return {
    files,
    result: {
      generatedDir,
      browserEntryPath,
      targetEntryPath,
      serverEntryPath,
      vendorEntryPath,
      runtimePath,
      registryPath,
      jscss,
      ...registryInput,
      warnings: [
        ...(options.config.adapter?.resolveBuildOptions
          ? [
              "[vextjs] frontend.adapter.resolveBuildOptions is reserved, deprecated and ignored. Use frontend.build.client/server.",
            ]
          : []),
        ...(options.config.i18n.enabled && options.config.i18n.inject === "used"
          ? [
              "[vextjs] frontend.i18n.inject=used does not prune messages yet; the selected locale is loaded in full. Use clientLoad=current to limit locales.",
            ]
          : []),
      ],
    },
  };
}

function renderVendorEntryModule(packages: string[]): string {
  const imports = packages
    .map((packageName) => `import ${JSON.stringify(packageName)};`)
    .join("\n");
  return `/* This file is generated by vextjs. Do not edit it by hand. */
${imports}
`;
}

function resolveGeneratedDir(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): string {
  const entryDir = path.dirname(config.entry);
  const relativeEntryDir = path.relative(rootDir, entryDir).replace(/\\/g, "/");
  if (relativeEntryDir === ".vext/generated/frontend") {
    return entryDir;
  }
  return path.join(rootDir, ".vext", "generated", "frontend");
}

async function scanPages(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): Promise<VextFrontendPageRegistryEntry[]> {
  if (!existsSync(config.pages.dir)) return [];

  const ignore = [
    "**/*.d.ts",
    "**/*.test.*",
    "**/*.spec.*",
    "**/_document.*",
    "**/layout.*",
  ];
  const errorDirRelative = normalizeRelativePath(
    path.relative(config.pages.dir, config.pages.errorDir),
  );
  if (errorDirRelative && !errorDirRelative.startsWith("..")) {
    ignore.push(`${errorDirRelative}/**`);
  }

  const files = await scanByExtensions(
    config.pages.dir,
    config.pages.extensions,
    {
      ignore,
    },
  );

  return files
    .map((filePath) => {
      const id = filePathToId(
        filePath,
        config.pages.dir,
        config.pages.extensions,
      );
      return {
        id,
        file: normalizeRelativePath(path.relative(rootDir, filePath)),
        routePath: pageIdToRoutePath(id),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function scanLayouts(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): Promise<VextFrontendLayoutRegistryEntry[]> {
  if (!existsSync(config.pages.dir)) return [];
  const files = await fg(extensionGlob("**/layout", config.pages.extensions), {
    cwd: config.pages.dir,
    absolute: true,
    onlyFiles: true,
    ignore: ["**/*.d.ts", "**/*.test.*", "**/*.spec.*"],
  });

  return files
    .map((filePath) => {
      const directory = normalizeRelativePath(
        path.relative(config.pages.dir, path.dirname(filePath)),
      );
      return {
        id: directory || ".",
        file: normalizeRelativePath(path.relative(rootDir, filePath)),
        directory,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function scanErrorPages(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): Promise<VextFrontendErrorPageRegistryEntry[]> {
  if (!existsSync(config.pages.errorDir)) return [];
  const files = await scanByExtensions(
    config.pages.errorDir,
    config.pages.extensions,
    {
      ignore: ["**/*.d.ts", "**/*.test.*", "**/*.spec.*"],
    },
  );

  return files
    .map((filePath) => {
      const id = filePathToId(
        filePath,
        config.pages.errorDir,
        config.pages.extensions,
      );
      const status = Number.parseInt(path.basename(id), 10);
      return {
        id: `error/${id}`,
        file: normalizeRelativePath(path.relative(rootDir, filePath)),
        status: Number.isNaN(status) ? undefined : status,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function scanLocales(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): Promise<VextFrontendLocaleRegistryEntry[]> {
  if (!existsSync(config.i18n.source)) return [];
  return scanLocaleSources(config.i18n.source)
    .map((source) => ({
      locale: source.locale,
      ...(source.namespace ? { namespace: source.namespace } : {}),
      file: normalizeRelativePath(path.relative(rootDir, source.absolutePath)),
    }))
    .sort((a, b) => a.locale.localeCompare(b.locale));
}

async function scanByExtensions(
  cwd: string,
  extensions: string[],
  options: { ignore: string[] },
): Promise<string[]> {
  return fg(extensionGlob("**/*", extensions), {
    cwd,
    absolute: true,
    onlyFiles: true,
    ignore: options.ignore,
  });
}

function extensionGlob(prefix: string, extensions: string[]): string[] {
  const normalized = extensions.map((ext) => ext.replace(/^\./u, ""));
  return [`${prefix}.{${normalized.join(",")}}`];
}

function filePathToId(
  filePath: string,
  baseDir: string,
  extensions: string[],
): string {
  return stripKnownExtension(
    normalizeRelativePath(path.relative(baseDir, filePath)),
    extensions,
  );
}

function stripKnownExtension(filePath: string, extensions: string[]): string {
  const normalized = normalizeRelativePath(filePath);
  const sorted = [...extensions].sort((a, b) => b.length - a.length);
  const extension = sorted.find((ext) => normalized.endsWith(ext));
  return extension ? normalized.slice(0, -extension.length) : normalized;
}

function pageIdToRoutePath(id: string): string {
  if (id === "index") return "/";
  if (id.endsWith("/index")) {
    return `/${id.slice(0, -"index".length)}`.replace(/\/+$/u, "");
  }
  return `/${id}`;
}

function renderRegistryModule(input: {
  pages: VextFrontendPageRegistryEntry[];
  layouts: VextFrontendLayoutRegistryEntry[];
  errorPages: VextFrontendErrorPageRegistryEntry[];
  locales: VextFrontendLocaleRegistryEntry[];
}): string {
  return `/* This file is generated by vextjs. Do not edit it by hand. */
export const pages = ${JSON.stringify(input.pages, null, 2)} as const;
export const layouts = ${JSON.stringify(input.layouts, null, 2)} as const;
export const errorPages = ${JSON.stringify(input.errorPages, null, 2)} as const;
export const locales = ${JSON.stringify(input.locales, null, 2)} as const;

export const registry = {
  pages,
  layouts,
  errorPages,
  locales,
} as const;
`;
}

function renderRuntimeModule(): string {
  return `/* This file is generated by vextjs. Do not edit it by hand. */
import { createContext, createElement, useContext } from "react";
export {
  VextApiError,
  createVextApiClient,
  isVextApiError,
} from "vextjs/frontend/api-client-runtime";
export {
  VextPageResultError,
  Form,
  Link,
  configureVextBrowserRuntime,
  navigate,
  prefetch,
  revalidate,
  useFetcher,
  useNavigation,
  useRouteData,
} from "vextjs/frontend/navigation-runtime";
export {
  defineFont,
  defineImageLoader,
  Image,
} from "vextjs/frontend/media-runtime";

const defaultContext = {
  locale: "",
  messages: {},
  allMessages: {},
};

export const VextRenderContext = createContext(defaultContext);

export function VextRenderProvider(props) {
  return createElement(
    VextRenderContext.Provider,
    { value: props.context ?? defaultContext },
    props.children,
  );
}

export function useVextI18n(locale) {
  const context = useContext(VextRenderContext);
  if (locale && context.allMessages && context.allMessages[locale]) {
    return context.allMessages[locale];
  }
  return context.messages ?? {};
}
`;
}

function renderBrowserEntryModule(
  mode: VextFrontendMode,
  config: ResolvedVextFrontendConfig,
  generatedDir: string,
  rootDir: string,
  input: {
    pages: VextFrontendPageRegistryEntry[];
    layouts: VextFrontendLayoutRegistryEntry[];
    errorPages: VextFrontendErrorPageRegistryEntry[];
    locales: VextFrontendLocaleRegistryEntry[];
  },
  jscssCssPath: string | undefined,
  devTarget = false,
): string {
  const useDevEvents = mode === "development" && config.dev.hot;
  const useFastRefresh =
    useDevEvents && config.framework === "react" && config.dev.fastRefresh;
  const styleImports = [
    existsSync(config.styles.entry)
      ? toImportSpecifier(generatedDir, config.styles.entry)
      : undefined,
    jscssCssPath,
  ]
    .filter((filePath): filePath is string => Boolean(filePath))
    .map(
      (filePath) =>
        `import ${JSON.stringify(
          path.isAbsolute(filePath)
            ? toImportSpecifier(generatedDir, filePath)
            : filePath,
        )};`,
    )
    .join("\n");
  const moduleLoaders = devTarget
    ? `const pageModules = {}, layoutModules = {}, errorPageModules = {}, localeModules = {};
async function loadVextDevTarget(assets) {
  const entry = assets?.find((asset) => /(?:^|\\/)target-entry-[^/]+\\.js(?:[?#]|$)/.test(asset));
  if (!entry) throw new Error("[vext dev] Missing browser target entry.");
  const url = new URL(entry, location.origin);
  if (url.origin !== location.origin) throw new Error("[vext dev] Cross-origin browser target.");
  return (await import(url.href)).vextDevTarget;
}`
    : renderModuleLoaders(generatedDir, rootDir, input);
  const devImport = useFastRefresh
    ? 'import * as RefreshRuntime from "react-refresh/runtime";\n'
    : "";
  const devRuntime = useDevEvents
    ? renderDevBrowserRuntime(useFastRefresh, config.dev.overlay)
    : "";
  const mountCall = useDevEvents
    ? "rootController = mountVextTree(root, tree, payload.mountMode);\n  connectVextDevEvents();"
    : 'rootController = payload.mountMode === "client" ? createRoot(root) : hydrateRoot(root, tree);\n  if (payload.mountMode === "client") rootController.render(tree);';

  return `/* This file is generated by vextjs. Do not edit it by hand. */
${styleImports ? `${styleImports}\n` : ""}${devImport}import { createElement, useEffect } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { registry } from "./page-registry";
import { VextRenderProvider, configureVextBrowserRuntime } from "./vext-runtime";
import { projectLocaleMessages } from "vextjs/frontend/locale-runtime";
${moduleLoaders}

${renderSharedBrowserRendererHelpers(config.i18n.defaultLocale, config.i18n.clientLoad)}
${devRuntime}

const root =
  document.getElementById("root") ??
  document.querySelector<HTMLElement>("[data-vext-root]");

if (root instanceof HTMLElement) {
  mountVextBrowser(root).catch((error) => {
    console.error("[vext] frontend hydration failed", error);
  });
}

async function mountVextBrowser(root) {
  const dataScript = document.getElementById("__VEXT_DATA__");
  const payload = dataScript?.textContent ? JSON.parse(dataScript.textContent) : {};
  const initialEnvelope = createInitialVextEnvelope(payload);
  let rootController;
  ${devTarget ? "const developmentNavigation = {};" : ""}
  const navigation = configureVextBrowserRuntime({
    buildId: payload.buildId ?? "",
    contractDigest: payload.contractDigest ?? payload.buildId ?? "",
    initialEnvelope,
    ${devTarget ? '[Symbol.for("vextjs.dev.navigation")]: developmentNavigation,' : ""}
    async render(envelope${devTarget ? ", isCurrent" : ""}) {
      if (envelope.result.kind !== "page") return;
      ${devTarget ? "" : "applyVextNavigationHead(envelope.result.head ?? {});"}
      const options = {
        ...(payload.options ?? {}),
        locale: envelope.result.locale ?? payload.options?.locale,
        messages: envelope.result.messages,
        layout: envelope.result.layouts,
        head: envelope.result.head,
      };
      const nextTree = createElement(
        VextHydrationBoundary,
        { root },
        await createVextTree(envelope.result.page, envelope.result.props ?? {}, options${devTarget ? ", await loadVextDevTarget(envelope.result.assets)" : ""}),
      );
      ${devTarget ? "if (!isCurrent()) return; applyVextNavigationHead(envelope.result.head ?? {});" : ""}
${
  devTarget
    ? `      const styles = new Set(envelope.result.assets.map(asset => new URL(asset, location.origin).href));
      for (const link of document.querySelectorAll("link[data-vext-style], link[data-vext-route-asset]")) {
        if (!styles.has(link.href)) link.remove();
      }`
    : ""
}
      rootController.render(nextTree);
      root.dataset.vextPage = envelope.result.page;
      if (${JSON.stringify(config.i18n.htmlLang)} && options.locale) document.documentElement.lang = options.locale;
      if (dataScript) dataScript.textContent = JSON.stringify({
        ...payload,
        page: envelope.result.page,
        props: envelope.result.props,
        options,
        routeId: envelope.routeId,
        url: envelope.url,
        layouts: envelope.result.layouts,
        head: envelope.result.head,
        assets: envelope.result.assets,
        cache: envelope.cache,
      });
    },
  });
  const tree = createElement(
    VextHydrationBoundary,
    { root },
    await createVextTree(payload.page, payload.props ?? {}, payload.options ?? {}${devTarget ? ", await loadVextDevTarget(payload.assets)" : ""}),
  );
  markVextHydrationStart(root);
${
  devTarget && useDevEvents
    ? `
  const targetIdentity = (value) => JSON.stringify([value.page, value.layouts ?? []]);
  const assetIdentity = (assets) => JSON.stringify([...(assets ?? [])].sort());
  const versions = new Map([[targetIdentity(payload), assetIdentity(payload.assets)]]);
  const sequences = new Map();
  let pendingNavigation;
  let documentUpdate;
  let reloadingDocument = false;
  const navigating = () => ["loading", "submitting"].includes(navigation.getSnapshot().phase);
  const readCurrent = () => JSON.parse(dataScript?.textContent || "{}");
  __vextDev.matchesTarget = (event) => {
    const key = targetIdentity(readCurrent());
    if (!event.targets.some(target => key === targetIdentity(target))) return false;
    const previous = sequences.get(key);
    if (previous && (event.sequence < previous.sequence ||
      (event.sequence === previous.sequence && previous.error))) return false;
    sequences.set(key, { sequence: event.sequence, error: true });
    return true;
  };
  __vextDev.updateTargets = async (event) => {
    if (event.buildId && event.buildId !== payload.buildId) { window.location.reload(); return; }
    const current = readCurrent();
    const currentKey = targetIdentity(current);
    const changed = new Set();
    let refreshCurrent = false;
    const targets = [...event.targets];
    if (event.snapshot) {
      const active = new Set(targets.map(targetIdentity));
      for (const key of versions.keys()) {
        if (active.has(key)) continue;
        const [page, layouts] = JSON.parse(key);
        targets.push({ page, layouts, removed: true });
      }
    }
    for (const target of targets) {
      const key = targetIdentity(target);
      const previous = sequences.get(key);
      if (previous && event.sequence <= previous.sequence) continue;
      sequences.set(key, { sequence: event.sequence, error: false });
      if (target.removed) {
        versions.delete(key);
        changed.add(target.page);
        if (key === currentKey) refreshCurrent = true;
        continue;
      }
      if (target.templateVersion && (!documentUpdate || event.sequence > documentUpdate.sequence)) {
        documentUpdate = { version: target.templateVersion, sequence: event.sequence };
      }
      const version = assetIdentity(target.assets);
      if (versions.get(key) !== version) {
        versions.set(key, version);
        changed.add(target.page);
      }
      if (key !== currentKey) continue;
      ${config.dev.overlay ? "clearVextDevErrorOverlay();" : ""}
      refreshCurrent = version !== assetIdentity(current.assets);
    }
    if (changed.size) developmentNavigation.invalidatePages?.(changed);
    const documentOutdated = () => documentUpdate && documentUpdate.version !== payload.devTemplateVersion;
    if (!refreshCurrent && !documentOutdated()) return;
    const sequence = sequences.get(currentKey)?.sequence;
    while (navigating()) {
      pendingNavigation ??= new Promise(resolve => {
        const unsubscribe = navigation.subscribe(() => {
          if (navigating()) return;
          unsubscribe();
          pendingNavigation = undefined;
          resolve();
        });
      });
      await pendingNavigation;
    }
    if (reloadingDocument) return;
    if (documentOutdated()) {
      reloadingDocument = true;
      window.location.reload();
      return;
    }
    if (!refreshCurrent || sequences.get(currentKey)?.sequence !== sequence || targetIdentity(readCurrent()) !== currentKey) return;
    if (event.action === "reload") { window.location.reload(); return; }
    await navigation.revalidate({ routeId: current.routeId });
    if (sequences.get(currentKey)?.sequence !== sequence || targetIdentity(readCurrent()) !== currentKey) return;
    ${useFastRefresh ? "if (event.action !== 'style') RefreshRuntime.performReactRefresh();" : ""}
  };`
    : ""
}
  ${mountCall}
  root.dataset.vextPageCount = String(registry.pages.length);
}

function createInitialVextEnvelope(payload) {
  return {
    protocolVersion: 1,
    buildId: payload.buildId ?? "",
    routeId: payload.routeId ?? "",
    url: payload.url ?? location.pathname + location.search + location.hash,
    result: {
      kind: "page",
      page: payload.page ?? "",
      props: payload.props ?? {},
      layouts: Array.isArray(payload.layouts) ? payload.layouts : [],
      head: payload.head ?? payload.options?.head ?? {},
      assets: Array.isArray(payload.assets) ? payload.assets : [],
      locale: payload.options?.locale,
      messages: payload.options?.messages,
    },
    cache: payload.cache,
  };
}

function applyVextNavigationHead(head) {
  document.querySelectorAll("[data-vext-managed-head], [data-vext-navigation-head]").forEach((node) => node.remove());
  if (typeof head.title === "string") document.title = head.title;
  if (typeof head.description === "string") {
    const meta = document.createElement("meta");
    meta.name = "description";
    meta.content = head.description;
    meta.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(meta);
  }
  for (const [name, content] of Object.entries(head.meta ?? {})) {
    const meta = document.createElement("meta");
    meta.name = name;
    meta.content = String(content);
    meta.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(meta);
  }
  for (const entry of head.nameMeta ?? []) {
    const meta = document.createElement("meta");
    meta.name = entry.name;
    meta.content = entry.content;
    meta.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(meta);
  }
  for (const [property, content] of Object.entries(head.properties ?? {})) {
    const meta = document.createElement("meta");
    meta.setAttribute("property", property);
    meta.content = String(content);
    meta.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(meta);
  }
  for (const entry of head.propertyMeta ?? []) {
    const meta = document.createElement("meta");
    meta.setAttribute("property", entry.property);
    meta.content = entry.content;
    meta.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(meta);
  }
  for (const attrs of head.links ?? []) {
    const link = document.createElement("link");
    for (const [name, value] of Object.entries(attrs)) link.setAttribute(name, String(value));
    link.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(link);
  }
  if (head.jsonLd !== undefined) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(head.jsonLd).replace(/</g, "\\u003c");
    script.setAttribute("data-vext-navigation-head", "");
    document.head.appendChild(script);
  }
}

function VextHydrationBoundary(props) {
  useEffect(() => {
    markVextHydrationDone(props.root);
  }, [props.root]);
  return props.children;
}

function markVextHydrationStart(root) {
  root.dataset.vextHydration = "hydrating";
  root.dataset.vextHydrationStartedAt = String(Date.now());
  markVextPerformance("vext:hydration:start");
}

function markVextHydrationDone(root) {
  root.dataset.vextHydration = "done";
  root.dataset.vextHydrationDoneAt = String(Date.now());
  markVextPerformance("vext:hydration:done");
  measureVextPerformance("vext:hydration", "vext:hydration:start", "vext:hydration:done");
}

function markVextPerformance(name) {
  try {
    if (typeof performance !== "undefined" && typeof performance.mark === "function") {
      performance.mark(name);
    }
  } catch {
    // performance marks are diagnostics-only.
  }
}

function measureVextPerformance(name, start, end) {
  try {
    if (typeof performance !== "undefined" && typeof performance.measure === "function") {
      performance.measure(name, start, end);
    }
  } catch {
    // performance measures are diagnostics-only.
  }
}
`;
}

function renderServerRendererModule(
  mode: VextFrontendMode,
  generatedDir: string,
  rootDir: string,
  defaultLocale: string,
  input: {
    pages: VextFrontendPageRegistryEntry[];
    layouts: VextFrontendLayoutRegistryEntry[];
    errorPages: VextFrontendErrorPageRegistryEntry[];
    locales: VextFrontendLocaleRegistryEntry[];
  },
): string {
  const moduleImports = renderModuleImports(generatedDir, rootDir, input);

  return `/* This file is generated by vextjs. Do not edit it by hand. */
import { PassThrough } from "node:stream";
import { createElement } from "react";
import { renderToPipeableStream, renderToString } from "react-dom/server";
import { registry } from "./page-registry";
import { VextRenderProvider } from "./vext-runtime";
import { projectLocaleMessages } from "vextjs/frontend/locale-runtime";
${moduleImports}

export { registry };

${renderRuntimeMaps(input)}
${renderSharedRendererHelpers(defaultLocale)}

export function renderPage(request = {}) {
  const tree = createVextTree(request.page, request.props ?? {}, request.options ?? {});
  return {
    html: renderToString(tree),
    head: "",
    mode: ${JSON.stringify(mode)},
    registry,
    request,
  };
}

export function renderPageStream(request = {}, lifecycle = {}) {
  const tree = createVextTree(request.page, request.props ?? {}, request.options ?? {});
  const stream = new PassThrough();
  let controller;
  controller = renderToPipeableStream(tree, {
    onShellReady() {
      lifecycle.onShellReady?.(stream);
      controller.pipe(stream);
    },
    onAllReady() {
      lifecycle.onAllReady?.();
    },
    onShellError(error) {
      lifecycle.onShellError?.(error);
      // The error callback owns failures before the stream is handed off.
      stream.destroy();
    },
    onError(error) {
      lifecycle.onError?.(error);
    },
  });
  return {
    stream,
    abort() {
      controller.abort();
    },
    mode: ${JSON.stringify(mode)},
    registry,
    request,
  };
}

export function renderError(request = {}) {
  return renderPage(request);
}
`;
}

function renderDevBrowserRuntime(
  useFastRefresh: boolean,
  useOverlay: boolean,
): string {
  const refreshGlobal = useFastRefresh
    ? `
  $RefreshReg$?: (type: unknown, id: string) => void;
  $RefreshSig$?: () => (type: unknown) => unknown;`
    : "";
  const refreshSetup = useFastRefresh
    ? `
RefreshRuntime.injectIntoGlobalHook(globalThis);
__vextGlobal.$RefreshReg$ ??= (type, id) => RefreshRuntime.register(type, id);
__vextGlobal.$RefreshSig$ ??= RefreshRuntime.createSignatureFunctionForTransform;
`
    : "";
  const refreshHandler = useFastRefresh
    ? `
    if (payload.action === "fast-refresh" && payload.entry) {
      await import(withVextDevQuery(payload.entry, payload.buildId));
      RefreshRuntime.performReactRefresh();
      return;
    }
`
    : "";
  const clearOverlayHandler = useOverlay
    ? `
    clearVextDevErrorOverlay();`
    : "";
  const frontendErrorOverlayHandler = useOverlay
    ? `
    showVextDevErrorOverlay(payload.message);`
    : "";
  const renderRefreshPromptHandler = useOverlay
    ? `
      showVextRenderRefreshPrompt();`
    : `
      console.info("[vext dev] render data changed; refresh the page to update.");`;
  const overlayHelpers = useOverlay
    ? `
function showVextDevErrorOverlay(message) {
  const id = "__vext_dev_error_overlay__";
  let panel = document.getElementById(id);
  if (!panel) {
    panel = document.createElement("section");
    panel.id = id;
    panel.setAttribute("role", "alert");
    panel.style.cssText =
      "position:fixed;inset:16px;z-index:2147483647;max-width:720px;margin:auto 0 0 auto;background:#111827;color:white;border:1px solid rgba(255,255,255,.14);border-radius:8px;box-shadow:0 18px 48px rgba(0,0,0,.32);padding:16px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
    document.body.appendChild(panel);
  }
  panel.textContent = "[vext dev] frontend rebuild failed\\n\\n" + String(message ?? "Unknown error");
}

function clearVextDevErrorOverlay() {
  document.getElementById("__vext_dev_error_overlay__")?.remove();
}

function showVextRenderRefreshPrompt() {
  const id = "__vext_render_refresh__";
  if (document.getElementById(id)) return;
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.textContent = "Refresh server data";
  button.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;border:0;border-radius:6px;background:#111827;color:white;padding:10px 14px;font:500 13px/1.2 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.18);cursor:pointer";
  button.onclick = () => window.location.reload();
  document.body.appendChild(button);
}
`
    : "";
  return `const __vextGlobal = globalThis as typeof globalThis & {
  __VEXT_DEV__?: {
    root?: ReturnType<typeof hydrateRoot>;
    connected?: boolean;
    source?: EventSource;
    updateTargets?: (event: unknown) => Promise<void>;
  };${refreshGlobal}
};

const __vextDev = (__vextGlobal.__VEXT_DEV__ ??= {});
${refreshSetup}

function mountVextTree(root, tree, mountMode) {
  if (__vextDev.root) {
    __vextDev.root.render(tree);
    return __vextDev.root;
  }
  __vextDev.root = mountMode === "client" ? createRoot(root) : hydrateRoot(root, tree);
  if (mountMode === "client") __vextDev.root.render(tree);
  return __vextDev.root;
}

function connectVextDevEvents() {
  if (__vextDev.connected || typeof EventSource === "undefined") return;
  __vextDev.connected = true;
  const source = new EventSource("/__vext/dev/events");
  __vextDev.source = source;
  source.addEventListener("vext", (event) => {
    const payload = JSON.parse(event.data || "{}");
    handleVextDevEvent(payload).catch((error) => {
      console.error("[vext dev] frontend refresh failed", error);
      window.location.reload();
    });
  });
}

async function handleVextDevEvent(payload) {
  if (payload.type === "frontend:built") {
    if (Array.isArray(payload.targets)) {
      await __vextDev.updateTargets?.(payload);
      return;
    }
${clearOverlayHandler}
    updateVextStyleLinks(payload.styles ?? [], payload.buildId);
    if (payload.action === "style") return;
    if (payload.replay === true && payload.action === "reload" && isCurrentVextBuild(payload)) return;
${refreshHandler}
    window.location.reload();
    return;
  }

  if (payload.type === "frontend:error") {
    if (Array.isArray(payload.targets) && !__vextDev.matchesTarget?.(payload)) return;
    console.error("[vext dev] frontend rebuild failed:", payload.message);
${frontendErrorOverlayHandler}
    return;
  }

  if (payload.type === "render:reload") {
    if (payload.action === "auto") {
      window.location.reload();
      return;
    }
    if (payload.action === "prompt") {
${renderRefreshPromptHandler}
    }
  }
}

function updateVextStyleLinks(styles, buildId) {
  if (!Array.isArray(styles) || styles.length === 0) return;
  const links = Array.from(document.querySelectorAll("link[data-vext-style]"));
  for (let i = 0; i < styles.length; i++) {
    const href = withVextDevQuery(styles[i], buildId);
    const existing = links[i];
    if (existing instanceof HTMLLinkElement) {
      existing.href = href;
      continue;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.setAttribute("data-vext-style", "");
    document.head.appendChild(link);
  }
}

function withVextDevQuery(url, buildId) {
  const joiner = String(url).includes("?") ? "&" : "?";
  return String(url) + joiner + "vext_hmr=" + encodeURIComponent(buildId ?? Date.now());
}

function isCurrentVextBuild(payload) {
  const currentBuildId = getCurrentVextBuildId();
  if (payload?.buildId && currentBuildId) {
    return payload.buildId === currentBuildId;
  }
  return isCurrentVextEntry(payload?.entry);
}

function getCurrentVextBuildId() {
  const dataScript = document.getElementById("__VEXT_DATA__");
  if (!dataScript?.textContent) return "";
  try {
    const payload = JSON.parse(dataScript.textContent);
    return typeof payload?.buildId === "string" ? payload.buildId : "";
  } catch {
    return "";
  }
}

function isCurrentVextEntry(entry) {
  if (!entry) return false;
  const current = document.querySelector("script[data-vext-entry]")?.getAttribute("src");
  if (!current) return false;
  try {
    return new URL(entry, location.href).pathname === new URL(current, location.href).pathname;
  } catch {
    return String(entry).split("?")[0] === String(current).split("?")[0];
  }
}
${overlayHelpers}
`;
}

function renderModuleImports(
  generatedDir: string,
  rootDir: string,
  input: {
    pages: VextFrontendPageRegistryEntry[];
    layouts: VextFrontendLayoutRegistryEntry[];
    errorPages: VextFrontendErrorPageRegistryEntry[];
    locales: VextFrontendLocaleRegistryEntry[];
  },
): string {
  const imports = [
    ...input.pages.map((entry, index) =>
      renderImport(`pageModule${index}`, generatedDir, rootDir, entry.file),
    ),
    ...input.layouts.map((entry, index) =>
      renderImport(`layoutModule${index}`, generatedDir, rootDir, entry.file),
    ),
    ...input.errorPages.map((entry, index) =>
      renderImport(
        `errorPageModule${index}`,
        generatedDir,
        rootDir,
        entry.file,
      ),
    ),
    ...input.locales.map((entry, index) =>
      renderImport(`localeModule${index}`, generatedDir, rootDir, entry.file),
    ),
  ];
  return imports.join("\n");
}

function renderImport(
  name: string,
  generatedDir: string,
  rootDir: string,
  file: string,
): string {
  const specifier = toImportSpecifier(generatedDir, path.join(rootDir, file));
  return `import * as ${name} from ${JSON.stringify(specifier)};`;
}

function renderRuntimeMaps(input: {
  pages: VextFrontendPageRegistryEntry[];
  layouts: VextFrontendLayoutRegistryEntry[];
  errorPages: VextFrontendErrorPageRegistryEntry[];
  locales: VextFrontendLocaleRegistryEntry[];
}): string {
  return `const pageModules = ${renderObjectMap(input.pages, "pageModule", "id")};
const layoutModules = ${renderObjectMap(input.layouts, "layoutModule", "id")};
const errorPageModules = ${renderObjectMap(input.errorPages, "errorPageModule", "id")};
const localeModules = ${renderLocaleMap(input.locales, (_entry, index) => `localeModule${index}`)};
`;
}

function renderModuleLoaders(
  generatedDir: string,
  rootDir: string,
  input: {
    pages: VextFrontendPageRegistryEntry[];
    layouts: VextFrontendLayoutRegistryEntry[];
    errorPages: VextFrontendErrorPageRegistryEntry[];
    locales: VextFrontendLocaleRegistryEntry[];
  },
): string {
  return `const pageModules = ${renderLoaderMap(generatedDir, rootDir, input.pages, "id")};
const layoutModules = ${renderLoaderMap(generatedDir, rootDir, input.layouts, "id")};
const errorPageModules = ${renderLoaderMap(generatedDir, rootDir, input.errorPages, "id")};
const localeModules = ${renderLocaleMap(input.locales, (entry) => `() => import(${JSON.stringify(toImportSpecifier(generatedDir, path.join(rootDir, entry.file)))})`)};
`;
}

function renderLocaleMap(
  entries: VextFrontendLocaleRegistryEntry[],
  value: (entry: VextFrontendLocaleRegistryEntry, index: number) => string,
): string {
  const groups = new Map<string, string[]>();
  entries.forEach((entry, index) => {
    const group = groups.get(entry.locale) ?? [];
    group.push(
      `{ locale: ${JSON.stringify(entry.locale)}, namespace: ${JSON.stringify(entry.namespace ?? "")}, file: ${JSON.stringify(entry.file)}, module: ${value(entry, index)} }`,
    );
    groups.set(entry.locale, group);
  });
  return `{${[...groups].map(([locale, sources]) => `${JSON.stringify(locale)}: [${sources.join(", ")}]`).join(", ")}}`;
}

function renderLoaderMap<
  T extends { id?: string; locale?: string; file: string },
>(generatedDir: string, rootDir: string, entries: T[], key: keyof T): string {
  const lines = entries.map((entry) => {
    const mapKey = String(entry[key]);
    const specifier = toImportSpecifier(
      generatedDir,
      path.join(rootDir, entry.file),
    );
    return `  ${JSON.stringify(mapKey)}: () => import(${JSON.stringify(specifier)})`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

function renderObjectMap<T extends { id?: string; locale?: string }>(
  entries: T[],
  prefix: string,
  key: keyof T,
): string {
  const lines = entries.map((entry, index) => {
    const mapKey = String(entry[key]);
    return `  ${JSON.stringify(mapKey)}: ${prefix}${index}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

function renderSharedRendererHelpers(defaultLocale: string): string {
  return `const compiledLocaleMessages = projectLocaleMessages(Object.values(localeModules).flat().map(source => ({ ...source, messages: source.module.default ?? source.module.messages ?? source.module })), "nested");

function createVextTree(page, props, options) {
  const Page = readComponent(pageModules[page] ?? errorPageModules[page], page);
  let tree = createElement(Page, props);
  for (const layout of resolveLayoutChain(page, options.layout).reverse()) {
    const Layout = readComponent(layoutModules[layout.id], layout.id);
    const data =
      options.layoutData?.[layout.id] ??
      options.layoutData?.[layout.directory] ??
      undefined;
    tree = createElement(Layout, { data }, tree);
  }
  return createElement(
    VextRenderProvider,
    { context: resolveI18nContext(options) },
    tree,
  );
}

function readComponent(module, id) {
  const component = module?.default ?? module;
  if (!component) {
    throw new Error("[vextjs] frontend component not found: " + id);
  }
  return component;
}

function resolveLayoutChain(page, layoutOption) {
  if (layoutOption === false) return [];
  if (typeof layoutOption === "string") {
    return registry.layouts.filter((layout) => layout.id === layoutOption);
  }
  if (Array.isArray(layoutOption)) {
    const requested = new Set(layoutOption);
    return registry.layouts.filter((layout) => requested.has(layout.id));
  }
  const pageDirectory = page.includes("/") ? page.slice(0, page.lastIndexOf("/")) : "";
  return registry.layouts
    .filter((layout) => {
      const directory = layout.directory ?? "";
      return (
        directory === "" ||
        pageDirectory === directory ||
        pageDirectory.startsWith(directory + "/")
      );
    })
    .sort((a, b) => (a.directory ?? "").length - (b.directory ?? "").length);
}

function resolveI18nContext(options) {
  const allMessages = compiledLocaleMessages;
  const defaultLocale = ${JSON.stringify(defaultLocale)};
  const locale = (options.locale !== "inherit" ? options.locale : undefined) ?? (defaultLocale !== "inherit" ? defaultLocale : undefined) ?? Object.keys(allMessages)[0] ?? "";
  const messages =
    options.messages ??
    allMessages[locale] ??
    allMessages[defaultLocale] ??
    {};
  return { locale, messages, allMessages };
}
`;
}

function renderSharedBrowserRendererHelpers(
  defaultLocale: string,
  clientLoad: ResolvedVextFrontendConfig["i18n"]["clientLoad"],
): string {
  return `const clientLoad = ${JSON.stringify(clientLoad)};

async function createVextTree(page, props, options, modules = { pageModules, errorPageModules, layoutModules, localeModules, layouts: registry.layouts }) {
  const { pageModules, errorPageModules, layoutModules, localeModules, layouts } = modules;
  const Page = await readComponent(pageModules[page] ?? errorPageModules[page], page);
  let tree = createElement(Page, props);
  for (const layout of resolveLayoutChain(page, options.layout, layouts).reverse()) {
    const Layout = await readComponent(layoutModules[layout.id], layout.id);
    const data =
      options.layoutData?.[layout.id] ??
      options.layoutData?.[layout.directory] ??
      undefined;
    tree = createElement(Layout, { data }, tree);
  }
  return createElement(
    VextRenderProvider,
    { context: await resolveI18nContext(options, localeModules) },
    tree,
  );
}

async function readComponent(loader, id) {
  const module = await loader?.();
  const component = module?.default ?? module;
  if (!component) {
    throw new Error("[vextjs] frontend component not found: " + id);
  }
  return component;
}

function resolveLayoutChain(page, layoutOption, layouts) {
  if (layoutOption === false) return [];
  if (typeof layoutOption === "string") {
    return layouts.filter((layout) => layout.id === layoutOption);
  }
  if (Array.isArray(layoutOption)) {
    const requested = new Set(layoutOption);
    return layouts.filter((layout) => requested.has(layout.id));
  }
  const pageDirectory = page.includes("/") ? page.slice(0, page.lastIndexOf("/")) : "";
  return layouts
    .filter((layout) => {
      const directory = layout.directory ?? "";
      return (
        directory === "" ||
        pageDirectory === directory ||
        pageDirectory.startsWith(directory + "/")
      );
    })
    .sort((a, b) => (a.directory ?? "").length - (b.directory ?? "").length);
}

async function resolveI18nContext(options, localeModules) {
  const defaultLocale = ${JSON.stringify(defaultLocale)};
  const locale = (options.locale !== "inherit" ? options.locale : undefined) ?? (defaultLocale !== "inherit" ? defaultLocale : undefined) ?? Object.keys(localeModules)[0] ?? "";
  if (clientLoad === "all") {
    const allMessages = {};
    for (const [itemLocale, loader] of Object.entries(localeModules)) {
      const loaded = await readLocaleMessages(localeModules, itemLocale);
      allMessages[itemLocale] = loaded.messages;
    }
    const messages =
      options.messages ??
      allMessages[locale] ??
      allMessages[defaultLocale] ??
      {};
    return { locale, messages, allMessages };
  }
  const loaded = await readLocaleMessages(localeModules, locale, defaultLocale);
  const messages = options.messages ?? loaded.messages;
  const allMessages = loaded.locale ? { [loaded.locale]: messages } : {};
  return { locale: loaded.locale || locale, messages, allMessages };
}

async function readLocaleMessages(localeModules, locale, fallbackLocale) {
  const sources =
    localeModules[locale] ??
    (fallbackLocale ? localeModules[fallbackLocale] : undefined);
  if (!sources) {
    return { locale: "", messages: {} };
  }
  const resolvedLocale = localeModules[locale] ? locale : fallbackLocale;
  const loaded = await Promise.all(sources.map(async source => {
    const module = await source.module();
    return { ...source, messages: module.default ?? module.messages ?? module };
  }));
  const messages = projectLocaleMessages(loaded, "nested")[resolvedLocale] ?? {};
  return { locale: resolvedLocale ?? locale, messages };
}
`;
}

function toImportSpecifier(fromDir: string, targetPath: string): string {
  const relative = normalizeRelativePath(path.relative(fromDir, targetPath));
  return relative.startsWith(".") ? relative : `./${relative}`;
}

function normalizeRelativePath(value: string): string {
  const normalized = value.replace(/\\/g, "/");
  return normalized === "." ? "" : normalized;
}
