import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { isPathInside } from "../../path-boundary.js";
import micromatch from "../../safe-micromatch.js";
import type {
  DeclaredModelDocItem,
  ModelDocsFile,
  ResolvedModelDocsSource,
} from "../types.js";
import { projectModelDocsResult } from "./model-docs-result.js";
import {
  CODE_DOCS_SOURCE_IGNORES,
  readSourceFile,
  toPosixRelative,
} from "./source-utils.js";

export type ReportModelDocs = (message: string) => void;

type ReportDiagnostic = (code: string, file?: string, line?: number) => void;

export function modelDocsReporter(
  sourceId: string,
  warn?: ReportModelDocs,
): ReportDiagnostic {
  return (code, file, line) => {
    const location =
      file === undefined
        ? ""
        : ` ${JSON.stringify(file)}${line === undefined ? "" : `:${line}`}`;
    warn?.(`[docs] model source ${sourceId}: ${code}${location}`);
  };
}

export async function loadDeclaredModelSource(
  rootDir: string | undefined,
  source: ResolvedModelDocsSource,
  warn?: ReportModelDocs,
): Promise<DeclaredModelDocItem[]> {
  const { matches, parse } = source;
  if (!matches) return [];
  const report = modelDocsReporter(source.id, warn);
  if (!rootDir) {
    report("invalid-root");
    return [];
  }

  let project: string;
  let root: string;
  try {
    project = await realpath(rootDir);
    root = await realpath(join(project, source.root));
    if (!isPathInside(project, root) || !(await stat(root)).isDirectory()) {
      report("invalid-root");
      return [];
    }
  } catch (error) {
    report(
      (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "missing-root"
        : "invalid-root",
    );
    return [];
  }

  const candidates = await discoverFiles(
    root,
    matches,
    source.matchesDotDirectory,
    report,
  );
  if (candidates.length === 0) {
    report("no-matching-files");
    return [];
  }
  const files: ModelDocsFile[] = [];
  const seen = new Set<string>();
  for (const file of candidates.sort()) {
    try {
      const target = await realpath(join(root, file));
      if (
        !isPathInside(project, target) ||
        !isPathInside(root, target) ||
        !(await stat(target)).isFile()
      ) {
        report("invalid-file", file);
        continue;
      }
      if (seen.has(target)) continue;
      files.push({ path: file, text: await readSourceFile(target) });
      seen.add(target);
    } catch {
      report("read-failed", file);
    }
  }
  if (files.length === 0) return [];

  try {
    return projectModelDocsResult(
      source,
      toPosixRelative(project, root),
      files,
      await parse(files.map((file) => ({ ...file }))),
      report,
    );
  } catch {
    // A callback rejection or invalid result envelope belongs to this source.
    report("source-failed");
    return [];
  }
}

async function discoverFiles(
  root: string,
  matches: (path: string) => boolean,
  matchesDotDirectory: ResolvedModelDocsSource["matchesDotDirectory"],
  report: ReportDiagnostic,
): Promise<string[]> {
  const isIgnored = micromatch.matcher(CODE_DOCS_SOURCE_IGNORES, { dot: true });
  const directories = [""];
  const candidates: string[] = [];
  while (directories.length > 0) {
    const directory = directories.pop()!;
    try {
      // Match globs against names, never use them as crawl roots. Dirent
      // directories are the only descendable entries. A matching link is a
      // candidate that still has to resolve to an in-root regular file.
      const dir = join(root, directory);
      if ((await realpath(dir)) !== dir) {
        report("invalid-directory", directory || undefined);
        continue;
      }
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.name.includes("\\")) continue;
        const file = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (
            entry.name !== "node_modules" &&
            (!entry.name.startsWith(".") || matchesDotDirectory?.(file))
          ) {
            directories.push(file);
          }
        } else if (!isIgnored(file) && matches(file)) {
          candidates.push(file);
        }
      }
    } catch {
      report("enumeration-failed", directory || undefined);
    }
  }
  return candidates;
}
