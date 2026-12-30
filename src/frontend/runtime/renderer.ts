import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import path from "node:path";
import type {
  ResolvedVextFrontendConfig,
  VextFrontendMode,
  VextFrontendRenderManifest,
  VextFrontendUserConfig,
} from "../contract/types.js";
import { resolveFrontendConfig } from "../tooling/config-resolver.js";
import type {
  VextRenderErrorOptions,
  VextRenderHeadOptions,
  VextRenderOptions,
} from "../../types/response.js";
import type { VextRequest } from "../../types/request.js";
import type { VextHeaders } from "../../types/headers.js";
import { assertValidHeader } from "../../lib/headers.js";
import type { VextMiddleware } from "../../types/middleware.js";
import type { RouteOptions } from "../../types/app.js";
import { evictModules } from "../../lib/dev/cache-invalidator.js";
import { normalizeErrorForResponse } from "../../lib/error-response.js";
import { prepareRedirect } from "../../lib/redirect.js";
import {
  createDigest,
  createRouteFreshnessIdentity,
  createRouteId,
} from "../contract/schema-ir.js";
import {
  VEXT_PAGE_MEDIA_TYPE,
  VEXT_PAGE_PROTOCOL_VERSION,
  type VextPageEnvelopeCacheV1,
  type VextPageEnvelopeV1,
} from "../contract/page-envelope.js";
import { withVextMediaManifest } from "../media/server-runtime.js";
import { VEXT_MEDIA_MANIFEST_SCRIPT_ID } from "../media/runtime.js";
import type { VextFrontendMediaManifest } from "../media/types.js";
import {
  applyDocumentPolicy,
  isNoHydrationRequest,
  resolveDocumentPolicy,
  type VextDocumentPolicy,
} from "./document-policy.js";
import { resolveSeoHead } from "./seo.js";
import {
  resolveFrontendLocale,
  applyLocaleHeaders,
  type FrontendLocaleResolution,
} from "./locale-resolution.js";
import {
  deferDevRender,
  discardDevRender,
  finishDevRender,
  hasDevRenderIntent,
  registerDevRenderCapture,
  registerDevReplayGuard,
} from "./dev-render-intent.js";
import { shouldRenderHtmlError } from "../../lib/middlewares/error-handler.js";

const require = createRequire(import.meta.url);
const devManifestVersions = new WeakMap<VextFrontendRenderManifest, string>();
const devTemplateVersions = new WeakMap<VextFrontendRenderManifest, string>();
const devPayloadVersions = new WeakMap<VextRenderPayload, string>();

export interface CreateFrontendRendererOptions {
  rootDir: string;
  mode: VextFrontendMode;
  config: VextFrontendUserConfig | ResolvedVextFrontendConfig | undefined;
}

/** Dev supplies a committed snapshot for the actual target, or its preparation. */
export interface DevFrontendRenderSource {
  isPublicFile?(relative: string): boolean;
  isPrerenderWithdrawn?(pathname: string): boolean;
  readonly metadata: FrontendRendererAssets;
  peek?(
    page: string,
    layout?: VextRenderOptions["layout"],
  ): FrontendRendererAssets | undefined;
  resolve(
    page: string,
    layout?: VextRenderOptions["layout"],
    beforePrepare?: () => void,
  ): FrontendRendererAssets | Promise<FrontendRendererAssets>;
}

export interface VextRenderPayload {
  devTemplateVersion?: string;
  /** Actual initial rendering outcome; empty SSR is still server rendering. */
  mountMode?: "server" | "client";
  page: string;
  props: Record<string, unknown>;
  options: VextRenderOptions;
  buildId: string;
  mode: VextFrontendMode;
  protocolVersion: 1;
  routeId: string;
  url: string;
  layouts: string[];
  head: VextRenderHeadOptions;
  assets: string[];
  contractDigest: string;
  cache: VextPageEnvelopeCacheV1;
}

export interface VextRenderCacheEntry {
  __vextResponseKind: "render";
  payload: VextRenderPayload;
  /** Private cache provenance, separate from the stable browser protocol. */
  devVersion?: string;
}

export interface VextRenderedHtml {
  html: string;
  status: number;
  headers: VextHeaders;
  payload: VextRenderPayload;
}

export interface VextRenderedPageEnvelope {
  envelope: VextPageEnvelopeV1;
  status: number;
  headers: VextHeaders;
  payload?: VextRenderPayload;
}

interface VextRenderedStream {
  stream: NodeJS.ReadableStream;
  abort(): void;
}

export interface VextFrontendRenderer {
  readonly enabled: boolean;
  streamPage(
    page: string,
    props: Record<string, unknown> | undefined,
    options: VextRenderOptions | undefined,
    currentStatus: number | undefined,
    res: Parameters<VextMiddleware>[1],
    req?: VextRequest,
    onShellSettled?: (error?: unknown) => void,
  ): void;
  renderPage(
    page: string,
    props?: Record<string, unknown>,
    options?: VextRenderOptions,
    currentStatus?: number,
    req?: VextRequest,
  ): VextRenderedHtml;
  renderPageEnvelope(
    page: string,
    props: Record<string, unknown> | undefined,
    options: VextRenderOptions | undefined,
    currentStatus: number | undefined,
    req: VextRequest,
  ): VextRenderedPageEnvelope;
  renderError(
    errorOrStatus?: Error | number | string,
    pageOrOptions?:
      | string
      | Record<string, unknown>
      | unknown[]
      | VextRenderErrorOptions,
    options?: VextRenderErrorOptions,
    currentStatus?: number,
    requestId?: string,
    req?: VextRequest,
  ): VextRenderedHtml;
  renderErrorEnvelope(
    errorOrStatus: Error | number | string | undefined,
    pageOrOptions:
      | string
      | Record<string, unknown>
      | unknown[]
      | VextRenderErrorOptions
      | undefined,
    options: VextRenderErrorOptions | undefined,
    currentStatus: number | undefined,
    requestId: string | undefined,
    req: VextRequest,
  ): VextRenderedPageEnvelope;
  renderRedirectEnvelope(
    location: string,
    status: 301 | 302 | 303 | 307 | 308,
    req: VextRequest,
  ): VextRenderedPageEnvelope;
  renderCached(
    payload: unknown,
    status: number,
    headers: VextHeaders,
    req?: VextRequest,
  ): VextRenderedHtml;
  renderCachedEnvelope(
    payload: unknown,
    status: number,
    headers: VextHeaders,
    req: VextRequest,
  ): VextRenderedPageEnvelope;
}

export interface FrontendRendererAssets {
  devVersion?: string;
  devTemplateVersion?: string;
  publicFiles?: ReadonlySet<string>;
  manifest: VextFrontendRenderManifest;
  mediaManifest?: VextFrontendMediaManifest;
  template: string;
  serverRenderer: VextServerRendererModule;
  serverRendererPath: string;
}

type FrontendRenderPolicy = ResolvedVextFrontendConfig["render"];

interface VextServerRendererModule {
  renderPage(request?: Record<string, unknown>): {
    html?: string;
    head?: string;
  };
  renderError?(request?: Record<string, unknown>): {
    html?: string;
    head?: string;
  };
  renderPageStream?(
    request?: Record<string, unknown>,
    lifecycle?: {
      onShellReady?(stream: NodeJS.ReadableStream): void;
      onAllReady?(): void;
      onShellError?(error: unknown): void;
      onError?(error: unknown): void;
    },
  ): VextRenderedStream;
}

export function createFrontendRenderer(
  options: CreateFrontendRendererOptions,
): VextFrontendRenderer {
  return createRenderer(options);
}

/** 构建器内部入口：整次渲染只使用本代资产，公开运行时入口保持磁盘加载。 */
export function createFrontendRendererWithAssets(
  options: CreateFrontendRendererOptions,
  readAssets: () => FrontendRendererAssets,
  errorSnapshot?: RenderErrorSnapshot,
): VextFrontendRenderer {
  return createRenderer(
    options,
    () => {
      const assets = readAssets();
      if (assets.devVersion)
        devManifestVersions.set(assets.manifest, assets.devVersion);
      if (assets.devTemplateVersion)
        devTemplateVersions.set(assets.manifest, assets.devTemplateVersion);
      return assets;
    },
    errorSnapshot,
  );
}

function createRenderer(
  options: CreateFrontendRendererOptions,
  readAssets?: () => FrontendRendererAssets,
  errorSnapshot?: RenderErrorSnapshot,
): VextFrontendRenderer {
  const config = isResolvedFrontendConfig(options.config)
    ? options.config
    : resolveFrontendConfig(options.config, {
        rootDir: options.rootDir,
        mode: options.mode,
      });

  if (!config.enabled) {
    return {
      enabled: false,
      renderPage: () => {
        throw new Error(
          "[vextjs] res.render() requires config.frontend.enabled=true.",
        );
      },
      renderPageEnvelope: () => {
        throw new Error(
          "[vextjs] page envelopes require config.frontend.enabled=true.",
        );
      },
      streamPage: () => {
        throw new Error(
          "[vextjs] res.render() requires config.frontend.enabled=true.",
        );
      },
      renderError: () => {
        throw new Error(
          "[vextjs] res.renderError() requires config.frontend.enabled=true.",
        );
      },
      renderErrorEnvelope: () => {
        throw new Error(
          "[vextjs] page envelopes require config.frontend.enabled=true.",
        );
      },
      renderRedirectEnvelope: () => {
        throw new Error(
          "[vextjs] page envelopes require config.frontend.enabled=true.",
        );
      },
      renderCached: () => {
        throw new Error(
          "[vextjs] cached render replay requires config.frontend.enabled=true.",
        );
      },
      renderCachedEnvelope: () => {
        throw new Error(
          "[vextjs] cached page envelopes require config.frontend.enabled=true.",
        );
      },
    };
  }

  let cachedAssets: FrontendRendererAssets | undefined;
  const loadAssets = (): FrontendRendererAssets => {
    if (readAssets) return readAssets();
    if (options.mode === "production" && cachedAssets) {
      return cachedAssets;
    }

    const manifest = readRenderManifest(options.rootDir, config, options.mode);
    const serverRendererPath = resolveServerRendererPath(
      options.rootDir,
      config,
      manifest,
    );
    const assets = {
      manifest,
      mediaManifest: readMediaManifest(config),
      template: readIndexHtml(options.rootDir, config),
      serverRendererPath,
      serverRenderer: readServerRenderer(
        options.rootDir,
        serverRendererPath,
        options.mode,
      ),
    };

    if (options.mode === "production") {
      cachedAssets = assets;
    }

    return assets;
  };

  return {
    enabled: true,
    streamPage: (
      page,
      props,
      renderOptions,
      currentStatus,
      res,
      req,
      onShellSettled,
    ) => {
      if (!shouldStreamRender(config, renderOptions, req)) {
        const rendered = renderPageDocument({
          mode: options.mode,
          assets: loadAssets(),
          render: config.render,
          i18n: config.i18n,
          seo: config.seo,
          page,
          props: props ?? {},
          options: renderOptions ?? {},
          currentStatus,
          req,
        });
        res._onSend?.(
          createRenderCacheEntry(rendered.payload),
          rendered.status,
          rendered.headers,
        );
        sendRenderedHtml(res, rendered);
        onShellSettled?.();
        return;
      }
      streamRenderedPage({
        onShellSettled,
        mode: options.mode,
        config,
        assets: loadAssets(),
        render: config.render,
        i18n: config.i18n,
        page,
        props: props ?? {},
        options: renderOptions ?? {},
        currentStatus,
        res,
        req,
      });
    },
    renderPage: (page, props, renderOptions, currentStatus, req) =>
      renderPageDocument({
        mode: options.mode,
        assets: loadAssets(),
        render: config.render,
        i18n: config.i18n,
        seo: config.seo,
        page,
        props: props ?? {},
        options: renderOptions ?? {},
        currentStatus,
        req,
      }),
    renderPageEnvelope: (page, props, renderOptions, currentStatus, req) => {
      if (isNoHydrationRequest(req)) {
        throw new Error(
          '[vextjs] hydration="none" routes do not produce page envelopes.',
        );
      }
      const rendered = renderPageDocument({
        mode: options.mode,
        assets: loadAssets(),
        render: config.render,
        i18n: config.i18n,
        seo: config.seo,
        page,
        props: props ?? {},
        options: renderOptions ?? {},
        currentStatus,
        req,
      });
      return renderedPageToEnvelope(rendered);
    },
    renderError: (
      errorOrStatus,
      pageOrOptions,
      renderOptions,
      currentStatus,
      requestId,
      req,
    ) =>
      renderErrorDocument({
        mode: options.mode,
        config,
        assets: loadAssets(),
        errorOrStatus,
        pageOrOptions,
        options: renderOptions,
        currentStatus,
        requestId,
        errorSnapshot,
        req,
      }),
    renderErrorEnvelope: (
      errorOrStatus,
      pageOrOptions,
      renderOptions,
      currentStatus,
      requestId,
      req,
    ) => {
      const rendered = renderErrorDocument({
        mode: options.mode,
        config,
        assets: loadAssets(),
        errorOrStatus,
        pageOrOptions,
        options: renderOptions,
        currentStatus,
        requestId,
        errorSnapshot,
        req,
      });
      return renderedErrorToEnvelope(rendered);
    },
    renderRedirectEnvelope: (location, status, req) => {
      const assets = loadAssets();
      const prepared = prepareRedirect(location, status);
      const identity = createRenderIdentity(assets.manifest, undefined, req);
      return {
        envelope: {
          protocolVersion: VEXT_PAGE_PROTOCOL_VERSION,
          buildId: assets.manifest.buildId,
          routeId: identity.routeId,
          url: req.url,
          result: {
            kind: "redirect",
            location: prepared.location,
            status: prepared.status,
            replace: true,
          },
          cache: { ...identity.cache, noStore: true },
        },
        status: 200,
        headers: pageEnvelopeHeaders({ "Cache-Control": "no-store" }),
      };
    },
    renderCached: (payload, status, headers, req) =>
      renderCachedDocument({
        mode: options.mode,
        assets: loadAssets(),
        render: config.render,
        i18n: config.i18n,
        seo: config.seo,
        payload,
        status,
        headers,
        req,
      }),
    renderCachedEnvelope: (payload, status, headers, req) => {
      if (isNoHydrationRequest(req)) {
        throw new Error(
          '[vextjs] hydration="none" routes do not produce cached page envelopes.',
        );
      }
      const rendered = renderCachedDocument({
        mode: options.mode,
        assets: loadAssets(),
        render: config.render,
        i18n: config.i18n,
        seo: config.seo,
        payload,
        status,
        headers,
        req,
      });
      return renderedPageToEnvelope(rendered);
    },
  };
}

function isResolvedFrontendConfig(
  value: CreateFrontendRendererOptions["config"],
): value is ResolvedVextFrontendConfig {
  return (
    value !== undefined &&
    typeof value === "object" &&
    "root" in value &&
    "outDir" in value &&
    "entry" in value &&
    "build" in value &&
    "render" in value
  );
}

export function createFrontendRenderMiddleware(
  options: CreateFrontendRendererOptions,
  development?: DevFrontendRenderSource,
  globalErrorOverlay = false,
): VextMiddleware {
  const renderer = development
    ? createFrontendRendererWithAssets(options, () => development.metadata)
    : createFrontendRenderer(options);
  if (!renderer.enabled) {
    return async (_req, _res, next) => next();
  }

  return async (req, res, next) => {
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      development?.isPrerenderWithdrawn?.(req.path)
    ) {
      res.setHeader("Cache-Control", "no-store");
      res.text("Not Found", 404);
      return;
    }
    const pageEnvelopeRequest = isPageEnvelopeRequest(req);
    let canPrepareError = true;
    const config = development
      ? isResolvedFrontendConfig(options.config)
        ? options.config
        : resolveFrontendConfig(options.config, options)
      : undefined;
    const originalRedirect = res.redirect.bind(res);
    if (development?.peek)
      registerDevReplayGuard(res, (value) => {
        if (!isRecord(value) || value.__vextResponseKind !== "render")
          return true;
        try {
          const entry = assertRenderCacheEntry(value);
          const assets = development.peek!(
            entry.payload.page,
            entry.payload.options.layout,
          );
          return Boolean(
            assets?.devVersion &&
            assets.devVersion === value.devVersion &&
            assets.manifest.buildId === entry.payload.buildId,
          );
        } catch {
          return false;
        }
      });
    const renderTarget = (
      page: string,
      renderOptions: VextRenderOptions | undefined,
      send: (
        current: VextFrontendRenderer,
        waited: boolean,
        buffered?: boolean,
        externalHeaders?: ReadonlySet<string>,
      ) => void | Promise<void>,
      capture = false,
      onDeferred?: () => RenderErrorSnapshot | void,
      deferReady = false,
      beforePrepare?: () => void,
    ): void => {
      if (!development) {
        void send(renderer, false);
        return;
      }
      if (hasDevRenderIntent(res) || (!capture && res._isSent())) return;
      const result = development.resolve(
        page,
        renderOptions?.layout,
        beforePrepare,
      );
      const use = (
        assets: FrontendRendererAssets,
        error?: RenderErrorSnapshot | void,
      ) =>
        createFrontendRendererWithAssets(
          options,
          () => assets,
          error || undefined,
        );
      if (result instanceof Promise || deferReady) {
        const error = onDeferred?.();
        const buffered = !capture && !deferReady;
        deferDevRender(
          req,
          res,
          Promise.resolve(result),
          (assets, external) =>
            send(use(assets, error), true, buffered, external),
          capture,
          buffered,
        );
      } else {
        void send(use(result), false);
      }
    };

    res._renderCached = (payload, status, headers): void => {
      const replay = (
        current: VextFrontendRenderer,
        _waited?: boolean,
        _buffered?: boolean,
        external?: ReadonlySet<string>,
      ) => {
        if (pageEnvelopeRequest) {
          const rendered = current.renderCachedEnvelope(
            payload,
            status,
            headers,
            req,
          );
          sendRenderedPageEnvelope(res, rendered, external);
        } else {
          const rendered = current.renderCached(payload, status, headers, req);
          sendRenderedHtml(res, rendered, external);
        }
      };
      if (development) {
        const entry = assertRenderCacheEntry(payload).payload;
        renderTarget(entry.page, entry.options, replay);
      } else replay(renderer);
    };

    const capture = (
      current: VextFrontendRenderer,
      page: string,
      props: Record<string, unknown> | undefined,
      renderOptions: VextRenderOptions | undefined,
      status: number,
    ) => {
      if (pageEnvelopeRequest) {
        const rendered = current.renderPageEnvelope(
          page,
          props,
          renderOptions,
          status,
          req,
        );
        if (!rendered.payload) {
          throw new Error(
            "[vextjs] page envelope render did not produce a payload.",
          );
        }
        return {
          payload: createRenderCacheEntry(rendered.payload),
          status: rendered.status,
          headers: rendered.headers,
        };
      }
      const rendered = current.renderPage(
        page,
        props,
        renderOptions,
        status,
        req,
      );
      return {
        payload: createRenderCacheEntry(rendered.payload),
        status: rendered.status,
        headers: rendered.headers,
      };
    };
    res._captureFrontendRender = (page, props, renderOptions) =>
      capture(renderer, page, props, renderOptions, res.statusCode);
    if (development)
      registerDevRenderCapture(res, (page, props, renderOptions, consume) => {
        let snapshot = { props, renderOptions };
        const status = res.statusCode;
        renderTarget(
          page,
          renderOptions,
          (current) =>
            consume(
              capture(
                current,
                page,
                snapshot.props,
                snapshot.renderOptions,
                status,
              ),
            ),
          true,
          () => {
            snapshot = cloneDevRenderArguments(props, renderOptions);
          },
        );
      });

    res.render = (page, props, renderOptions): void => {
      const status = res.statusCode;
      if (development && (hasDevRenderIntent(res) || res._isSent())) return;
      let snapshot = { props, renderOptions };
      renderTarget(
        page,
        renderOptions,
        (current, waited, buffered, external) => {
          if (pageEnvelopeRequest) {
            const rendered = current.renderPageEnvelope(
              page,
              snapshot.props,
              snapshot.renderOptions,
              status,
              req,
            );
            res._onSend?.(
              createRenderCacheEntry(rendered.payload!),
              rendered.status,
              rendered.headers,
            );
            sendRenderedPageEnvelope(res, rendered, external);
            return;
          }
          if (buffered) {
            const rendered = current.renderPage(
              page,
              snapshot.props,
              snapshot.renderOptions,
              status,
              req,
            );
            res._onSend?.(
              createRenderCacheEntry(rendered.payload),
              rendered.status,
              rendered.headers,
            );
            sendRenderedHtml(res, rendered, external);
            return;
          }
          if (waited)
            return new Promise<void>((resolve, reject) => {
              const settled = (error?: unknown) => {
                req.signal.removeEventListener("abort", abort);
                if (error === undefined) resolve();
                else reject(error);
              };
              const abort = () => settled();
              req.signal.addEventListener("abort", abort, { once: true });
              try {
                current.streamPage(
                  page,
                  snapshot.props,
                  snapshot.renderOptions,
                  status,
                  res,
                  req,
                  settled,
                );
              } catch (error) {
                req.signal.removeEventListener("abort", abort);
                throw error;
              }
            });
          current.streamPage(
            page,
            snapshot.props,
            snapshot.renderOptions,
            status,
            res,
            req,
          );
        },
        false,
        () => {
          snapshot = cloneDevRenderArguments(props, renderOptions);
        },
        Boolean(
          config &&
          !pageEnvelopeRequest &&
          shouldStreamRender(config, renderOptions, req),
        ),
        pageEnvelopeRequest && development && config && renderOptions?.headers
          ? () => {
              const locale = resolveFrontendLocale(
                config.i18n,
                development.metadata.manifest.i18n.locales.map(
                  (entry) => entry.locale,
                ),
                req,
                renderOptions.locale,
              );
              const noStore = Boolean(
                req.auth?.isAuthenticated || req.session || locale.noStore,
              );
              const headers = pageDocumentHeaders(
                options.mode,
                renderOptions.headers,
                locale,
                noStore || (renderOptions.status ?? status) >= 400,
              );
              for (const [name, value] of Object.entries(
                pageEnvelopeHeaders(headers, noStore),
              ))
                assertValidHeader(name, value);
            }
          : undefined,
      );
    };

    res.renderError = (errorOrStatus, pageOrOptions, renderOptions): void => {
      const status = res.statusCode;
      let pageArgument = pageOrOptions;
      let optionsArgument = renderOptions;
      const send = (
        current: VextFrontendRenderer,
        _waited?: boolean,
        _buffered?: boolean,
        external?: ReadonlySet<string>,
      ) => {
        if (pageEnvelopeRequest) {
          const rendered = current.renderErrorEnvelope(
            errorOrStatus,
            pageArgument,
            optionsArgument,
            status,
            req.requestId,
            req,
          );
          sendRenderedPageEnvelope(res, rendered, external);
          return;
        }
        const rendered = current.renderError(
          errorOrStatus,
          pageArgument,
          optionsArgument,
          status,
          req.requestId,
          req,
        );
        res._onSend?.(
          createRenderCacheEntry(rendered.payload),
          rendered.status,
          rendered.headers,
        );
        sendRenderedHtml(res, rendered, external);
      };
      if (development && config) {
        const args = normalizeRenderErrorArguments(
          pageOrOptions,
          renderOptions,
        );
        const errorPage = selectErrorPage(
          development.metadata.manifest,
          config,
          resolveErrorStatus(errorOrStatus, status),
          args.explicitPage ?? args.options.page,
        );
        if (errorPage) {
          if (canPrepareError) {
            renderTarget(errorPage, args.options, send, false, () => {
              pageArgument = args.explicitPage;
              optionsArgument = snapshotDevValue(args.options);
              return snapshotDevValue(
                snapshotRenderError(
                  errorOrStatus,
                  status,
                  optionsArgument,
                  req.requestId,
                ),
              );
            });
          } else {
            const ready = development.peek?.(errorPage, args.options.layout);
            if (!ready)
              throw new Error("[vext dev] Custom error page is unavailable.");
            send(createFrontendRendererWithAssets(options, () => ready));
          }
          return;
        }
      }
      send(renderer);
    };

    if (pageEnvelopeRequest) {
      res.redirect = (location, status = 302): void => {
        if (development && hasDevRenderIntent(res) && !req.signal.aborted)
          return;
        const rendered = renderer.renderRedirectEnvelope(location, status, req);
        sendRenderedPageEnvelope(res, rendered);
      };
    } else {
      res.redirect = originalRedirect;
    }

    if (!development) return next();
    try {
      await next();
      await finishDevRender(res);
    } catch (error) {
      discardDevRender(res);
      canPrepareError = false;
      if (
        config &&
        !res._isSent() &&
        !req.signal.aborted &&
        shouldRenderHtmlError(req) &&
        !(globalErrorOverlay && req.headers.accept?.includes("text/html"))
      ) {
        const cause = error instanceof Error ? error : new Error(String(error));
        const page = selectErrorPage(
          development.metadata.manifest,
          config,
          resolveErrorStatus(cause, res.statusCode),
          undefined,
        );
        if (page) {
          try {
            const assets = development.resolve(page);
            if (assets instanceof Promise) {
              deferDevRender(req, res, assets, () => {});
              await finishDevRender(res);
            }
          } catch {
            // The existing error handler can fall back when this target fails.
          }
        }
      }
      throw error;
    }
  };
}

function cloneDevRenderArguments(
  props: Record<string, unknown> | undefined,
  renderOptions: VextRenderOptions | undefined,
) {
  return snapshotDevValue({ props, renderOptions });
}

function snapshotDevValue<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    // Buffered SSR can also accept application objects that are not cloneable.
    return value;
  }
}

export function isPageEnvelopeRequest(
  req: Pick<VextRequest, "headers">,
): boolean {
  if (isNoHydrationRequest(req as VextRequest)) return false;
  if (req.headers["vext-navigation"] !== "1") return false;
  const accept = req.headers.accept ?? "";
  return accept
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/\s+/gu, ""))
    .some((entry) => entry === VEXT_PAGE_MEDIA_TYPE);
}

function shouldStreamRender(
  config: ResolvedVextFrontendConfig,
  options: VextRenderOptions | undefined,
  req?: VextRequest,
): boolean {
  return resolveDocumentPolicy({ config, options, req }).streaming;
}

function streamRenderedPage(input: {
  onShellSettled?: (error?: unknown) => void;
  mode: VextFrontendMode;
  config: ResolvedVextFrontendConfig;
  assets: FrontendRendererAssets;
  render: FrontendRenderPolicy;
  i18n: ResolvedVextFrontendConfig["i18n"];
  page: string;
  props: Record<string, unknown>;
  options: VextRenderOptions;
  currentStatus?: number;
  res: Parameters<VextMiddleware>[1];
  req?: VextRequest;
}): void {
  assertPageExists(input.page, input.assets.manifest);
  const locale = resolveFrontendLocale(
    input.i18n,
    input.assets.manifest.i18n.locales.map((entry) => entry.locale),
    input.req,
    input.options.locale,
  );
  input.options = {
    ...input.options,
    layout: input.options.layout ?? input.render.layout,
    ...(input.i18n.enabled ? { locale: locale.locale } : {}),
  };
  const renderPageStream = input.assets.serverRenderer.renderPageStream;
  if (!renderPageStream) {
    throw new Error(
      "[vextjs] the generated server renderer does not support streaming. Rebuild the frontend output.",
    );
  }

  const status = input.options.status ?? input.currentStatus ?? 200;
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    ...(input.options.headers ?? {}),
  };
  if (input.mode === "development" && !hasHeader(headers, "Cache-Control")) {
    headers["Cache-Control"] = "no-store";
  }
  const payload = createRenderPayload(
    input.assets.manifest,
    input.page,
    input.props,
    input.options,
    input.mode,
    input.config.seo,
    input.req,
  );
  payload.mountMode = "server";
  payload.cache.noStore ||= locale.noStore;
  applyLocaleHeaders(headers, locale);
  applyPageCachePolicy(headers, payload.cache.noStore || status >= 400);
  const documentPolicy = resolveDocumentPolicy({
    config: input.config,
    options: input.options,
    req: input.req,
  });
  const marker = "<!--vext-stream-body-->";
  const document = renderDocument(input.assets.template, {
    page: input.page,
    manifest: input.assets.manifest,
    mediaManifest: input.assets.mediaManifest,
    i18n: input.i18n,
    head: payload.head,
    headHtml: "",
    nonce: input.options.nonce,
    payload,
    bodyHtml: marker,
    policy: documentPolicy,
  });
  const markerIndex = document.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(
      "[vextjs] frontend document template lost the streaming marker.",
    );
  }
  const prefix = document.slice(0, markerIndex);
  const suffix = document.slice(markerIndex + marker.length);
  const output = new PassThrough();
  let shellSent = false;
  let settled = false;
  let timeout: NodeJS.Timeout | undefined;
  let controller: VextRenderedStream | undefined;
  const signal = input.onShellSettled ? input.req?.signal : undefined;
  const abort = () => {
    cleanup();
    output.destroy();
    controller?.abort();
    input.onShellSettled?.();
  };
  const cleanup = (): void => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  };
  const failBeforeShell = (error: unknown): void => {
    if (settled) return;
    if (shellSent) {
      output.destroy(
        error instanceof Error
          ? error
          : new Error("[vextjs] streamed SSR failed."),
      );
      cleanup();
      return;
    }
    cleanup();
    if (input.onShellSettled) {
      output.destroy();
      controller?.abort();
      input.onShellSettled(error ?? new Error("[vextjs] streamed SSR failed."));
      return;
    }
    const rendered = renderErrorDocument({
      mode: input.mode,
      config: input.config,
      assets: input.assets,
      errorOrStatus:
        error instanceof Error
          ? error
          : new Error("[vextjs] streamed SSR failed."),
      currentStatus: status,
      req: input.req,
      requestId: input.req?.requestId,
    });
    sendRenderedHtml(input.res, rendered);
  };

  if (signal?.aborted) {
    abort();
    return;
  }
  signal?.addEventListener("abort", abort, { once: true });
  controller = withVextMediaManifest(input.assets.mediaManifest, () =>
    renderPageStream(
      { page: input.page, props: input.props, options: input.options },
      {
        onShellReady: (body) => {
          if (shellSent || settled) return;
          try {
            input.res._onSend?.(
              createRenderCacheEntry(payload),
              status,
              headers,
            );
            input.res.status(status);
            for (const [name, value] of Object.entries(headers)) {
              input.res.setHeader(name, value);
            }
            // The response hook can reject a stream before it owns the shell.
            output.write(prefix);
            input.res.stream(output, "text/html; charset=utf-8");
            shellSent = true;
          } catch (error) {
            if (!input.onShellSettled) throw error;
            failBeforeShell(error);
            return;
          }
          input.onShellSettled?.();
          body.once("error", (error) => output.destroy(error));
          body.once("end", () => {
            output.end(suffix);
            cleanup();
          });
          body.pipe(output, { end: false });
        },
        onShellError: failBeforeShell,
        onError: (error) => {
          if (shellSent)
            output.destroy(error instanceof Error ? error : undefined);
        },
      },
    ),
  );
  output.once("close", () => {
    controller?.abort();
    cleanup();
    input.onShellSettled?.();
  });
  const timeoutMs = Math.max(0, input.render.timeoutMs);
  if (timeoutMs > 0) {
    timeout = setTimeout(() => {
      controller?.abort();
      failBeforeShell(
        new Error(`[vextjs] SSR render timed out after ${timeoutMs}ms.`),
      );
    }, timeoutMs);
    timeout.unref?.();
  }
}

function createRenderCacheEntry(
  payload: VextRenderPayload,
): VextRenderCacheEntry {
  return {
    __vextResponseKind: "render",
    payload,
    ...(devPayloadVersions.has(payload)
      ? { devVersion: devPayloadVersions.get(payload) }
      : {}),
  };
}

function renderCachedDocument(input: {
  mode: VextFrontendMode;
  assets: FrontendRendererAssets;
  render: FrontendRenderPolicy;
  i18n: ResolvedVextFrontendConfig["i18n"];
  seo: ResolvedVextFrontendConfig["seo"];
  payload: unknown;
  status: number;
  headers: VextHeaders;
  req?: VextRequest;
}): VextRenderedHtml {
  const cacheEntry = assertRenderCacheEntry(input.payload);
  if (cacheEntry.payload.buildId !== input.assets.manifest.buildId) {
    throw new Error(
      `[vextjs] cached render payload buildId mismatch: cache=${cacheEntry.payload.buildId}, current=${input.assets.manifest.buildId}. Clear route cache after frontend deploy.`,
    );
  }

  const rendered = renderPageDocument({
    mode: input.mode,
    assets: input.assets,
    render: input.render,
    i18n: input.i18n,
    seo: input.seo,
    page: cacheEntry.payload.page,
    props: cacheEntry.payload.props,
    options: cacheEntry.payload.options,
    currentStatus: input.status,
    req: input.req,
  });

  const headers = { ...rendered.headers, ...input.headers };
  applyPageCachePolicy(
    headers,
    rendered.payload.cache.noStore || input.status >= 400,
  );
  return { ...rendered, status: input.status, headers };
}

function assertRenderCacheEntry(payload: unknown): VextRenderCacheEntry {
  if (!isRecord(payload) || payload.__vextResponseKind !== "render") {
    throw new Error("[vextjs] invalid cached render payload.");
  }
  const entryPayload = payload.payload;
  if (!isRecord(entryPayload)) {
    throw new Error("[vextjs] invalid cached render payload.");
  }
  const page = entryPayload.page;
  const props = entryPayload.props;
  const options = entryPayload.options;
  const buildId = entryPayload.buildId;
  const mode = entryPayload.mode;
  if (
    typeof page !== "string" ||
    !isRecord(props) ||
    !isRecord(options) ||
    typeof buildId !== "string" ||
    (mode !== "production" && mode !== "development")
  ) {
    throw new Error("[vextjs] invalid cached render payload.");
  }

  return {
    __vextResponseKind: "render",
    payload: {
      page,
      props,
      options,
      buildId,
      mode,
      protocolVersion: 1,
      routeId:
        typeof entryPayload.routeId === "string" ? entryPayload.routeId : "",
      url: typeof entryPayload.url === "string" ? entryPayload.url : "",
      layouts: Array.isArray(entryPayload.layouts)
        ? entryPayload.layouts.filter(
            (item): item is string => typeof item === "string",
          )
        : [],
      head: isRecord(entryPayload.head) ? entryPayload.head : {},
      assets: Array.isArray(entryPayload.assets)
        ? entryPayload.assets.filter(
            (item): item is string => typeof item === "string",
          )
        : [],
      contractDigest:
        typeof entryPayload.contractDigest === "string"
          ? entryPayload.contractDigest
          : "",
      cache: isEnvelopeCache(entryPayload.cache)
        ? entryPayload.cache
        : {
            contractDigest: "",
            partition: "public",
            tags: [],
            noStore: false,
          },
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sendRenderedHtml(
  res: Parameters<VextMiddleware>[1],
  rendered: VextRenderedHtml,
  external?: ReadonlySet<string>,
): void {
  if (!res._sendHtml) {
    throw new Error(
      "[vextjs] current adapter does not support HTML rendering. Update the adapter response bridge.",
    );
  }
  res._sendHtml(
    rendered.html,
    rendered.status,
    external?.size
      ? Object.fromEntries(
          Object.entries(rendered.headers).filter(
            ([name]) => !external.has(name.toLowerCase()),
          ),
        )
      : rendered.headers,
    "render",
    rendered.payload,
  );
}

function sendRenderedPageEnvelope(
  res: Parameters<VextMiddleware>[1],
  rendered: VextRenderedPageEnvelope,
  external?: ReadonlySet<string>,
): void {
  for (const [name, value] of Object.entries(rendered.headers)) {
    const lowerName = name.toLowerCase();
    if (lowerName === "content-length" || external?.has(lowerName)) continue;
    res.setHeader(name, value);
  }
  if (!external?.has("content-type"))
    res.setHeader("Content-Type", `${VEXT_PAGE_MEDIA_TYPE}; charset=utf-8`);
  res.rawJson(rendered.envelope, rendered.status);
}

function renderedPageToEnvelope(
  rendered: VextRenderedHtml,
): VextRenderedPageEnvelope {
  const payload = rendered.payload;
  return {
    envelope: {
      protocolVersion: VEXT_PAGE_PROTOCOL_VERSION,
      buildId: payload.buildId,
      routeId: payload.routeId,
      url: payload.url,
      result: {
        kind: "page",
        page: payload.page,
        props: payload.props,
        layouts: payload.layouts,
        head: payload.head,
        assets: payload.assets,
        locale: payload.options.locale,
        messages: payload.options.messages,
      },
      cache: payload.cache,
    },
    status: rendered.status,
    headers: pageEnvelopeHeaders(rendered.headers, payload.cache.noStore),
    payload,
  };
}

function renderedErrorToEnvelope(
  rendered: VextRenderedHtml,
): VextRenderedPageEnvelope {
  const error = isRecord(rendered.payload.props.error)
    ? rendered.payload.props.error
    : {};
  const code =
    typeof error.code === "string" || typeof error.code === "number"
      ? error.code
      : undefined;
  const requestId =
    typeof error.requestId === "string" ? error.requestId : undefined;
  const message =
    typeof error.message === "string"
      ? error.message
      : rendered.status === 404
        ? "Not Found"
        : "Internal Server Error";
  return {
    envelope: {
      protocolVersion: VEXT_PAGE_PROTOCOL_VERSION,
      buildId: rendered.payload.buildId,
      routeId: rendered.payload.routeId,
      url: rendered.payload.url,
      result: {
        kind: "error",
        status: rendered.status,
        ...(code === undefined ? {} : { code }),
        message,
        ...(requestId ? { requestId } : {}),
      },
      cache: { ...rendered.payload.cache, noStore: true },
    },
    status: rendered.status,
    headers: pageEnvelopeHeaders(rendered.headers, true),
  };
}

function pageEnvelopeHeaders(
  input: VextHeaders = {},
  noStore = false,
): VextHeaders {
  const headers: VextHeaders = { ...input };
  for (const name of Object.keys(headers)) {
    if (
      ["content-type", "content-length", "location"].includes(
        name.toLowerCase(),
      )
    ) {
      delete headers[name];
    }
  }
  headers["Content-Type"] = `${VEXT_PAGE_MEDIA_TYPE}; charset=utf-8`;
  applyPageCachePolicy(headers, noStore);
  return headers;
}

/** HTML and navigation share a URL, so both representations must vary alike. */
function applyPageCachePolicy(headers: VextHeaders, noStore: boolean): void {
  const varyKeys = Object.keys(headers).filter(
    (name) => name.toLowerCase() === "vary",
  );
  const vary = varyKeys
    .map((name) => String(headers[name]))
    .join(",")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  for (const value of ["Accept", "Vext-Navigation", "Vext-Build-Id"]) {
    if (
      !vary.includes("*") &&
      !vary.some((item) => item.toLowerCase() === value.toLowerCase())
    ) {
      vary.push(value);
    }
  }
  for (const name of varyKeys) delete headers[name];
  headers.Vary = vary.join(", ");
  if (noStore) {
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === "cache-control") delete headers[name];
    }
    headers["Cache-Control"] = "private, no-store";
  }
}

function createRenderPayload(
  manifest: VextFrontendRenderManifest,
  page: string,
  props: Record<string, unknown>,
  options: VextRenderOptions,
  mode: VextFrontendMode,
  seoConfig: ResolvedVextFrontendConfig["seo"],
  req?: VextRequest,
): VextRenderPayload {
  const identity = createRenderIdentity(manifest, page, req);
  const freshness = resolveRouteFreshness(req);
  const head = resolveSeoHead({
    config: seoConfig,
    pathname: req?.path ?? identity.url.split(/[?#]/u, 1)[0] ?? "/",
    route: freshness.seo,
    render: options.seo,
    head: options.head,
  });
  const payload: VextRenderPayload = {
    page,
    props,
    options: sanitizeRenderOptions(options),
    buildId: manifest.buildId,
    mode,
    protocolVersion: VEXT_PAGE_PROTOCOL_VERSION,
    routeId: identity.routeId,
    url: identity.url,
    layouts: resolveLayoutIds(manifest, page, options.layout),
    head,
    assets: resolvePageAssets(manifest, page, freshness.hydration),
    contractDigest: identity.cache.contractDigest,
    cache: identity.cache,
  };
  const devVersion = devManifestVersions.get(manifest);
  if (devVersion) devPayloadVersions.set(payload, devVersion);
  const templateVersion = devTemplateVersions.get(manifest);
  if (templateVersion) payload.devTemplateVersion = templateVersion;
  return payload;
}

function createRenderIdentity(
  manifest: VextFrontendRenderManifest,
  page: string | undefined,
  req?: VextRequest,
): {
  routeId: string;
  url: string;
  cache: VextPageEnvelopeCacheV1;
} {
  const fallbackRoute =
    manifest.pages.find((entry) => entry.id === page)?.routePath ?? "/";
  const routePath = req?.route || req?.path || fallbackRoute;
  const routeId = createRouteId(req?.method ?? "GET", routePath);
  const freshness = resolveRouteFreshness(req);
  const contractDigest = createDigest({
    protocolVersion: VEXT_PAGE_PROTOCOL_VERSION,
    buildId: manifest.buildId,
    routeId,
    freshness,
  });
  const privateIdentity = req
    ? req.auth?.isAuthenticated
      ? {
          auth: true,
          subject: req.auth.subject,
          userId: req.auth.userId,
          roles: req.auth.roles,
          scopes: req.auth.scopes,
        }
      : req.session
        ? { session: req.session.id }
        : undefined
    : undefined;
  const noStore = Boolean(privateIdentity);
  const partition = privateIdentity
    ? `private-${createDigest(privateIdentity).slice(0, 16)}`
    : "public";
  return {
    routeId,
    url: req?.url ?? fallbackRoute,
    cache: {
      contractDigest,
      partition,
      tags: [...(freshness.tags ?? [])],
      noStore,
    },
  };
}

function resolveRouteFreshness(req: VextRequest | undefined) {
  return createRouteFreshnessIdentity(
    (req as (VextRequest & { _routeOptions?: RouteOptions }) | undefined)
      ?._routeOptions,
  );
}

export function resolveLayoutIds(
  manifest: Pick<VextFrontendRenderManifest, "layouts">,
  page: string,
  layoutOption: VextRenderOptions["layout"],
): string[] {
  if (layoutOption === false) return [];
  if (typeof layoutOption === "string") {
    return manifest.layouts
      .filter((layout) => layout.id === layoutOption)
      .map((layout) => layout.id);
  }
  if (Array.isArray(layoutOption)) {
    const requested = new Set(layoutOption);
    return manifest.layouts
      .filter((layout) => requested.has(layout.id))
      .map((layout) => layout.id);
  }
  const pageDirectory = page.includes("/")
    ? page.slice(0, page.lastIndexOf("/"))
    : "";
  return manifest.layouts
    .filter((layout) => {
      const directory = layout.directory ?? "";
      return (
        directory === "" ||
        pageDirectory === directory ||
        pageDirectory.startsWith(`${directory}/`)
      );
    })
    .sort(
      (left, right) =>
        (left.directory ?? "").length - (right.directory ?? "").length,
    )
    .map((layout) => layout.id);
}

function resolvePageAssets(
  manifest: VextFrontendRenderManifest,
  page: string,
  hydration?: "none",
): string[] {
  const route = manifest.routeAssets?.routes.find((item) => item.page === page);
  if (!route) return [];
  const assets = [
    ...new Set([
      ...route.scripts,
      ...route.styles,
      ...route.assets,
      ...route.externalScripts,
    ]),
  ];
  return hydration === "none"
    ? assets.filter((asset) => !/\.(?:m?js)(?:[?#]|$)/iu.test(asset))
    : assets;
}

function isEnvelopeCache(value: unknown): value is VextPageEnvelopeCacheV1 {
  return (
    isRecord(value) &&
    typeof value.contractDigest === "string" &&
    typeof value.partition === "string" &&
    Array.isArray(value.tags) &&
    value.tags.every((item) => typeof item === "string") &&
    typeof value.noStore === "boolean"
  );
}

function pageDocumentHeaders(
  mode: VextFrontendMode,
  explicit: VextHeaders | undefined,
  locale: FrontendLocaleResolution,
  noStore: boolean,
): VextHeaders {
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    ...explicit,
  };
  if (mode === "development" && !hasHeader(headers, "Cache-Control"))
    headers["Cache-Control"] = "no-store";
  applyLocaleHeaders(headers, locale);
  applyPageCachePolicy(headers, noStore);
  return headers;
}

function renderPageDocument(input: {
  mode: VextFrontendMode;
  assets: FrontendRendererAssets;
  render: FrontendRenderPolicy;
  i18n: ResolvedVextFrontendConfig["i18n"];
  seo: ResolvedVextFrontendConfig["seo"];
  page: string;
  props: Record<string, unknown>;
  options: VextRenderOptions;
  currentStatus?: number;
  req?: VextRequest;
}): VextRenderedHtml {
  assertPageExists(input.page, input.assets.manifest);
  const locale = resolveFrontendLocale(
    input.i18n,
    input.assets.manifest.i18n.locales.map((entry) => entry.locale),
    input.req,
    input.options.locale,
  );
  input.options = {
    ...input.options,
    layout: input.options.layout ?? input.render.layout,
    ...(input.i18n.enabled ? { locale: locale.locale } : {}),
  };

  const status = input.options.status ?? input.currentStatus ?? 200;
  const payload = createRenderPayload(
    input.assets.manifest,
    input.page,
    input.props,
    input.options,
    input.mode,
    input.seo,
    input.req,
  );
  payload.cache.noStore ||= locale.noStore;
  const headers = pageDocumentHeaders(
    input.mode,
    input.options.headers,
    locale,
    payload.cache.noStore || status >= 400,
  );
  const documentPolicy = resolveDocumentPolicy({
    config: { render: input.render },
    options: input.options,
    req: input.req,
  });
  const ssr = renderServerPageBody(input);
  payload.mountMode = ssr.html === undefined ? "client" : "server";
  const html = renderDocument(input.assets.template, {
    page: input.page,
    manifest: input.assets.manifest,
    mediaManifest: input.assets.mediaManifest,
    i18n: input.i18n,
    head: payload.head,
    headHtml: ssr.head,
    nonce: input.options.nonce,
    payload,
    bodyHtml: ssr.html ?? "",
    policy: documentPolicy,
  });

  return { html, status, headers, payload };
}

function renderServerPageBody(input: {
  assets: FrontendRendererAssets;
  render: FrontendRenderPolicy;
  page: string;
  props: Record<string, unknown>;
  options: VextRenderOptions;
  req?: VextRequest;
}): { html?: string; head?: string } {
  if (resolveRouteFreshness(input.req).clientOnly) return {};
  const shouldRenderServerBody = input.options.ssr ?? input.render.ssr;
  if (!shouldRenderServerBody) return {};

  const timeoutMs = Math.max(0, input.render.timeoutMs);
  const startedAt = Date.now();
  try {
    const rendered = withVextMediaManifest(input.assets.mediaManifest, () =>
      input.assets.serverRenderer.renderPage({
        page: input.page,
        props: input.props,
        options: input.options,
      }),
    );
    // Server rendering is synchronous, so timeoutMs is enforced after renderPage returns.
    if (timeoutMs > 0 && Date.now() - startedAt > timeoutMs) {
      return handleServerRenderFailure(
        new Error(`[vextjs] SSR render timed out after ${timeoutMs}ms.`),
        input.render,
      );
    }
    return extractReactPreloads(rendered);
  } catch (error) {
    return handleServerRenderFailure(error, input.render);
  }
}

function hasHeader(headers: Record<string, unknown>, name: string): boolean {
  const lowerName = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lowerName);
}

function handleServerRenderFailure(
  error: unknown,
  render: FrontendRenderPolicy,
): { html?: string; head?: string } {
  if (render.fallback === "client") return {};
  if (error instanceof Error) throw error;
  throw new Error("[vextjs] SSR render failed.");
}

interface RenderErrorSnapshot {
  pageStatus: number;
  status: number;
  body: Record<string, unknown>;
}

function snapshotRenderError(
  errorOrStatus: Error | number | string | undefined,
  currentStatus: number | undefined,
  options: VextRenderErrorOptions,
  requestId: string | undefined,
): RenderErrorSnapshot {
  const pageStatus = resolveErrorStatus(errorOrStatus, currentStatus);
  const { status, body } = normalizeErrorForResponse(
    errorOrStatus ?? pageStatus,
    {
      requestId,
      status: pageStatus,
      code: options.code,
      message: options.message,
      details: options.details,
      expose: options.expose,
      stringAsCode: typeof errorOrStatus === "string",
    },
  );
  // Project the public error body using the same status and exposure policy
  // as the immediate render. The Error and its private properties stay local.
  return { pageStatus, status, body };
}

function renderErrorDocument(input: {
  mode: VextFrontendMode;
  config: ResolvedVextFrontendConfig;
  assets: FrontendRendererAssets;
  errorOrStatus?: Error | number | string;
  pageOrOptions?:
    | string
    | Record<string, unknown>
    | unknown[]
    | VextRenderErrorOptions;
  options?: VextRenderErrorOptions;
  currentStatus?: number;
  requestId?: string;
  req?: VextRequest;
  errorSnapshot?: RenderErrorSnapshot;
}): VextRenderedHtml {
  const { explicitPage, options } = normalizeRenderErrorArguments(
    input.pageOrOptions,
    input.options,
  );
  const normalized =
    input.errorSnapshot ??
    snapshotRenderError(
      input.errorOrStatus,
      input.currentStatus,
      options,
      input.requestId,
    );
  const page = selectErrorPage(
    input.assets.manifest,
    input.config,
    normalized.pageStatus,
    explicitPage ?? options.page,
  );
  const props = {
    ...(options.props ?? {}),
    error: { status: normalized.status, ...normalized.body },
  };

  if (!page) {
    return renderBuiltinErrorDocument({
      mode: input.mode,
      assets: input.assets,
      i18n: input.config.i18n,
      seo: input.config.seo,
      page: `error/${normalized.status}`,
      props,
      options: { ...options, status: normalized.status },
      status: normalized.status,
      req: input.req,
    });
  }

  return renderPageDocument({
    mode: input.mode,
    assets: input.assets,
    render: input.config.render,
    i18n: input.config.i18n,
    seo: input.config.seo,
    page,
    props,
    options: { ...options, status: normalized.status },
    currentStatus: normalized.status,
    req: input.req,
  });
}

function normalizeRenderErrorArguments(
  pageOrOptions:
    | string
    | Record<string, unknown>
    | unknown[]
    | VextRenderErrorOptions
    | undefined,
  options: VextRenderErrorOptions | undefined,
): { explicitPage?: string; options: VextRenderErrorOptions } {
  if (typeof pageOrOptions === "string") {
    return { explicitPage: pageOrOptions, options: options ?? {} };
  }
  if (pageOrOptions === undefined) {
    return { options: options ?? {} };
  }
  if (isRenderErrorOptions(pageOrOptions)) {
    return {
      explicitPage: pageOrOptions.page,
      options: { ...pageOrOptions, ...(options ?? {}) },
    };
  }
  return {
    options: {
      ...(options ?? {}),
      details: pageOrOptions,
    },
  };
}

function isRenderErrorOptions(value: unknown): value is VextRenderErrorOptions {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const optionKeys = new Set([
    "page",
    "props",
    "code",
    "message",
    "details",
    "expose",
    "status",
    "headers",
    "head",
    "seo",
    "nonce",
    "locale",
    "messages",
    "layout",
    "layoutData",
  ]);
  return Object.keys(value).some((key) => optionKeys.has(key));
}

export function selectErrorPage(
  manifest: VextFrontendRenderManifest,
  config: ResolvedVextFrontendConfig,
  status: number,
  explicitPage?: string,
): string | undefined {
  const candidates = [
    explicitPage,
    config.errorPages.status[String(status)],
    `error/${status}`,
    config.errorPages.default,
    "error/default",
  ].filter(
    (page): page is string => typeof page === "string" && page.length > 0,
  );

  const seen = new Set<string>();
  for (const page of candidates) {
    if (seen.has(page)) continue;
    seen.add(page);
    if (pageExists(page, manifest)) return page;
  }
  return undefined;
}

function renderBuiltinErrorDocument(input: {
  mode: VextFrontendMode;
  assets: FrontendRendererAssets;
  i18n: ResolvedVextFrontendConfig["i18n"];
  seo: ResolvedVextFrontendConfig["seo"];
  page: string;
  props: Record<string, unknown>;
  options: VextRenderOptions;
  status: number;
  req?: VextRequest;
}): VextRenderedHtml {
  const error = input.props.error as Record<string, unknown> | undefined;
  const locale = resolveFrontendLocale(
    input.i18n,
    input.assets.manifest.i18n.locales.map((entry) => entry.locale),
    input.req,
    input.options.locale,
  );
  input.options = {
    ...input.options,
    ...(input.i18n.enabled ? { locale: locale.locale } : {}),
  };
  const message =
    typeof error?.message === "string"
      ? error.message
      : input.status === 404
        ? "Not Found"
        : "Internal Server Error";
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    ...(input.options.headers ?? {}),
  };
  const payload = createRenderPayload(
    input.assets.manifest,
    input.page,
    input.props,
    {
      ...input.options,
      head: input.options.head ?? { title: `${input.status} ${message}` },
    },
    input.mode,
    input.seo,
    input.req,
  );
  applyLocaleHeaders(headers, locale);
  applyPageCachePolicy(headers, true);
  const documentPolicy = resolveDocumentPolicy({
    config: {
      render: {
        ssr: true,
        streaming: "buffered",
        fallback: "error",
        timeoutMs: 0,
        layout: true,
      },
    },
    options: input.options,
    req: input.req,
  });
  const html = renderDocument(input.assets.template, {
    page: input.page,
    manifest: input.assets.manifest,
    mediaManifest: input.assets.mediaManifest,
    i18n: input.i18n,
    head: payload.head,
    nonce: input.options.nonce,
    payload,
    bodyHtml: renderBuiltinErrorBody(input.status, message, error?.requestId),
    policy: documentPolicy,
  });

  return { html, status: input.status, headers, payload };
}

function renderBuiltinErrorBody(
  status: number,
  message: string,
  requestId: unknown,
): string {
  const requestIdHtml =
    typeof requestId === "string" && requestId
      ? `<p style="margin:16px 0 0;color:#5f6368;font-size:14px">Request ID: <code>${escapeHtml(requestId)}</code></p>`
      : "";
  return `<section style="min-height:60vh;display:grid;place-items:center;padding:48px 24px;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#202124"><div style="max-width:560px"><p style="margin:0 0 12px;color:#5f6368;font-size:14px;letter-spacing:.08em;text-transform:uppercase">${status}</p><h1 style="margin:0;font-size:40px;line-height:1.1;font-weight:700">${escapeHtml(message)}</h1>${requestIdHtml}<a href="/" style="display:inline-block;margin-top:28px;color:#0b57d0;text-decoration:none;font-weight:600">Back home</a></div></section>`;
}

function readRenderManifest(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
  mode: VextFrontendMode,
): VextFrontendRenderManifest {
  const manifestPath = path.join(config.outDir, "render-manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(
      `[vextjs] frontend render manifest is missing: ${path.relative(rootDir, manifestPath)}. Run "vext build" first.`,
    );
  }
  const manifest = JSON.parse(
    readFileSync(manifestPath, "utf-8"),
  ) as VextFrontendRenderManifest;
  if (mode === "production" && !manifest.routeAssets) {
    throw new Error(
      `[vextjs] frontend render-manifest.json is missing routeAssets. Run "vext build" again before starting production SSR.`,
    );
  }
  return manifest;
}

function readIndexHtml(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
): string {
  const indexPath = path.join(config.outDir, "index.html");
  if (!existsSync(indexPath)) {
    throw new Error(
      `[vextjs] frontend document is missing: ${path.relative(rootDir, indexPath)}. Run "vext build" first.`,
    );
  }
  return readFileSync(indexPath, "utf-8");
}

function readMediaManifest(
  config: ResolvedVextFrontendConfig,
): VextFrontendMediaManifest | undefined {
  const manifestPath = path.join(config.outDir, "media-manifest.json");
  if (!existsSync(manifestPath)) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf-8"));
  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { kind?: unknown }).kind !== "frontend-media-manifest"
  ) {
    throw new Error(
      '[vextjs] frontend media-manifest.json is invalid. Run "vext build" again.',
    );
  }
  return parsed as VextFrontendMediaManifest;
}

function resolveServerRendererPath(
  rootDir: string,
  config: ResolvedVextFrontendConfig,
  manifest: VextFrontendRenderManifest,
): string {
  const rendererPath = path.join(config.outDir, manifest.serverRenderer);
  if (!existsSync(rendererPath)) {
    throw new Error(
      `[vextjs] frontend server renderer is missing: ${path.relative(rootDir, rendererPath)}. Run "vext build" first.`,
    );
  }
  return rendererPath;
}

function readServerRenderer(
  rootDir: string,
  rendererPath: string,
  mode: VextFrontendMode,
): VextServerRendererModule {
  try {
    const resolved = require.resolve(rendererPath);
    if (mode === "development") {
      // The loader keeps replaced modules reachable through its children.
      evictModules(new Set([resolved]));
    }
    return require(resolved) as VextServerRendererModule;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `[vextjs] failed to load frontend server renderer ${path.relative(rootDir, rendererPath)}: ${message}`,
    );
  }
}

function assertPageExists(
  page: string,
  manifest: VextFrontendRenderManifest,
): void {
  if (pageExists(page, manifest)) return;
  throw new Error(
    `[vextjs] frontend page "${page}" was not found in render-manifest.json.`,
  );
}

function pageExists(
  page: string,
  manifest: VextFrontendRenderManifest,
): boolean {
  const entries = [...manifest.pages, ...manifest.errorPages];
  if (entries.length === 0) return true;
  return entries.some((entry) => entry.id === page);
}

function renderDocument(
  template: string,
  input: {
    page: string;
    manifest: VextFrontendRenderManifest;
    mediaManifest?: VextFrontendMediaManifest;
    i18n: ResolvedVextFrontendConfig["i18n"];
    head?: VextRenderHeadOptions;
    headHtml?: string;
    nonce?: string;
    payload: VextRenderPayload;
    bodyHtml: string;
    policy: VextDocumentPolicy;
  },
): string {
  const payloadJson = serializeJsonForHtml(input.payload);
  let html = template;
  const renderedTitle = replaceDocumentTitle(html, input.head?.title);
  html = renderedTitle.html;
  const headHtml = [
    renderRoutePreloads(input.manifest, input.page),
    renderMediaHead(input.mediaManifest),
    renderHead(input.head, renderedTitle.replaced),
    input.headHtml,
  ]
    .filter(Boolean)
    .join("\n");
  html = renderDocumentLang(html, input.i18n, input.payload.options.locale);

  html = html.replace(
    /<div\s+id=["']root["'][^>]*data-vext-root[^>]*><\/div>/iu,
    `<div id="root" data-vext-root data-vext-page="${escapeAttribute(input.page)}">${input.bodyHtml}</div>`,
  );

  html = html.replace(
    /(<script\s+type=["']application\/json["']\s+id=["']__VEXT_DATA__["']\s+data-vext-data[^>]*>)([\s\S]*?)(<\/script>)/iu,
    `$1${payloadJson}$3`,
  );

  if (headHtml && html.includes("</head>")) {
    html = html.replace("</head>", `${headHtml}\n</head>`);
  }

  if (input.nonce) {
    html = addNonceToVextScripts(html, input.nonce);
  }

  return applyDocumentPolicy(html, input.policy);
}

function renderDocumentLang(
  html: string,
  i18n: ResolvedVextFrontendConfig["i18n"],
  locale: string | undefined,
): string {
  const markedHtmlLang =
    /<html\b([^>]*?)\slang=(["'])[^"']*\2([^>]*?\sdata-vext-lang(?:=(["'])[^"']*\4)?[^>]*)>/iu;
  const htmlLangAttribute = /<html\b([^>]*?)\slang=(["'])[^"']*\2([^>]*)>/iu;
  const htmlWithoutLang = /<html\b((?:(?!\slang=)[^>])*)>/iu;
  const tokenLangAttribute = /\s+lang=(["'])\{vext\.lang\}\1/giu;

  if (!i18n.htmlLang) {
    return html
      .replace(markedHtmlLang, "<html$1$3>")
      .replace(tokenLangAttribute, "")
      .replace(/\s+data-vext-lang(?:=(["'])[^"']*\1)?/giu, "")
      .replaceAll("{vext.lang}", "");
  }

  const resolvedLang =
    locale && locale.length > 0
      ? locale
      : i18n.defaultLocale === "inherit"
        ? ""
        : i18n.defaultLocale;
  const langAttribute = escapeAttribute(resolvedLang);
  return html
    .replace(markedHtmlLang, `<html$1 lang="${langAttribute}"$3>`)
    .replace(htmlLangAttribute, `<html$1 lang="${langAttribute}"$3>`)
    .replace(htmlWithoutLang, `<html lang="${langAttribute}"$1>`)
    .replace(tokenLangAttribute, ` lang="${langAttribute}"`)
    .replace(/\s+data-vext-lang(?:=(["'])[^"']*\1)?/giu, "")
    .replaceAll("{vext.lang}", langAttribute);
}

function addNonceToVextScripts(html: string, nonce: string): string {
  return html.replace(
    /<script\b(?=[^>]*\bdata-vext-(?:data|entry|media)\b)(?![^>]*\bnonce=)([^>]*)>/giu,
    `<script$1 nonce="${escapeAttribute(nonce)}">`,
  );
}

function renderMediaHead(
  manifest: VextFrontendMediaManifest | undefined,
): string {
  if (!manifest) return "";
  const fontPreloads = manifest.fonts
    .filter((font) => font.preload)
    .map(
      (font) =>
        `<link rel="preload" href="${escapeAttribute(font.src)}" as="font" type="font/woff2" crossorigin="anonymous" integrity="${escapeAttribute(font.integrity)}" data-vext-font-preload>`,
    );
  const fontRules = manifest.fonts.map((font) => {
    const descriptors = [
      `font-family:${escapeCssString(font.family)}`,
      `src:url(${escapeCssUrl(font.src)}) format(\"woff2\")`,
      `font-weight:${escapeCssString(font.weight)}`,
      `font-style:${escapeCssString(font.style)}`,
      `font-display:${escapeCssString(font.display)}`,
      font.unicodeRange
        ? `unicode-range:${escapeCssString(font.unicodeRange)}`
        : undefined,
      font.fallback.sizeAdjust
        ? `size-adjust:${escapeCssString(font.fallback.sizeAdjust)}`
        : undefined,
      font.fallback.ascentOverride
        ? `ascent-override:${escapeCssString(font.fallback.ascentOverride)}`
        : undefined,
      font.fallback.descentOverride
        ? `descent-override:${escapeCssString(font.fallback.descentOverride)}`
        : undefined,
      font.fallback.lineGapOverride
        ? `line-gap-override:${escapeCssString(font.fallback.lineGapOverride)}`
        : undefined,
    ]
      .filter(Boolean)
      .join(";");
    return `@font-face{${descriptors}}`;
  });
  const fallbackRules = manifest.fonts.map(
    (font) =>
      `:root{--vext-font-${font.id.slice(0, 12)}:${escapeCssString(font.family)},${escapeCssString(font.fallback.family)}}`,
  );
  const style =
    fontRules.length > 0
      ? `<style id="__VEXT_MEDIA_FONTS__" data-vext-media-fonts>${fontRules.concat(fallbackRules).join("")}</style>`
      : "";
  const data = `<script type="application/json" id="${VEXT_MEDIA_MANIFEST_SCRIPT_ID}" data-vext-media>${serializeJsonForHtml(manifest)}</script>`;
  return [...fontPreloads, style, data].filter(Boolean).join("\n");
}

function extractReactPreloads(rendered: { html?: string; head?: string }): {
  html?: string;
  head?: string;
} {
  let html = rendered.html ?? "";
  const preloads: string[] = [];
  const preload = /^<link\s+rel="preload"\s+as="image"[^>]*\/>/iu;
  let match: RegExpMatchArray | null;
  while ((match = html.match(preload))) {
    preloads.push(match[0]);
    html = html.slice(match[0].length);
  }
  const head = [rendered.head, ...preloads].filter(Boolean).join("\n");
  return {
    html: rendered.html === undefined ? undefined : html,
    head: head || undefined,
  };
}

function escapeCssString(value: string): string {
  return `"${escapeCssValue(value)}"`;
}

function escapeCssUrl(value: string): string {
  return `"${escapeCssValue(value).replaceAll(")", "\\)")}"`;
}

function escapeCssValue(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\a ")
    .replaceAll("\r", "\\d ");
}

function renderRoutePreloads(
  manifest: VextFrontendRenderManifest,
  page: string,
): string {
  const route = manifest.routeAssets?.routes.find((item) => item.page === page);
  if (!route) return "";
  return route.scripts
    .map(
      (href) =>
        `<link rel="modulepreload" href="${escapeAttribute(href)}" data-vext-route-preload>`,
    )
    .join("\n");
}

function replaceDocumentTitle(
  html: string,
  title: string | undefined,
): { html: string; replaced: boolean } {
  if (!title) return { html, replaced: false };
  const headPattern = /(<head\b[^>]*>)([\s\S]*?)(<\/head>)/iu;
  const headMatch = headPattern.exec(html);
  if (!headMatch) return { html, replaced: false };
  const titlePattern = /<title\b([^>]*)>[\s\S]*?<\/title\s*>/iu;
  if (!titlePattern.test(headMatch[2] ?? "")) {
    return { html, replaced: false };
  }
  const nextHead = (headMatch[2] ?? "").replace(
    titlePattern,
    (_match, attributes: string) =>
      `<title${attributes}>${escapeHtml(title)}</title>`,
  );
  return {
    html: html.replace(
      headPattern,
      () => `${headMatch[1] ?? ""}${nextHead}${headMatch[3] ?? ""}`,
    ),
    replaced: true,
  };
}

function renderHead(
  head: VextRenderHeadOptions | undefined,
  omitTitle = false,
): string {
  if (!head) return "";
  const tags: string[] = [];
  if (head.title && !omitTitle) {
    tags.push(
      `<title data-vext-managed-head="title">${escapeHtml(head.title)}</title>`,
    );
  }
  if (head.description) {
    tags.push(
      `<meta name="description" content="${escapeAttribute(head.description)}" data-vext-managed-head="meta:name:description">`,
    );
  }
  for (const [name, content] of Object.entries(head.meta ?? {})) {
    tags.push(
      `<meta name="${escapeAttribute(name)}" content="${escapeAttribute(content)}" data-vext-managed-head="meta:name:${escapeAttribute(name)}">`,
    );
  }
  for (const entry of head.nameMeta ?? []) {
    tags.push(
      `<meta name="${escapeAttribute(entry.name)}" content="${escapeAttribute(entry.content)}" data-vext-managed-head="meta:name:${escapeAttribute(entry.name)}">`,
    );
  }
  for (const [property, content] of Object.entries(head.properties ?? {})) {
    tags.push(
      `<meta property="${escapeAttribute(property)}" content="${escapeAttribute(content)}" data-vext-managed-head="meta:property:${escapeAttribute(property)}">`,
    );
  }
  for (const entry of head.propertyMeta ?? []) {
    tags.push(
      `<meta property="${escapeAttribute(entry.property)}" content="${escapeAttribute(entry.content)}" data-vext-managed-head="meta:property:${escapeAttribute(entry.property)}">`,
    );
  }
  for (const attrs of head.links ?? []) {
    const renderedAttrs = Object.entries(attrs)
      .map(
        ([name, value]) =>
          `${escapeAttribute(name)}="${escapeAttribute(value)}"`,
      )
      .join(" ");
    tags.push(
      `<link ${renderedAttrs} data-vext-managed-head="link:${escapeAttribute(attrs.rel ?? "link")}">`,
    );
  }
  if (head.jsonLd !== undefined) {
    tags.push(
      `<script type="application/ld+json" data-vext-managed-head="json-ld">${serializeJsonForHtml(head.jsonLd)}</script>`,
    );
  }
  return tags.join("\n");
}

function sanitizeRenderOptions(options: VextRenderOptions): VextRenderOptions {
  const { headers: _headers, nonce: _nonce, ...safeOptions } = options;
  return safeOptions;
}

function resolveErrorStatus(
  errorOrStatus: Error | number | string | undefined,
  currentStatus: number | undefined,
): number {
  if (typeof errorOrStatus === "number") return errorOrStatus;
  if (typeof errorOrStatus === "string") {
    const parsed = Number.parseInt(errorOrStatus, 10);
    return Number.isNaN(parsed) ? (currentStatus ?? 500) : parsed;
  }
  if (errorOrStatus && typeof errorOrStatus === "object") {
    const maybeStatus =
      (errorOrStatus as Error & { status?: unknown; statusCode?: unknown })
        .status ??
      (errorOrStatus as Error & { status?: unknown; statusCode?: unknown })
        .statusCode;
    if (typeof maybeStatus === "number") return maybeStatus;
  }
  return currentStatus && currentStatus >= 400 ? currentStatus : 500;
}

function serializeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, (char) => {
    switch (char) {
      case "<":
        return "\\u003c";
      case ">":
        return "\\u003e";
      case "&":
        return "\\u0026";
      case "\u2028":
        return "\\u2028";
      case "\u2029":
        return "\\u2029";
      default:
        return char;
    }
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/"/gu, "&quot;");
}
