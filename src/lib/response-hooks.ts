import type {
  VextResponseBeforePatch,
  VextResponseKind,
} from "../types/hooks.js";
import type { VextResponse } from "../types/response.js";
import type { VextHeaders, VextHeaderValue } from "../types/headers.js";
import { isInternalHooks } from "./hooks.js";
import {
  appendHeader,
  cloneHeaders,
  findHeaderName,
  getHeader,
  mergeHeaders,
  setHeader,
} from "./headers.js";
import { fireRequestCloseHandlers } from "./request-close.js";

export interface ResponseSendState {
  kind: VextResponseKind;
  data?: unknown;
  status: number;
  headers: VextHeaders;
  requestId: string;
  startedAt: number;
  hideInternalErrors: boolean;
}

type EventEmitterLike = {
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  off?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void,
  ) => unknown;
  destroy?: (error?: Error) => unknown;
  destroyed?: boolean;
  writableEnded?: boolean;
  headersSent?: boolean;
  statusCode?: number;
  setHeader?: (name: string, value: number | string) => unknown;
  end?: (chunk?: string) => unknown;
  readableEnded?: boolean;
};

const responseCompletions = new WeakMap<VextResponse, Promise<void>>();
export interface PrivateResponseCacheHeaders {
  captureOrigin: boolean;
  originCacheControl?: string;
}

const PRIVATE_CACHE_CONTROL = "private, no-store";
const privateResponseCache = new WeakMap<
  VextResponse,
  PrivateResponseCacheHeaders
>();

type DeferredHeader = {
  headers: VextHeaders;
  name: string;
  previous: VextHeaderValue | undefined;
  appendedCookies?: string[];
};
const deferredHeaderWrites = new WeakMap<
  VextResponse,
  Map<string, DeferredHeader>
>();
const lateSendHeaders = new WeakMap<
  VextResponse,
  (headers: VextHeaders) => void
>();

export function setResponseHeader(
  res: VextResponse,
  headers: VextHeaders,
  name: string,
  value: VextHeaderValue,
): void {
  writeResponseHeader(res, headers, name, value, false);
}

export function appendResponseCookie(
  res: VextResponse,
  headers: VextHeaders,
  cookie: string,
): void {
  writeResponseHeader(res, headers, "Set-Cookie", cookie, true);
}

function writeResponseHeader(
  res: VextResponse,
  headers: VextHeaders,
  name: string,
  value: VextHeaderValue,
  appendCookie: boolean,
): void {
  const changes = deferredHeaderWrites.get(res);
  const key = name.toLowerCase();
  const write = changes?.get(key);
  const existing =
    changes && !write ? findHeaderName(headers, name) : undefined;
  const previous = existing === undefined ? undefined : headers[existing];
  if (appendCookie) appendHeader(headers, name, String(value));
  else setHeader(headers, name, value);
  if (!changes) return;

  // Record successful writes only. A replacement discards all earlier appends.
  if (write) {
    if (appendCookie) write.appendedCookies?.push(String(value));
    else write.appendedCookies = undefined;
  } else {
    changes.set(key, {
      headers,
      name: existing ?? name,
      previous,
      appendedCookies: appendCookie ? [String(value)] : undefined,
    });
  }
}

/** Run buffered send with the call-point headers, then apply later setters. */
export function deferResponseHeaders(res: VextResponse) {
  const changes = new Map<string, DeferredHeader>();
  const externalHeaders = new Set<string>();
  deferredHeaderWrites.set(res, changes);
  const cancel = () => {
    if (deferredHeaderWrites.get(res) === changes)
      deferredHeaderWrites.delete(res);
  };
  return {
    cancel,
    recordExternal(name: string) {
      const key = name.toLowerCase();
      if (!changes.has(key)) externalHeaders.add(key);
    },
    send<T>(send: (external?: ReadonlySet<string>) => T): T {
      cancel();
      // Custom adapters may manage their own immediately writable header buffer.
      const external = externalHeaders.size ? externalHeaders : undefined;
      if (!changes.size) return send(external);
      const late: VextHeaders = {};
      for (const { headers, name, previous } of changes.values()) {
        const value = getHeader(headers, name);
        if (value !== undefined) setHeader(late, name, value);
        if (previous === undefined) {
          const current = findHeaderName(headers, name);
          if (current !== undefined) delete headers[current];
        } else setHeader(headers, name, previous);
      }
      lateSendHeaders.set(res, (headers) => {
        for (const { name, appendedCookies } of changes.values()) {
          if (appendedCookies) {
            for (const cookie of appendedCookies)
              appendHeader(headers, name, cookie);
          } else {
            const value = getHeader(late, name);
            if (value !== undefined) setHeader(headers, name, value);
          }
        }
      });
      try {
        return send(external);
      } catch (error) {
        // A failed render can still reach the ordinary error sender.
        for (const { headers, name } of changes.values()) {
          const value = getHeader(late, name);
          if (value !== undefined) setHeader(headers, name, value);
        }
        throw error;
      } finally {
        lateSendHeaders.delete(res);
      }
    },
  };
}

/** Seal managed cache responses on the wire and preserve the origin policy for storage. */
export function protectResponseCacheHeaders(
  res: VextResponse,
): PrivateResponseCacheHeaders {
  const state: PrivateResponseCacheHeaders = { captureOrigin: false };
  privateResponseCache.set(res, state);
  const flush = res._flush;
  if (flush) {
    res._flush = () => {
      // Deferred adapters accept header writes while the onion chain unwinds.
      res.setHeader("Cache-Control", PRIVATE_CACHE_CONTROL);
      flush.call(res);
    };
  }
  return state;
}

export function beginResponseSend(
  res: VextResponse,
  payload: {
    kind: VextResponseKind;
    data?: unknown;
    status: number;
    headers: VextHeaders;
    wrapped: boolean;
    requestId: string;
  },
): ResponseSendState {
  const startedAt = performance.now();
  const hooks = isInternalHooks(res._hooks) ? res._hooks : undefined;
  const hasBeforeHook = hooks?.has("response:before") === true;
  const needsMutableHeaders = Boolean(res._onBeforeSend) || hasBeforeHook;
  // Response adapters already pass an owned header snapshot. A second clone is
  // needed only when an interceptor can mutate it.
  const nextHeaders = needsMutableHeaders
    ? cloneHeaders(payload.headers)
    : payload.headers;
  res._onBeforeSend?.(payload.kind, payload.data, payload.status, nextHeaders);

  const hookPayload = {
    ...payload,
    headers: nextHeaders,
  };
  const patch = (
    hasBeforeHook ? hooks!.emitSync("response:before", hookPayload) : undefined
  ) as VextResponseBeforePatch | undefined;

  if (patch?.headers) {
    mergeHeaders(nextHeaders, patch.headers);
  }

  const late = lateSendHeaders.get(res);
  if (late) {
    lateSendHeaders.delete(res);
    late(nextHeaders);
  }

  const privacy = privateResponseCache.get(res);
  if (privacy) {
    if (privacy.captureOrigin) {
      const origin = getHeader(nextHeaders, "Cache-Control");
      privacy.originCacheControl =
        (Array.isArray(origin) ? origin.join(", ") : origin) || undefined;
    }
    setHeader(nextHeaders, "Cache-Control", PRIVATE_CACHE_CONTROL);
  }

  return {
    kind: payload.kind,
    data: patch && "data" in patch ? patch.data : payload.data,
    status: patch?.status ?? payload.status,
    headers: nextHeaders,
    requestId: payload.requestId,
    startedAt,
    hideInternalErrors: res._hideInternalErrors ?? true,
  };
}

export function finishResponseSend(
  res: VextResponse,
  state: ResponseSendState,
): void {
  const hooks = isInternalHooks(res._hooks) ? res._hooks : undefined;
  if (hooks?.has("response:after")) {
    hooks.emitSafeSync("response:after", {
      kind: state.kind,
      status: state.status,
      headers: state.headers,
      requestId: state.requestId,
      durationMs: Math.round(performance.now() - state.startedAt),
    });
  }

  // Fire req.onClose exactly-once when the response has completed send.
  // Inject/testing paths may not emit host IncomingMessage 'close'.
  const closeToken = (res as VextResponse & { _closeToken?: object })
    ._closeToken;
  if (closeToken) {
    fireRequestCloseHandlers(closeToken);
  }
}

export function finishResponseSendAfterStreamSettlement(
  res: VextResponse,
  state: ResponseSendState,
  readable: NodeJS.ReadableStream,
  target?: EventEmitterLike,
): void {
  const completion = waitForStreamSettlement(readable, state, target).then(
    () => {
      finishResponseSend(res, state);
    },
  );
  responseCompletions.set(res, completion);
  void completion;
}

export async function waitForResponseSend(res: VextResponse): Promise<void> {
  await responseCompletions.get(res);
}

function waitForStreamSettlement(
  readable: NodeJS.ReadableStream,
  state: ResponseSendState,
  target?: EventEmitterLike,
): Promise<void> {
  const source = readable as EventEmitterLike;
  const observedTarget = target && hasOnce(target) ? target : undefined;
  const observedSource = hasOnce(source) ? source : undefined;

  return new Promise((resolve) => {
    if (!observedTarget && !observedSource) {
      queueMicrotask(resolve);
      return;
    }

    let responseSettled = false;
    let sourceSettled = !observedSource;
    type ListenerRegistration = {
      emitter: EventEmitterLike;
      event: string;
      listener: (...args: unknown[]) => void;
    };
    const targetListeners: ListenerRegistration[] = [];
    const sourceListeners: ListenerRegistration[] = [];

    const cleanup = (listeners: ListenerRegistration[]) => {
      for (const item of listeners) {
        removeListener(item.emitter, item.event, item.listener);
      }
      listeners.length = 0;
    };

    const settleResponse = () => {
      if (responseSettled) return;
      responseSettled = true;
      cleanup(targetListeners);
      if (sourceSettled) cleanup(sourceListeners);
      resolve();
    };

    const settleSource = () => {
      if (sourceSettled) return;
      sourceSettled = true;
      cleanup(sourceListeners);
      if (!observedTarget) settleResponse();
    };

    const failSource = (error?: unknown) => {
      // The source error is already observed here. Closing the response target
      // with the same Error can re-emit it through an underlying socket.
      if (!responseSettled) {
        if (!writeStreamFailureResponse(observedTarget, state, error)) {
          destroyTarget(observedTarget);
        }
      }
      settleSource();
      settleResponse();
    };

    const stopSource = () => {
      if (!observedSource || sourceSettled) return;
      if (observedSource.readableEnded || observedSource.destroyed) {
        settleSource();
        return;
      }
      try {
        observedSource.destroy?.();
      } catch {
        settleSource();
      }
    };

    const settleTarget = () => {
      stopSource();
      settleResponse();
    };

    const failTarget = () => {
      stopSource();
      destroyTarget(observedTarget);
      settleResponse();
    };

    const on = (
      listeners: ListenerRegistration[],
      emitter: EventEmitterLike,
      event: string,
      listener: (...args: unknown[]) => void,
    ) => {
      emitter.once?.(event, listener);
      listeners.push({ emitter, event, listener });
    };

    if (observedTarget) {
      on(targetListeners, observedTarget, "finish", settleTarget);
      on(targetListeners, observedTarget, "close", settleTarget);
      on(targetListeners, observedTarget, "error", failTarget);
      if (observedTarget.writableEnded || observedTarget.destroyed) {
        queueMicrotask(settleTarget);
      }
    }

    if (observedSource) {
      on(sourceListeners, observedSource, "end", settleSource);
      on(sourceListeners, observedSource, "close", settleSource);
      on(sourceListeners, observedSource, "error", failSource);
      if (observedSource.readableEnded || observedSource.destroyed) {
        queueMicrotask(settleSource);
      }
    }
  });
}

function hasOnce(value: EventEmitterLike): boolean {
  return typeof value.once === "function";
}

function removeListener(
  emitter: EventEmitterLike,
  event: string,
  listener: (...args: unknown[]) => void,
): void {
  if (typeof emitter.off === "function") {
    emitter.off(event, listener);
    return;
  }
  emitter.removeListener?.(event, listener);
}

function destroyTarget(target: EventEmitterLike | undefined) {
  if (!target || typeof target.destroy !== "function") return;
  if (target.destroyed || target.writableEnded) return;
  target.destroy();
}

function writeStreamFailureResponse(
  target: EventEmitterLike | undefined,
  state: ResponseSendState,
  error: unknown,
): boolean {
  if (!target || typeof target.end !== "function") return false;
  if (target.headersSent || target.writableEnded || target.destroyed) {
    return false;
  }
  const body = createStreamFailureBody(error, {
    requestId: state.requestId,
    hideInternalErrors: state.hideInternalErrors,
  });
  target.statusCode = 500;
  target.setHeader?.("Content-Type", "application/json; charset=utf-8");
  target.setHeader?.("Content-Length", Buffer.byteLength(body));
  target.end(body);
  return true;
}

export function createStreamFailureBody(
  error: unknown,
  options: { requestId?: string; hideInternalErrors?: boolean } = {},
): string {
  const message =
    (options.hideInternalErrors ?? true)
      ? "Internal Server Error"
      : error instanceof Error && error.message
        ? error.message
        : "Stream response failed";
  return JSON.stringify({
    code: 500,
    message,
    ...(options.requestId ? { requestId: options.requestId } : {}),
  });
}
