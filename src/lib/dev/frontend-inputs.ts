import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isPathInside, physicalPath } from "../path-boundary.js";
import { isTemporaryModuleFileName } from "../project/source-roles.js";

const excluded = /(?:^|\/)(?:\.[^/]+|node_modules|dist|build)(?:\/|$)/iu;

/** Exact dependency paths are limited to workspace source and assets. */
export function frontendInputPath(
  root: string,
  file: string,
): string | undefined {
  if (!isPathInside(root, file)) return;
  const relative = path.relative(root, file).replaceAll("\\", "/");
  if (
    excluded.test(relative) ||
    /[\x00-\x1f<>:"|?*]/u.test(relative) ||
    isTemporaryModuleFileName(path.basename(file))
  )
    return;
  const physicalRoot = physicalPath(root);
  const physicalFile = physicalPath(file);
  if (
    !isPathInside(physicalRoot, physicalFile) ||
    excluded.test(
      path.relative(physicalRoot, physicalFile).replaceAll("\\", "/"),
    )
  )
    return;
  return relative;
}

export function readFrontendInputFingerprint(file: string): string | null {
  try {
    if (!statSync(file).isFile()) return null;
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch (error) {
    if (
      ["ENOENT", "ENOTDIR"].includes(
        (error as NodeJS.ErrnoException).code ?? "",
      )
    )
      return null;
    throw error;
  }
}
