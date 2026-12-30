import { createHash } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
  type Stats,
} from "node:fs";
import { readdir } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { isPathInside } from "../path-boundary.js";
import { resolveProjectRolePath } from "../project/layout.js";
import { isTemporaryModuleFileName } from "../project/source-roles.js";
import { frontendInputPath } from "./frontend-inputs.js";
import {
  classifyChange,
  DEFAULT_FRONTEND_DIRECTORIES,
  type ClassifierOptions,
} from "./change-classifier.js";

/** 仅用于发现变更；stamp 含 stat + 内容指纹，避免 polling 同长度漏报。编译缓存另以完整源码 SHA256 判断 freshness。 */
export type WatchSnapshot = ReadonlyMap<string, string>;

export interface WatchTarget {
  recursive: boolean;
  identity: string;
}

interface WatchDirectory {
  path: string;
  recursive: boolean;
  allFiles: boolean;
}

export interface WatchScope {
  root: string;
  options?: ClassifierOptions;
  directories: WatchDirectory[];
  files: ReadonlySet<string>;
  clientPaths: string[];
  clientRules: string;
}

export interface WatchBaseline {
  scope: WatchScope;
  snapshot: WatchSnapshot;
}

const ROOT_COLD_FILES = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "tsconfig.json",
]);

export function isMissingWatchPath(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function contentFingerprint(file: string): string {
  try {
    return createHash("sha256")
      .update(readFileSync(file))
      .digest("hex")
      .slice(0, 16);
  } catch (error) {
    if (isMissingWatchPath(error)) return "";
    throw error;
  }
}

function optionalStat(file: string): Stats | undefined {
  try {
    return statSync(file);
  } catch (error) {
    if (isMissingWatchPath(error)) return undefined;
    throw error;
  }
}

function watchDirectories(
  root: string,
  options?: ClassifierOptions,
): WatchDirectory[] {
  const directories: WatchDirectory[] = [
    {
      path: resolveProjectRolePath(root, root, "src", "dev source directory"),
      recursive: true,
      allFiles: false,
    },
    {
      path: resolveProjectRolePath(
        root,
        root,
        "preload",
        "dev preload directory",
      ),
      recursive: false,
      allFiles: false,
    },
    {
      path: resolveProjectRolePath(
        root,
        root,
        "public",
        "dev public directory",
      ),
      recursive: true,
      allFiles: true,
    },
  ];
  const extra = [
    ...(options?.frontendDirectories ?? []),
    ...(options?.frontendFiles ?? []).map((file) => dirname(file)),
  ];
  for (const value of new Set(extra)) {
    const directory = resolveProjectRolePath(
      root,
      root,
      value,
      "dev watch directory",
    );
    if (
      !isPathInside(root, directory) ||
      ["src", "public", ".vext", ".git", "node_modules", "dist", "build"].some(
        (name) => isPathInside(join(root, name), directory, true),
      )
    )
      continue;
    directories.push({ path: directory, recursive: true, allFiles: true });
  }
  for (const directory of options?.backendDirectories ?? []) {
    directories.push({
      path: resolve(directory.path),
      recursive: true,
      allFiles: true,
    });
  }
  return directories;
}

export function createWatchScope(
  root: string,
  options?: ClassifierOptions,
): WatchScope {
  const frontendDirectories =
    options?.frontendDirectories ?? DEFAULT_FRONTEND_DIRECTORIES;
  const frontendFiles = options?.frontendFiles ?? [];
  const dependencies = [...(options?.frontendDependencies ?? [])]
    .map((file) => resolve(root, file))
    .filter((file) => frontendInputPath(root, file));
  return {
    root,
    options,
    directories: watchDirectories(root, options),
    files: new Set([
      ...frontendFiles
        .map((file) =>
          resolveProjectRolePath(root, root, file, "dev watch file"),
        )
        .filter((file) => isPathInside(root, file)),
      ...dependencies,
    ]),
    clientPaths: [
      ...frontendDirectories,
      ...frontendFiles,
      ...dependencies,
    ].map((file) => resolve(root, file)),
    clientRules: JSON.stringify([
      frontendDirectories,
      frontendFiles,
      options?.backendDirectories?.map(({ path }) => path) ?? [],
      options?.coldPatterns ?? [],
      options?.ignorePatterns ?? [],
    ]),
  };
}

function isRootWatchFile(name: string): boolean {
  return ROOT_COLD_FILES.has(name) || /^\.env(\..+)?$/.test(name);
}

function includesAllFiles(
  scope: WatchScope,
  directory: WatchDirectory,
  file: string,
): boolean {
  return (
    directory.allFiles ||
    classifyChange(relative(scope.root, file), scope.options).action ===
      "client"
  );
}

function watchChildDirectory(
  scope: WatchScope,
  directory: WatchDirectory,
  name: string,
): WatchDirectory | undefined {
  if (!directory.recursive || ["node_modules", ".git", ".vext"].includes(name))
    return undefined;
  const path = join(directory.path, name);
  const allFiles = includesAllFiles(scope, directory, path);
  if (allFiles || !name.startsWith("."))
    return { path, allFiles, recursive: true };
}

function watchesFile(
  scope: WatchScope,
  directory: WatchDirectory,
  name: string,
): boolean {
  return (
    !isTemporaryModuleFileName(name) &&
    (includesAllFiles(scope, directory, join(directory.path, name)) ||
      /\.(ts|mts|cts|tsx|js|jsx|mjs|cjs|json|css|html|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|eot)$/.test(
        name,
      ))
  );
}

function directoryKey(directory: WatchDirectory): string {
  return `${directory.path}:${directory.allFiles}:${directory.recursive}`;
}

function fileStamp(file: string): string | undefined {
  const stat = optionalStat(file);
  if (stat?.isFile())
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${contentFingerprint(file)}`;
}

function storeFile(
  root: string,
  snapshot: Map<string, string>,
  file: string,
): void {
  const stamp = fileStamp(file);
  if (stamp !== undefined)
    snapshot.set(relative(root, file).replaceAll("\\", "/"), stamp);
}

/** 独立构建快照；任何未知读错误都交给调用方，不能变成“目录为空”。 */
export async function readWatchSnapshot(
  root: string,
  options?: ClassifierOptions,
): Promise<WatchSnapshot> {
  return readWatchScopeSnapshot(createWatchScope(root, options));
}

export async function readWatchScopeSnapshot(
  scope: WatchScope,
  include: (file: string) => boolean = () => true,
): Promise<WatchSnapshot> {
  const { root } = scope;
  const snapshot = new Map<string, string>();
  const visited = new Set<string>();
  // 项目根必须存在；可选角色目录缺失才表示空目录。
  const rootEntries = await readdir(root, { withFileTypes: true });
  const walk = async (directory: WatchDirectory): Promise<void> => {
    const key = directoryKey(directory);
    if (visited.has(key)) return;
    visited.add(key);
    let entries;
    try {
      entries = await readdir(directory.path, { withFileTypes: true });
    } catch (error) {
      if (isMissingWatchPath(error)) return;
      throw error;
    }
    for (const entry of entries.sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    )) {
      if (entry.isDirectory()) {
        const child = watchChildDirectory(scope, directory, entry.name);
        if (child) await walk(child);
      } else if (
        entry.isFile() &&
        watchesFile(scope, directory, entry.name) &&
        include(join(directory.path, entry.name))
      ) {
        storeFile(root, snapshot, join(directory.path, entry.name));
      }
    }
  };
  for (const directory of scope.directories) await walk(directory);
  for (const entry of rootEntries)
    if (isRootWatchFile(entry.name) && include(join(root, entry.name)))
      storeFile(root, snapshot, join(root, entry.name));
  for (const file of scope.files) {
    const key = relative(root, file).replaceAll("\\", "/");
    if (
      include(file) &&
      (!scope.options?.frontendDependencies?.has(key) ||
        frontendInputPath(root, file))
    )
      storeFile(root, snapshot, file);
  }
  return snapshot;
}

/** Check approval against the source layout even when the watcher has not emitted yet. */
export async function readDevPreflightFingerprint(
  root: string,
): Promise<string> {
  const scope = createWatchScope(root);
  const snapshot = await readWatchScopeSnapshot(scope, (file) =>
    /\.(?:[cm]?[jt]s|[jt]sx|json)$/u.test(file),
  );
  const digest = createHash("sha256");
  for (const [file, stamp] of [...snapshot].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    digest.update(JSON.stringify([file, stamp]));
  }
  return digest.digest("hex");
}

function watchDirectoryAt(
  scope: WatchScope,
  directory: WatchDirectory,
  target: string,
  isLink: (file: string) => boolean,
): WatchDirectory | undefined {
  const subpath = relative(directory.path, target);
  if (!subpath) return directory;
  if (isAbsolute(subpath) || subpath === ".." || subpath.startsWith(`..${sep}`))
    return undefined;
  let current = directory;
  for (const name of subpath.split(sep)) {
    const child = watchChildDirectory(scope, current, name);
    // Only a declared root can enter through a symlink. A missing path can
    // still be in scope, so real deletions remain visible in the next diff.
    if (!child || isLink(child.path)) return undefined;
    current = child;
  }
  return current;
}

function coveredFile(
  scope: WatchScope,
  isLink: (file: string, parent: string) => boolean,
): (file: string, checkFileLink: boolean) => boolean {
  const parents = new Map<string, WatchDirectory[]>();
  return (file, checkFileLink) => {
    const name = basename(file);
    const parent = dirname(file);
    if (
      scope.files.has(file) ||
      (parent === scope.root && isRootWatchFile(name))
    )
      return true;
    let directories = parents.get(parent);
    if (!directories) {
      directories = scope.directories.flatMap((directory) => {
        const match = watchDirectoryAt(scope, directory, parent, (entry) =>
          isLink(entry, parent),
        );
        return match ? [match] : [];
      });
      parents.set(parent, directories);
    }
    return (
      directories.some((directory) => watchesFile(scope, directory, name)) &&
      (!checkFileLink || !isLink(file, parent))
    );
  };
}

function sameCoverage(left: WatchScope, right: WatchScope): boolean {
  if (
    left.clientRules !== right.clientRules ||
    left.files.size !== right.files.size
  )
    return false;
  const keys = new Set(left.directories.map(directoryKey));
  return (
    [...left.files].every((file) => right.files.has(file)) &&
    keys.size === new Set(right.directories.map(directoryKey)).size &&
    right.directories.every((directory) => keys.has(directoryKey(directory)))
  );
}

/**
 * Capture only newly covered files before the layout update returns. Keep
 * previous observations until the confirming scan so adjacent revisions
 * cannot erase an already-observed file or its previously observed absence.
 */
export function readWatchLayoutBaseline(
  scope: WatchScope,
  current: WatchBaseline,
  lastScan: WatchBaseline,
): WatchSnapshot {
  if (sameCoverage(current.scope, scope)) return current.snapshot;
  const known = current === lastScan ? [current] : [current, lastScan];
  const snapshot = new Map<string, string>();
  const links = new Map<string, boolean>();
  const explicitFiles = new Set(known.flatMap(({ scope }) => [...scope.files]));
  for (const file of scope.files) explicitFiles.add(file);
  const isLink = (file: string): boolean => {
    let result = links.get(file);
    if (result === undefined) {
      try {
        result = lstatSync(file).isSymbolicLink();
      } catch (error) {
        if (!isMissingWatchPath(error)) throw error;
        result = false;
      }
      links.set(file, result);
    }
    return result;
  };
  const previouslyCovered = known.map(({ scope }) =>
    coveredFile(scope, isLink),
  );
  for (const { scope: previousScope, snapshot: previous } of known) {
    // A previously sampled file could only have been reached through a link
    // at or above a declared root/file. A new link elsewhere is a real removal.
    const contains = coveredFile(
      scope,
      (path, parent) =>
        isLink(path) &&
        previousScope.directories.some(
          ({ path: target }) =>
            isPathInside(path, target, true) &&
            isPathInside(target, parent, true),
        ),
    );
    const containsExplicitFile = coveredFile(scope, isLink);
    for (const [file, stamp] of previous) {
      const absolute = resolve(scope.root, file);
      const retained = previousScope.files.has(absolute)
        ? containsExplicitFile(absolute, true)
        : contains(absolute, explicitFiles.has(absolute));
      if (retained) snapshot.set(file, stamp);
    }
  }
  const seed = (file: string, checkFileLink = false) => {
    const key = relative(scope.root, file).replaceAll("\\", "/");
    if (
      scope.options?.frontendDependencies?.has(key) &&
      !frontendInputPath(scope.root, file)
    )
      return;
    if (
      !snapshot.has(key) &&
      !previouslyCovered.some((contains) => contains(file, checkFileLink))
    ) {
      const stamp = fileStamp(file);
      if (stamp !== undefined) snapshot.set(key, stamp);
    }
  };
  const visited = new Set<string>();
  const walk = (directory: WatchDirectory): void => {
    const key = directoryKey(directory);
    if (visited.has(key)) return;
    visited.add(key);
    let entries;
    try {
      entries = readdirSync(directory.path, { withFileTypes: true });
    } catch (error) {
      if (isMissingWatchPath(error)) return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const child = watchChildDirectory(scope, directory, entry.name);
        if (child) walk(child);
      } else if (entry.isFile() && watchesFile(scope, directory, entry.name)) {
        seed(join(directory.path, entry.name));
      }
    }
  };
  for (const directory of scope.directories) {
    const covered = known.some(({ scope: previous }) =>
      previous.directories.some((candidate) => {
        const match = watchDirectoryAt(
          previous,
          candidate,
          directory.path,
          isLink,
        );
        return (
          match &&
          (!directory.recursive || match.recursive) &&
          (match.allFiles ||
            (!directory.allFiles &&
              (previous.clientRules === scope.clientRules ||
                !scope.clientPaths.some(
                  (path) =>
                    isPathInside(directory.path, path, true) ||
                    isPathInside(path, directory.path, true),
                ))))
        );
      }),
    );
    if (!covered) walk(directory);
  }
  for (const file of scope.files) seed(file, true);
  return snapshot;
}

/** 原生监听只挂载受控角色；缺失角色由最近的现存父目录捕获创建事件。 */
export function readWatchTargets(
  root: string,
  options?: ClassifierOptions,
): Map<string, WatchTarget> {
  const rootStat = statSync(root);
  if (!rootStat.isDirectory())
    throw new Error("[vext dev] watch root must be a directory");
  const targets = new Map<string, WatchTarget>([
    [
      root,
      {
        recursive: false,
        identity: `${rootStat.dev}:${rootStat.ino}`,
      },
    ],
  ]);
  const exactParents = [...(options?.frontendDependencies ?? [])]
    .map((file) => dirname(resolve(root, file)))
    .filter((parent) => parent === root || frontendInputPath(root, parent))
    .map((path) => ({ path, recursive: false, allFiles: false }));
  for (const directory of [
    ...watchDirectories(root, options),
    ...exactParents,
  ]) {
    let target = directory.path;
    let stat = optionalStat(target);
    while (!stat?.isDirectory()) {
      const parent = dirname(target);
      if (parent === target) break;
      target = parent;
      stat = optionalStat(target);
    }
    if (target === root || !stat?.isDirectory()) continue;
    // 缺失的外部角色只监听最近父目录的创建事件，不能递归监听其无关兄弟目录。
    const recursive = target === directory.path ? directory.recursive : false;
    const current = targets.get(target);
    targets.set(target, {
      recursive: recursive || current?.recursive === true,
      identity: `${stat.dev}:${stat.ino}`,
    });
  }
  for (const target of [...targets.keys()]) {
    if (
      [...targets].some(
        ([parent, value]) =>
          parent !== target && value.recursive && isPathInside(parent, target),
      )
    )
      targets.delete(target);
  }
  return targets;
}
