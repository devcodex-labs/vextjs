import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliCompressSync, gzip, gzipSync } from "node:zlib";
import type {
  ResolvedVextFrontendConfig,
  VextFrontendAssetGroup,
  VextFrontendDeployManifest,
  VextFrontendDeployManifestAsset,
  VextFrontendRouteInitialAssets,
  VextFrontendSizeMetric,
  VextFrontendSizeReport,
} from "../contract/types.js";
import { STABLE_FRONTEND_GENERATED_AT } from "../contract/metadata.js";

export interface BuildFrontendSizeReportOptions {
  config: ResolvedVextFrontendConfig;
  deployManifest: VextFrontendDeployManifest;
  routes?: VextFrontendRouteInitialAssets[];
}

export interface AssetCompression {
  raw: number;
  gzip: number;
  brotli: number;
}

export type MeasureAssetCompression = (
  read: () => Buffer | Promise<Buffer>,
  digest?: string,
) => Promise<AssetCompression>;

export const measureAssetCompression: MeasureAssetCompression = async (
  read,
) => {
  const content = await read();
  return {
    raw: content.byteLength,
    gzip: gzipSync(content).byteLength,
    brotli: brotliCompressSync(content).byteLength,
  };
};

const compressDevBrotli = promisify(brotliCompress);
const compressDevGzip = promisify(gzip);

/** First render shares the HTTP process. Budget checks still finish before publication. */
export const measureDevAssetCompression: MeasureAssetCompression = async (
  read,
) => {
  const content = await read();
  const [gzipResult, brotliResult] = await Promise.all([
    compressDevGzip(content),
    compressDevBrotli(content),
  ]);
  return {
    raw: content.byteLength,
    gzip: gzipResult.length,
    brotli: brotliResult.length,
  };
};

export async function buildFrontendSizeReport(
  options: BuildFrontendSizeReportOptions,
  readAsset: (file: string) => Buffer | Promise<Buffer> = readFile,
  measure: MeasureAssetCompression = measureAssetCompression,
): Promise<VextFrontendSizeReport> {
  const assets = await Promise.all(
    options.deployManifest.assets.map((asset) =>
      buildAssetMetric(options.config, asset, readAsset, measure),
    ),
  );
  const initialJs = assets.filter(
    (asset) => asset.entry && asset.path.endsWith(".js"),
  );
  const fallbackInitial = {
    raw: sumBy(initialJs, "bytes"),
    gzip: sumBy(initialJs, "gzipBytes"),
    brotli: sumBy(initialJs, "brotliBytes"),
    appOwnedBrotli: sumBy(
      initialJs.filter((asset) => asset.source !== "external"),
      "brotliBytes",
    ),
  };
  const initial = resolveLargestRouteInitialMetrics(
    options.routes,
    fallbackInitial,
  );
  return {
    schemaVersion: 1,
    kind: "frontend-size-report",
    generatedAt: STABLE_FRONTEND_GENERATED_AT,
    totalBytes: sumBy(assets, "bytes"),
    totalGzipBytes: sumBy(assets, "gzipBytes"),
    totalBrotliBytes: sumBy(assets, "brotliBytes"),
    initialJsBytes: initial.raw,
    initialJsGzipBytes: initial.gzip,
    initialJsBrotliBytes: initial.brotli,
    appOwnedInitialJsBrotliBytes: initial.appOwnedBrotli,
    assets,
    routes: options.routes,
  };
}

/**
 * A browser entry's direct file is not its load cost: it can import a large
 * shared/vendor closure. When routes are available, expose the largest whole
 * page first-load closure at the report top level so the default budgets do
 * not under-report that dependency graph. Per-route values remain available
 * under `routes` for route-specific analysis.
 */
function resolveLargestRouteInitialMetrics(
  routes: VextFrontendRouteInitialAssets[] | undefined,
  fallback: {
    raw: number;
    gzip: number;
    brotli: number;
    appOwnedBrotli: number;
  },
): {
  raw: number;
  gzip: number;
  brotli: number;
  appOwnedBrotli: number;
} {
  const largestRoute = (routes ?? [])
    .filter(
      (route) =>
        typeof route.initialJsBytes === "number" &&
        Number.isFinite(route.initialJsBytes),
    )
    .sort(
      (left, right) => (right.initialJsBytes ?? 0) - (left.initialJsBytes ?? 0),
    )[0];
  if (!largestRoute) return fallback;

  return {
    raw: largestRoute.initialJsBytes ?? fallback.raw,
    gzip: largestRoute.initialJsGzipBytes ?? fallback.gzip,
    brotli: largestRoute.initialJsBrotliBytes ?? fallback.brotli,
    appOwnedBrotli:
      largestRoute.appOwnedInitialJsBrotliBytes ?? fallback.appOwnedBrotli,
  };
}

export function assertFrontendBudgets(
  config: ResolvedVextFrontendConfig,
  report: VextFrontendSizeReport,
): void {
  const budgets = config.build.budgets;
  const failures: string[] = [];

  if (budgets.maxAssetBytes > 0) {
    for (const asset of report.assets) {
      if (asset.bytes <= budgets.maxAssetBytes) continue;
      failures.push(
        `${asset.path} is ${formatBytes(asset.bytes)} raw, over maxAssetBytes ${formatBytes(budgets.maxAssetBytes)}`,
      );
    }
  }

  addBudgetFailure(
    failures,
    "maxInitialJsBytes",
    report.initialJsBytes,
    budgets.maxInitialJsBytes,
  );
  addBudgetFailure(
    failures,
    "maxInitialJsGzipBytes",
    report.initialJsGzipBytes,
    budgets.maxInitialJsGzipBytes,
  );
  addBudgetFailure(
    failures,
    "maxInitialJsBrotliBytes",
    report.initialJsBrotliBytes,
    budgets.maxInitialJsBrotliBytes,
  );
  addBudgetFailure(
    failures,
    "maxAppOwnedInitialJsBrotliBytes",
    report.appOwnedInitialJsBrotliBytes,
    budgets.maxAppOwnedInitialJsBrotliBytes,
  );

  if (budgets.maxRouteInitialJsBrotliBytes > 0) {
    const routeSets =
      report.routes && report.routes.length > 0
        ? report.routes.map((route) => ({
            label: route.page,
            bytes: route.initialJsBrotliBytes ?? report.initialJsBrotliBytes,
          }))
        : [{ label: "initial JS", bytes: report.initialJsBrotliBytes }];
    for (const route of routeSets) {
      if (route.bytes <= budgets.maxRouteInitialJsBrotliBytes) continue;
      failures.push(
        `${route.label} is ${formatBytes(route.bytes)} brotli, over maxRouteInitialJsBrotliBytes ${formatBytes(budgets.maxRouteInitialJsBrotliBytes)}`,
      );
    }
  }

  if (budgets.maxTotalBytes > 0 && report.totalBytes > budgets.maxTotalBytes) {
    failures.push(
      `total frontend assets are ${formatBytes(report.totalBytes)} raw, over maxTotalBytes ${formatBytes(budgets.maxTotalBytes)}`,
    );
  }

  if (failures.length === 0) return;
  const message = [
    "[vextjs] frontend build budget exceeded.",
    ...failures.map((failure) => `  - ${failure}`),
    "Recommendations:",
    '  - keep frontend.i18n.clientLoad="current"',
    "  - split large page/layout chunks or adjust route boundaries",
    "  - use React externalRuntime only when your CDN/version-lock strategy is ready",
    "  - raise budgets only after checking size-report.json",
  ].join("\n");
  if (budgets.warnOnly) {
    console.warn(message);
    return;
  }
  throw new Error(message);
}

async function buildAssetMetric(
  config: ResolvedVextFrontendConfig,
  asset: VextFrontendDeployManifestAsset,
  readAsset: (file: string) => Buffer | Promise<Buffer>,
  measure: MeasureAssetCompression,
): Promise<VextFrontendSizeMetric> {
  const { gzip, brotli } = await measure(
    () => readAsset(path.join(config.outDir, asset.file)),
    asset.sha256,
  );
  return {
    path: asset.path,
    bytes: asset.bytes,
    gzipBytes: gzip,
    brotliBytes: brotli,
    source: asset.source,
    group: classifyAssetGroup(asset),
    entry: asset.entry,
  };
}

function classifyAssetGroup(
  asset: VextFrontendDeployManifestAsset,
): VextFrontendAssetGroup {
  if (asset.entry) return "entry";
  if (asset.file.endsWith(".css")) return "style";
  if (asset.file.endsWith(".js")) return "shared";
  return "asset";
}

function addBudgetFailure(
  failures: string[],
  label: string,
  actual: number,
  budget: number,
): void {
  if (budget <= 0 || actual <= budget) return;
  failures.push(
    `${label} actual ${formatBytes(actual)} is over budget ${formatBytes(budget)}`,
  );
}

function sumBy(
  items: VextFrontendSizeMetric[],
  key: "bytes" | "gzipBytes" | "brotliBytes",
): number {
  return items.reduce((sum, item) => sum + item[key], 0);
}

function formatBytes(value: number): string {
  return `${value} bytes`;
}
