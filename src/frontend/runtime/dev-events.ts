import { PassThrough } from "node:stream";
import type { VextMiddleware } from "../../types/middleware.js";

export interface DevBrowserTargetVersion {
  page: string;
  layouts: string[];
  assets: string[];
  templateVersion?: string;
  removed?: boolean;
}

function targetKey({ page, layouts }: DevBrowserTargetVersion): string {
  return JSON.stringify([page, layouts]);
}

export interface VextFrontendDevEvent {
  type: "frontend:built" | "frontend:error" | "render:reload";
  action?: "fast-refresh" | "style" | "reload" | "prompt" | "auto" | "off";
  entry?: string;
  styles?: string[];
  buildId?: string;
  files?: string[];
  message?: string;
  replay?: boolean;
  targets?: DevBrowserTargetVersion[];
  sequence?: number;
  snapshot?: boolean;
}

export interface VextFrontendDevEventBus {
  middleware: VextMiddleware;
  publish(event: VextFrontendDevEvent): void;
  close(): void;
  getClientCount(): number;
}

export const VEXT_FRONTEND_DEV_EVENT_PATH = "/__vext/dev/events";

function shouldReplayEvent(event: VextFrontendDevEvent): boolean {
  return event.type === "frontend:built" || event.type === "frontend:error";
}

function formatDevEventFrame(event: VextFrontendDevEvent): string {
  return `event: vext\ndata: ${JSON.stringify(event)}\n\n`;
}

export function createFrontendDevEventBus(
  currentTargets?: () => DevBrowserTargetVersion[],
  currentBuild?: () => string,
): VextFrontendDevEventBus {
  const clients = new Set<PassThrough>();
  let closed = false;
  let replayableEvent: VextFrontendDevEvent | undefined;
  let sequence = 0;
  const targetErrors = new Map<string, VextFrontendDevEvent>();
  const publishTimers = new Set<ReturnType<typeof setTimeout>>();
  const replayDelaysMs = [25, 150, 500];
  const publishRetryDelaysMs = [50, 200];

  const middleware: VextMiddleware = async (req, res, next) => {
    if (req.method !== "GET" || req.path !== VEXT_FRONTEND_DEV_EVENT_PATH) {
      await next();
      return;
    }

    const stream = new PassThrough();
    if (!closed) {
      clients.add(stream);
      const replayTimers = replayableEvent
        ? replayDelaysMs.map((delayMs) =>
            setTimeout(() => {
              if (clients.has(stream) && replayableEvent) {
                stream.write(
                  formatDevEventFrame({ ...replayableEvent, replay: true }),
                );
              }
            }, delayMs),
          )
        : [];

      req.onClose(() => {
        for (const replayTimer of replayTimers) {
          clearTimeout(replayTimer);
        }
        clients.delete(stream);
        stream.end();
      });
    }

    res
      .setHeader("Cache-Control", "no-store")
      .setHeader("Connection", closed ? "close" : "keep-alive")
      .setHeader("X-Accel-Buffering", "no")
      .stream(stream, "text/event-stream; charset=utf-8");

    stream.write("retry: 500\n\n");
    const targets = currentTargets?.();
    if (!closed && targets) {
      stream.write(
        formatDevEventFrame({
          type: "frontend:built",
          targets,
          replay: true,
          sequence,
          snapshot: true,
          buildId: currentBuild?.(),
        }),
      );
      for (const target of targets) {
        const error = targetErrors.get(targetKey(target));
        if (error)
          stream.write(
            formatDevEventFrame({ ...error, replay: true, sequence }),
          );
      }
    }
    // A request already in the HTTP pipeline can arrive during shutdown.
    if (closed) stream.end();
  };

  const publishFrame = (event: VextFrontendDevEvent): void => {
    const frame = formatDevEventFrame(event);
    for (const client of clients) {
      client.write(frame);
    }
    if (!shouldReplayEvent(event)) {
      return;
    }
    for (const delayMs of publishRetryDelaysMs) {
      const timer = setTimeout(() => {
        publishTimers.delete(timer);
        const retryFrame = formatDevEventFrame({ ...event, replay: true });
        for (const client of clients) {
          client.write(retryFrame);
        }
      }, delayMs);
      publishTimers.add(timer);
    }
  };

  return {
    middleware,
    publish(event) {
      if (closed) return;
      const targets = event.targets;
      if (targets && currentTargets) {
        event = { ...event, sequence: ++sequence };
        const active = new Set(currentTargets().map(targetKey));
        for (const key of targetErrors.keys()) {
          if (!active.has(key)) targetErrors.delete(key);
        }
        for (const target of targets) {
          const key = targetKey(target);
          if (event.type === "frontend:error" && active.has(key)) {
            targetErrors.set(key, { ...event, targets: [target] });
          } else {
            targetErrors.delete(key);
          }
        }
      } else if (shouldReplayEvent(event)) {
        replayableEvent = event;
      }
      publishFrame(event);
    },
    close() {
      closed = true;
      replayableEvent = undefined;
      targetErrors.clear();
      for (const timer of publishTimers) clearTimeout(timer);
      publishTimers.clear();
      for (const client of clients) {
        client.end();
      }
      clients.clear();
    },
    getClientCount() {
      return clients.size;
    },
  };
}
