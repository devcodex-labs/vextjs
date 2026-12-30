import {
  closeSync,
  createReadStream,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { readProjectFile } from "../../lib/project/read-project-file.js";
import type { VextMiddleware } from "../../types/middleware.js";
import {
  assertPathInside,
  assertRealPathInside,
} from "../../lib/path-boundary.js";
import type {
  ResolvedVextFrontendConfig,
  ResolvedVextFrontendSpaFallbackScope,
  VextFrontendRenderManifest,
  VextFrontendStaticManifest,
  VextFrontendMode,
  VextFrontendUserConfig,
} from "../contract/types.js";
import { getFrontendStaticCacheControl } from "../asset-cache-policy.js";
import { getFrontendContentType as mimeTypeFor } from "../deploy/content-type.js";
import { resolveFrontendConfig } from "../tooling/config-resolver.js";
import {
  createFrontendRenderer,
  createFrontendRendererWithAssets,
  selectErrorPage,
  type DevFrontendRenderSource,
} from "./renderer.js";
import {
  createFrontendPublicFileReader,
  isPublicPrerender,
  readFrontendPublicFiles,
} from "../public-artifacts.js";

export interface CreateFrontendNotFoundHandlerOptions {
  rootDir: string;
  mode: VextFrontendMode;
  config: VextFrontendUserConfig | undefined;
  fallbackHandler: VextMiddleware;
  publicStaticRouteIds?: ReadonlySet<string>;
  onNotFound?: (req: Parameters<VextMiddleware>[0]) => Promise<void> | void;
}

export function createFrontendNotFoundHandler(
  options: CreateFrontendNotFoundHandlerOptions,
  development?: DevFrontendRenderSource,
): VextMiddleware {
  const config = resolveFrontendConfig(options.config, {
    rootDir: options.rootDir,
    mode: options.mode,
  });
  if (!config.enabled) {
    return options.fallbackHandler;
  }
  const renderer = createFrontendRenderer(options);
  const readPublicFiles = createFrontendPublicFileReader(config.outDir);
  const publicFiles = options.publicStaticRouteIds
    ? restrictPrerenderedFiles(
        config.outDir,
        readPublicFiles,
        options.publicStaticRouteIds,
      )
    : readPublicFiles;

  return async (req, res, next) => {
    if (!isStaticMethod(req.method)) {
      return options.fallbackHandler(req, res, next);
    }

    const assetPath = resolveAssetPath(
      config.outDir,
      config.publicPath,
      req.path,
      publicFiles(),
    );
    const committed = development?.metadata.publicFiles;
    const relative =
      assetPath &&
      path.relative(config.outDir, assetPath).replaceAll("\\", "/");
    if (
      assetPath &&
      relative &&
      (!committed || committed.has(relative)) &&
      (!development?.isPublicFile || development.isPublicFile(relative))
    ) {
      const served = serveFile(
        req,
        res,
        assetPath,
        getAssetCacheControl(config, assetPath),
        undefined,
        Boolean(development),
      );
      if (served) return;
    }

    const fallbackScope = resolveSpaFallbackScope(
      req.path,
      req.headers.accept,
      config.spaFallback,
    );
    if (fallbackScope) {
      await options.onNotFound?.(req);
      const scopedRenderer = development
        ? await Promise.resolve()
            .then(() => development.resolve(fallbackScope.page))
            .then((assets) =>
              createFrontendRendererWithAssets(options, () => assets),
            )
            .catch(() => undefined)
        : renderer;
      const rendered = tryRenderScopedFallback(
        req,
        res,
        scopedRenderer ?? renderer,
        fallbackScope,
      );
      if (rendered) return;
    }

    if (shouldRenderHtmlNotFound(req.path, req.headers.accept, config)) {
      await options.onNotFound?.(req);
      let errorRenderer = renderer;
      if (development) {
        const metadata = development.metadata;
        const errorPage = selectErrorPage(metadata.manifest, config, 404);
        try {
          const assets = errorPage
            ? await development.resolve(errorPage)
            : metadata;
          errorRenderer = createFrontendRendererWithAssets(
            options,
            () => assets,
          );
        } catch {
          errorRenderer = createFrontendRendererWithAssets(options, () => ({
            manifest: { ...metadata.manifest, pages: [], errorPages: [] },
            mediaManifest: metadata.mediaManifest,
            template: metadata.template,
            serverRendererPath: metadata.serverRendererPath,
            get serverRenderer() {
              return metadata.serverRenderer;
            },
          }));
        }
      }
      if (req.signal?.aborted) return;
      const rendered = tryRenderHtmlNotFound(req, res, errorRenderer);
      if (rendered) return;
    }

    return options.fallbackHandler(req, res, next);
  };
}

/** Runtime approval is tied to the replacement adapter, while build proof
 * belongs to the current public manifest. This also covers direct .html and
 * page JSON requests that do not match a registered route.
 */
function restrictPrerenderedFiles(
  outDir: string,
  readPublicFiles: () => ReadonlySet<string>,
  publicStaticRouteIds: ReadonlySet<string>,
): () => ReadonlySet<string> {
  let previous: ReadonlySet<string> | undefined;
  let signature: string | undefined;
  let allowed: ReadonlySet<string> = new Set();
  return () => {
    const files = readPublicFiles();
    if (files.size === 0) return files;
    const stat = statSync(path.join(outDir, "static-manifest.json"), {
      throwIfNoEntry: false,
    });
    const nextSignature =
      stat && `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    if (nextSignature && files === previous && nextSignature === signature)
      return allowed;
    const bytes = readProjectFile(
      outDir,
      "static-manifest.json",
      16 * 1024 * 1024,
    );
    if (!bytes)
      throw new Error(
        '[vextjs] Missing frontend static-manifest.json. Run "vext build" again.',
      );
    const manifest = JSON.parse(
      Buffer.from(bytes).toString("utf8"),
    ) as VextFrontendStaticManifest;
    if (
      manifest?.kind !== "frontend-static-manifest" ||
      !Array.isArray(manifest.artifacts)
    ) {
      throw new Error(
        '[vextjs] Invalid frontend static-manifest.json. Run "vext build" again.',
      );
    }
    const next = new Set(files);
    for (const artifact of manifest.artifacts) {
      if (isPublicPrerender(artifact, publicStaticRouteIds)) continue;
      next.delete(artifact.html);
      if (artifact.data) next.delete(artifact.data);
    }
    signature = nextSignature;
    previous = files;
    allowed = next;
    return allowed;
  };
}

export function assertFrontendOutputReady(
  options: CreateFrontendNotFoundHandlerOptions,
): void {
  const config = resolveFrontendConfig(options.config, {
    rootDir: options.rootDir,
    mode: options.mode,
  });
  if (!config.enabled) return;
  if (options.mode !== "production") return;

  const indexPath = path.join(config.outDir, "index.html");
  if (!existsSync(indexPath)) {
    throw new Error(
      `[vextjs] frontend output is missing: ${path.relative(options.rootDir, indexPath)}. Run "vext build" first.`,
    );
  }

  const manifestPath = path.join(config.outDir, "render-manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(
      `[vextjs] frontend render-manifest.json is missing: ${path.relative(options.rootDir, manifestPath)}. Run "vext build" first.`,
    );
  }

  const manifest = readFrontendRenderManifest(
    options.rootDir,
    config.outDir,
    manifestPath,
  );
  if (!manifest.routeAssets) {
    throw new Error(
      `[vextjs] frontend render-manifest.json is missing routeAssets. Run "vext build" again before starting production SSR.`,
    );
  }

  const rendererPath = resolveManifestFilePath(
    config.outDir,
    manifest.serverRenderer,
    "render-manifest.json serverRenderer",
  );
  if (!existsSync(rendererPath)) {
    throw new Error(
      `[vextjs] frontend server renderer is missing: ${path.relative(options.rootDir, rendererPath)}. Run "vext build" first.`,
    );
  }
  readFrontendPublicFiles(config.outDir);
}

function readFrontendRenderManifest(
  rootDir: string,
  outDir: string,
  manifestPath: string,
): VextFrontendRenderManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, "utf-8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `[vextjs] frontend render-manifest.json is invalid: ${path.relative(rootDir, manifestPath)}. Run "vext build" again before starting production SSR. ${message}`,
    );
  }

  if (
    parsed === null ||
    typeof parsed !== "object" ||
    (parsed as { kind?: unknown }).kind !== "frontend-render-manifest" ||
    typeof (parsed as { serverRenderer?: unknown }).serverRenderer !==
      "string" ||
    !(parsed as { serverRenderer: string }).serverRenderer
  ) {
    throw new Error(
      `[vextjs] frontend render-manifest.json is invalid: ${path.relative(rootDir, manifestPath)}. Run "vext build" again before starting production SSR.`,
    );
  }

  resolveManifestFilePath(
    outDir,
    (parsed as { serverRenderer: string }).serverRenderer,
    "render-manifest.json serverRenderer",
  );
  return parsed as VextFrontendRenderManifest;
}

function resolveManifestFilePath(
  outDir: string,
  value: string,
  label: string,
): string {
  const resolved = assertPathInside(
    outDir,
    path.resolve(outDir, value),
    `frontend ${label}`,
  );
  assertRealPathInside(outDir, resolved, `frontend ${label}`);
  return resolved;
}

function isStaticMethod(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

function resolveAssetPath(
  staticRoot: string,
  publicPath: string,
  requestPath: string,
  publicFiles: ReadonlySet<string>,
): string | null {
  const pathname = safeDecodePath(requestPath);
  if (!pathname) return null;

  const normalizedPublicPath =
    publicPath === "/" ? "/" : publicPath.replace(/\/$/, "");
  if (normalizedPublicPath !== "/" && pathname !== normalizedPublicPath) {
    if (!pathname.startsWith(`${normalizedPublicPath}/`)) return null;
  }

  const relativeAsset =
    normalizedPublicPath === "/"
      ? pathname.replace(/^\/+/, "")
      : pathname.slice(normalizedPublicPath.length).replace(/^\/+/, "");
  if (!relativeAsset || relativeAsset.endsWith("/")) return null;

  const normalizedAsset = path.posix.normalize(relativeAsset);
  if (normalizedAsset.startsWith("../")) return null;
  if (!publicFiles.has(normalizedAsset)) return null;

  let candidate: string;
  try {
    candidate = assertPathInside(
      staticRoot,
      path.resolve(staticRoot, normalizedAsset),
      "frontend static asset path",
    );
    const real = assertRealPathInside(
      staticRoot,
      candidate,
      "frontend static asset path",
    );
    const realRoot = assertRealPathInside(
      staticRoot,
      staticRoot,
      "frontend static root",
      true,
    );
    if (!publicFiles.has(path.relative(realRoot, real).replace(/\\/g, "/")))
      return null;
  } catch {
    return null;
  }
  return candidate;
}

function serveFile(
  req: {
    method: string;
    headers: Record<string, string | undefined>;
    onClose?: (close: () => void) => void;
  },
  res: Parameters<VextMiddleware>[1],
  filePath: string,
  cacheControl: string,
  forcedContentType?: string,
  pin = false,
): boolean {
  // Hold the committed inode before response hooks or a slow client can delay
  // the first read. The next development transaction may retire this path.
  let fd: number | undefined;
  try {
    if (pin) fd = openSync(filePath, "r");
    else if (!existsSync(filePath)) return false;
    const stat = fd === undefined ? statSync(filePath) : fstatSync(fd);
    if (!stat.isFile()) return false;

    const etag = `W/"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
    res
      .setHeader("ETag", etag)
      .setHeader("Last-Modified", stat.mtime.toUTCString())
      .setHeader("Cache-Control", cacheControl)
      .setHeader("Content-Type", forcedContentType ?? mimeTypeFor(filePath));

    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch !== undefined) {
      if (ifNoneMatch === etag) {
        res.status(304).text("");
        return true;
      }
    } else if (isNotModifiedSince(req.headers["if-modified-since"], stat)) {
      res.status(304).text("");
      return true;
    }

    res.setHeader("Content-Length", String(stat.size));

    if (req.method === "HEAD") {
      // text("") recalculates Content-Length in some adapters; an empty stream
      // preserves the metadata of the GET representation without reading the file.
      res
        .status(200)
        .stream(Readable.from([]), forcedContentType ?? mimeTypeFor(filePath));
      return true;
    }

    const stream = createReadStream(filePath, fd === undefined ? {} : { fd });
    fd = undefined;
    if (pin) req.onClose?.(() => stream.destroy());
    try {
      res.stream(stream, forcedContentType ?? mimeTypeFor(filePath));
    } catch (error) {
      stream.destroy();
      throw error;
    }
    return true;
  } catch (error) {
    if (
      pin &&
      ["ENOENT", "ENOTDIR"].includes(
        (error as NodeJS.ErrnoException).code ?? "",
      )
    )
      return false;
    throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function isNotModifiedSince(
  header: string | undefined,
  stat: { mtimeMs: number },
): boolean {
  if (!header) return false;
  const sinceMs = Date.parse(header);
  if (!Number.isFinite(sinceMs)) return false;
  return Math.trunc(stat.mtimeMs / 1000) <= Math.trunc(sinceMs / 1000);
}

function resolveSpaFallbackScope(
  requestPath: string,
  acceptHeader: string | undefined,
  fallback: ResolvedVextFrontendConfig["spaFallback"],
): ResolvedVextFrontendSpaFallbackScope | null {
  if (!fallback.enabled || fallback.scopes.length === 0) return null;
  if (!acceptsHtml(acceptHeader)) return null;
  const pathname = safeDecodePath(requestPath);
  if (!pathname) return null;
  if (path.extname(pathname)) return null;
  if (fallback.exclude.some((pattern) => matchPathPattern(pathname, pattern))) {
    return null;
  }

  return (
    fallback.scopes
      .filter((scope) => matchesScope(pathname, scope))
      .sort((a, b) => b.basePath.length - a.basePath.length)[0] ?? null
  );
}

function shouldRenderHtmlNotFound(
  requestPath: string,
  acceptHeader: string | undefined,
  config: ResolvedVextFrontendConfig,
): boolean {
  if (!acceptsHtml(acceptHeader)) return false;
  const pathname = safeDecodePath(requestPath);
  if (!pathname) return false;
  if (path.extname(pathname)) return false;
  if (isApiPath(pathname)) return false;
  if (
    config.spaFallback.exclude.some((pattern) =>
      matchPathPattern(pathname, pattern),
    )
  ) {
    return false;
  }
  return true;
}

function matchesScope(
  pathname: string,
  scope: ResolvedVextFrontendSpaFallbackScope,
): boolean {
  const base = scope.basePath === "/" ? "/" : scope.basePath.replace(/\/$/, "");
  const inScope =
    base === "/" ? true : pathname === base || pathname.startsWith(`${base}/`);
  if (!inScope) return false;
  return !scope.exclude.some((pattern) => matchPathPattern(pathname, pattern));
}

function tryRenderScopedFallback(
  req: Parameters<VextMiddleware>[0],
  res: Parameters<VextMiddleware>[1],
  renderer: ReturnType<typeof createFrontendRenderer>,
  scope: ResolvedVextFrontendSpaFallbackScope,
): boolean {
  if (!res._sendHtml) return false;
  try {
    const rendered = renderer.renderPage(
      scope.page,
      {},
      {
        status: scope.status,
        headers: { Vary: "Accept" },
        ssr: scope.ssr,
      },
      res.statusCode,
      req,
    );
    res._sendHtml(
      rendered.html,
      rendered.status,
      rendered.headers,
      "render",
      rendered.payload,
    );
    return true;
  } catch {
    return false;
  }
}

function tryRenderHtmlNotFound(
  req: Parameters<VextMiddleware>[0],
  res: Parameters<VextMiddleware>[1],
  renderer: ReturnType<typeof createFrontendRenderer>,
): boolean {
  if (!res._sendHtml) return false;
  try {
    const rendered = renderer.renderError(
      404,
      {
        details: { path: req.path },
      },
      undefined,
      404,
      req.requestId,
      req,
    );
    res._sendHtml(
      rendered.html,
      rendered.status,
      rendered.headers,
      "render",
      rendered.payload,
    );
    return true;
  } catch {
    return false;
  }
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function acceptsHtml(acceptHeader: string | undefined): boolean {
  if (!acceptHeader) return true;
  return acceptHeader
    .split(",")
    .map((entry) => entry.trim().toLowerCase().split(";")[0])
    .some((type) => type === "text/html" || type === "*/*");
}

function matchPathPattern(pathname: string, pattern: string): boolean {
  if (pattern.endsWith("/**")) {
    const base = pattern.slice(0, -"/**".length);
    return pathname === base || pathname.startsWith(`${base}/`);
  }
  return pathname === pattern;
}

function safeDecodePath(value: string): string | null {
  const raw = value.split("?")[0] || "/";
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded.includes("\0")) return null;
    return decoded.startsWith("/") ? decoded : `/${decoded}`;
  } catch {
    return null;
  }
}

function getAssetCacheControl(
  config: ResolvedVextFrontendConfig,
  filePath: string,
): string {
  return getFrontendStaticCacheControl(
    path.relative(config.outDir, filePath),
    config.build.client.assetsDir,
  );
}
