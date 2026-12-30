import type { VextRequest } from "../../types/request.js";
import type { VextMiddleware } from "../../types/middleware.js";
import type {
  VextFrontendRenderCapture,
  VextRenderOptions,
  VextResponse,
} from "../../types/response.js";

import { deferResponseHeaders } from "../../lib/response-hooks.js";

interface RenderIntent {
  started: boolean;
  headers?: ReturnType<typeof deferResponseHeaders>;
  complete(): Promise<void>;
}

const pending = new WeakMap<VextResponse, RenderIntent>();
const protectedResponses = new WeakSet<VextResponse>();
const captures = new WeakMap<
  VextResponse,
  (
    page: string,
    props: Record<string, unknown> | undefined,
    options: VextRenderOptions | undefined,
    consume: (result: VextFrontendRenderCapture) => void,
  ) => void
>();
const replayGuards = new WeakMap<VextResponse, (entry: unknown) => boolean>();

export function registerDevReplayGuard(
  res: VextResponse,
  current: (entry: unknown) => boolean,
): void {
  replayGuards.set(res, current);
}

export function isCurrentDevReplay(res: VextResponse, entry: unknown): boolean {
  return replayGuards.get(res)?.(entry) ?? true;
}

export function registerDevRenderCapture(
  res: VextResponse,
  capture: NonNullable<ReturnType<typeof captures.get>>,
): void {
  captures.set(res, capture);
}

export function captureDevRender(
  res: VextResponse,
  ...args: Parameters<NonNullable<ReturnType<typeof captures.get>>>
): boolean {
  const capture = captures.get(res);
  capture?.(...args);
  return Boolean(capture);
}

export function hasDevRenderIntent(res: VextResponse): boolean {
  return pending.has(res);
}

export function deferDevRender<T>(
  req: VextRequest,
  res: VextResponse,
  prepare: Promise<T>,
  render: (
    prepared: T,
    externalHeaders?: ReadonlySet<string>,
  ) => void | Promise<void>,
  capture = false,
  buffered = false,
): void {
  if (pending.has(res) || (!capture && res._isSent())) return;
  if (!capture && !protectedResponses.has(res)) {
    protectedResponses.add(res);
    const setHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) => {
      const result = setHeader(name, value);
      pending.get(res)?.headers?.recordExternal(name);
      return result;
    };
    // A deferred render still owns the first terminal call. Cancellation
    // leaves the original timeout/error response paths free to send.
    for (const name of [
      "json",
      "rawJson",
      "text",
      "redirect",
      "stream",
      "download",
      "_sendHtml",
    ] as const) {
      const original = res[name];
      if (typeof original !== "function") continue;
      Object.defineProperty(res, name, {
        configurable: true,
        writable: true,
        value: (...args: unknown[]) => {
          if (!pending.has(res) || req.signal.aborted)
            Reflect.apply(original, res, args);
        },
      });
    }
  }
  // Observe rejection even if the handler subsequently fails or disconnects.
  void prepare.catch(() => {});
  const headers = buffered ? deferResponseHeaders(res) : undefined;
  const intent: RenderIntent = {
    started: false,
    headers,
    async complete() {
      const signal = AbortSignal.any([req.signal, AbortSignal.timeout(30_000)]);
      let rejectAbort: (() => void) | undefined;
      try {
        signal.throwIfAborted();
        const aborted = new Promise<never>((_, reject) => {
          rejectAbort = () => reject(signal.reason);
          signal.addEventListener("abort", rejectAbort, { once: true });
        });
        const value = await Promise.race([prepare, aborted]);
        if (pending.get(res) !== intent) return;
        pending.delete(res);
        if (!signal.aborted && (capture || !res._isSent())) {
          if (headers)
            await headers.send((external) => render(value, external));
          else await render(value);
        }
      } finally {
        intent.headers?.cancel();
        if (rejectAbort) signal.removeEventListener("abort", rejectAbort);
        if (pending.get(res) === intent) pending.delete(res);
      }
    },
  };
  pending.set(res, intent);
}

export function finishDevRender(res: VextResponse): Promise<void> | undefined {
  const intent = pending.get(res);
  if (!intent || intent.started) return;
  intent.started = true;
  return intent.complete();
}

export function discardDevRender(res: VextResponse): void {
  pending.get(res)?.headers?.cancel();
  pending.delete(res);
}

/** User middleware can terminate before the route handler or render after next(). */
export function completeDevMiddlewareRender(
  middleware: VextMiddleware,
): VextMiddleware {
  return (req, res, next) => {
    const failed = (error: unknown): never => {
      discardDevRender(res);
      throw error;
    };
    try {
      const result = middleware(req, res, next);
      return result
        ? result.then(() => finishDevRender(res), failed)
        : finishDevRender(res);
    } catch (error) {
      return failed(error);
    }
  };
}
