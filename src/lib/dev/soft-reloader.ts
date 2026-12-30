import path from "node:path";
import { sendMessageToParent } from "../ipc-message.js";

import { reportedBuildSummary, type DevCompiler } from "./compiler.js";
import type { DevRouteManifestPayload } from "./route-manifest.js";
import type { HotSwappableHandler } from "./hot-swappable-handler.js";
import { invalidateAndEvict } from "./cache-invalidator.js";
import { reloadServices } from "./service-reloader.js";
import type { ServiceReloadResult } from "./service-reloader.js";
import type { ModelReloadResult } from "./model-reloader.js";
import { reloadRoutes } from "./route-reloader.js";
import type {
  RouteReloaderApp,
  RouteReloaderMiddleware,
  MiddlewareRegistry,
  AdapterResolver,
  RoutesLoader,
  ErrorHandlerFactory,
  NotFoundHandlerFactory,
  BuiltinMiddlewareCreators,
} from "./route-reloader.js";
import { reloadLocales } from "./i18n-reloader.js";
import { resolveLocaleDirectory } from "../project/layout.js";
import { isPathInside } from "../path-boundary.js";
import { resolveJobsDirectory } from "../jobs/job-loader.js";
import type { VextJobsConfig } from "../jobs/types.js";
import type { ConfigureI18nFn } from "./i18n-reloader.js";
import { reportMemoryIfNeeded } from "./memory-monitor.js";
import type { MemoryReport } from "./memory-monitor.js";
import type { FileChangeInfo } from "./file-watcher.js";

/**
 * soft-reloader.ts — Soft Reload 完整流程编排器（Phase 2B）
 *
 * 封装 Soft Reload 的完整流程，包含：
 *
 *   1. 分级编译（Tier 1: transform 单文件 / Tier 2: rebuild 全量增量）
 *   2. require.cache 精确清除（反向依赖图 BFS）
 *   3. 级联爆炸检测（>80% 缓存失效 → 降级 Cold Restart）
 *   4. i18n 语言包热替换
 *   5. 中间件定义重载
 *   6. 选择性 Service 实例重载（仅 invalidated 的）
 *   7. 路由重载（Fresh Adapter 策略）
 *   8. requestHandler 原子替换（HotSwappableHandler.swap）
 *   9. 内存监控
 *
 * 并发保护（v2.2）：
 *   - reload 锁 + 待处理队列
 *   - 快速连续保存时自动合并变更文件
 *   - 当前 reload 完成后自动处理队列
 *
 * 降级策略：
 *   - 编译阶段失败 → 不调用 swap()，旧 handler 继续服务
 *   - 缓存失效后的任一步失败 → 请求 Cold Restart，以新进程恢复一致运行态
 *   - 级联爆炸检测 → 通过 IPC 请求 Cold Restart
 *   - 编译错误 → 打印错误信息，等待用户修复后再次触发
 *
 * @module lib/dev/soft-reloader
 * @see 11b-soft-reload.md §7（完整流程伪代码）
 * @see 11d-bootstrap-cli.md §3（createApp reload 能力）
 * @see 11e-edge-cases.md §1（Reload 失败回退）
 * @see IMPLEMENTATION-PLAN.md 任务 2.8
 */

// ── 类型定义 ────────────────────────────────────────────────

/**
 * 最小化的 Logger 接口
 */
export interface SoftReloaderLogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/**
 * 中间件加载函数类型
 *
 * 与 middleware-loader.ts 的 loadMiddlewares 签名兼容。
 */
export type MiddlewareLoader = (
  middlewaresDir: string,
  declarations: unknown[],
  logger: SoftReloaderLogger,
  lifecycleLevel?: "concise" | "verbose",
  rootDir?: string,
) => Promise<MiddlewareRegistry>;

/**
 * SoftReloader 依赖注入选项
 *
 * 所有外部依赖通过构造选项注入，便于单元测试和解耦。
 */
export interface SoftReloaderOptions {
  commitRouteManifest?: (candidate: DevRouteManifestPayload) => Promise<void>;
  /** DevCompiler 实例（编译 + 路径映射） */
  compiler: DevCompiler;

  /** HotSwappableHandler 实例（原子替换 handler） */
  hotHandler: HotSwappableHandler;

  /** VextApp 实例（需要 services / logger / adapter / config） */
  app: RouteReloaderApp;

  /** 框架运行时配置 */
  config: Record<string, unknown>;

  /** Logger 实例 */
  logger: SoftReloaderLogger;

  /** Adapter 解析函数（创建全新 adapter 实例） */
  resolveAdapter: AdapterResolver;

  /** 路由加载函数 */
  loadRoutes: RoutesLoader;

  /** 中间件加载函数 */
  loadMiddlewares: MiddlewareLoader;

  /** 错误处理器工厂 */
  createErrorHandler: ErrorHandlerFactory;

  /** 404 处理器工厂 */
  createNotFoundHandler: NotFoundHandlerFactory;

  /** 内置中间件创建器集合 */
  builtinMiddlewares: BuiltinMiddlewareCreators;

  /**
   * i18n 配置回调（可选）
   *
   * 如果提供，soft reload 时会重新加载 locales/ 并调用此回调
   * 将新语言包注册到 schema-dsl。
   */
  configureI18n?: ConfigureI18nFn;

  /**
   * 获取插件全局中间件列表的函数
   *
   * 通常绑定为 () => internals.getGlobalMiddlewares()
   */
  getGlobalMiddlewares: () => RouteReloaderMiddleware[];

  /**
   * OpenAPI 配置（可选）
   *
   * 如果提供，soft reload 时会传递给 reloadRoutes()，
   * 使其在路由重载后自动重新生成 OpenAPI spec 并注册文档端点。
   * 修复 BUG-022：热重载后 /docs 和 /openapi.json 返回 404。
   */
  openapiConfig?: Record<string, unknown>;

  /**
   * Model 重载函数（可选）
   *
   * 如果提供，soft reload 时在 services 重载之后、routes 重载之前
   * 调用此函数重新加载变更的 model 定义。
   * 仅当 monSQLize 插件已加载时注入。
   */
  reloadModels?: (invalidated: Set<string>) => Promise<ModelReloadResult>;
}

/**
 * Soft Reload 单次执行结果
 */
export interface SoftReloadResult {
  /** 是否成功 */
  success: boolean;

  /** 是否请求了 Cold Restart（级联爆炸或运行态可能已被修改后的失败） */
  requestedColdRestart: boolean;

  /** 总耗时（毫秒） */
  elapsed: number;

  /** 编译耗时（毫秒） */
  compileTime: number;

  /** 缓存清除耗时（毫秒） */
  cacheTime: number;

  /** i18n 重载耗时（毫秒） */
  i18nTime: number;

  /** 中间件重载耗时（毫秒） */
  middlewareTime: number;

  /** 服务重载耗时（毫秒） */
  serviceTime: number;

  /** Model 重载耗时（毫秒） */
  modelTime: number;

  /** 路由重载耗时（毫秒） */
  routeTime: number;

  /** handler 替换耗时（毫秒） */
  swapTime: number;

  /** 使用的 Tier（T1:code / T2:structural） */
  tier: "T1:code" | "T2:structural";

  /** 驱逐的模块数量 */
  evictedModules: number;

  /** 服务重载结果 */
  serviceResult?: ServiceReloadResult;

  /** Model 重载结果 */
  modelResult?: ModelReloadResult;

  /** 内存报告 */
  memoryReport?: MemoryReport;

  /** 错误信息（失败时） */
  error?: string;
}

// ── SoftReloader 类 ─────────────────────────────────────────

/**
 * SoftReloader — Soft Reload 编排器
 *
 * 核心职责：
 *   1. 编排 Soft Reload 的完整流程（7 个步骤）
 *   2. 管理并发保护（reload 锁 + 待处理队列）
 *   3. 提供降级策略（失败回退 + 级联检测）
 *
 * 使用方式（dev-bootstrap.ts 中创建）：
 *
 * ```ts
 * const softReloader = new SoftReloader({
 *   compiler,
 *   hotHandler,
 *   app,
 *   config,
 *   logger: app.logger,
 *   resolveAdapter,
 *   loadRoutes,
 *   loadMiddlewares,
 *   createErrorHandler,
 *   createNotFoundHandler,
 *   builtinMiddlewares,
 *   configureI18n,
 *   getGlobalMiddlewares: () => internals.getGlobalMiddlewares(),
 * });
 *
 * // IPC 消息中调用
 * process.on('message', async (msg) => {
 *   if (msg.type === 'reload') {
 *     await softReloader.reload(msg.files);
 *   }
 * });
 * ```
 */
export class SoftReloader {
  private readonly commitRouteManifest?: SoftReloaderOptions["commitRouteManifest"];
  private readonly compiler: DevCompiler;
  private readonly hotHandler: HotSwappableHandler;
  private readonly app: RouteReloaderApp;
  private readonly config: Record<string, unknown>;
  private readonly logger: SoftReloaderLogger;
  private readonly resolveAdapterFn: AdapterResolver;
  private readonly loadRoutesFn: RoutesLoader;
  private readonly loadMiddlewaresFn: MiddlewareLoader;
  private readonly createErrorHandlerFn: ErrorHandlerFactory;
  private readonly createNotFoundHandlerFn: NotFoundHandlerFactory;
  private readonly builtinMiddlewares: BuiltinMiddlewareCreators;
  private readonly configureI18n?: ConfigureI18nFn;
  private readonly getGlobalMiddlewares: () => RouteReloaderMiddleware[];
  private readonly openapiConfig?: Record<string, unknown>;
  private readonly reloadModelsFn?: (
    invalidated: Set<string>,
  ) => Promise<ModelReloadResult>;

  /**
   * v2.2 并发锁 — 防止多次 softReload 并行执行
   *
   * 当 reload() 正在执行时，后续的 reload() 调用将变更文件
   * 暂存到待处理队列中，当前 reload 完成后自动处理队列。
   */
  private reloadLock = false;
  private reloadTask: Promise<SoftReloadResult> | null = null;

  /**
   * 待处理的变更文件队列
   *
   * 在 reloadLock 为 true 时，新的变更文件被暂存到此队列。
   * 当前 reload 完成后取出并执行。
   *
   * 合并策略：按 path 去重，保留最新的 type。
   */
  private pendingReload: FileChangeInfo[] | null = null;

  /**
   * 缓存失效后已请求 Cold Restart。
   *
   * 当前进程的运行态可能已被部分修改，直到父进程 fork 新 Worker 前都
   * 不允许再编译、驱逐缓存或交换 handler。
   */
  private coldRestartRequested = false;

  /**
   * 累计成功 reload 次数
   */
  private successCount = 0;

  /**
   * 累计失败 reload 次数
   */
  private failureCount = 0;

  private get lifecycleLevel(): "concise" | "verbose" {
    const logger = this.config.logger as Record<string, unknown> | undefined;
    return logger?.lifecycleLevel === "verbose" ? "verbose" : "concise";
  }

  constructor(options: SoftReloaderOptions) {
    this.commitRouteManifest = options.commitRouteManifest;
    this.compiler = options.compiler;
    this.hotHandler = options.hotHandler;
    this.app = options.app;
    this.config = options.config;
    this.logger = options.logger;
    this.resolveAdapterFn = options.resolveAdapter;
    this.loadRoutesFn = options.loadRoutes;
    this.loadMiddlewaresFn = options.loadMiddlewares;
    this.createErrorHandlerFn = options.createErrorHandler;
    this.createNotFoundHandlerFn = options.createNotFoundHandler;
    this.builtinMiddlewares = options.builtinMiddlewares;
    this.configureI18n = options.configureI18n;
    this.getGlobalMiddlewares = options.getGlobalMiddlewares;
    this.openapiConfig = options.openapiConfig;
    this.reloadModelsFn = options.reloadModels;
  }

  // ── 公开方法 ──────────────────────────────────────────────

  /**
   * reload — Soft Reload 入口（含并发保护）
   *
   * 如果当前正在 reload，将变更暂存到队列中等待。
   * 当前 reload 完成后自动取出队列中的变更并执行。
   *
   * @param changedFiles 变更文件信息列表
   * @returns 最后一次 reload 的结果
   */
  async reload(changedFiles: FileChangeInfo[]): Promise<SoftReloadResult> {
    if (this.coldRestartRequested) {
      this.logger.debug(
        "[hot-reload] cold restart pending, ignoring additional reload request.",
      );
      return this.createColdRestartPendingResult();
    }

    // ── 并发保护：合并到待处理队列 ──────────────────────
    if (this.reloadLock) {
      if (this.pendingReload) {
        // 按 path 去重，保留最新的 type
        const map = new Map(this.pendingReload.map((f) => [f.path, f]));
        for (const f of changedFiles) {
          const previous = map.get(f.path);
          map.set(
            f.path,
            previous && previous.type !== "modify" && f.type === "modify"
              ? { ...f, type: "add" }
              : f,
          );
        }
        this.pendingReload = [...map.values()];
      } else {
        this.pendingReload = [...changedFiles];
      }
      this.logger.debug(
        `[hot-reload] reload in progress, queued ${changedFiles.length} file(s)`,
      );
      // 排队不等于处理成功；所有调用等到覆盖积压变更的真实结果。
      return this.reloadTask!;
    }

    this.reloadLock = true;
    this.reloadTask = Promise.resolve().then(() =>
      this.drainReloads(changedFiles),
    );
    return this.reloadTask;
  }

  private async drainReloads(
    changedFiles: FileChangeInfo[],
  ): Promise<SoftReloadResult> {
    let lastResult: SoftReloadResult;

    try {
      lastResult = await this.doSoftReload(changedFiles);
      if (lastResult.requestedColdRestart) {
        this.pendingReload = null;
        return lastResult;
      }

      // ── 处理待处理队列 ────────────────────────────────
      while (this.pendingReload !== null) {
        const next = this.pendingReload;
        this.pendingReload = null;
        this.logger.info(
          `[hot-reload] processing queued changes: ${next.length} file(s)`,
        );
        lastResult = await this.doSoftReload(next);
        if (lastResult.requestedColdRestart) {
          this.pendingReload = null;
          return lastResult;
        }
      }

      return lastResult;
    } finally {
      this.reloadLock = false;
      this.reloadTask = null;
    }
  }

  /**
   * 获取累计成功 reload 次数
   */
  getSuccessCount(): number {
    return this.successCount;
  }

  /**
   * 获取累计失败 reload 次数
   */
  getFailureCount(): number {
    return this.failureCount;
  }

  /**
   * 检查当前是否正在 reload
   */
  isReloading(): boolean {
    return this.reloadLock;
  }

  /**
   * 检查是否有待处理的变更
   */
  hasPendingChanges(): boolean {
    return this.pendingReload !== null;
  }

  private createColdRestartPendingResult(): SoftReloadResult {
    return {
      success: false,
      requestedColdRestart: true,
      elapsed: 0,
      compileTime: 0,
      cacheTime: 0,
      i18nTime: 0,
      middlewareTime: 0,
      serviceTime: 0,
      modelTime: 0,
      routeTime: 0,
      swapTime: 0,
      tier: "T1:code",
      evictedModules: 0,
      error: "cold restart pending",
    };
  }

  private requestColdRestart(reason: string): void {
    if (this.coldRestartRequested) return;

    this.coldRestartRequested = true;
    this.pendingReload = null;
    if (process.send)
      sendMessageToParent({ type: "request-cold-restart", reason }).catch(
        (error) => {
          this.logger.error(
            "[vext dev] cold restart notification failed:",
            error,
          );
        },
      );
  }

  // ── 私有方法 ──────────────────────────────────────────────

  /**
   * doSoftReload — 实际执行 Soft Reload（完整 7 步流程）
   *
   * 流程：
   *   0. 分级编译：modify → compileSingle (Tier 1, O(1))
   *                add/delete → rebuildWithNewEntryPoints (Tier 2, O(N))
   *   1. 清除 require.cache（编译产物及其依赖者）
   *   2. 重载 i18n（如变更包含 locales/）
   *   3. 重载 middleware definitions
   *   4. 选择性重载 services（仅 invalidated 的实例）
   *   5. 创建新 adapter 实例 + 重载 routes + buildHandler
   *   6. 原子替换 handler
   *   7. 内存监控
   *
   * 保持不变的：app、config、plugins、DB 连接、server socket、未变更的 service 实例
   *
   * @param changedFiles 变更文件信息列表（FileChangeInfo[]）
   * @returns 单次 reload 结果
   */
  private async doSoftReload(
    changedFiles: FileChangeInfo[],
  ): Promise<SoftReloadResult> {
    const startTime = performance.now();
    let compileEnd = startTime;
    let cacheEnd = startTime;
    let i18nEnd = startTime;
    let mwEnd = startTime;
    let svcEnd = startTime;
    let modelEnd = startTime;
    let routeEnd = startTime;
    let swapEnd = startTime;
    // 缓存失效之后，后续阶段可能已改动共享运行态（services/models/i18n/cache）。
    // 此后失败不能只保留旧 handler，必须让父进程替换当前 Worker。
    let requiresColdRestartOnFailure = false;

    const reloadAll = changedFiles.some(
      (file) => file.path === "src/" || file.path === "src",
    );
    // Prisma declarations can feed Models Docs when the routes are rebuilt.
    // They have no backend artifact or module-cache entry.
    const hasPrismaChange = changedFiles.some((file) =>
      file.path.endsWith(".prisma"),
    );
    const backendChanges = hasPrismaChange
      ? changedFiles.filter((file) => !file.path.endsWith(".prisma"))
      : changedFiles;
    const hasStructuralChange =
      reloadAll ||
      changedFiles.some((f) => f.type === "add" || f.type === "delete");
    const tier: "T1:code" | "T2:structural" = hasStructuralChange
      ? "T2:structural"
      : "T1:code";

    try {
      // ── Step 0: 分级编译 ────────────────────────────────

      if (hasStructuralChange) {
        // Tier 2: 结构变更 → 重建 esbuild context + 全量增量编译
        await this.compiler.rebuildWithNewEntryPoints();
      } else {
        // Tier 1: 代码变更 → 单文件编译（O(1)，与项目大小无关）
        const projectRoot = this.compiler.getProjectRoot();
        const srcFiles = backendChanges
          .filter((f) => f.path.startsWith("src/"))
          .map((f) => path.resolve(projectRoot, f.path));

        if (srcFiles.length > 0) {
          await this.compiler.compileFiles(srcFiles);
        }
      }
      compileEnd = performance.now();

      // ── Step 1: 清除 require.cache ──────────────────────

      const outDir = this.compiler.getOutDir();
      const filePaths = backendChanges.map((f) => f.path);
      const compiledFiles = reloadAll
        ? [outDir]
        : filePaths.map((f) => this.compiler.resolveCompiled(f));

      // 从缓存失效开始即可能出现部分运行态变更；即使该操作自身抛错，
      // 也必须走冷重启而不是继续复用旧 handler。
      requiresColdRestartOnFailure = true;
      const cacheResult = invalidateAndEvict(compiledFiles, outDir);

      // Jobs retain handler closures for the application's lifetime. If an
      // imported dependency changes, rebuild them through the normal cold
      // shutdown/startup path instead of leaving old handlers scheduled.
      const jobsConfig = this.config.jobs as VextJobsConfig | undefined;
      const jobsDir = resolveJobsDirectory(
        outDir,
        jobsConfig?.dir,
        this.compiler.getProjectRoot(),
      );
      const scheduledJobInvalidated =
        jobsConfig?.enabled !== false &&
        [...cacheResult.invalidated].some((file) =>
          isPathInside(jobsDir, file),
        );

      // 级联检测：失效集合 > 80% 缓存 → 降级 Cold Restart
      if (cacheResult.cascadeDetected || scheduledJobInvalidated) {
        const reason = scheduledJobInvalidated
          ? "scheduled job dependency changed"
          : "cascade too large";
        this.logger.warn(
          `[hot-reload] ${reason} ` +
            `(${cacheResult.invalidated.size} modules), requesting cold restart`,
        );
        this.requestColdRestart(reason);

        this.failureCount++;
        const elapsed = performance.now() - startTime;
        return {
          success: false,
          requestedColdRestart: true,
          elapsed,
          compileTime: compileEnd - startTime,
          cacheTime: elapsed - (compileEnd - startTime),
          i18nTime: 0,
          middlewareTime: 0,
          serviceTime: 0,
          modelTime: 0,
          routeTime: 0,
          swapTime: 0,
          tier,
          evictedModules: 0,
        };
      }

      cacheEnd = performance.now();

      // ── Step 2: 重载 i18n ───────────────────────────────

      const localeLayout = resolveLocaleDirectory(
        this.compiler.getProjectRoot(),
        outDir,
        (this.config.locale as { directory?: string } | undefined)?.directory,
      );
      if (
        reloadAll ||
        [...compiledFiles, ...cacheResult.invalidated].some((file) =>
          isPathInside(localeLayout.directory, file, true),
        )
      ) {
        const localeResult = await reloadLocales({
          localesDir: localeLayout.directory,
          rootDir: this.compiler.getProjectRoot(),
          compiled: localeLayout.compiled,
          outDir,
          logger: this.logger,
          configureI18n: this.configureI18n,
        });
        if (localeResult.failedFiles.length > 0)
          throw new Error(
            `[hot-reload] Locale replacement failed: ${localeResult.failedFiles.join(", ")}`,
          );
      }
      i18nEnd = performance.now();

      // ── Step 3: 重载 middleware definitions ──────────────

      const middlewareDefs = await this.loadMiddlewaresFn(
        path.join(outDir, "middlewares"),
        (this.config.middlewares as unknown[]) ?? [],
        this.logger,
        this.lifecycleLevel,
        this.compiler.getProjectRoot(),
      );
      mwEnd = performance.now();

      // ── Step 4: 选择性重载 services ─────────────────────

      const serviceResult = await reloadServices(
        this.app,
        outDir,
        cacheResult.invalidated,
      );
      svcEnd = performance.now();

      // ── Step 4.5: 选择性重载 models ─────────────────────

      let modelResult: ModelReloadResult | undefined;
      if (this.reloadModelsFn) {
        modelResult = await this.reloadModelsFn(cacheResult.invalidated);
      }
      modelEnd = performance.now();

      // ── Step 5: 创建新 adapter + 重载 routes ────────────

      const globalMiddlewares = this.getGlobalMiddlewares();
      const routeResult = await reloadRoutes({
        app: this.app,
        rootDir: this.compiler.getProjectRoot(),
        srcDir: this.compiler.getSrcDir(),
        outDir,
        middlewareDefs,
        globalMiddlewares,
        resolveAdapter: this.resolveAdapterFn,
        loadRoutes: this.loadRoutesFn,
        createErrorHandler: this.createErrorHandlerFn,
        createNotFoundHandler: this.createNotFoundHandlerFn,
        builtinMiddlewares: this.builtinMiddlewares,
        openapiConfig: this.openapiConfig,
        commitRouteManifest: this.commitRouteManifest,
      });
      routeEnd = performance.now();

      // ── Step 6: 原子替换 ────────────────────────────────

      this.hotHandler.swap(routeResult.handler);
      swapEnd = performance.now();

      if (hasPrismaChange) {
        this.logger.info(
          "[hot-reload] Prisma schema changed. Configured Models Docs read static declarations. The application manages Prisma Client generation and database migrations.",
        );
      }

      // ── Step 7: 性能报告 + 内存监控 ─────────────────────

      const elapsed = swapEnd - startTime;
      const reloadCount = this.hotHandler.getReloadCount();

      if (this.lifecycleLevel === "verbose") {
        this.logger.info(
          `[hot-reload] [OK] ${elapsed.toFixed(0)}ms [${tier}] ` +
            `(compile:${(compileEnd - startTime).toFixed(0)}ms ` +
            `cache:${(cacheEnd - compileEnd).toFixed(0)}ms ` +
            `i18n:${(i18nEnd - cacheEnd).toFixed(0)}ms ` +
            `mw:${(mwEnd - i18nEnd).toFixed(0)}ms ` +
            `svc:${(svcEnd - mwEnd).toFixed(0)}ms ` +
            `model:${(modelEnd - svcEnd).toFixed(0)}ms ` +
            `route:${(routeEnd - modelEnd).toFixed(0)}ms ` +
            `swap:${(swapEnd - routeEnd).toFixed(0)}ms) ` +
            `[${cacheResult.evicted} modules evicted] ` +
            `#${reloadCount}`,
        );
      } else {
        this.logger.info(
          `[hot-reload] [OK] ${elapsed.toFixed(0)}ms [${tier}] #${reloadCount}`,
        );
      }

      // 内存监控
      const memoryReport = reportMemoryIfNeeded(reloadCount);

      this.successCount++;

      return {
        success: true,
        requestedColdRestart: false,
        elapsed,
        compileTime: compileEnd - startTime,
        cacheTime: cacheEnd - compileEnd,
        i18nTime: i18nEnd - cacheEnd,
        middlewareTime: mwEnd - i18nEnd,
        serviceTime: svcEnd - mwEnd,
        modelTime: modelEnd - svcEnd,
        routeTime: routeEnd - modelEnd,
        swapTime: swapEnd - routeEnd,
        tier,
        evictedModules: cacheResult.evicted,
        serviceResult,
        modelResult,
        memoryReport,
      };
    } catch (err) {
      // ── 失败回退 ────────────────────────────────────────
      //
      // 编译失败发生在任何运行态变更之前，保留旧 handler 即可。
      // 缓存失效后的失败则可能已改动 services/models/i18n/cache；任意
      // 用户 Service 的副作用都不能由框架可信地进程内回滚，因此请求
      // Cold Restart 重新建立完整运行态。旧 handler 仅在父进程替换前短暂服务。
      //

      const elapsed = performance.now() - startTime;

      const error = err instanceof Error ? err : new Error(String(err));
      const summary = reportedBuildSummary(error);

      this.logger.error(
        `[hot-reload] [FAIL] failed after ${elapsed.toFixed(0)}ms: ${summary ?? error.message}`,
      );
      if (!summary && error.stack) {
        this.logger.error(error.stack);
      }

      if (requiresColdRestartOnFailure) {
        this.logger.warn(
          "[hot-reload] runtime state may have changed; requesting cold restart.",
        );
        this.requestColdRestart("soft reload failed after runtime mutation");
      } else {
        this.logger.error(
          "[hot-reload] keeping previous version active. Fix the error and save again.",
        );
      }

      this.failureCount++;

      return {
        success: false,
        requestedColdRestart: requiresColdRestartOnFailure,
        elapsed,
        compileTime: compileEnd - startTime,
        cacheTime: cacheEnd - compileEnd,
        i18nTime: i18nEnd - cacheEnd,
        middlewareTime: mwEnd - i18nEnd,
        serviceTime: svcEnd - mwEnd,
        modelTime: modelEnd - svcEnd,
        routeTime: routeEnd - modelEnd,
        swapTime: 0,
        tier,
        evictedModules: 0,
        error: summary ?? error.message,
      };
    }
  }
}
