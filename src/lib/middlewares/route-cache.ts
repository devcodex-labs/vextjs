/**
 * route-cache.ts — 路由级响应缓存中间件工厂
 *
 * 职责：
 *   1. normalizeCacheOptions：统一 false/number/object → RouteCacheOptions | null
 *   2. defaultCacheKey：默认 key 生成（method:path?sortedQuery|varyHeaders）
 *   3. buildRouteCacheMiddleware：构建路由级响应缓存中间件
 *
 * 设计：
 *   - 缓存中间件插入在路由级中间件之后、validate 之前
 *   - HIT：直接发送 response-cache-kit 结果（跳过 validate + handler）
 *   - MISS：注册 res._onSend 钩子，handler 执行 res.json() 时捕获原始 data
 *   - 204 / 非 JSON 响应不缓存
 *   - 空 key 跳过缓存
 *
 * @module lib/middlewares/route-cache
 * @see 15-route-cache.md §4（内部架构）
 */

import { hash } from "node:crypto";
import type { VextMiddleware } from "../../types/middleware.js";
import type { RouteCacheOptions } from "../../types/app.js";
import type { VextRequest } from "../../types/request.js";
import {
  finishDevRender,
  isCurrentDevReplay,
} from "../../frontend/runtime/dev-render-intent.js";
import type { VextInternalHooks } from "../../types/hooks.js";
import type { VextHeaders } from "../../types/headers.js";
import { findHeaderName, hasHeader, setHeader } from "../headers.js";
import {
  protectResponseCacheHeaders,
  type PrivateResponseCacheHeaders,
} from "../response-hooks.js";
import {
  VEXT_CACHEABLE_STATUSES,
  createResponseCacheHeaders,
  createVextLegacyKey,
  normalizeResponseCacheRequest,
} from "response-cache-kit";
import type {
  HeaderBag,
  ResponseCache,
  ResponseCacheHandleOptions,
  ResponseCacheKeyBuilder,
  ResponseCacheOriginResponse,
} from "response-cache-kit";

// ── normalizeCacheOptions ──────────────────────────────────────

/**
 * 统一路由级 cache 配置
 *
 * @param cache RouteOptions.cache 原始值
 * @param globalDefaultTtl 全局默认 TTL（来自 config.cache.defaultTtl）
 * @returns 规范化的 RouteCacheOptions | null（null 表示不缓存）
 *
 * 规则：
 *   - `undefined` → null（未配置，不缓存）
 *   - `false`     → null（显式禁用）
 *   - `0` 或负值  → null（数字简写禁用）
 *   - `number > 0` → { ttl: number }（数字简写）
 *   - `{ ttl, ... }` → 原样返回（对象形式）
 */
export function normalizeCacheOptions(
  cache: false | number | RouteCacheOptions | undefined,
  globalDefaultTtl?: number,
): RouteCacheOptions | null {
  if (cache === undefined || cache === false) {
    return null;
  }

  if (typeof cache === "number") {
    if (cache <= 0) return null;
    return { ttl: cache };
  }

  // 对象形式
  if (!cache.ttl && globalDefaultTtl && globalDefaultTtl > 0) {
    return { ...cache, ttl: globalDefaultTtl };
  }

  if (cache.ttl <= 0) {
    return null;
  }

  return cache;
}

// ── defaultCacheKey ────────────────────────────────────────────

/**
 * 默认缓存 key 生成
 *
 * 格式: `JSON.stringify(["v2", method, path, queryTuples, varyTuples])`
 *
 * 设计原则:
 *   1. method + path 天然区分不同路由和动态参数
 *      (req.path = '/users/42' 而非 '/users/:id')
 *   2. query 参数排序确保 ?a=1&b=2 ≡ ?b=2&a=1
 *   3. vary headers 区分同路径不同语言/编码
 *   4. 不含 auth/cookie → 安全默认
 *
 * v2 tuple keeps names, values, and multi-value boundaries distinct while
 * isolating entries from the legacy delimiter-based key space.
 */
export function defaultCacheKey(
  req: VextRequest,
  vary: string[] | "*" = [],
): string {
  const queryTuples = Object.keys(req.query)
    .sort()
    .map((name) => [name, req.query[name] ?? ""] as const);
  let varyTuples: Array<readonly [string, string[]]> = [];
  if (vary === "*" || vary.length > 0) {
    const varyNames = [
      ...new Set(
        (vary === "*" ? Object.keys(req.headers) : vary).map((name) =>
          name.toLowerCase(),
        ),
      ),
    ].sort();
    const normalizedHeaders = new Map<string, string[]>();
    for (const [rawName, rawValue] of Object.entries(req.headers)) {
      const values = Array.isArray(rawValue)
        ? rawValue.map(String)
        : rawValue === undefined
          ? []
          : [String(rawValue)];
      normalizedHeaders.set(rawName.toLowerCase(), values);
    }
    varyTuples = varyNames.map(
      (name) => [name, normalizedHeaders.get(name) ?? []] as const,
    );
  }

  return JSON.stringify([
    "v2",
    req.method.toUpperCase(),
    req.path,
    queryTuples,
    varyTuples,
  ]);
}

// ── buildRouteCacheMiddleware ──────────────────────────────────

/**
 * 构建路由级响应缓存中间件
 *
 * @param cacheOpts 规范化后的缓存配置（null 时返回 null，不构建中间件）
 * @param getResponseCache 延迟获取 ResponseCache 实例（避免在路由注册时实例尚未就绪）
 * @returns VextMiddleware | null
 */
export function buildRouteCacheMiddleware(
  cacheOpts: RouteCacheOptions | null,
  getResponseCache: () => ResponseCache,
  hooks?: VextInternalHooks,
  managed?: { namespace: string; privateResponse: boolean },
): VextMiddleware | null {
  if (!cacheOpts) return null;

  const {
    ttl,
    key: keyFn,
    condition,
    vary = [],
    cacheControl = true,
    partitionKey,
    allowAuthorizationCache = false,
    allowCookieCache = false,
  } = cacheOpts;

  const cacheMiddleware: VextMiddleware = async (req, res, next) => {
    const privateResponse = managed?.privateResponse
      ? protectResponseCacheHeaders(res)
      : undefined;

    const auth = privateResponse ? req.auth : undefined;
    const identity =
      privateResponse && auth?.isAuthenticated
        ? auth.subject || auth.userId
        : undefined;
    const unpartitionedPrivate = privateResponse !== undefined && !identity;
    // ── condition 检查 ───────────────────────────────────
    if (condition && !condition(req)) {
      return skipCache(req, res, next, hooks);
    }

    // ── 生成缓存 key ────────────────────────────────────
    const baseKey =
      typeof keyFn === "function"
        ? keyFn(req)
        : typeof keyFn === "string"
          ? keyFn
          : defaultCacheKey(req, vary);

    // 空 key 跳过缓存
    if (!baseKey) {
      hooks?.emitSafeSync("cache:miss", {
        req,
        route: req.route,
        state: "skipped",
      });
      await next();
      return;
    }

    const effectivePartition = resolvePartitionKey(req, partitionKey);
    // Check after all application callbacks, which may change request state.
    const requestAllowsCache = isCacheableRequest(
      req,
      identity || effectivePartition,
      allowAuthorizationCache,
      allowCookieCache,
      unpartitionedPrivate,
    );
    if (managed && !requestAllowsCache) {
      return skipCache(req, res, next, hooks);
    }
    // Preserve method/path and verified identity even when a custom key is shared
    // across routes or callers. The tuple digest keeps raw vary/key inputs out of stores and hooks.
    const cacheKey = managed
      ? hash(
          "sha256",
          JSON.stringify([
            managed.namespace,
            req.method.toUpperCase(),
            req.path,
            baseKey,
            keyFn !== undefined ? defaultCacheKey(req, vary) : null,
            effectivePartition,
            identity && auth
              ? [
                  auth?.provider,
                  auth?.scheme,
                  auth?.subject,
                  auth?.userId,
                  auth.roles.length < 2 ? auth.roles : [...auth.roles].sort(),
                  auth.scopes.length < 2
                    ? auth.scopes
                    : [...auth.scopes].sort(),
                ]
              : null,
          ]),
          "hex",
        )
      : baseKey;
    const request = normalizeResponseCacheRequest({
      method: req.method,
      url: req.url || req.path,
      headers: req.headers,
      partitionKey: managed
        ? identity || effectivePartition
          ? "managed"
          : undefined
        : effectivePartition,
    });
    const handleOptions = createHandleOptions(
      cacheOpts,
      managed
        ? () => cacheKey
        : keyFn !== undefined
          ? createVextCustomKeyBuilder(cacheKey)
          : createVextLegacyKey,
    );
    const responseCache = getResponseCache();

    res.setHeader("X-Cache", "MISS");
    hooks?.emitSafeSync("cache:miss", {
      req,
      route: req.route,
      key: cacheKey,
      state: "miss",
    });

    let result: Awaited<ReturnType<ResponseCache["handle"]>>;
    let ranOrigin = false;
    try {
      result = await responseCache.handle(
        request,
        () => {
          ranOrigin = true;
          if (privateResponse) privateResponse.captureOrigin = true;
          return captureOrigin(req, res, next, {
            requestAllowsCache,
            ttl,
            cacheControl,
            hooks,
            cacheKey,
            privateResponse,
          });
        },
        handleOptions,
      );
    } catch (error) {
      hooks?.emitSafeSync("cache:error", {
        req,
        route: req.route,
        key: cacheKey,
        state: "error",
        error,
      });
      throw error;
    }

    if (
      managed &&
      result.metadata.state === "deduped" &&
      !result.metadata.stored
    ) {
      // A sibling's Set-Cookie, pending Session, private response or other
      // non-stored result is not safe to replay to this request.
      if (!ranOrigin) await next();
      return;
    }
    if (
      result.metadata.state === "hit" ||
      result.metadata.state === "deduped"
    ) {
      if (!isCurrentDevReplay(res, result.body)) {
        if (!ranOrigin) await skipCache(req, res, next, hooks);
        return;
      }
      hooks?.emitSafeSync("cache:hit", {
        req,
        route: req.route,
        key: cacheKey,
        state: result.metadata.state,
        metadata: result.metadata,
      });
      const headers = createVextHeaders(
        result,
        cacheControl && !privateResponse,
      );
      for (const [name, value] of Object.entries(headers)) {
        res.setHeader(name, value);
      }
      if (isRenderCacheHit(result.body)) {
        sendCachedRender(res, result.body, result.status, headers);
        await finishDevRender(res);
        return;
      }
      if (isLegacyHtmlCacheHit(result.body, headers)) {
        sendCachedHtml(res, String(result.body), result.status, headers);
        return;
      }
      res.json(result.body, result.status);
    }
  };

  return cacheMiddleware;
}

function skipCache(
  req: VextRequest,
  res: Parameters<VextMiddleware>[1],
  next: () => Promise<void>,
  hooks?: VextInternalHooks,
): Promise<void> {
  res.setHeader("X-Cache", "MISS");
  hooks?.emitSafeSync("cache:miss", {
    req,
    route: req.route,
    state: "skipped",
  });
  return next();
}

function createHandleOptions(
  cacheOpts: RouteCacheOptions,
  keyBuilder: ResponseCacheKeyBuilder,
): ResponseCacheHandleOptions {
  const options: ResponseCacheHandleOptions = {
    ttl: cacheOpts.ttl,
    vary: cacheOpts.vary ?? [],
    tags: cacheOpts.tags ?? [],
    cacheableStatuses: VEXT_CACHEABLE_STATUSES,
    allowAuthorizationCache: cacheOpts.allowAuthorizationCache === true,
    keyBuilder,
  };

  return options;
}

function createVextCustomKeyBuilder(baseKey: string): ResponseCacheKeyBuilder {
  return (request, context) => {
    const parts = [baseKey];
    if (request.partitionKey) {
      parts.push(`partition=${request.partitionKey}`);
    }

    const headers = normalizeRequestHeaders(request.headers);
    for (const rawName of context.vary) {
      const name = rawName.toLowerCase();
      const value = headers[name];
      if (value !== undefined) {
        parts.push(`${name}=${value}`);
      }
    }

    return parts.join("|");
  };
}

function captureOrigin(
  req: VextRequest,
  res: Parameters<VextMiddleware>[1],
  next: () => Promise<void>,
  options: {
    requestAllowsCache: boolean;
    ttl: number;
    cacheControl: boolean;
    hooks?: VextInternalHooks;
    cacheKey: string;
    privateResponse?: PrivateResponseCacheHeaders;
  },
): Promise<ResponseCacheOriginResponse> {
  return new Promise<ResponseCacheOriginResponse>((resolve, reject) => {
    let settled = false;
    const previousOnSend = res._onSend;

    res._onSend = (data, statusCode, headers = {}) => {
      previousOnSend?.(data, statusCode, headers);

      // headers is the post-_onBeforeSend bag (includes Session Set-Cookie).
      // Mutate it so adapter replaceHeaders applies Cache-Control to the wire.
      const hasSetCookie = hasHeader(headers, "Set-Cookie");
      const hasPendingSessionCommit = res._sessionCommitPending === true;
      const responseHeaders = toCacheHeaderBag(headers);
      if (
        !options.requestAllowsCache ||
        hasSetCookie ||
        hasPendingSessionCommit
      ) {
        res.setHeader("Cache-Control", "no-store");
        setHeader(headers, "Cache-Control", "no-store");
        responseHeaders["Cache-Control"] = "no-store";
      } else if (options.privateResponse) {
        const prior = options.privateResponse.originCacheControl;
        if (prior) {
          setHeader(responseHeaders, "Cache-Control", prior);
        } else {
          const header = findHeaderName(responseHeaders, "Cache-Control");
          if (header) delete responseHeaders[header];
        }
      } else if (
        options.cacheControl &&
        shouldSetMissCacheControl(statusCode, responseHeaders)
      ) {
        const value = `public, max-age=${Math.ceil(options.ttl / 1000)}`;
        res.setHeader("Cache-Control", value);
        setHeader(headers, "Cache-Control", value);
        responseHeaders["Cache-Control"] = value;
      }

      if (!settled) {
        options.hooks?.emitSafeSync("cache:write", {
          req,
          route: req.route,
          key: options.cacheKey,
          state: "write",
        });
        settled = true;
        resolve({ body: data, status: statusCode, headers: responseHeaders });
      }
    };

    next()
      .then(() => finishDevRender(res))
      .then(() => {
        if (!settled) {
          settled = true;
          resolve({
            body: undefined,
            status: res.statusCode,
            headers: { "Cache-Control": "no-store" },
          });
        }
      })
      .catch((error: unknown) => {
        if (!settled) {
          settled = true;
          reject(error);
          return;
        }
        reject(error);
      });
  });
}

function createVextHeaders(
  result: Parameters<typeof createResponseCacheHeaders>[0],
  cacheControl: boolean,
): HeaderBag {
  const headers: HeaderBag = {};
  for (const [name, value] of Object.entries(result.headers)) {
    const normalized = name.toLowerCase();
    if (normalized === "x-cache") continue;
    if (cacheControl && normalized === "cache-control") continue;
    headers[name] = value;
  }
  if (cacheControl) {
    Object.assign(
      headers,
      createResponseCacheHeaders(result, {
        cacheControl,
        cacheHeaderName: false,
      }),
    );
  }
  headers["X-Cache"] =
    result.metadata.state === "hit" || result.metadata.state === "deduped"
      ? "HIT"
      : "MISS";
  const cacheControlValue = headers["Cache-Control"];
  if (cacheControlValue) {
    headers["Cache-Control"] = cacheControlValue.replace(
      "public,max-age",
      "public, max-age",
    );
  }
  return headers;
}

function isRenderCacheHit(body: unknown): boolean {
  return isRecord(body) && body.__vextResponseKind === "render";
}

function sendCachedRender(
  res: Parameters<VextMiddleware>[1],
  payload: unknown,
  status: number,
  headers: HeaderBag,
): void {
  if (!res._renderCached) {
    throw new Error(
      "[vextjs] cached render response requires frontend renderer middleware. Ensure frontend render middleware is registered before route cache.",
    );
  }
  res._renderCached(payload, status, headers);
}

function isLegacyHtmlCacheHit(body: unknown, headers: HeaderBag): boolean {
  if (typeof body !== "string") return false;
  const contentType = getHeaderValue(headers, "Content-Type");
  return contentType.toLowerCase().includes("text/html");
}

function sendCachedHtml(
  res: Parameters<VextMiddleware>[1],
  html: string,
  status: number,
  headers: HeaderBag,
): void {
  if (res._sendHtml) {
    res._sendHtml(html, status, headers, "render");
    return;
  }

  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.text(html, status);
}

function getHeaderValue(headers: HeaderBag, name: string): string {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return String(value);
  }
  return "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolvePartitionKey(
  req: VextRequest,
  partitionKey: RouteCacheOptions["partitionKey"],
): string | undefined {
  if (typeof partitionKey === "function") {
    const value = partitionKey(req);
    return value == null || value === "" ? undefined : String(value);
  }
  return partitionKey;
}

function isCacheableRequest(
  req: VextRequest,
  partitionKey: string | undefined,
  allowAuthorizationCache: boolean,
  allowCookieCache: boolean,
  unpartitionedPrivate = false,
): boolean {
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;

  const cacheControl = req.headers["cache-control"];
  if (cacheControl) {
    for (const part of cacheControl.split(",")) {
      const token = part.trim().toLowerCase();
      if (token === "no-store" || token === "no-cache") return false;
    }
  }

  if (req.headers.authorization && !allowAuthorizationCache && !partitionKey) {
    return false;
  }

  if (
    unpartitionedPrivate &&
    (req.auth?.isAuthenticated || req.headers.authorization || req.session)
  ) {
    return false;
  }

  if (
    (!allowCookieCache || unpartitionedPrivate) &&
    hasHeader(req.headers as VextHeaders, "Cookie")
  ) {
    return false;
  }

  return true;
}

function shouldSetMissCacheControl(
  statusCode: number,
  headers: HeaderBag,
): boolean {
  if (!VEXT_CACHEABLE_STATUSES.includes(statusCode)) return false;
  if (hasHeader(headers, "Cache-Control")) return false;
  if (hasHeader(headers, "Set-Cookie")) return false;
  return true;
}

function toCacheHeaderBag(headers: VextHeaders): HeaderBag {
  const cacheHeaders: HeaderBag = {};
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === "set-cookie") continue;
    cacheHeaders[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return cacheHeaders;
}

function normalizeRequestHeaders(
  headers: Parameters<ResponseCacheKeyBuilder>[0]["headers"],
): HeaderBag {
  const normalized: HeaderBag = {};
  if (!headers) return normalized;

  if (typeof (headers as { forEach?: unknown }).forEach === "function") {
    (
      headers as {
        forEach(callback: (value: string, key: string) => void): void;
      }
    ).forEach((value, key) => {
      normalized[key.toLowerCase()] = String(value);
    });
    return normalized;
  }

  if (Symbol.iterator in Object(headers)) {
    for (const [key, value] of headers as Iterable<
      readonly [string, unknown]
    >) {
      if (value !== undefined && value !== null) {
        normalized[String(key).toLowerCase()] = String(value);
      }
    }
    return normalized;
  }

  for (const [key, value] of Object.entries(
    headers as Record<string, unknown>,
  )) {
    if (value !== undefined && value !== null) {
      normalized[key.toLowerCase()] = Array.isArray(value)
        ? value.join(", ")
        : String(value);
    }
  }
  return normalized;
}
