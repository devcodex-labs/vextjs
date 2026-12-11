import { opendir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { physicalPath, resolvePathInside } from "../lib/path-boundary.js";
import { readMcpManagedFile } from "../tooling/project-index/mcp-source-policy.js";
import {
  RUNTIME_SNAPSHOT_DIRECTORY,
  LEGACY_RUNTIME_SNAPSHOT_PATH,
  MAX_RUNTIME_INSTANCES,
  MAX_RUNTIME_SNAPSHOT_BYTES,
  MAX_RUNTIME_SNAPSHOT_TOTAL_BYTES,
  INSTANCE_ID_PATTERN,
  parseRuntimeSnapshot,
  isRuntimeRecord,
  type VextRuntimeSnapshot,
} from "../lib/runtime-snapshot-contract.js";

/** 有界读取诊断数据；不执行项目模块、探测端口或把时间戳当作心跳。 */
export async function readRuntimeInstances(rootDir: string, projectId: string) {
  const snapshots: VextRuntimeSnapshot[] = [];
  const issues: string[] = [];
  let totalBytes = 0;
  const digest = createHash("sha256");
  try {
    const directory = resolvePathInside(
      rootDir,
      RUNTIME_SNAPSHOT_DIRECTORY,
      "runtime snapshots",
      { realpath: true },
    );
    if (path.relative(directory, physicalPath(directory)) !== "")
      throw new Error("Managed runtime directory is not at its recorded path.");
    let count = 0;
    for await (const entry of await opendir(directory)) {
      if (++count > MAX_RUNTIME_INSTANCES) {
        issues.push("Runtime instance inventory exceeds 200 entries.");
        break;
      }
      if (entry.name.endsWith(".tmp")) {
        issues.push(
          "A runtime snapshot update is in progress; retry inspection.",
        );
        continue;
      }
      if (!entry.name.endsWith(".json")) continue;
      try {
        const instanceId = entry.name.slice(0, -5);
        if (!entry.isFile() || !INSTANCE_ID_PATTERN.test(instanceId))
          throw new Error("Invalid runtime snapshot entry.");
        const bytes = readMcpManagedFile(
          rootDir,
          `${RUNTIME_SNAPSHOT_DIRECTORY}/${entry.name}`,
          Math.min(
            MAX_RUNTIME_SNAPSHOT_BYTES,
            MAX_RUNTIME_SNAPSHOT_TOTAL_BYTES - totalBytes,
          ),
        );
        if (!bytes)
          throw new Error("Runtime snapshot disappeared during inspection.");
        totalBytes += bytes.length;
        const snapshot = parseRuntimeSnapshot(bytes);
        if (
          !snapshot ||
          snapshot.runtimeIdentity.instanceId !== instanceId ||
          snapshot.runtimeIdentity.projectId !== projectId ||
          snapshot.runtimeIdentity.rootDir !== rootDir
        )
          throw new Error(
            "Runtime snapshot schema or project/instance ownership is invalid.",
          );
        snapshots.push(snapshot);
      } catch {
        issues.push(
          "A runtime record could not be verified. Check its schema and ownership, then retry.",
        );
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      issues.push("The managed runtime inventory could not be read.");
  }
  snapshots.sort((left, right) =>
    left.runtimeIdentity.instanceId.localeCompare(
      right.runtimeIdentity.instanceId,
    ),
  );
  for (const snapshot of snapshots) digest.update(JSON.stringify(snapshot));
  digest.update(JSON.stringify(issues));
  let legacy = false;
  if (!snapshots.length) {
    try {
      const bytes = readMcpManagedFile(
        rootDir,
        LEGACY_RUNTIME_SNAPSHOT_PATH,
        MAX_RUNTIME_SNAPSHOT_BYTES,
      );
      if (bytes) {
        const parsed: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
        if (!isRuntimeRecord(parsed) || parsed.schemaVersion !== 1)
          throw new Error("Invalid legacy runtime snapshot.");
        legacy = true;
      }
    } catch {
      issues.push("The legacy runtime record could not be verified.");
    }
  }
  return {
    snapshots,
    issues,
    legacy,
    revision: digest.digest("hex"),
    bytes: totalBytes,
  };
}
