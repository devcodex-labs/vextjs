import path from "node:path";
import type { VextRuntimeInspectInput } from "../assistant/contracts.js";
import type { VextMcpProjectInspection } from "../assistant/project-inspector.js";
import { paginateAssistantItems } from "../assistant/pagination.js";
import {
  RUNTIME_SNAPSHOT_DIRECTORY,
  LEGACY_RUNTIME_SNAPSHOT_PATH,
  isRuntimeRecord,
  type VextRuntimeSnapshot,
} from "../lib/runtime-snapshot-contract.js";
import { readRuntimeInstances } from "./runtime-snapshot-reader.js";
import { isPathInside } from "../lib/path-boundary.js";
import { isMcpPublicSource } from "../tooling/project-index/mcp-source-policy.js";

const RUNTIME_STATES = [
  "starting",
  "ready",
  "stopped",
  "failed",
  "degraded",
  "stopping",
  "draining",
  "dead",
];
const RUNTIME_EVENTS = [
  "ready",
  "shutdown",
  "fatal-capacity-loss",
  "startup-failed",
  "worker-ready",
  "worker-exit",
  "worker-stopping",
  "reload-complete",
  "frontend-rebuild",
  "soft-reload",
];
const NUMERIC_FIELDS = [
  "pid",
  "port",
  "workers",
  "totalWorkers",
  "exitCode",
  "workerId",
  "slotId",
  "generation",
  "startTime",
  "lastHeartbeat",
  "restartCount",
  "durationMs",
];

/** Project-owned records may contain arbitrary diagnostic context; expose known runtime facts only. */
function publicRuntimeRecord(value: Record<string, unknown>, rootDir: string) {
  const result: Record<string, unknown> = {};
  for (const field of NUMERIC_FIELDS)
    if (Number.isSafeInteger(value[field])) result[field] = value[field];
  for (const field of ["cluster", "built", "softReload"])
    if (typeof value[field] === "boolean") result[field] = value[field];
  for (const [field, allowed] of [
    ["state", RUNTIME_STATES],
    ["status", ["success", "failed"]],
    ["type", RUNTIME_EVENTS],
    ["lastOperation", ["reload", "restart", "frontend-rebuild"]],
  ] as const) {
    const candidate = value[field];
    if (
      typeof candidate === "string" &&
      (allowed as readonly string[]).includes(candidate)
    )
      result[field] = candidate;
  }
  if (
    typeof value.at === "string" &&
    /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/u.test(value.at)
  )
    result.at = value.at;
  if (Array.isArray(value.files)) {
    result.fileCount = value.files.length;
    result.files = value.files.slice(0, 50).flatMap((file) => {
      if (
        typeof file !== "string" ||
        file.length > 260 ||
        /\p{Cc}/u.test(file) ||
        !/\.(?:[cm]?[jt]sx?|jsonc?|css|s[ac]ss|html)$/iu.test(file)
      )
        return [];
      const absolute = path.resolve(rootDir, file);
      if (!isPathInside(rootDir, absolute)) return [];
      const relative = path
        .relative(rootDir, absolute)
        .split(path.sep)
        .join("/");
      return isMcpPublicSource(relative) ? [relative] : [];
    });
  }
  return result;
}

function publicRuntimeIdentity(
  identity: VextRuntimeSnapshot["runtimeIdentity"],
) {
  const { instanceId, projectId, mode, pid, startedAt, sourceRevision } =
    identity;
  return {
    instanceId,
    projectId,
    mode,
    pid,
    startedAt: new Date(startedAt).toISOString(),
    sourceRevision,
  };
}

export interface VextRuntimeSnapshotResult {
  schemaVersion: 2;
  status: "ok";
  data: {
    availability:
      | "available"
      | "partial"
      | "unavailable"
      | "invalid"
      | "legacy";
    source: string;
    projectIdentity: VextMcpProjectInspection["identity"];
    runtimeIdentity: unknown | null;
    section: "summary" | "workers" | "reloads" | "events";
    snapshot: unknown | null;
    instances: unknown[];
    items: unknown[];
    events: unknown[];
    runtimeEvidence: {
      behaviorVerified: false;
      ownership: "verified" | "unverified";
      liveness: "unverified";
      sourceFreshness: "current" | "stale" | "unverified";
    };
    pageInfo: {
      limit: number;
      cursor: string | null;
      nextCursor: string | null;
      total: number;
      truncated: boolean;
    };
    gap: string | null;
    resyncRequired: boolean;
    reason: string | null;
    issues: string[];
  };
}

export async function inspectRuntimeSnapshot(input: {
  rootDir: string;
  project: VextMcpProjectInspection;
  options?: VextRuntimeInspectInput;
}): Promise<VextRuntimeSnapshotResult> {
  const section = input.options?.section ?? "summary";
  const limit = input.options?.limit ?? 20;
  const cursor = input.options?.cursor ?? null;
  const read = await readRuntimeInstances(
    input.rootDir,
    input.project.identity.projectId,
  );
  const snapshots = input.options?.instanceId
    ? read.snapshots.filter(
        (snapshot) =>
          snapshot.runtimeIdentity.instanceId === input.options!.instanceId,
      )
    : read.snapshots;
  const evidence = snapshots.map((snapshot) => {
    const source = snapshot.runtimeIdentity.sourceRevision;
    return {
      instanceId: snapshot.runtimeIdentity.instanceId,
      runtimeIdentity: publicRuntimeIdentity(snapshot.runtimeIdentity),
      updatedAt: new Date(snapshot.updatedAt).toISOString(),
      summary: publicRuntimeRecord(snapshot.summary, input.rootDir),
      counts: {
        workers: snapshot.workers.length,
        reloads: snapshot.reloads.length,
        events: snapshot.events.length,
      },
      evidence: {
        ownership: "verified" as const,
        liveness: "unverified" as const,
        sourceFreshness:
          source && input.project.identity.sourceRevision
            ? source === input.project.identity.sourceRevision
              ? ("current" as const)
              : ("stale" as const)
            : ("unverified" as const),
      },
    };
  });
  const items: Array<Record<string, unknown>> =
    section === "summary"
      ? evidence
      : snapshots.flatMap((snapshot) =>
          snapshot[section].map((item, index) => ({
            ...(isRuntimeRecord(item)
              ? publicRuntimeRecord(item, input.rootDir)
              : {}),
            id:
              section === "workers" &&
              isRuntimeRecord(item) &&
              Number.isSafeInteger(item.id)
                ? item.id
                : `${snapshot.runtimeIdentity.instanceId}:${section}:${index}`,
            instanceId: snapshot.runtimeIdentity.instanceId,
          })),
        );
  const page = paginateAssistantItems(items, {
    identity: {
      projectId: input.project.identity.projectId,
      contextRevision: input.project.identity.contextRevision,
      revision: read.revision,
      instanceId: input.options?.instanceId ?? null,
    },
    section: "runtime:" + section,
    limit,
    cursor: cursor ?? undefined,
    maxBytes: 64 * 1024,
  });
  const stale = evidence.some(
    (item) => item.evidence.sourceFreshness === "stale",
  );
  const legacy = !snapshots.length && !input.options?.instanceId && read.legacy;
  let reason: string | null = !page.ok
    ? page.failure.message
    : read.issues.length
      ? "Runtime inventory is partial; inspect issues and retry."
      : snapshots.length
        ? null
        : legacy
          ? "Legacy single-file snapshot has no verified instance ownership, liveness or source freshness. Restart through the current framework to create per-instance records."
          : "No matching runtime snapshot. MCP does not start services.";
  return {
    schemaVersion: 2,
    status: "ok",
    data: {
      availability: !page.ok
        ? "invalid"
        : snapshots.length
          ? read.issues.length
            ? "partial"
            : "available"
          : read.issues.length
            ? "invalid"
            : legacy
              ? "legacy"
              : "unavailable",
      source: legacy
        ? LEGACY_RUNTIME_SNAPSHOT_PATH
        : RUNTIME_SNAPSHOT_DIRECTORY,
      projectIdentity: input.project.identity,
      runtimeIdentity:
        evidence.length === 1 ? evidence[0]!.runtimeIdentity : null,
      section,
      snapshot:
        page.ok && evidence.length === 1 && section === "summary"
          ? evidence[0]
          : null,
      // Only return this page's summaries. Detail queries carry per-item ownership.
      instances: section === "summary" && page.ok ? page.value.items : [],
      items: page.ok ? page.value.items : [],
      events: section === "events" && page.ok ? page.value.items : [],
      runtimeEvidence: {
        behaviorVerified: false,
        ownership: snapshots.length ? "verified" : "unverified",
        liveness: "unverified",
        sourceFreshness: stale
          ? "stale"
          : evidence.length &&
              evidence.every(
                (item) => item.evidence.sourceFreshness === "current",
              )
            ? "current"
            : "unverified",
      },
      pageInfo: {
        limit,
        cursor: page.ok ? cursor : null,
        nextCursor: page.ok ? page.value.nextCursor : null,
        total: items.length,
        truncated: page.ok ? page.value.truncated : false,
      },
      gap: !page.ok
        ? page.failure.code
        : read.issues.length
          ? "partial-inventory"
          : null,
      resyncRequired: !page.ok || stale || read.issues.length > 0,
      reason:
        stale && reason === null
          ? "Recorded source revision differs from current source."
          : reason,
      issues: read.issues,
    },
  };
}
