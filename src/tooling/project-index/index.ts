import { join, resolve } from "node:path";
import { assertPathInside } from "../../lib/path-boundary.js";
import { SourceViewError, type SourceView } from "../source-view/types.js";
import {
  parseSourceSyntax,
  walkSourceSyntax,
  type SyntaxNode,
} from "../../lib/source-syntax.js";
import { createSourceBindings } from "../../lib/source-bindings.js";
import {
  collectProjectSources,
  PROJECT_SOURCE_ROOT_ID,
  projectSourceDirectory,
  type ProjectSourceOptions,
} from "./source-input.js";
import {
  filePathToServiceKeys,
  toGeneratedImportPath,
} from "../../shared/service-paths.js";
import { getTypegenGeneratedPaths } from "../typegen/generated-paths.js";
import { renderTypeStringLiteral } from "../typegen/property-key.js";

import { classifyPackageFactory } from "./package-factory.js";
import {
  analyzeExtensionLifecycle,
  extensionKeyName,
  unwrapExtensionExpression,
  createExtensionBuiltinCheck,
  type ExtensionLifecycle,
  type ExtensionRegistration,
} from "./app-extension-lifecycle.js";

export type AppExtensionProjectionReason =
  | "package-factory"
  | "ambiguous-factory-binding"
  | "opaque-plugin-export"
  | "unsupported-app-extensions-declaration"
  | "unsupported-plugin-shape"
  | "dynamic-app-extension"
  | "low-confidence-app-extension";

export interface AppExtensionProjectionIssue {
  reason: AppExtensionProjectionReason;
  line: number;
  column: number;
  propertyKey?: string;
  detail?:
    | "dynamic-key"
    | "dynamic-member"
    | "app-escape"
    | "app-write"
    | "extend-reference"
    | "conditional"
    | "getter";
}

// Presentation metadata stays outside the projection and its JSON shape.
const forwardedHints = new WeakSet<AppExtensionProjectionIssue>();

export function isAppExtensionHint(
  issue: AppExtensionProjectionIssue,
): boolean {
  return (
    (issue.reason === "low-confidence-app-extension" &&
      issue.detail === "getter") ||
    forwardedHints.has(issue)
  );
}

export type ReportExtensionIssue = (
  reason: AppExtensionProjectionReason,
  node: SyntaxNode,
  detail?: AppExtensionProjectionIssue["detail"],
  propertyKey?: string,
) => void;

export type ExtensionSourceKind =
  | "setup"
  | "onReady"
  | "onClose"
  | "declaration";
export type InferenceConfidence = "high" | "medium" | "low";

export interface ServiceIndexEntry {
  filePath: string;
  importPath: string;
  serviceKey: string;
  keySegments: string[];
}

export interface AppExtensionIndexEntry {
  pluginFile: string;
  propertyKey: string;
  inferredTypeText: string;
  sourceKind: ExtensionSourceKind;
  confidence: InferenceConfidence;
  optional?: true;
  readonly?: true;
  getterFallback?: true;
}

export interface ProjectIndex {
  readonly source: {
    readonly view: SourceView;
    readonly rootId: string;
    readonly rootDir: string;
  };
  serviceEntries: ServiceIndexEntry[];
  appExtensions: AppExtensionIndexEntry[];
  appExtensionIncompleteFiles?: string[];
  appExtensionProjectionReasons?: ReadonlyMap<
    string,
    ReadonlySet<AppExtensionProjectionReason>
  >;
  appExtensionProjectionIssues?: ReadonlyMap<
    string,
    readonly AppExtensionProjectionIssue[]
  >;
}

const LIFECYCLE_METHODS: Array<Exclude<ExtensionSourceKind, "declaration">> = [
  "setup",
  "onReady",
  "onClose",
];

export async function buildProjectIndex(
  rootDir: string,
  options: ProjectSourceOptions = {},
): Promise<ProjectIndex> {
  const view = await collectProjectSources(
    rootDir,
    ["service", "plugin"],
    options,
  );
  return buildProjectIndexFromSourceView(rootDir, view, options);
}

/** 只投影封存正文，供 CLI 与候选 Overlay 分析复用。 */
export function buildProjectIndexFromSourceView(
  rootDir: string,
  view: SourceView,
  options: ProjectSourceOptions = {},
): ProjectIndex {
  rootDir = resolve(rootDir);
  const rootId = options.rootId ?? PROJECT_SOURCE_ROOT_ID;
  const servicesDir = join(rootDir, projectSourceDirectory("service", options));
  const pluginsDir = join(rootDir, projectSourceDirectory("plugin", options));
  const paths = getTypegenGeneratedPaths(rootDir);

  const serviceEntries = view
    .list({ rootId, roles: ["service"] })
    .map((record) => {
      const filePath = join(rootDir, record.path);
      assertPathInside(servicesDir, filePath, "indexed service source");
      const keySegments = filePathToServiceKeys(filePath, servicesDir);
      return {
        filePath,
        importPath: toGeneratedImportPath(paths.servicesDts, filePath),
        serviceKey: keySegments.join("."),
        keySegments,
      } satisfies ServiceIndexEntry;
    })
    .sort((a, b) => a.serviceKey.localeCompare(b.serviceKey));

  const appExtensionIncompleteFiles: string[] = [];
  const appExtensionProjectionReasons = new Map<
    string,
    ReadonlySet<AppExtensionProjectionReason>
  >();
  const appExtensionProjectionIssues = new Map<
    string,
    readonly AppExtensionProjectionIssue[]
  >();
  const appExtensions = view
    .list({ rootId, roles: ["plugin"] })
    .flatMap((record) => {
      const filePath = join(rootDir, record.path);
      assertPathInside(pluginsDir, filePath, "indexed plugin source");
      const source = view.read(rootId, record.path);
      if (source === undefined) {
        throw new SourceViewError(
          "VEXT_SOURCE_UNVERIFIED",
          "Indexed plugin source is absent from its sealed view: " +
            record.path +
            ".",
        );
      }
      const scan = scanAppExtensions(filePath, paths.appExtensionsDts, source);
      if (scan.reasons.size > 0) {
        appExtensionIncompleteFiles.push(filePath);
        appExtensionProjectionReasons.set(filePath, scan.reasons);
        appExtensionProjectionIssues.set(filePath, scan.issues);
      }
      return scan.entries;
    })
    .sort((a, b) => a.propertyKey.localeCompare(b.propertyKey));

  return {
    source: Object.freeze({ view, rootId, rootDir }),
    serviceEntries,
    appExtensions,
    appExtensionIncompleteFiles,
    appExtensionProjectionReasons,
    appExtensionProjectionIssues,
  };
}

function scanAppExtensions(
  pluginFile: string,
  generatedFilePath: string,
  source: string,
): {
  entries: AppExtensionIndexEntry[];
  reasons: Set<AppExtensionProjectionReason>;
  issues: AppExtensionProjectionIssue[];
} {
  const program = parseSourceSyntax(pluginFile, source);
  const entries: AppExtensionIndexEntry[] = [];
  const reasons = new Set<AppExtensionProjectionReason>();
  const issues = new Map<
    string,
    Omit<AppExtensionProjectionIssue, "line" | "column"> & { offset: number }
  >();
  const report: ReportExtensionIssue = (reason, node, detail, propertyKey) => {
    reasons.add(reason);
    const id = `${node.start}:${reason}`;
    if (!issues.has(id))
      issues.set(id, { reason, offset: node.start, detail, propertyKey });
  };
  const lifecycles: ExtensionLifecycle[] = [];
  const inferredEntries: Array<{
    registration: ExtensionRegistration;
    entry: AppExtensionIndexEntry;
  }> = [];
  let lexical: ReturnType<typeof createSourceBindings> | undefined;
  let stableBuiltins:
    | ReturnType<typeof createExtensionBuiltinCheck>
    | undefined;
  const factories = new Map<string, string>();
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration" || node.source.value !== "vextjs")
      continue;
    for (const specifier of node.specifiers) {
      if (
        specifier.type === "ImportSpecifier" &&
        specifier.importKind !== "type"
      ) {
        factories.set(
          specifier.local.name,
          specifier.imported.type === "Identifier"
            ? specifier.imported.name
            : String(specifier.imported.value),
        );
      }
    }
  }
  const text = (node: SyntaxNode) => source.slice(node.start, node.end);
  const keyOf = extensionKeyName;
  const unwrap = unwrapExtensionExpression;

  for (const node of program.body) {
    if (
      node.type !== "ExportNamedDeclaration" ||
      node.declaration?.type !== "VariableDeclaration"
    )
      continue;
    for (const declaration of node.declaration.declarations) {
      if (
        declaration.id.type !== "Identifier" ||
        declaration.id.name !== "appExtensions"
      )
        continue;
      const init = declaration.init && unwrap(declaration.init);
      if (
        node.declaration.kind !== "const" ||
        init?.type !== "CallExpression" ||
        init.callee.type !== "Identifier" ||
        factories.get(init.callee.name) !== "defineAppExtensions"
      ) {
        report("unsupported-app-extensions-declaration", declaration);
        continue;
      }
      const type = init.typeArguments?.params[0];
      if (type?.type !== "TSTypeLiteral") {
        report("unsupported-app-extensions-declaration", type ?? declaration);
        continue;
      }
      for (const member of type.members) {
        if (
          member.type !== "TSPropertySignature" &&
          member.type !== "TSMethodSignature"
        ) {
          report("unsupported-app-extensions-declaration", member);
          continue;
        }
        const key =
          member.key.type === "Literal" && typeof member.key.value === "number"
            ? String(member.key.value)
            : keyOf(member.key, member.computed);
        if (key === undefined) {
          report("unsupported-app-extensions-declaration", member);
          continue;
        }
        entries.push({
          pluginFile,
          propertyKey: key,
          inferredTypeText: `typeof import(${renderTypeStringLiteral(toGeneratedImportPath(generatedFilePath, pluginFile))}).appExtensions[${renderTypeStringLiteral(key)}]`,
          sourceKind: "declaration",
          confidence: "high",
          ...(member.optional ? { optional: true } : {}),
          ...(member.type === "TSPropertySignature" && member.readonly
            ? { readonly: true }
            : {}),
        });
      }
    }
  }
  const declared = new Set(entries.map((entry) => entry.propertyKey));
  const portableType = (type: SyntaxNode): boolean => {
    let portable = true;
    walkSourceSyntax(type, (node) => {
      // 引用本地类型必须经exported appExtensions声明；不能复制失去作用域的类型名。
      if (
        node.type === "TSTypeQuery" ||
        node.type === "TSImportType" ||
        node.type === "TSTypeParameterDeclaration"
      )
        portable = false;
      if (
        node.type === "TSTypeReference" &&
        (node.typeName.type !== "Identifier" ||
          ![
            "Promise",
            "Array",
            "ReadonlyArray",
            "Record",
            "Map",
            "Set",
            "Date",
          ].includes(node.typeName.name))
      )
        portable = false;
    });
    return portable;
  };
  for (const node of program.body) {
    if (node.type !== "ExportDefaultDeclaration") continue;
    let value = unwrap(node.declaration);
    if (
      value.type === "CallExpression" &&
      value.callee.type === "Identifier" &&
      factories.get(value.callee.name) === "definePlugin"
    ) {
      const argument = value.arguments[0];
      const plugin = argument && unwrap(argument);
      if (plugin?.type !== "ObjectExpression") {
        report("unsupported-plugin-shape", argument ?? value);
        continue;
      }
      value = plugin;
    }
    if (value.type !== "ObjectExpression") {
      report(
        classifyPackageFactory(program, node.declaration) ??
          "opaque-plugin-export",
        node.declaration,
      );
      continue;
    }
    for (const property of value.properties) {
      if (property.type !== "Property") {
        report("unsupported-plugin-shape", property);
        continue;
      }
      const lifecycle = !property.computed ? keyOf(property.key) : undefined;
      if (
        !LIFECYCLE_METHODS.includes(
          lifecycle as (typeof LIFECYCLE_METHODS)[number],
        )
      )
        continue;
      const fn = property.value;
      if (
        fn.type !== "FunctionExpression" &&
        fn.type !== "ArrowFunctionExpression"
      ) {
        report("unsupported-plugin-shape", fn);
        continue;
      }
      if (!fn.body) {
        report("unsupported-plugin-shape", fn);
        continue;
      }
      const app = fn.params[0];
      if (app?.type !== "Identifier") {
        report("unsupported-plugin-shape", app ?? fn);
        continue;
      }
      lexical ??= createSourceBindings(program);
      stableBuiltins ??= createExtensionBuiltinCheck(program, lexical);
      const scan = analyzeExtensionLifecycle(
        fn.body,
        app,
        lexical,
        stableBuiltins,
        report,
      );
      lifecycles.push(scan);
      const { bindings, mutable } = scan;
      const infer = (
        input: SyntaxNode,
        visited = new Set<string>(),
      ): { type: string; confidence: InferenceConfidence } => {
        const value = unwrap(input);
        if (
          value.type === "Identifier" &&
          !visited.has(value.name) &&
          !mutable.has(value.name)
        ) {
          const binding = bindings.get(value.name);
          if (binding?.init && lexical?.resolve(value)?.declaration === binding)
            return infer(binding.init, new Set([...visited, value.name]));
        }
        if (
          value.type === "Literal" &&
          ["string", "number", "boolean"].includes(typeof value.value)
        )
          return { type: typeof value.value, confidence: "medium" };
        if (
          value.type === "UnaryExpression" &&
          value.operator === "-" &&
          value.argument.type === "Literal" &&
          typeof value.argument.value === "number"
        )
          return { type: "number", confidence: "medium" };
        if (value.type === "ObjectExpression") {
          const methods: string[] = [];
          const properties: string[] = [];
          for (const property of value.properties) {
            if (
              property.type !== "Property" ||
              property.computed ||
              property.kind !== "init"
            )
              return { type: "unknown", confidence: "low" };
            const key = keyOf(property.key);
            if (!key) return { type: "unknown", confidence: "low" };
            const renderedKey = /^[A-Za-z_$][\w$]*$/u.test(key)
              ? key
              : renderTypeStringLiteral(key);
            const value = unwrap(property.value);
            if (
              property.method &&
              (value.type === "FunctionExpression" ||
                value.type === "ArrowFunctionExpression")
            ) {
              if (
                value.typeParameters ||
                value.params.some(
                  (param) =>
                    param.type !== "Identifier" ||
                    (param.typeAnnotation &&
                      !portableType(param.typeAnnotation)),
                ) ||
                (value.returnType && !portableType(value.returnType))
              )
                return { type: "unknown", confidence: "low" };
              const params = value.params
                .map((param) => {
                  if (param.type !== "Identifier") return "";
                  return param.typeAnnotation
                    ? text(param)
                    : param.name + ": any";
                })
                .join(", ");
              const returns = value.returnType
                ? text(value.returnType).replace(/^:\s*/u, "")
                : value.async
                  ? "Promise<any>"
                  : "any";
              methods.push(renderedKey + "(" + params + "): " + returns + ";");
            } else {
              const child = infer(value, visited);
              if (child.confidence === "low")
                return { type: "unknown", confidence: "low" };
              properties.push(renderedKey + ": " + child.type + ";");
            }
          }
          return {
            type:
              methods.length + properties.length
                ? "{ " + [...methods, ...properties].join(" ") + " }"
                : "Record<string, unknown>",
            confidence: "medium",
          };
        }
        return { type: "unknown", confidence: "low" };
      };
      for (const registration of scan.registrations) {
        const { call, key, conditional } = registration;
        if (declared.has(key)) continue;
        const argument = call.arguments[1];
        const inferred =
          argument && argument.type !== "SpreadElement" && !conditional
            ? infer(argument)
            : { type: "unknown", confidence: "low" as const };
        inferredEntries.push({
          registration,
          entry: {
            pluginFile,
            propertyKey: key,
            inferredTypeText: inferred.type,
            sourceKind: lifecycle as Exclude<
              ExtensionSourceKind,
              "declaration"
            >,
            confidence: inferred.confidence,
            ...(conditional ? { optional: true } : {}),
          },
        });
      }
    }
  }

  const pairedCalls = new Set<SyntaxNode>();
  const pairedGetters = new Set<SyntaxNode>();
  if (lifecycles.some((scan) => scan.pairs.size > 0)) {
    const counts = new Map<string, number>();
    for (const scan of lifecycles) {
      for (const { key } of scan.registrations)
        counts.set(key, (counts.get(key) ?? 0) + 1);
      for (const key of scan.getters.values())
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const scan of lifecycles)
      for (const [call, getter] of scan.pairs) {
        const key = scan.getters.get(getter)!;
        if (
          counts.get(key) === 2 &&
          !lifecycles.some((item) => item.blocksFallback(key))
        ) {
          pairedCalls.add(call);
          pairedGetters.add(getter);
        }
      }
  }

  const replacedKeys = new Set<string>();
  for (const scan of lifecycles)
    for (const [getter, key] of scan.getters)
      if (!pairedGetters.has(getter)) {
        replacedKeys.add(key);
        report("dynamic-app-extension", getter, "getter", key);
      }

  for (const {
    registration: { call, key, conditional },
    entry,
  } of inferredEntries) {
    if (pairedCalls.has(call)) entry.getterFallback = true;
    if (replacedKeys.has(key) && entry.confidence !== "low") {
      // An unpaired getter may replace the value inferred from extend.
      entry.inferredTypeText = "unknown";
      entry.confidence = "low";
    } else if (entry.confidence === "low")
      report(
        "low-confidence-app-extension",
        call,
        entry.getterFallback
          ? "getter"
          : conditional
            ? "conditional"
            : undefined,
        key,
      );
    entries.push(entry);
  }

  const located: AppExtensionProjectionIssue[] = [];
  if (issues.size > 0) {
    // OXC offsets and these columns both use UTF-16 units in the sealed text.
    const breaks = source.matchAll(/\r\n|[\r\n\u2028\u2029]/gu);
    let next = breaks.next();
    let line = 1;
    let lineStart = 0;
    for (const { offset, ...issue } of [...issues.values()].sort(
      (a, b) => a.offset - b.offset,
    )) {
      while (!next.done && next.value.index + next.value[0].length <= offset) {
        lineStart = next.value.index + next.value[0].length;
        line++;
        next = breaks.next();
      }
      const item = { ...issue, line, column: offset - lineStart + 1 };
      if (
        item.reason === "dynamic-app-extension" &&
        item.detail === "dynamic-key" &&
        lifecycles.some((scan) => scan.forwardedHints.has(offset))
      )
        forwardedHints.add(item);
      located.push(item);
    }
  }
  return { entries, reasons, issues: located };
}
