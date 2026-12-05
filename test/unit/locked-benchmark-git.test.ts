import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  nodeFlags,
  readLockedGitIdentity,
  repository,
} from "../benchmark/locked-matrix-inputs.mjs";

const tempRoot = realpathSync.native(tmpdir());
const osEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR)$/iu.test(key),
  ),
);
let scratch: string;
let main: string;
let linked: string;
let alias: string;
let first: { commit: string; tree: string };
let second: { commit: string; tree: string };

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd,
    env: {
      ...osEnv,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(text: string) {
  writeFileSync(path.join(main, "fixture.txt"), text);
  git(main, "add", "fixture.txt");
  git(
    main,
    "-c",
    "user.name=Locked Benchmark Test",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    text,
  );
  return {
    commit: git(main, "rev-parse", "HEAD"),
    tree: git(main, "rev-parse", "HEAD^{tree}"),
  };
}

beforeAll(() => {
  scratch = mkdtempSync(path.join(tempRoot, "vext-locked-git-"));
  main = path.join(scratch, "main");
  linked = path.join(scratch, "linked 中文 checkout");
  alias = path.join(scratch, "worktree alias");
  mkdirSync(main);
  git(main, "init", "-q");
  first = commit("first");
  second = commit("second");
  git(main, "worktree", "add", "--detach", linked, first.commit);
  symlinkSync(linked, alias, process.platform === "win32" ? "junction" : "dir");
});

afterAll(() => {
  if (!scratch) return;
  const target = realpathSync.native(scratch);
  if (
    path.dirname(target) !== tempRoot ||
    !path.basename(target).startsWith("vext-locked-git-")
  ) {
    throw new Error("Unexpected benchmark test cleanup directory");
  }
  rmSync(target, { recursive: true });
});

describe("locked Benchmark Git source identity", () => {
  it("reads clean normal and linked worktrees through their physical roots", () => {
    expect(statSync(path.join(linked, ".git")).isFile()).toBe(true);
    expect(readLockedGitIdentity(main, osEnv)).toEqual(second);
    expect(readLockedGitIdentity(linked, osEnv)).toEqual(first);
    expect(readLockedGitIdentity(alias, osEnv)).toEqual(first);
  });

  it("isolates inherited pager, lock and lazy-fetch settings", () => {
    expect(
      readLockedGitIdentity(main, {
        ...osEnv,
        GIT_PAGER: "fixture-pager",
        GIT_OPTIONAL_LOCKS: "1",
        GIT_NO_LAZY_FETCH: "0",
      }),
    ).toEqual(second);
  });

  it("rejects a nested directory or a Git worktree rooted elsewhere", () => {
    const nested = path.join(main, "nested");
    mkdirSync(nested);
    expect(() => readLockedGitIdentity(nested, osEnv)).toThrow(
      /Git worktree does not match the source root/,
    );
    git(main, "config", "--local", "core.worktree", linked);
    try {
      expect(() => readLockedGitIdentity(main, osEnv)).toThrow(
        /Git worktree does not match the source root/,
      );
    } finally {
      git(main, "config", "--local", "--unset", "core.worktree");
    }
  });

  it("keeps a real dirty worktree from passing the identity check", () => {
    const extra = path.join(main, "untracked.txt");
    try {
      writeFileSync(extra, "local change");
      expect(() => readLockedGitIdentity(main, osEnv)).toThrow(
        /requires a clean source worktree/,
      );
    } finally {
      rmSync(extra);
    }
  });

  it("resolves the tree of the actual commit even with a local replacement ref", () => {
    git(main, "replace", first.commit, second.commit);
    try {
      expect(git(linked, "rev-parse", "HEAD^{tree}")).toBe(second.tree);
      expect(readLockedGitIdentity(linked, osEnv)).toEqual(first);
    } finally {
      git(main, "replace", "-d", first.commit);
    }
  });

  it.each([
    "git_dir",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
    "GIT_REPLACE_REF_BASE",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_KEY_0",
    "GIT_CONFIG_VALUE_0",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CEILING_DIRECTORIES",
    "GIT_DISCOVERY_ACROSS_FILESYSTEM",
  ])("rejects %s without printing its value", (key) => {
    const read = () =>
      readLockedGitIdentity(main, { ...osEnv, [key]: "private-test-value" });
    expect(read).toThrow(new RegExp("Git overrides: " + key));
    expect(read).not.toThrow(/private-test-value/);
  });

  it.each(["run", "verify"])(
    "%s CLI rejects a redirect to a real linked worktree before output",
    (command) => {
      const alternateGitDir = git(linked, "rev-parse", "--absolute-git-dir");
      const env = {
        ...osEnv,
        GIT_DIR: alternateGitDir,
        GIT_WORK_TREE: linked,
      };
      const redirected = spawnSync("git", ["rev-parse", "HEAD"], {
        cwd: repository,
        env,
        encoding: "utf8",
      });
      expect(redirected.status).toBe(0);
      expect(redirected.stdout.trim()).toBe(first.commit);
      const output = path.join(scratch, command + "-unexpected-output");
      const args =
        command === "run"
          ? ["--archive", output]
          : [
              "--archive",
              scratch,
              "--receipt-sha256",
              "0".repeat(64),
              "--output",
              output,
            ];
      const child = spawnSync(
        process.execPath,
        [
          ...nodeFlags,
          "test/benchmark/run-locked-matrix.mjs",
          command,
          ...args,
        ],
        { cwd: repository, env, encoding: "utf8", timeout: 8000 },
      );
      expect(child.status, child.stderr).toBe(1);
      expect(child.stderr).toContain(
        "Unset locked Benchmark Git overrides: GIT_DIR, GIT_WORK_TREE",
      );
      expect(child.stderr).not.toContain(linked);
      expect(child.stdout).toBe("");
      expect(existsSync(output)).toBe(false);
    },
  );
});
