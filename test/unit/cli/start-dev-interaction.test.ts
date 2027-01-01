import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mocks = vi.hoisted(() => {
  const createInterface = vi.fn();
  const detectProject = vi.fn();
  const inspectDistBuild = vi.fn();
  const resolveEntryFile = vi.fn();
  const resolvePreloads = vi.fn();
  const runDevPreflight = vi.fn();
  const shouldUsePolling = vi.fn();
  const fork = vi.fn();

  const restarterInstances: MockColdRestarter[] = [];
  const watcherInstances: MockWatcher[] = [];
  const owners: import("../../../src/lib/project/owner.js").ProjectOwner[] = [];

  class MockColdRestarter {
    options: Record<string, unknown>;
    events: {
      onChildMessage?: (msg: unknown) => void;
      onChildExit?: (code: number | null, signal: string | null) => void;
    } = {};
    restart = vi.fn(async (): Promise<void> => undefined);
    sendToChild = vi.fn();
    requestOperation = vi.fn(async () => ({ success: true as const }));
    kill = vi.fn(async () => undefined);
    setExtraExecArgv = vi.fn();
    isChildAlive = vi.fn(() => true);
    getIsRestarting = vi.fn(() => false);
    getChildPid = vi.fn((): number | null => null);

    constructor(options: Record<string, unknown>) {
      this.options = options;
      restarterInstances.push(this);
    }

    setEvents(events: typeof this.events): void {
      this.events = events;
    }
  }

  class MockWatcher {
    options: Record<string, unknown>;
    handlers = new Map<string, (...args: unknown[]) => void>();
    start = vi.fn(async () => undefined);
    stop = vi.fn();

    constructor(options: Record<string, unknown>) {
      this.options = options;
      watcherInstances.push(this);
    }

    on(event: string, handler: (...args: unknown[]) => void): this {
      this.handlers.set(event, handler);
      return this;
    }
  }

  return {
    createInterface,
    detectProject,
    inspectDistBuild,
    resolveEntryFile,
    resolvePreloads,
    runDevPreflight,
    shouldUsePolling,
    fork,
    MockColdRestarter,
    MockWatcher,
    restarterInstances,
    watcherInstances,
    owners,
  };
});

vi.mock("node:child_process", () => ({
  fork: mocks.fork,
}));

vi.mock("node:readline/promises", () => ({
  createInterface: mocks.createInterface,
}));

vi.mock("../../../src/cli/utils/detect-project.js", () => ({
  detectProject: mocks.detectProject,
  inspectDistBuild: mocks.inspectDistBuild,
  resolveEntryFile: mocks.resolveEntryFile,
}));

vi.mock("../../../src/lib/consumer-resolver.js", () => ({
  resolveFrameworkEntry: (rootDir: string, entry: string) =>
    `${rootDir}/node_modules/vextjs/dist/lib/${entry === "dev" ? "dev/dev-entry.js" : "bootstrap.js"}`,
}));

vi.mock("../../../src/cli/utils/preload.js", () => ({
  resolvePreloads: mocks.resolvePreloads,
}));

vi.mock("../../../src/cli/utils/dev-preflight.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../src/cli/utils/dev-preflight.js")
  >()),
  runDevPreflight: mocks.runDevPreflight,
}));

vi.mock("../../../src/lib/dev/cold-restarter.js", () => ({
  ColdRestarter: mocks.MockColdRestarter,
}));

vi.mock("../../../src/lib/dev/file-watcher.js", () => ({
  VextFileWatcher: mocks.MockWatcher,
}));

vi.mock("../../../src/lib/dev/detect-polling.js", () => ({
  shouldUsePolling: mocks.shouldUsePolling,
}));

vi.mock("../../../src/lib/project/owner.js", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../../../src/lib/project/owner.js")>();
  return {
    ...real,
    acquireProjectOwner: async (
      ...args: Parameters<typeof real.acquireProjectOwner>
    ) => {
      const owner = await real.acquireProjectOwner(...args);
      mocks.owners.push(owner);
      return owner;
    },
  };
});

import { startCommand } from "../../../src/cli/start.js";
import { devCommand } from "../../../src/cli/dev.js";

interface MockReadline {
  question: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function createMockChild() {
  const child = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    kill: ReturnType<typeof vi.fn>;
    connected: boolean;
    killed: boolean;
  };

  child.send = vi.fn();
  child.kill = vi.fn(() => true);
  child.connected = true;
  child.killed = false;
  return child;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function setTTY(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", {
    value,
    configurable: true,
  });
  Object.defineProperty(process.stdout, "isTTY", {
    value,
    configurable: true,
  });
}

describe("cli interaction: start/dev", () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleClearSpy: ReturnType<typeof vi.spyOn>;
  let stdinSetRawModeSpy: any;
  let stdinResumeSpy: any;
  let stdinSetEncodingSpy: any;
  let processOnSpy: any;
  let processOnceSpy: any;
  let processExitSpy: any;
  let originalStdinTTY: boolean | undefined;
  let originalStdoutTTY: boolean | undefined;
  let originalSetRawMode: ((mode: boolean) => NodeJS.ReadStream) | undefined;
  let readline: MockReadline;
  let tempDirs: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.restarterInstances.length = 0;
    mocks.watcherInstances.length = 0;
    tempDirs = [];

    originalStdinTTY = process.stdin.isTTY;
    originalStdoutTTY = process.stdout.isTTY;
    originalSetRawMode = (process.stdin as NodeJS.ReadStream).setRawMode;
    setTTY(true);

    Object.defineProperty(process.stdin, "setRawMode", {
      value:
        originalSetRawMode ?? vi.fn(() => process.stdin as NodeJS.ReadStream),
      configurable: true,
      writable: true,
    });

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleClearSpy = vi.spyOn(console, "clear").mockImplementation(() => {});

    stdinSetRawModeSpy = vi
      .spyOn(process.stdin as NodeJS.ReadStream, "setRawMode")
      .mockImplementation(() => process.stdin as NodeJS.ReadStream);
    stdinResumeSpy = vi
      .spyOn(process.stdin, "resume")
      .mockImplementation(() => process.stdin);
    stdinSetEncodingSpy = vi
      .spyOn(process.stdin, "setEncoding")
      .mockImplementation(() => process.stdin);

    processOnSpy = vi.spyOn(process, "on");
    processOnceSpy = vi.spyOn(process, "once");
    processExitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit");
    }) as never);

    const projectRoot = mkdtempSync(join(tmpdir(), "vext-interaction-"));
    tempDirs.push(projectRoot);
    mocks.detectProject.mockReturnValue({
      rootDir: projectRoot,
      srcDir: join(projectRoot, "src"),
      language: "ts",
    });
    mocks.inspectDistBuild.mockReturnValue({
      valid: true,
      hasDistDir: true,
      missing: [],
    });
    mocks.resolveEntryFile.mockReturnValue(
      join(projectRoot, "node_modules/vextjs/dist/lib/bootstrap.js"),
    );
    mocks.resolvePreloads.mockResolvedValue([]);
    mocks.runDevPreflight.mockResolvedValue({
      ok: true,
      typegenOk: true,
      tsOk: true,
    });
    mocks.shouldUsePolling.mockReturnValue(false);

    readline = {
      question: vi.fn().mockResolvedValue("n"),
      close: vi.fn(),
    };
    mocks.createInterface.mockReturnValue(readline);
  });

  afterEach(async () => {
    process.stdin.removeAllListeners("data");
    process.removeAllListeners("SIGINT");
    process.removeAllListeners("SIGTERM");
    if (originalStdinTTY !== undefined) {
      setTTY(originalStdinTTY);
      Object.defineProperty(process.stdout, "isTTY", {
        value: originalStdoutTTY,
        configurable: true,
      });
    }
    Object.defineProperty(process.stdin, "setRawMode", {
      value: originalSetRawMode,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
    for (const owner of mocks.owners.splice(0)) await owner.release();
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempProfilePath(): string {
    const dir = mkdtempSync(join(tmpdir(), "vext-startup-profile-"));
    tempDirs.push(dir);
    return join(dir, "startup-profile.json");
  }

  function createProfile() {
    return {
      enabled: true,
      startedAt: "2026-06-10T00:00:00.000Z",
      startedAtMs: Date.now(),
      elapsedMs: 25,
      events: [
        {
          name: "worker.compile",
          startMs: 1,
          durationMs: 10,
          phase: "compile",
          kind: "event" as const,
        },
      ],
    };
  }

  it("startCommand should prompt on port conflict and send the chosen action back to child", async () => {
    const child = createMockChild();
    mocks.fork.mockReturnValue(child);
    readline.question.mockResolvedValue("k");

    await startCommand(["--port-conflict", "prompt"]);
    child.emit("message", {
      type: "port-conflict",
      host: "127.0.0.1",
      port: 3200,
      details: { pid: 1234, command: "node app.js" },
    });
    await flush();

    expect(mocks.fork).toHaveBeenCalledTimes(1);
    expect(readline.question).toHaveBeenCalledWith(
      expect.stringContaining("Choose: [r]etry / [k]ill / [n]ext / [a]bort"),
    );
    expect(child.send).toHaveBeenCalledWith({
      type: "port-conflict-decision",
      action: "kill",
    });
    expect(readline.close).toHaveBeenCalledTimes(1);
    expect(processOnceSpy).toHaveBeenCalledWith(
      "SIGTERM",
      expect.any(Function),
    );
    expect(processOnceSpy).toHaveBeenCalledWith("SIGINT", expect.any(Function));
  });

  it("startCommand should fail fast for TypeScript projects without a valid dist build", async () => {
    mocks.inspectDistBuild.mockReturnValueOnce({
      valid: false,
      hasDistDir: true,
      missing: [
        "dist/config/default.js",
        "dist/routes/user.js",
        "dist/preload/01-env.mjs",
      ],
    });

    await expect(startCommand([])).rejects.toThrow("process.exit");

    expect(mocks.fork).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("Cannot run TypeScript project with vext start"),
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("dist/routes/user.js"),
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("dist/preload/01-env.mjs"),
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Run "vext build" first'),
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("startCommand should allow JavaScript projects without a dist build", async () => {
    const child = createMockChild();
    mocks.fork.mockReturnValue(child);
    const projectRoot = tempDirs[0]!;
    mocks.detectProject.mockReturnValueOnce({
      rootDir: projectRoot,
      srcDir: join(projectRoot, "src"),
      language: "js",
    });
    mocks.inspectDistBuild.mockReturnValueOnce({
      valid: false,
      hasDistDir: false,
      missing: [],
    });

    await startCommand([]);

    expect(mocks.fork).toHaveBeenCalledTimes(1);
    expect(mocks.fork).toHaveBeenCalledWith(
      expect.any(String),
      [],
      expect.objectContaining({ execArgv: [] }),
    );
  });

  it("startCommand should pass startup profile env and print ready totals from child payload", async () => {
    const child = createMockChild();
    mocks.fork.mockReturnValue(child);

    await startCommand(["--startup-profile", "--port", "3302"]);
    child.emit("message", {
      type: "ready",
      server: { host: "127.0.0.1", port: 3302 },
      startupProfile: {
        ...createProfile(),
        events: [
          {
            name: "start.routes",
            startMs: 1,
            durationMs: 10,
            kind: "event" as const,
          },
        ],
      },
    });
    await flush();

    const forkOptions = mocks.fork.mock.calls[0]?.[2] as
      | { env?: Record<string, string> }
      | undefined;
    expect(forkOptions?.env).toMatchObject({
      VEXT_START_PARENT_READY_LOG: "1",
      VEXT_START_STARTUP_PROFILE: "1",
      VEXT_START_STARTUP_PROFILE_HUMAN: "1",
      VEXT_PORT: "3302",
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vextjs] ready on http://127.0.0.1:3302"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("total="),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vextjs] startup summary"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vextjs] startup profile details"),
    );
  });

  it("startCommand should keep JSON-only profile human-readable output disabled", async () => {
    const child = createMockChild();
    mocks.fork.mockReturnValue(child);
    const profilePath = createTempProfilePath();

    await startCommand(["--startup-profile-json", profilePath]);
    child.emit("message", {
      type: "ready",
      server: { host: "127.0.0.1", port: 3303 },
      startupProfile: createProfile(),
    });
    await flush();

    const forkOptions = mocks.fork.mock.calls[0]?.[2] as
      | { env?: Record<string, string> }
      | undefined;
    expect(forkOptions?.env).toMatchObject({
      VEXT_START_PARENT_READY_LOG: "1",
      VEXT_START_STARTUP_PROFILE: "1",
      VEXT_STARTUP_PROFILE_JSON: profilePath,
    });
    expect(forkOptions?.env?.VEXT_START_STARTUP_PROFILE_HUMAN).toBeUndefined();
    expect(consoleLogSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("startup summary"),
    );
    expect(consoleLogSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("startup profile details"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      `[vextjs] startup profile json: ${profilePath}`,
    );
  });

  it("startCommand should abort automatically when stdio is not interactive", async () => {
    const child = createMockChild();
    mocks.fork.mockReturnValue(child);
    setTTY(false);

    await startCommand(["--port-conflict", "prompt"]);
    child.emit("message", {
      type: "port-conflict",
      port: 3201,
    });
    await flush();

    expect(mocks.createInterface).not.toHaveBeenCalled();
    expect(child.send).toHaveBeenCalledWith({
      type: "port-conflict-decision",
      action: "abort",
    });
  });

  it("devCommand should pause raw mode for the prompt and restore it before replying", async () => {
    readline.question.mockResolvedValue("retry");

    await devCommand([]);
    const restarter = mocks.restarterInstances[0]!;

    restarter.events.onChildMessage?.({
      type: "port-conflict",
      host: "127.0.0.1",
      port: 3300,
      details: { pid: 2233, command: "node dev.js" },
    });
    await flush();

    expect(stdinSetRawModeSpy).toHaveBeenCalledWith(true);
    expect(stdinSetRawModeSpy).toHaveBeenCalledWith(false);
    expect(readline.question).toHaveBeenCalledWith(
      expect.stringContaining("[vext dev] Port 127.0.0.1:3300 is in use"),
    );
    expect(restarter.sendToChild).toHaveBeenCalledWith({
      type: "port-conflict-decision",
      action: "retry",
    });
  });

  it("devCommand should suppress keyboard shortcuts while the port-conflict prompt is active", async () => {
    let resolveQuestion: ((value: string) => void) | undefined;
    readline.question.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveQuestion = resolve;
        }),
    );

    await devCommand([]);
    const restarter = mocks.restarterInstances[0]!;

    restarter.events.onChildMessage?.({
      type: "port-conflict",
      host: "127.0.0.1",
      port: 3301,
    });
    await flush();

    process.stdin.emit("data", "r");
    process.stdin.emit("data", "h");
    process.stdin.emit("data", "?");
    await flush();

    expect(restarter.restart).toHaveBeenCalledTimes(1);
    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
    expect(consoleLogSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("manual cold restart"),
    );

    resolveQuestion?.("a");
    await flush();

    expect(restarter.sendToChild).toHaveBeenCalledWith({
      type: "port-conflict-decision",
      action: "abort",
    });
    expect(consoleClearSpy).not.toHaveBeenCalled();
    expect(processOnSpy).toHaveBeenCalledWith("SIGINT", expect.any(Function));
    expect(processOnSpy).toHaveBeenCalledWith("SIGTERM", expect.any(Function));
  });

  it("devCommand should skip initial start when preflight fails", async () => {
    mocks.runDevPreflight.mockResolvedValueOnce({
      ok: false,
      typegenOk: true,
      tsOk: false,
    });

    await devCommand([]);

    const restarter = mocks.restarterInstances[0]!;
    expect(restarter.restart).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("initial checks failed"),
    );
  });

  it("devCommand should request async TypeScript diagnostics by default", async () => {
    await devCommand([]);

    const restarter = mocks.restarterInstances[0]!;
    expect(restarter.options.env).toMatchObject({
      VEXT_DEV_PARENT_READY_LOG: "1",
    });
    expect(
      (restarter.options.env as Record<string, string>)
        .VEXT_DEV_STARTUP_PROFILE,
    ).toBeUndefined();
    expect(mocks.runDevPreflight).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "initial start",
        tsDiagnosticsMode: "async",
        logTypegenDetails: false,
      }),
    );
  });

  it("devCommand should request blocking TypeScript diagnostics in strict preflight mode", async () => {
    await devCommand(["--strict-preflight"]);

    expect(mocks.runDevPreflight).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "initial start",
        tsDiagnosticsMode: "blocking",
      }),
    );
  });

  it("devCommand should print ready total and profile details only in human profile mode", async () => {
    await devCommand(["--startup-profile"]);
    const restarter = mocks.restarterInstances[0]!;

    expect(restarter.options.env).toMatchObject({
      VEXT_DEV_PARENT_READY_LOG: "1",
      VEXT_DEV_STARTUP_PROFILE: "1",
      VEXT_DEV_STARTUP_PROFILE_HUMAN: "1",
    });
    expect(mocks.runDevPreflight).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "initial start",
        logTypegenDetails: true,
      }),
    );

    restarter.events.onChildMessage?.({
      type: "ready",
      server: { host: "127.0.0.1", port: 3304 },
      startupProfile: createProfile(),
    });
    await flush();

    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vext dev] ready on http://127.0.0.1:3304"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("soft reload enabled"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vext dev] startup summary"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vext dev] startup profile details"),
    );
  });

  it("devCommand should write JSON-only profile without printing summary or details", async () => {
    const profilePath = createTempProfilePath();

    await devCommand(["--startup-profile-json", profilePath]);
    const restarter = mocks.restarterInstances[0]!;

    expect(restarter.options.env).toMatchObject({
      VEXT_DEV_PARENT_READY_LOG: "1",
      VEXT_DEV_STARTUP_PROFILE: "1",
      VEXT_STARTUP_PROFILE_JSON: profilePath,
    });
    expect(
      (restarter.options.env as Record<string, string>)
        .VEXT_DEV_STARTUP_PROFILE_HUMAN,
    ).toBeUndefined();

    restarter.events.onChildMessage?.({
      type: "ready",
      server: { host: "127.0.0.1", port: 3305 },
      startupProfile: createProfile(),
    });
    await flush();

    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining("[vext dev] ready on http://127.0.0.1:3305"),
    );
    expect(consoleLogSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("startup summary"),
    );
    expect(consoleLogSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("startup profile details"),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      `[vext dev] startup profile json: ${profilePath}`,
    );
  });

  it("devCommand should skip reload when preflight fails on file change", async () => {
    mocks.runDevPreflight
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      })
      .mockResolvedValueOnce({
        ok: false,
        typegenOk: false,
        tsOk: true,
      });

    await devCommand([]);
    const watcher = mocks.watcherInstances[0]!;
    const restarter = mocks.restarterInstances[0]!;

    await watcher.handlers.get("change")?.({
      files: [{ path: "src/services/example.ts", type: "modify" }],
      action: "soft",
    });

    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
  });

  it("devCommand should stop a mutated child before preflight and recover on a later save", async () => {
    mocks.runDevPreflight
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      })
      .mockResolvedValueOnce({
        ok: false,
        typegenOk: true,
        tsOk: false,
      })
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      });

    await devCommand(["--strict-preflight"]);
    const restarter = mocks.restarterInstances[0]!;
    const watcher = mocks.watcherInstances[0]!;

    restarter.events.onChildMessage?.({
      type: "request-cold-restart",
      reason: "soft reload failed after runtime mutation",
    });
    await flush();
    await flush();

    expect(restarter.kill).toHaveBeenCalledTimes(1);
    expect(restarter.restart).toHaveBeenCalledTimes(1);
    expect(restarter.kill.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.runDevPreflight.mock.invocationCallOrder[1]!,
    );

    await watcher.handlers.get("change")?.({
      files: [{ path: "src/routes/example.ts", type: "modify" }],
      action: "soft",
    });

    expect(restarter.restart).toHaveBeenCalledTimes(2);
    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
  });

  it("devCommand should retry a save received while runtime recovery is pending", async () => {
    let resolveRecoveryPreflight!: (result: {
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }) => void;
    const recoveryPreflight = new Promise<{
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }>((resolve) => {
      resolveRecoveryPreflight = resolve;
    });

    mocks.runDevPreflight
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      })
      .mockImplementationOnce(() => recoveryPreflight)
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      });

    await devCommand(["--strict-preflight"]);
    const restarter = mocks.restarterInstances[0]!;
    const watcher = mocks.watcherInstances[0]!;

    restarter.events.onChildMessage?.({
      type: "request-cold-restart",
      reason: "soft reload failed after runtime mutation",
    });
    await flush();
    await flush();

    const savedChange = watcher.handlers.get("change")?.({
      files: [{ path: "src/routes/recovered.ts", type: "modify" }],
      action: "soft",
    });

    resolveRecoveryPreflight({
      ok: false,
      typegenOk: true,
      tsOk: false,
    });
    await savedChange;
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.runDevPreflight).toHaveBeenCalledTimes(3);
    expect(restarter.kill).toHaveBeenCalledTimes(2);
    expect(restarter.restart).toHaveBeenCalledTimes(2);
    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
  });

  it("devCommand should replay a save received while the replacement child starts", async () => {
    let resolveReplacementRestart!: () => void;
    const replacementRestart = new Promise<void>((resolve) => {
      resolveReplacementRestart = resolve;
    });

    mocks.runDevPreflight
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      })
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      })
      .mockResolvedValueOnce({
        ok: true,
        typegenOk: true,
        tsOk: true,
      });

    await devCommand(["--strict-preflight"]);
    const restarter = mocks.restarterInstances[0]!;
    const watcher = mocks.watcherInstances[0]!;
    restarter.restart.mockImplementationOnce(() => replacementRestart);

    restarter.events.onChildMessage?.({
      type: "request-cold-restart",
      reason: "soft reload failed after runtime mutation",
    });
    await flush();
    await flush();

    const savedChange = watcher.handlers.get("change")?.({
      files: [{ path: "src/routes/starting.ts", type: "modify" }],
      action: "soft",
    });

    resolveReplacementRestart();
    await savedChange;
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.runDevPreflight).toHaveBeenCalledTimes(3);
    expect(restarter.kill).toHaveBeenCalledTimes(1);
    expect(restarter.restart).toHaveBeenCalledTimes(3);
    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
  });

  it("devCommand should rebuild frontend for src/frontend changes", async () => {
    await devCommand([]);
    const watcher = mocks.watcherInstances[0]!;
    const restarter = mocks.restarterInstances[0]!;
    const file = { path: "src/frontend/pages/index.tsx", type: "modify" };

    await watcher.handlers.get("change")?.({
      files: [file],
      action: "client",
    });

    expect(restarter.requestOperation).toHaveBeenCalledWith({
      operation: "frontend-rebuild",
      files: [file],
    });
    expect(restarter.requestOperation).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "reload" }),
    );
  });

  it("devCommand serializes preflight, repeated saves and manual restart", async () => {
    await devCommand([]);
    const checks = mocks.runDevPreflight.mock.calls[0]![0].checks;
    const invalidate = vi.spyOn(checks, "invalidate");
    let release!: (value: {
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }) => void;
    mocks.runDevPreflight.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const watcher = mocks.watcherInstances[0]!;
    const first = watcher.handlers.get("change")?.({
      action: "soft",
      files: [{ path: "src/routes/a.ts", type: "modify" }],
    });
    await vi.waitFor(() =>
      expect(mocks.runDevPreflight).toHaveBeenCalledTimes(2),
    );
    const second = watcher.handlers.get("change")?.({
      action: "soft",
      files: [{ path: "src/routes/b.ts", type: "modify" }],
    });
    // Both saves must invalidate results before the second preflight can run.
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(mocks.runDevPreflight).toHaveBeenCalledTimes(2);
    process.stdin.emit("data", "r");
    await flush();
    expect(mocks.runDevPreflight).toHaveBeenCalledTimes(2);
    release({ ok: true, typegenOk: true, tsOk: true });
    await Promise.all([first, second]);
    await vi.waitFor(() =>
      expect(mocks.restarterInstances[0]!.restart).toHaveBeenCalledTimes(2),
    );
    expect(mocks.restarterInstances[0]!.requestOperation).toHaveBeenCalledTimes(
      2,
    );
    expect(mocks.runDevPreflight).toHaveBeenCalledTimes(4);
  });

  it("devCommand keeps saves received during its initial preflight", async () => {
    let release!: (value: {
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }) => void;
    mocks.runDevPreflight.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const starting = devCommand([]);
    await vi.waitFor(() =>
      expect(mocks.runDevPreflight).toHaveBeenCalledTimes(1),
    );
    const watcher = mocks.watcherInstances[0]!;
    expect(watcher.start).toHaveBeenCalledTimes(1);
    const saved = watcher.handlers.get("change")?.({
      action: "cold",
      files: [{ path: "src/config/default.ts", type: "modify" }],
    });
    release({ ok: true, typegenOk: true, tsOk: true });
    await starting;
    await saved;
    expect(mocks.restarterInstances[0]!.restart).toHaveBeenCalledTimes(2);
  });

  it("devCommand waits for saturated work before retrying a saved file", async () => {
    const { DevOperationQueue } =
      await import("../../../src/lib/dev/operation-queue.js");
    await devCommand([]);
    let release!: (value: {
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }) => void;
    mocks.runDevPreflight.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    process.stdin.emit("data", "r");
    await vi.waitFor(() =>
      expect(mocks.runDevPreflight).toHaveBeenCalledTimes(2),
    );
    for (let index = 1; index < 64; index++) process.stdin.emit("data", "r");
    const run = DevOperationQueue.prototype.run;
    let submissions = 0;
    const submit = vi
      .spyOn(DevOperationQueue.prototype, "run")
      .mockImplementation(function (
        this: InstanceType<typeof DevOperationQueue>,
        operation,
      ) {
        submissions++;
        // Bound the old immediate-retry loop so this regression cannot freeze Vitest.
        if (submissions === 4)
          release({ ok: true, typegenOk: true, tsOk: true });
        return run.call(this, operation);
      });
    let timerSubmissions = 0;
    const yielded = new Promise<void>((resolve) =>
      setTimeout(() => {
        timerSubmissions = submissions;
        release({ ok: true, typegenOk: true, tsOk: true });
        resolve();
      }, 0),
    );
    const saved = mocks.watcherInstances[0]!.handlers.get("change")?.({
      action: "soft",
      files: [{ path: "src/routes/saturated.ts", type: "modify" }],
    });
    try {
      await yielded;
      await saved;
      expect(timerSubmissions).toBe(1);
      expect(
        mocks.restarterInstances[0]!.requestOperation,
      ).toHaveBeenCalledWith({
        operation: "reload",
        files: [{ path: "src/routes/saturated.ts", type: "modify" }],
      });
    } finally {
      submit.mockRestore();
    }
  });

  it("devCommand shutdown cancels queued saves and cannot restart after a pending preflight finishes", async () => {
    await devCommand([]);
    let release!: (value: {
      ok: boolean;
      typegenOk: boolean;
      tsOk: boolean;
    }) => void;
    mocks.runDevPreflight.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const watcher = mocks.watcherInstances[0]!;
    const pending = watcher.handlers.get("change")?.({
      action: "cold",
      files: [{ path: "src/config/default.ts", type: "modify" }],
    });
    await vi.waitFor(() =>
      expect(mocks.runDevPreflight).toHaveBeenCalledTimes(2),
    );
    processExitSpy.mockImplementation(() => undefined as never);
    process.emit("SIGTERM");
    release({ ok: true, typegenOk: true, tsOk: true });
    await pending;
    await vi.waitFor(() => expect(processExitSpy).toHaveBeenCalledWith(0));
    expect(mocks.restarterInstances[0]!.restart).toHaveBeenCalledTimes(1);
    expect(
      mocks.restarterInstances[0]!.requestOperation,
    ).not.toHaveBeenCalled();
    expect(watcher.stop).toHaveBeenCalledTimes(1);
  });

  it("devCommand restarts a dead worker instead of discarding a source save", async () => {
    await devCommand([]);
    const restarter = mocks.restarterInstances[0]!;
    restarter.isChildAlive.mockReturnValue(false);
    await mocks.watcherInstances[0]!.handlers.get("change")?.({
      action: "soft",
      files: [{ path: "src/routes/a.ts", type: "modify" }],
    });
    expect(restarter.restart).toHaveBeenCalledTimes(2);
    expect(restarter.requestOperation).not.toHaveBeenCalled();
  });

  it("devCommand treats a missing operation reply as unknown state and recovers before the next save", async () => {
    await devCommand([]);
    const restarter = mocks.restarterInstances[0]!;
    restarter.requestOperation.mockRejectedValueOnce(
      new Error("IPC disconnected"),
    );
    const change = mocks.watcherInstances[0]!.handlers.get("change")!;
    await change({
      action: "soft",
      files: [{ path: "src/routes/a.ts", type: "modify" }],
    });
    expect(restarter.kill).toHaveBeenCalled();
    await change({
      action: "soft",
      files: [{ path: "src/routes/b.ts", type: "modify" }],
    });
    expect(restarter.restart).toHaveBeenCalledTimes(2);
    expect(restarter.requestOperation).toHaveBeenCalledTimes(1);
  });
});
