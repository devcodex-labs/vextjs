import {
  resolveConfigProfile,
  type RuntimeMode,
} from "../../lib/config-profile.js";
import { _patchMiddlewares } from "../../lib/config-loader.js";
import type { SourceView } from "../source-view/types.js";
import { PROJECT_SOURCE_ROOT_ID as ASSISTANT_SOURCE_ROOT } from "./source-input.js";
import {
  absentStaticValue,
  mergeStaticValues,
  readStaticExpression,
  readStaticDefault,
  staticFact,
  staticMember,
  type StaticFact,
  type StaticValue,
} from "./static-values.js";
import { createStaticModuleFromText } from "./static-module-graph.js";

export interface StaticConfigProjection {
  profile: string;
  mode: RuntimeMode;
  sourceFiles: string[];
  providerState: "absent" | "unknown";
  warnings: string[];
  publicOnly: boolean;
  field(path: string): StaticFact;
}

/** 与运行时扩展名及 default→profile→local 顺序一致；不执行 bootstrap provider。 */
export function projectStaticConfig(
  view: SourceView,
  options: { profile?: string; mode?: RuntimeMode; publicOnly?: boolean } = {},
): StaticConfigProjection {
  const mode = options.mode ?? "development";
  const profile =
    options.profile ??
    resolveConfigProfile({
      env: options.publicOnly ? {} : undefined,
      command:
        mode === "production" ? "start" : mode === "test" ? "test" : "dev",
    }).profile;
  const extensions = ["ts", "js", "mjs", "cjs"];
  const sourceFiles: string[] = [];
  const warnings: string[] = [];
  if (options.publicOnly && mode !== "production")
    warnings.push(
      "Configuration facts describe public declarations. Effective development configuration is unknown because MCP excludes the local layer.",
    );
  const invalidLayers: Array<{ file: string; reason: string }> = [];
  let value: StaticValue = absentStaticValue();
  const selected = (name: string) =>
    extensions
      .map((ext) => `src/config/${name}.${ext}`)
      .find((file) => view.record(ASSISTANT_SOURCE_ROOT, file) !== undefined);
  for (const name of new Set([
    "default",
    profile,
    ...(mode === "production" || options.publicOnly ? [] : ["local"]),
  ])) {
    const file = selected(name);
    if (!file) {
      if (name === "default")
        warnings.push("Required default config source is absent.");
      continue;
    }
    sourceFiles.push(file);
    const layer = readStaticDefault(
      file,
      view.read(ASSISTANT_SOURCE_ROOT, file)!,
    );
    if (layer.kind === "invalid")
      invalidLayers.push({
        file,
        reason: options.publicOnly
          ? "Invalid configuration source syntax."
          : layer.reason,
      });
    const baseMiddlewareValue = staticMember(value, "middlewares");
    const baseMiddleware = staticFact(baseMiddlewareValue, sourceFiles);
    const layerMiddleware = staticFact(staticMember(layer, "middlewares"), [
      file,
    ]);
    value = mergeStaticValues(value, layer);
    if (value.kind === "object" && layerMiddleware.state !== "absent") {
      if (
        layerMiddleware.state === "known" &&
        layerMiddleware.value === undefined
      ) {
        // 运行时忽略顶层 middlewares: undefined，保留上一层声明。
        if (baseMiddlewareValue)
          value.fields.set("middlewares", baseMiddlewareValue);
        else value.fields.delete("middlewares");
      } else if (
        (baseMiddleware.state === "known" ||
          baseMiddleware.state === "absent") &&
        layerMiddleware.state === "known" &&
        Array.isArray(layerMiddleware.value)
      ) {
        try {
          const patched = _patchMiddlewares(
            (baseMiddleware.value ?? []) as Parameters<
              typeof _patchMiddlewares
            >[0],
            layerMiddleware.value,
          );
          value.fields.set("middlewares", fromStaticData(patched));
        } catch (error) {
          value.fields.set("middlewares", {
            kind: "invalid",
            reason: options.publicOnly
              ? "Middleware configuration could not be projected."
              : String(error),
          });
        }
      } else if (
        baseMiddleware.state === "unknown" &&
        layerMiddleware.state === "known" &&
        Array.isArray(layerMiddleware.value)
      ) {
        value.fields.set("middlewares", {
          kind: "unknown",
          reason:
            "Middleware patch retains entries from an unknown earlier layer.",
        });
      }
    }
  }
  const bootstrapFile = selected("bootstrap");
  const providerState = bootstrapFile
    ? readBootstrapProviderState(
        bootstrapFile,
        view.read(ASSISTANT_SOURCE_ROOT, bootstrapFile)!,
      )
    : "absent";
  if (providerState === "unknown")
    warnings.push(
      "A bootstrap provider may override configuration at runtime; its result is not executed or assumed by MCP.",
    );
  return {
    profile,
    mode,
    sourceFiles,
    providerState,
    warnings,
    publicOnly: options.publicOnly === true,
    field(fieldPath) {
      // 所有层都必须先成功加载；后续字段覆盖不能使语法错误恢复为有效配置。
      if (invalidLayers.length)
        return {
          state: "invalid",
          sourceRefs: invalidLayers.map((item) => item.file),
          reason: invalidLayers
            .map((item) => `${item.file}: ${item.reason}`)
            .join("; "),
        };
      let current: StaticValue | undefined = value;
      for (const key of fieldPath.split(".")) {
        if (current === undefined) break;
        current = staticMember(current, key);
      }
      const fact = staticFact(current, sourceFiles);
      if (providerState === "unknown" && fact.state !== "invalid")
        return {
          state: "unknown",
          sourceRefs: [...sourceFiles, bootstrapFile!],
          reason: "Bootstrap provider may override this field.",
        };
      return fact;
    },
  };
}

function fromStaticData(value: unknown): StaticValue {
  if (Array.isArray(value))
    return { kind: "array", items: value.map(fromStaticData) };
  if (value && typeof value === "object")
    return {
      kind: "object",
      fields: new Map(
        Object.entries(value).map(([key, item]) => [key, fromStaticData(item)]),
      ),
      unknownKeys: false,
    };
  return { kind: "known", value };
}

function readBootstrapProviderState(
  sourceFile: string,
  source: string,
): StaticConfigProjection["providerState"] {
  try {
    const module = createStaticModuleFromText(sourceFile, source);
    const exported = module.program.body.find(
      (node) => node.type === "ExportDefaultDeclaration",
    );
    const declaration =
      exported?.type === "ExportDefaultDeclaration"
        ? exported.declaration
        : undefined;
    if (
      declaration?.type !== "CallExpression" ||
      declaration.callee.type !== "Identifier" ||
      declaration.callee.name !== "defineBootstrapConfig" ||
      declaration.arguments.length !== 1 ||
      declaration.arguments[0]?.type === "SpreadElement"
    )
      return "unknown";
    const bootstrap = readStaticExpression(
      declaration.arguments[0]!,
      module.bindings,
      module.invalid,
    );
    const providers = staticFact(staticMember(bootstrap, "providers"), [
      sourceFile,
    ]);
    if (
      providers.state === "absent" ||
      (providers.state === "known" &&
        Array.isArray(providers.value) &&
        providers.value.length === 0)
    )
      return "absent";
    return "unknown";
  } catch {
    return "unknown";
  }
}
