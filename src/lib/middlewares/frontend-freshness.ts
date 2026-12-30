import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRouteFreshnessIdentity } from "../../frontend/contract/schema-ir.js";
import type {
  VextFrontendMode,
  VextFrontendUserConfig,
  VextRouteFreshnessIdentity,
} from "../../frontend/contract/types.js";
import {
  createFreshnessKeyDigest,
  getFrontendFreshnessStore,
  type VextFrontendFreshnessEntry,
  type VextFrontendFreshnessKey,
  type VextFrontendFreshnessResponse,
} from "../../frontend/runtime/freshness.js";
import { resolveFrontendConfig } from "../../frontend/tooling/config-resolver.js";
import { resolveFrontendLocale } from "../../frontend/runtime/locale-resolution.js";
import {
  captureDevRender,
  finishDevRender,
  isCurrentDevReplay,
} from "../../frontend/runtime/dev-render-intent.js";
import type { RouteOptions } from "../../types/app.js";
import type { VextHeaders } from "../../types/headers.js";
import type { VextMiddleware } from "../../types/middleware.js";
import type { VextRequest } from "../../types/request.js";
import type {
  VextFrontendRenderCapture,
  VextResponse,
} from "../../types/response.js";

export interface CreateFrontendFreshnessMiddlewareOptions {
  rootDir: string;
  config: VextFrontendUserConfig | undefined;
  mode: VextFrontendMode;
  cacheNamespace?: string;
}

/**
 * Makes RouteOptions.frontend the sole policy input for runtime freshness.
 * Route/cache and frontend/page concerns intentionally remain separate: this
 * store owns only public render payloads, then replays them through the
 * current renderer for document versus page-envelope negotiation.
 */
export function buildFrontendFreshnessMiddleware(
  routeOptions: RouteOptions | undefined,
  options: CreateFrontendFreshnessMiddlewareOptions,
): VextMiddleware | undefined {
  const freshness = createRouteFreshnessIdentity(routeOptions);
  if (freshness.mode === "dynamic") return undefined;

  const store = getFrontendFreshnessStore(options.rootDir);
  const config = resolveFrontendConfig(options.config, {
    rootDir: options.rootDir,
    mode: options.mode,
  });
  return async (req, res, next) => {
    const identity = resolveFrontendBuildIdentity(options);
    const locale = resolveFrontendLocale(config.i18n, identity.locales, req);
    if (!isCacheableRequest(req) || isPrivateRequest(req) || locale.noStore) {
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Vext-Freshness", "bypass");
      await next();
      return;
    }

    const key = createRequestKey(
      req,
      freshness,
      options.cacheNamespace
        ? JSON.stringify([identity.buildId, options.cacheNamespace])
        : identity.buildId,
      locale.locale,
    );
    const read = await store.read(key);
    if (
      read.state === "fresh" &&
      read.entry &&
      isCurrentDevReplay(res, read.entry.response.payload)
    ) {
      replay(res, read.entry, freshness, "hit");
      await finishDevRender(res);
      return;
    }

    if (
      read.state === "stale" &&
      read.entry &&
      isCurrentDevReplay(res, read.entry.response.payload)
    ) {
      replay(res, read.entry, freshness, "stale");
      await finishDevRender(res);
      void store
        .singleFlight(key, async () => {
          const captured = await captureRouteRender(
            res,
            next,
            key.locale,
            config.i18n.enabled,
          );
          if (!captured) return undefined;
          return store.write({
            key,
            tags: freshness.tags ?? [],
            ttlMs: freshnessTtlMs(freshness),
            response: captured,
          });
        })
        .catch(() => undefined);
      return;
    }

    const result = await store.singleFlight(key, async () => {
      const captured = await captureRouteRender(
        res,
        next,
        key.locale,
        config.i18n.enabled,
      );
      if (!captured) return undefined;
      return store.write({
        key,
        tags: freshness.tags ?? [],
        ttlMs: freshnessTtlMs(freshness),
        response: captured,
      });
    });
    if (result.value) {
      replay(res, result.value, freshness, result.leader ? "miss" : "hit");
      await finishDevRender(res);
      return;
    }

    // A route using this policy is not required to call res.render(). Preserve
    // ordinary route behavior, including JSON/file responses, without storing
    // a synthetic cache entry.
    if (!result.leader && !res._isSent()) {
      await next();
    }
  };
}

function isCacheableRequest(req: VextRequest): boolean {
  return req.method === "GET" || req.method === "HEAD";
}

function isPrivateRequest(req: VextRequest): boolean {
  return Boolean(req.auth?.isAuthenticated || req.session);
}

function createRequestKey(
  req: VextRequest,
  freshness: VextRouteFreshnessIdentity,
  buildId: string,
  locale: string,
): VextFrontendFreshnessKey {
  return {
    route: req.route || req.path,
    path: req.path,
    query: Object.fromEntries(
      Object.entries(req.query).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    ),
    locale,
    buildId,
    partition: "public",
    policy: {
      mode: freshness.mode,
      ...(freshness.revalidate !== undefined
        ? { revalidate: freshness.revalidate }
        : {}),
      ...(freshness.clientOnly ? { clientOnly: true } : {}),
      ...(freshness.hydration ? { hydration: freshness.hydration } : {}),
      ...(freshness.seo ? { seo: freshness.seo } : {}),
    },
  };
}

function resolveFrontendBuildIdentity(
  options: CreateFrontendFreshnessMiddlewareOptions,
): { buildId: string; locales: string[] } {
  const config = resolveFrontendConfig(options.config, {
    rootDir: options.rootDir,
    mode: options.mode,
  });
  const manifestPath = path.join(config.outDir, "render-manifest.json");
  const fallback = { buildId: `unbuilt-${options.mode}`, locales: [] };
  if (!existsSync(manifestPath)) return fallback;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
      buildId?: unknown;
      i18n?: { locales?: Array<{ locale: string }> };
    };
    return {
      buildId:
        typeof manifest.buildId === "string" && manifest.buildId
          ? manifest.buildId
          : fallback.buildId,
      locales: [
        ...new Set((manifest.i18n?.locales ?? []).map((entry) => entry.locale)),
      ],
    };
  } catch {
    return fallback;
  }
}

function freshnessTtlMs(
  freshness: VextRouteFreshnessIdentity,
): number | undefined {
  return freshness.mode === "revalidate" && freshness.revalidate !== undefined
    ? freshness.revalidate * 1000
    : undefined;
}

async function captureRouteRender(
  res: VextResponse,
  next: () => Promise<void>,
  locale: string,
  i18nEnabled: boolean,
): Promise<VextFrontendFreshnessResponse | undefined> {
  const originalRender = res.render.bind(res);
  let captured: VextFrontendFreshnessResponse | undefined;
  const consume = (result: VextFrontendRenderCapture): void => {
    const payload = (
      result.payload as
        | {
            payload?: {
              options?: { locale?: string };
              cache?: { noStore?: boolean };
            };
          }
        | undefined
    )?.payload;
    const cacheControl = Object.entries(result.headers).find(
      ([name]) => name.toLowerCase() === "cache-control",
    )?.[1];
    if (
      result.status >= 400 ||
      payload?.cache?.noStore ||
      /(?:private|no-store)/i.test(String(cacheControl ?? "")) ||
      (i18nEnabled && payload?.options?.locale !== locale)
    ) {
      if (!res._isSent())
        res._renderCached?.(result.payload, result.status, {
          ...result.headers,
          "Cache-Control": "private, no-store",
          "X-Vext-Freshness": "bypass",
        });
      return;
    }
    captured = result;
  };
  res.render = (page, props, renderOptions): void => {
    if (captureDevRender(res, page, props, renderOptions, consume)) return;
    const result = res._captureFrontendRender?.(page, props, renderOptions);
    if (result) consume(result);
    else originalRender(page, props, renderOptions);
  };
  try {
    await next();
    await finishDevRender(res);
  } finally {
    res.render = originalRender;
  }
  return captured;
}

function replay(
  res: VextResponse,
  entry: VextFrontendFreshnessEntry,
  freshness: VextRouteFreshnessIdentity,
  state: "miss" | "hit" | "stale",
): void {
  const keyDigest = createFreshnessKeyDigest(entry.key);
  res._renderCached?.(
    entry.response.payload,
    entry.response.status,
    withFreshnessHeaders(entry.response.headers, freshness, state, keyDigest),
  );
}

function withFreshnessHeaders(
  headers: VextHeaders,
  freshness: VextRouteFreshnessIdentity,
  state: "miss" | "hit" | "stale",
  keyDigest: string,
): VextHeaders {
  return {
    ...headers,
    "Cache-Control":
      headers["Cache-Control"] ??
      (freshness.mode === "static"
        ? "public, max-age=0, must-revalidate"
        : `public, max-age=0, s-maxage=${freshness.revalidate ?? 0}, stale-while-revalidate=${freshness.revalidate ?? 0}`),
    "X-Vext-Freshness": state,
    "X-Vext-Freshness-Key": keyDigest,
  };
}
