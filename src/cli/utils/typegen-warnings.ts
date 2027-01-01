import { relative } from "node:path";
import {
  isAppExtensionHint,
  type AppExtensionProjectionIssue,
} from "../../tooling/project-index/index.js";
import type { TypegenProjectionWarning } from "../../tooling/typegen/index.js";

export function logTypegenWarnings(
  prefix: string,
  warnings: readonly string[],
  projections: readonly TypegenProjectionWarning[],
  details: boolean,
  rootDir: string,
  onHint?: (message: string) => void,
): void {
  const packageFactories = projections.filter(({ reasons }) =>
    reasons.has("package-factory"),
  );
  const infoOnly = new Set(
    packageFactories
      .filter(({ reasons }) => reasons.size === 1)
      .map(({ warningIndex }) => warningIndex),
  );
  const byIndex = new Map(
    projections.map((projection) => [projection.warningIndex, projection]),
  );
  for (const [index, warning] of warnings.entries()) {
    if (infoOnly.has(index)) continue;
    const projection = byIndex.get(index);
    const issues = projection?.issues?.filter(
      ({ reason }) => reason !== "package-factory",
    );
    if (!projection || !issues?.length) {
      console.warn(`${prefix} warning: ${warning}`);
      continue;
    }
    const file = relative(rootDir, projection.filePath).replaceAll("\\", "/");
    for (const issue of issues) {
      const [reason, suggestion] = describeIssue(issue);
      const location = `${file}:${issue.line}:${issue.column}`;
      const message = `Static projection is incomplete: ${location}. ${reason}`;
      if (!details && onHint && isAppExtensionHint(issue)) onHint(message);
      else
        console.warn(
          `${prefix} warning: ${message}${details ? " " + suggestion : ""}`,
        );
    }
  }
  if (!details || packageFactories.length === 0) return;
  console.log(
    `${prefix} info: Package-style import factory results could not be statically projected (${packageFactories.length} plugin file(s)). Typegen has not verified module resolution, installation, types, or runtime extensions.`,
  );
  for (const { filePath } of packageFactories) {
    console.log(`${prefix} info: ${filePath} (package-style import factory)`);
  }
}

function describeIssue(issue: AppExtensionProjectionIssue): [string, string] {
  const property =
    issue.propertyKey && issue.propertyKey.length <= 80
      ? ` ${JSON.stringify(issue.propertyKey)}`
      : "";
  const declare =
    "Declare known properties with an exported defineAppExtensions type and reflect when they can be absent.";
  switch (issue.reason) {
    case "dynamic-app-extension":
      if (issue.detail === "dynamic-key")
        return [
          "Cannot resolve the app.extend key.",
          `Prefer a static key for direct registrations. ${declare}`,
        ];
      if (issue.detail === "getter")
        return [
          `Cannot verify the app getter registration${property}.`,
          declare,
        ];
      if (issue.detail === "app-write")
        return [
          `The app binding or app property${property} may be modified here.`,
          declare,
        ];
      if (issue.detail === "extend-reference")
        return [
          "The app.extend method is used outside a direct call.",
          `Use direct app.extend calls when possible. ${declare}`,
        ];
      if (issue.detail === "dynamic-member")
        return [
          "Cannot resolve a computed app member that may refer to extend.",
          `Use a static member name. ${declare}`,
        ];
      return [
        "The app object is used outside a direct property access.",
        `Use direct app.extend calls when possible. ${declare}`,
      ];
    case "low-confidence-app-extension":
      if (issue.detail === "conditional")
        return [`The app extension${property} may be absent.`, declare];
      if (issue.detail === "getter")
        return [
          `Cannot infer the app getter type${property}.`,
          `${declare} Check any third-party declaration with the project's TypeScript settings.`,
        ];
      return [`Cannot infer the app extension type${property}.`, declare];
    case "unsupported-app-extensions-declaration":
      return [
        "Cannot read the appExtensions declaration.",
        "Export `const appExtensions = defineAppExtensions<{ ... }>()` with a type literal and static property names.",
      ];
    case "unsupported-plugin-shape":
      return [
        "Cannot inspect this plugin or lifecycle shape.",
        `Use an inline plugin object with a named app parameter for its lifecycles. ${declare}`,
      ];
    case "ambiguous-factory-binding":
      return [
        "Cannot identify the plugin factory binding.",
        `Use a single unmodified import binding for the factory. ${declare}`,
      ];
    case "opaque-plugin-export":
      return [
        "Cannot inspect the default plugin export.",
        `Use an inline plugin object when possible. ${declare}`,
      ];
    case "package-factory":
      return ["Cannot inspect the package factory result.", declare];
  }
}
