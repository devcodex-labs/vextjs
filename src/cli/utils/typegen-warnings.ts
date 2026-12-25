import type { TypegenProjectionWarning } from "../../tooling/typegen/index.js";

export function logTypegenWarnings(
  prefix: string,
  warnings: readonly string[],
  projections: readonly TypegenProjectionWarning[],
  details: boolean,
): void {
  const packageFactories = projections.filter(({ reasons }) =>
    reasons.has("package-factory"),
  );
  const infoOnly = new Set(
    packageFactories
      .filter(({ reasons }) => reasons.size === 1)
      .map(({ warningIndex }) => warningIndex),
  );
  for (const [index, warning] of warnings.entries()) {
    if (!infoOnly.has(index)) console.warn(`${prefix} warning: ${warning}`);
  }
  if (packageFactories.length === 0) return;
  console.log(
    `${prefix} info: Package-style import factory results could not be statically projected (${packageFactories.length} plugin file(s)). Typegen has not verified module resolution, installation, types, or runtime extensions.`,
  );
  if (details) {
    for (const { filePath } of packageFactories) {
      console.log(`${prefix} info: ${filePath} (package-style import factory)`);
    }
  }
}
