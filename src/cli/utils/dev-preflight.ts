import { existsSync } from "node:fs";
import { join, relative, win32 } from "node:path";
import { stripVTControlCharacters } from "node:util";

import {
  runTypegenForCli,
  type TypegenProjectionWarning,
  type TypegenResult,
} from "../../tooling/typegen/index.js";
import { runLocalTsc, type LocalTscResult } from "./local-tsc.js";
import { logTypegenWarnings } from "./typegen-warnings.js";
import { readDevPreflightFingerprint } from "../../lib/dev/watch-snapshot.js";

export type TsDiagnosticsMode = "blocking" | "async" | "skip";

export interface DevPreflightOptions {
  rootDir: string;
  language: "ts" | "js";
  reason: string;
  tsDiagnosticsMode?: TsDiagnosticsMode;
  checks?: DevTypeChecks;
  logTypegenDetails?: boolean;
  verifyInputStability?: boolean;
  onTypegenHint?: (message: string) => void;
  onServiceIssues?: (issues: string[]) => void;
}

export interface DevPreflightResult {
  ok: boolean;
  typegenOk: boolean;
  tsOk: boolean;
  tsDiagnosticsPending?: boolean;
  tsDiagnosticsTask?: Promise<TsDiagnosticsResult>;
  approvedInput?: string;
}

interface TsDiagnosticsResult {
  ok: boolean;
  errorCount: number;
  formatted?: string;
  failed?: boolean;
  missingTypes?: LocalTscResult["missingTypes"];
}

/** One running project tsc and at most one prepared replacement per dev session. */
export class DevTypeChecks {
  private version = 0;
  private prepared = 0;
  private pending?: {
    version: number;
    rootDir: string;
    reason: string;
    factoryFiles: string[];
  };
  private readonly warned = new Set<string>();
  private active?: Promise<TsDiagnosticsResult>;

  constructor(private readonly signal?: AbortSignal) {}

  // A save can wait behind a running reload before its typegen even starts.
  invalidate(): number {
    this.pending = undefined;
    return ++this.version;
  }

  ready(
    version: number,
    rootDir: string,
    reason: string,
    factoryFiles: string[] = [],
  ): Partial<DevPreflightResult> {
    if (
      this.signal?.aborted ||
      version !== this.version ||
      version === this.prepared
    )
      return {};
    this.prepared = version;
    this.pending = { version, rootDir, reason, factoryFiles };
    return { tsDiagnosticsPending: true, tsDiagnosticsTask: this.start() };
  }

  private start(): Promise<TsDiagnosticsResult> | undefined {
    if (this.active || !this.pending || this.signal?.aborted) return;
    const { version, rootDir, reason, factoryFiles } = this.pending;
    this.pending = undefined;
    this.active = runTypeScriptDiagnostics(rootDir, factoryFiles)
      .then((diagnostics) => {
        // Process failures matter even if the project has since changed.
        if (
          diagnostics.failed ||
          (!this.signal?.aborted && version === this.version)
        )
          logTypeScriptDiagnostics(reason, diagnostics, "async", this.warned);
        return diagnostics;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(
          `[vext dev] TypeScript diagnostics failed after ${reason}: ${message}`,
        );
        return { ok: false, errorCount: 1, failed: true };
      })
      .finally(() => {
        this.active = undefined;
        this.start();
      });
    return this.active;
  }

  async drain(): Promise<void> {
    while (this.active) await this.active;
  }
}

export async function runDevPreflight(
  options: DevPreflightOptions,
): Promise<DevPreflightResult> {
  const {
    rootDir,
    language,
    reason,
    tsDiagnosticsMode = "blocking",
    logTypegenDetails = true,
  } = options;

  const checks =
    language === "ts" && tsDiagnosticsMode === "async"
      ? (options.checks ?? new DevTypeChecks())
      : undefined;
  const version = checks?.invalidate();
  const { result: typegenResult, projectionWarnings } = await runTypegenForCli({
    rootDir,
    generateServices: true,
    generateAppExtensions: true,
    generateShim: language === "ts",
  });

  logTypegenResult(
    rootDir,
    typegenResult,
    projectionWarnings,
    logTypegenDetails,
    options.onTypegenHint,
  );

  options.onServiceIssues?.(
    typegenResult.diagnostics.flatMap((d) =>
      d.level === "warn" && d.reason && d.serviceKey
        ? [d.reason + ":" + d.serviceKey]
        : [],
    ),
  );
  if (!typegenResult.ok) {
    console.error(
      `[vext dev] typegen reported blocking issues during ${reason}.`,
    );
  }

  if (
    language !== "ts" ||
    tsDiagnosticsMode === "skip" ||
    (checks && !typegenResult.ok)
  ) {
    return {
      ok: typegenResult.ok,
      typegenOk: typegenResult.ok,
      tsOk: true,
    };
  }

  const factoryFiles = logTypegenDetails
    ? []
    : projectionWarnings
        .filter(
          ({ reasons }) => reasons.size === 1 && reasons.has("package-factory"),
        )
        .map(({ filePath }) => toRelativePath(rootDir, filePath));
  if (checks && version !== undefined) {
    return {
      ok: typegenResult.ok,
      typegenOk: typegenResult.ok,
      tsOk: true,
      ...checks.ready(version, rootDir, reason, factoryFiles),
    };
  }

  const approvedInput = options.verifyInputStability
    ? await readDevPreflightFingerprint(rootDir)
    : undefined;
  const tsDiagnostics = await runTypeScriptDiagnostics(rootDir, factoryFiles);
  logTypeScriptDiagnostics(reason, tsDiagnostics, "blocking");
  const stable =
    !approvedInput ||
    !tsDiagnostics.ok ||
    approvedInput === (await readDevPreflightFingerprint(rootDir));
  if (!stable) console.error(`[vext dev] inputs changed during ${reason}.`);

  return {
    ok: typegenResult.ok && tsDiagnostics.ok && stable,
    typegenOk: typegenResult.ok,
    tsOk: tsDiagnostics.ok,
    ...(stable && tsDiagnostics.ok && approvedInput ? { approvedInput } : {}),
  };
}

function logTypeScriptDiagnostics(
  reason: string,
  diagnostics: TsDiagnosticsResult,
  mode: TsDiagnosticsMode,
  warned = new Set<string>(),
): void {
  if (diagnostics.ok) {
    const missing = diagnostics.missingTypes ?? [];
    for (const [pkg, file] of missing) {
      if (!warned.has(pkg))
        console.warn(
          `[vext dev] warning: TypeScript found no declarations for "${pkg}" imported by ${file}. Install its types or add a project .d.ts declaration.`,
        );
    }
    warned.clear();
    for (const [pkg] of missing) warned.add(pkg);
    return;
  }

  const timing = mode === "async" ? `after ${reason}` : `during ${reason}`;
  if (diagnostics.failed) {
    console.error(
      `[vext dev] TypeScript diagnostics failed ${timing}: ${diagnostics.formatted}`,
    );
    return;
  }
  const suffix =
    mode === "async"
      ? " Use --strict-preflight or VEXT_DEV_STRICT_PREFLIGHT=1 to block on these checks."
      : "";

  console.error(
    `[vext dev] TypeScript reported ${diagnostics.errorCount} blocking error(s) ${timing}.${suffix}`,
  );
  if (diagnostics.formatted) {
    console.error(diagnostics.formatted);
  }
}

/** First materialization can discover an input outside the preflight watch layout. */
export async function checkDevFrontendDependencies(
  rootDir: string,
): Promise<boolean> {
  const diagnostics = await runTypeScriptDiagnostics(rootDir, []);
  logTypeScriptDiagnostics(
    "frontend dependency preflight",
    diagnostics,
    "blocking",
  );
  return diagnostics.ok;
}

function logTypegenResult(
  rootDir: string,
  result: TypegenResult,
  projectionWarnings: readonly TypegenProjectionWarning[],
  logDetails: boolean,
  onHint?: (message: string) => void,
): void {
  if (logDetails) {
    for (const file of result.files) {
      if (file.status === "written") {
        console.log(
          `[vext dev] generated ${toRelativePath(rootDir, file.filePath)}`,
        );
      }
    }

    if (result.manifest?.status === "written") {
      console.log(
        `[vext dev] generated ${toRelativePath(rootDir, result.manifest.filePath)}`,
      );
    }
  }

  logTypegenWarnings(
    "[vext dev] typegen",
    result.warnings,
    projectionWarnings,
    logDetails,
    rootDir,
    onHint,
  );

  for (const diagnostic of result.diagnostics) {
    if (diagnostic.level === "info" && !logDetails) {
      continue;
    }
    const logger = diagnostic.level === "error" ? console.error : console.log;
    logger(`[vext dev] typegen ${diagnostic.level}: ${diagnostic.message}`);
  }
}

async function runTypeScriptDiagnostics(
  rootDir: string,
  factoryFiles: string[],
): Promise<TsDiagnosticsResult> {
  const tsconfigPath = join(rootDir, "tsconfig.json");
  if (!existsSync(tsconfigPath)) {
    return { ok: true, errorCount: 0 };
  }

  const result = await runLocalTsc(rootDir, { factoryFiles });
  if (result.exitCode === 0) {
    return { ok: true, errorCount: 0, missingTypes: result.missingTypes };
  }

  const formatted = normalizeTscOutput(result.output);
  const errorCount = countTypeScriptErrors(stripVTControlCharacters(formatted));
  if (result.exitCode === null || !errorCount) {
    return {
      ok: false,
      failed: true,
      errorCount: 0,
      formatted: formatted || `tsc exited with code ${result.exitCode}`,
    };
  }
  return {
    ok: false,
    errorCount,
    formatted,
  };
}

function normalizeTscOutput(output: string): string {
  return output.replace(/\r\n/g, "\n").trim();
}

function countTypeScriptErrors(output: string): number {
  const matches = output.match(/\berror TS\d+:/gu);
  return matches?.length ?? 0;
}

function toRelativePath(rootDir: string, filePath: string): string {
  const pathRelative =
    isWindowsAbsolutePath(rootDir) && isWindowsAbsolutePath(filePath)
      ? win32.relative(rootDir, filePath)
      : relative(rootDir, filePath);

  return pathRelative.replace(/\\/g, "/");
}

function isWindowsAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/u.test(value);
}
