import { stop as stopEsbuild } from "esbuild";
import { devBootstrap, DevCleanupError } from "./dev-bootstrap.js";
import { reportedBuildSummary } from "./compiler.js";
import {
  DevStartupError,
  formatErrorWithStack,
  formatStartupError,
} from "./startup-diagnostics.js";
import { VextJobDefinitionError } from "../jobs/job-errors.js";
import {
  acquireProjectOwner,
  adoptProjectOwner,
  type ProjectOwnerGrant,
} from "../project/owner.js";

/**
 * dev-entry.ts — Dev 子进程入口（Phase 2A）
 *
 * 此文件是 ColdRestarter 通过 `child_process.fork()` 执行的入口点。
 *
 * 职责：
 *   1. 从环境变量读取项目根目录（VEXT_ROOT）
 *   2. 调用 devBootstrap() 执行完整的 dev 模式初始化
 *   3. 捕获启动失败并以非零码退出（通知 ColdRestarter 启动失败）
 *
 * 环境变量：
 *   - VEXT_ROOT — 用户项目根目录（由 cli/dev.ts 设置）
 *   - VEXT_DEV_MODE=1 — dev 模式标识（由 ColdRestarter 设置）
 *
 * 进程通信：
 *   - devBootstrap 在初始化完成后通过 IPC 发送 `{ type: 'ready' }`
 *   - ColdRestarter.waitForReady() 接收此消息后认为启动成功
 *   - 启动失败时进程以 exit code 1 退出，ColdRestarter 捕获 'exit' 事件
 *
 * 注意：
 *   - 此文件编译为 CJS .js 后由 fork 直接执行，无需 tsx loader
 *   - 不要在此文件中添加复杂逻辑，所有初始化逻辑都在 devBootstrap 中
 *
 * @module lib/dev/dev-entry
 * @see 11d-bootstrap-cli.md §4（Dev 模式 Bootstrap）
 * @see 11d-bootstrap-cli.md §1（ColdRestarter 实现）
 * @see IMPLEMENTATION-PLAN.md 任务 2.4
 */

// ── 读取项目根目录 ──────────────────────────────────────────

const projectRoot = process.env.VEXT_ROOT;

if (!projectRoot) {
  console.error(
    "[vext dev] VEXT_ROOT environment variable is not set.\n" +
      "           This file should be executed by ColdRestarter via fork(),\n" +
      "           not run directly.",
  );
  process.exit(1);
}

// ── 执行 devBootstrap ──────────────────────────────────────

async function startOwnedWorker(
  rootDir: string,
  shutdownSignal: AbortSignal,
): Promise<void> {
  shutdownSignal.throwIfAborted();
  const grant =
    process.env.VEXT_DEV_OWNER_REQUIRED === "1"
      ? await new Promise<ProjectOwnerGrant>((resolve, reject) => {
          const cleanup = () => {
            clearTimeout(timer);
            process.off("message", onMessage);
            process.off("disconnect", onGrantDisconnect);
            shutdownSignal.removeEventListener("abort", onGrantAbort);
          };
          const timer = setTimeout(() => {
            cleanup();
            reject(new Error("[vext dev] parent owner grant timed out"));
          }, 5000);
          const onMessage = (value: unknown) => {
            if (
              value &&
              typeof value === "object" &&
              (value as Record<string, unknown>).type === "owner-grant"
            ) {
              cleanup();
              const grant = (value as { grant?: ProjectOwnerGrant }).grant;
              // A missing parent grant must not select standalone ownership.
              if (!grant)
                reject(new Error("[vext dev] Invalid parent writer grant."));
              else resolve(grant);
            }
          };
          const onGrantDisconnect = () => {
            cleanup();
            reject(
              new Error("[vext dev] parent disconnected before owner grant"),
            );
          };
          const onGrantAbort = () => {
            cleanup();
            reject(shutdownSignal.reason);
          };
          shutdownSignal.addEventListener("abort", onGrantAbort, {
            once: true,
          });
          process.on("message", onMessage);
          process.once("disconnect", onGrantDisconnect);
          if (!process.connected || !process.send) {
            cleanup();
            reject(new Error("[vext dev] missing parent IPC channel"));
          } else
            process.send({ type: "owner-request" }, (error) => {
              if (error) {
                cleanup();
                reject(error);
              }
            });
        })
      : undefined;
  shutdownSignal.throwIfAborted();
  const owner = grant
    ? await adoptProjectOwner(rootDir, grant)
    : await acquireProjectOwner(rootDir, "dev");
  let close: (() => Promise<void>) | undefined;
  let disconnected = false;
  let disconnectDeadline: NodeJS.Timeout | undefined;
  const onDisconnect = () => {
    disconnected = true;
    disconnectDeadline = setTimeout(() => process.exit(1), 2000);
    if (close)
      void close().then(
        () => {
          clearTimeout(disconnectDeadline);
          process.exit(0);
        },
        (error: unknown) => {
          console.error("[vext dev] orphan worker cleanup failed:", error);
          clearTimeout(disconnectDeadline);
          process.exit(1);
        },
      );
  };
  process.once("disconnect", onDisconnect);
  try {
    const result = await owner.run(() =>
      devBootstrap({ projectRoot: rootDir, shutdownSignal }),
    );
    close = result.close;
    if (disconnected) {
      await close();
      clearTimeout(disconnectDeadline);
      process.exit(0);
    }
  } catch (error) {
    process.off("disconnect", onDisconnect);
    if (!(error instanceof DevCleanupError)) await owner.release();
    throw error;
  }
}

// A native signal during startup must follow the same path as IPC shutdown.
// Otherwise Node exits before the worker can dispose its compiler and owner.
// Bootstrap attaches the existing shutdown routine once its resources are ready.
const shutdown = new AbortController();
const canceled = new Error("[vext dev] worker startup canceled by shutdown");
const requestShutdown = () => shutdown.abort(canceled);
const onShutdownMessage = (message: unknown) => {
  if (
    message &&
    typeof message === "object" &&
    (message as Record<string, unknown>).type === "shutdown"
  ) {
    requestShutdown();
  }
};
process.on("SIGTERM", requestShutdown);
process.on("SIGINT", requestShutdown);
process.on("message", onShutdownMessage);
startOwnedWorker(projectRoot, shutdown.signal).catch(async (err: unknown) => {
  process.off("message", onShutdownMessage);
  if (err === canceled) {
    // Context disposal leaves the unref'ed esbuild service alive. Only the
    // exiting worker owns this service, never an in-process bootstrap caller.
    await stopEsbuild();
    console.info(canceled.message);
    process.exit(0);
  }
  // devBootstrap 内部已做资源清理（server/compiler/internals），
  // 这里只需要输出错误信息并退出。
  //
  // ColdRestarter.waitForReady() 会捕获 'exit' 事件（非零码），
  // 并将错误传播给 cli/dev.ts 的调用方。

  console.error("[vext dev] worker startup failed:");

  const summary = reportedBuildSummary(err);
  if (summary) {
    console.error(summary);
  } else if (
    err instanceof DevStartupError ||
    (err instanceof VextJobDefinitionError && err.cause instanceof Error)
  ) {
    console.error(formatStartupError(err));
  } else if (err instanceof Error) {
    console.error(formatErrorWithStack(err));
  } else {
    console.error(err);
  }

  // A forced exit can discard diagnostics queued on a piped stderr.
  await new Promise<void>((resolve) =>
    process.stderr.write("", () => resolve()),
  );
  process.exit(1);
});
