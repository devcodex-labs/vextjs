import path from "node:path";
import { buildProjectIndexFromSourceView } from "../tooling/project-index/index.js";
import {
  projectConventionSourceView,
  type ProjectSourceOptions,
} from "../tooling/project-index/source-input.js";
import { analyzeIndexedServiceDependencies } from "../tooling/diagnostics/service-deps.js";
import { StaticModuleGraph } from "../tooling/project-index/static-module-graph.js";
import { inspectRouteFacts } from "../tooling/project-index/route-facts.js";
import { resolveModelEntry } from "../lib/plugins/monsqlize/model-loader.js";
import { buildRouteIndexFromSourceView } from "../tooling/project-index/scan-routes.js";
import { createStaticModuleFromText } from "../tooling/project-index/static-module-graph.js";
import {
  staticFact,
  readStaticExpression,
  readStaticDefault,
  staticMember,
  unwrapStaticExpression,
} from "../tooling/project-index/static-values.js";
import {
  normalizeRegisteredRoutePath,
  projectRouteFilePrefix,
} from "../lib/route-contract.js";
import {
  getInspectionSources,
  getInspectionConfig,
  getInspectionLayout,
  inspectVextProjectJobDetails,
  type VextMcpProjectInspection,
} from "./project-inspector.js";
import { ASSISTANT_SOURCE_ROOT } from "../tooling/project-index/analysis-source.js";
import { isInRole } from "../tooling/project-index/roles.js";
import { publicFact, publicRouteSchema } from "./public-facts.js";
import {
  SPECIAL_FILE_CONTRACTS,
  STRUCTURE_CONTRACTS,
} from "./structure-knowledge.js";
import {
  publicAssistantContext,
  publicAssistantPolicy,
} from "./project-inspector.js";

export interface AssistantSectionProjection {
  state: "complete" | "partial" | "absent";
  items: Array<Record<string, unknown>>;
  metadata: Record<string, unknown>;
  missingEvidence: string[];
}

/** 所有明细以本次封存字节为依据；资源和 Tool 共用投影，不把默认目录表当成实际代码。 */
export function projectAssistantSection(
  project: VextMcpProjectInspection,
  section: string,
): AssistantSectionProjection {
  const source = getInspectionSources(project);
  const result: AssistantSectionProjection = {
    state: source ? "complete" : "partial",
    items: [],
    metadata: {},
    missingEvidence: source ? [] : ["Project source snapshot is unavailable."],
  };
  if (!source) {
    if (section === "jobs") {
      const { jobs: _jobs, ...metadata } =
        inspectVextProjectJobDetails(project);
      result.metadata = metadata;
      result.missingEvidence.push(...metadata.warnings);
    }
    return result;
  }
  if (project.snapshot.sections[section]?.state === "unknown")
    result.missingEvidence.push(...project.snapshot.sections[section]!.notes);
  const directory = (role: string) =>
    project.snapshot.sections[role]?.loaderPath ??
    project.snapshot.sections[role]?.resolvedPath;
  const options: ProjectSourceOptions = {
    rootId: ASSISTANT_SOURCE_ROOT,
    directories: {
      route: directory("routes"),
      service: directory("services"),
      plugin: directory("plugins"),
    },
  };
  const view = projectConventionSourceView(
    source,
    project.identity.rootDir,
    options,
  );
  const records = source.list();
  const workspace = project.assistant.workspace?.config;
  const workspaceRoot = project.assistant.workspace?.rootDir;
  const owner =
    workspace?.services?.find(
      (service) =>
        workspaceRoot &&
        path.relative(
          path.resolve(workspaceRoot, service.root),
          project.identity.rootDir,
        ) === "",
    )?.id ?? "project";
  const layout = getInspectionLayout(project);
  const sourceEntries = Object.entries(layout?.files ?? {}).map(
    ([role, entry]) => {
      const file = relativeSource(project, entry.absolutePath);
      return {
        role,
        file,
        sourceRefs: entry.sourceRefs,
        state: source.record(ASSISTANT_SOURCE_ROOT, file)
          ? "known"
          : "not-detected",
      };
    },
  );
  try {
    if (section === "routes") {
      const graph = new StaticModuleGraph(view);
      const routeDir = path.join(
        project.identity.rootDir,
        directory("routes")!,
      );
      let indexed: ReturnType<typeof buildRouteIndexFromSourceView> = [];
      try {
        indexed = buildRouteIndexFromSourceView(
          project.identity.rootDir,
          view,
          options,
        );
      } catch {
        result.missingEvidence.push(
          "Route schema projection is incomplete. Inspect the route declarations.",
        );
      }
      for (const file of view.list({
        rootId: ASSISTANT_SOURCE_ROOT,
        roles: ["route"],
      })) {
        const facts = inspectRouteFacts(
          file.path,
          view.read(file.rootId, file.path)!,
          { graph, rootId: file.rootId },
        );
        if (facts.state !== "complete")
          result.missingEvidence.push(
            `${file.path}: Route declaration could not be fully verified.`,
          );
        const prefix = projectRouteFilePrefix(
          path.join(project.identity.rootDir, file.path),
          routeDir,
        );
        for (const fact of facts.routes) {
          const routePath =
            fact.subPath === null
              ? null
              : normalizeRegisteredRoutePath(prefix, fact.subPath);
          const contract = indexed.find(
            (entry) =>
              entry.fileRelativePath === file.path &&
              entry.method.toUpperCase() === fact.method &&
              entry.path === routePath,
          );
          result.items.push({
            key: `${file.path}:${String(fact.start).padStart(10, "0")}`,
            sourceFile: file.path,
            loaderFile: file.path,
            owner,
            prefix,
            path: routePath,
            ...fact,
            fields: Object.fromEntries(
              Object.entries(fact.fields).map(([key, field]) => [
                key,
                publicFact(field),
              ]),
            ),
            schema: contract?.schema
              ? publicRouteSchema(contract.schema)
              : null,
            freshness: contract?.freshness
              ? {
                  mode: contract.freshness.mode,
                  revalidate: contract.freshness.revalidate,
                  hydration: contract.freshness.hydration,
                  clientOnly: contract.freshness.clientOnly,
                }
              : null,
          });
          if (
            fact.subPath === null ||
            fact.responses === "unknown" ||
            fact.render?.dynamic ||
            (fact.returnsJson === null && fact.responses === "absent")
          )
            result.missingEvidence.push(
              `${file.path}:${fact.start}: Dynamic route contract needs host evidence.`,
            );
        }
      }
    } else if (
      section === "services" ||
      section === "serviceDependencies" ||
      section === "plugins"
    ) {
      const index = buildProjectIndexFromSourceView(
        project.identity.rootDir,
        view,
        options,
      );
      const dependencies = analyzeIndexedServiceDependencies(index);
      if (section === "plugins") {
        result.items = index.appExtensions.map((entry) => ({
          pluginFile: entry.pluginFile,
          propertyKey: entry.propertyKey,
          inferredTypeText: entry.inferredTypeText,
          sourceKind: entry.sourceKind,
          confidence: entry.confidence,
          key: entry.propertyKey,
          sourceFile: relativeSource(project, entry.pluginFile),
          owner,
        }));
        for (const file of view.list({ roles: ["plugin"] }))
          if (!result.items.some((entry) => entry.sourceFile === file.path))
            result.items.push({
              key: file.path,
              sourceFile: file.path,
              extensions: [],
              projection: "no-static-extension",
              owner,
            });
        result.missingEvidence.push(
          ...(index.appExtensionIncompleteFiles ?? []).map(
            (file) =>
              `${relativeSource(project, file)}: Plugin extension projection is incomplete.`,
          ),
        );
      } else {
        const graph = new StaticModuleGraph(view);
        result.items = index.serviceEntries.map((entry) => {
          const file = relativeSource(project, entry.filePath);
          let definitionFile: string | null = null;
          try {
            definitionFile = graph.exported(ASSISTANT_SOURCE_ROOT, file).module
              .path;
          } catch {
            result.missingEvidence.push(
              `${file}: Service export could not be resolved statically.`,
            );
          }
          return {
            key: entry.serviceKey,
            serviceKey: entry.serviceKey,
            keySegments: entry.keySegments,
            sourceFile: file,
            loaderFile: file,
            definitionFile,
            owner,
            callPath: "app.services." + entry.serviceKey,
            dependencies: [
              ...(dependencies.graph.get(entry.serviceKey) ?? []),
            ].sort(),
          };
        });
        result.missingEvidence.push(
          ...dependencies.incompleteFiles.map(
            (file) =>
              `${relativeSource(project, file)}: Service dependencies are not fully static.`,
          ),
        );
        result.metadata.diagnostics = dependencies.diagnostics.map((item) => ({
          ...item,
          sourceFile: relativeSource(project, item.sourceFile),
        }));
        result.metadata.workspaceServices = workspace?.services ?? [];
        result.metadata.sharedPackages = workspace?.sharedPackages ?? [];
      }
    } else if (section === "config") {
      const config = getInspectionConfig(project);
      result.metadata = {
        devMcp: project.assistant.devMcp,
        devMcpState: project.assistant.devMcpState,
        devMcpSources: project.assistant.devMcpSources,
        profile: config?.profile,
        mode: config?.mode,
        providerState: config?.providerState,
        sourceFiles: config?.sourceFiles ?? [],
        workspaceConfig: publicAssistantContext(project).workspace,
        declarationScope: "public-source",
        effectiveState: "unknown",
      };
      for (const field of [
        "port",
        "host",
        "adapter",
        "server.port",
        "database",
        "rateLimit",
        "cache",
        "session",
        "jobs",
        "frontend",
        "openapi",
        "locale",
        "middlewares",
        "dev",
        "frontend.enabled",
        "openapi.enabled",
        "jobs.enabled",
        "session.enabled",
        "cache.enabled",
        "rateLimit.enabled",
      ]) {
        const fact = config?.field(field);
        const value = fact?.state === "known" ? fact.value : undefined;
        const publicValue =
          ((field === "port" || field === "server.port") &&
            Number.isSafeInteger(value) &&
            (value as number) >= 0 &&
            (value as number) <= 65535) ||
          (field.endsWith(".enabled") && typeof value === "boolean") ||
          (field === "adapter" &&
            typeof value === "string" &&
            ["native", "fastify", "express", "hono", "koa"].includes(value))
            ? value
            : undefined;
        const projected = publicFact(fact, publicValue);
        result.items.push({
          key: field,
          field,
          ...projected,
        });
        if (!fact || fact.state === "unknown" || fact.state === "invalid")
          result.missingEvidence.push(
            `${field}: ${projected.reason ?? "Configuration is unavailable."}`,
          );
      }
    } else if (section === "scripts") {
      const pkg = JSON.parse(
        source.read(ASSISTANT_SOURCE_ROOT, "package.json") ?? "{}",
      );
      const scripts: unknown = pkg.scripts;
      if (scripts && typeof scripts === "object" && !Array.isArray(scripts))
        result.items = Object.entries(scripts)
          .filter(
            ([name, command]) =>
              /^[a-zA-Z0-9:_-]{1,80}$/u.test(name) &&
              typeof command === "string",
          )
          .map(([name]) => ({
            key: name,
            name,
            sourceFile: "package.json",
            execution: "not-run",
          }));
      result.metadata.packageManager = project.snapshot.packageManager;
    } else if (section === "ownership" || section === "structure") {
      result.items = project.structureDecisions.map((entry) => ({
        key: entry.role,
        ...entry,
        owner,
        placementPath: project.snapshot.sections[entry.role]?.resolvedPath,
        loaderPath: project.snapshot.sections[entry.role]?.loaderPath,
        loaderSourceRefs:
          project.snapshot.sections[entry.role]?.loaderSourceRefs,
        readRootId: project.snapshot.sections[entry.role]?.readRootId,
        loading: project.snapshot.sections[entry.role]?.loading,
        contract: STRUCTURE_CONTRACTS.find((role) => role.role === entry.role),
      }));
      result.metadata.workspace = publicAssistantContext(project).workspace;
      result.metadata.policy = publicAssistantPolicy(project.policy);
      result.metadata.specialFiles = SPECIAL_FILE_CONTRACTS;
      result.metadata.configuredEntries = sourceEntries;
      result.metadata.configTarget = getInspectionConfig(project)?.mode;
      result.missingEvidence.push(...Object.values(layout?.unknown ?? {}));
    } else if (section === "jobs") {
      const details = inspectVextProjectJobDetails(project);
      const { jobs, ...metadata } = details;
      result.items = jobs.map((job, position) => ({
        ...job,
        key: String(position).padStart(10, "0"),
      }));
      result.metadata = metadata;
      result.missingEvidence.push(...details.warnings);
    } else {
      const selectedRoles =
        section === "frontend"
          ? Object.keys(project.snapshot.sections).filter((role) =>
              role.startsWith("frontend"),
            )
          : [section];
      const directories = selectedRoles.flatMap((role) => {
        const roleFact = project.snapshot.sections[role];
        return roleFact ? [directory(role)!, roleFact.resolvedPath] : [];
      });
      result.items = records
        .filter((file) =>
          project.snapshot.sections[section]?.readRootId &&
          project.snapshot.sections[section]!.readRootId !==
            ASSISTANT_SOURCE_ROOT
            ? file.rootId === project.snapshot.sections[section]!.readRootId
            : file.rootId === ASSISTANT_SOURCE_ROOT &&
              (directories.some((dir) => isInRole(file.path, dir)) ||
                (section === "frontend" &&
                  (file.role.startsWith("frontend") ||
                    sourceEntries.some((entry) => entry.file === file.path)))),
        )
        .map((file) => {
          const entry: Record<string, unknown> = {
            key: file.rootId + ":" + file.path,
            rootId: file.rootId,
            owner: file.rootId === ASSISTANT_SOURCE_ROOT ? owner : file.rootId,
            sourceFile: file.path,
            role: file.role,
            sha256: file.sha256,
            byteLength: file.byteLength,
          };
          if (section === "frontend")
            Object.assign(
              entry,
              frontendSourceRole(project, file.path, sourceEntries),
            );
          if (
            /\.[cm]?[jt]sx?$/u.test(file.path) &&
            !file.path.endsWith(".d.ts")
          ) {
            try {
              const text = source.read(file.rootId, file.path)!;
              entry.module = moduleSummary(file.path, text);
              if (section === "models") {
                const settings = project.snapshot.sections.models;
                const relative =
                  file.rootId === ASSISTANT_SOURCE_ROOT && settings?.loaderPath
                    ? path.posix.relative(settings.loaderPath, file.path)
                    : file.path;
                const inLoader =
                  file.rootId !== ASSISTANT_SOURCE_ROOT ||
                  (settings?.loaderPath &&
                    isInRole(file.path, settings.loaderPath));
                entry.model = inLoader
                  ? projectModelDeclaration(relative, text)
                  : { state: "not-detected" };
              }
            } catch {
              entry.state = "invalid";
              result.missingEvidence.push(
                `${file.path}: Module declaration could not be parsed.`,
              );
            }
          }
          return entry;
        });
      if (section === "middlewares") {
        const fact = getInspectionConfig(project)?.field("middlewares");
        result.metadata.mounts = publicFact(
          fact,
          fact?.state === "known" && Array.isArray(fact.value)
            ? fact.value.flatMap((entry: unknown) => {
                const name =
                  typeof entry === "string"
                    ? entry
                    : entry && typeof entry === "object" && "name" in entry
                      ? entry.name
                      : null;
                return typeof name === "string" && publicDeclarationName(name)
                  ? [name]
                  : [];
              })
            : undefined,
        );
      }
      if (section === "models")
        result.metadata.sharedModelPackages = (
          workspace?.sharedPackages ?? []
        ).filter((item) => item.kind === "models");
      if (section === "frontend") {
        const config = getInspectionConfig(project);
        const enabled = config?.field("frontend.enabled");
        result.metadata.configuration = publicFact(
          enabled,
          enabled?.state === "known" && typeof enabled.value === "boolean"
            ? enabled.value
            : undefined,
        );
        result.metadata.configuredEntries = sourceEntries;
        result.metadata.registryScope = "static-source";
        result.metadata.pagesDirectory =
          project.snapshot.sections["frontend-pages"]?.loaderPath ?? null;
        result.metadata.localeDirectory =
          project.snapshot.sections["frontend-locales"]?.loaderPath ?? null;
        result.metadata.generatedEntry =
          config?.field("frontend.entry").state === "absent"
            ? ".vext/generated/frontend/browser-entry.tsx"
            : null;
      }
      if (section === "docs")
        result.metadata.openapi = publicFact(
          getInspectionConfig(project)?.field("openapi"),
        );
    }
  } catch {
    result.missingEvidence.push(
      "Section projection is incomplete. Inspect its source declarations.",
    );
  }
  result.items.sort((a, b) => String(a.key).localeCompare(String(b.key), "en"));
  result.missingEvidence = [...new Set(result.missingEvidence)];
  result.state = result.missingEvidence.length
    ? "partial"
    : result.items.length
      ? "complete"
      : "absent";
  return result;
}

function relativeSource(
  project: VextMcpProjectInspection,
  file: string,
): string {
  return path.isAbsolute(file)
    ? path.relative(project.identity.rootDir, file).split(path.sep).join("/")
    : file;
}

function publicDeclarationName(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/u.test(value);
}

function projectModelDeclaration(relative: string, text: string) {
  if (
    !/\.(?:ts|js|mjs|cjs)$/u.test(relative) ||
    /(?:^|\/)\.[^/]+|(?:^|\/)_([^/]+)$|\.(?:d|test|spec)\.[^/]+$/u.test(
      relative,
    )
  )
    return { state: "not-detected" };
  const value = readStaticDefault(relative, text);
  if (value.kind !== "object") return { state: "unknown" };
  const definition: Record<string, unknown> = {};
  for (const field of ["name", "collection", "key"] as const) {
    const fact = staticFact(staticMember(value, field), []);
    if (fact.state === "absent") continue;
    if (
      fact.state !== "known" ||
      typeof fact.value !== "string" ||
      !publicDeclarationName(fact.value)
    )
      return { state: "unknown" };
    definition[field] = fact.value;
  }
  const connection = staticMember(value, "connection");
  if (connection) {
    if (connection.kind !== "object") return { state: "unknown" };
    const fields: Record<string, string> = {};
    for (const key of ["pool", "database"]) {
      const field = staticFact(staticMember(connection, key), []);
      if (field.state === "absent") continue;
      if (
        field.state !== "known" ||
        typeof field.value !== "string" ||
        !publicDeclarationName(field.value)
      )
        return { state: "unknown" };
      fields[key] = field.value;
    }
    definition.connection = fields;
  }
  const resolved = resolveModelEntry(relative, definition);
  if (!resolved || !publicDeclarationName(resolved.registryKey))
    return { state: "unknown" };
  const declaredConnection = resolved.finalDef.connection as
    | Record<string, unknown>
    | undefined;
  return {
    state: "known",
    registration: "static-declaration",
    registryKey: resolved.registryKey,
    alias: definition.key ?? null,
    collection:
      resolved.finalDef.collection ??
      resolved.finalDef.name ??
      resolved.registryKey,
    pool: declaredConnection?.pool ?? null,
    database: declaredConnection?.database ?? null,
  };
}

function frontendSourceRole(
  project: VextMcpProjectInspection,
  file: string,
  entries: ReadonlyArray<{ file: string; role: string }>,
) {
  const named = entries.find((entry) => entry.file === file);
  if (named) return { frontendRole: named.role };
  const layout = getInspectionLayout(project);
  const errors = layout?.directories["frontend-errors"];
  const pages = project.snapshot.sections["frontend-pages"]?.loaderPath;
  const locales = project.snapshot.sections["frontend-locales"]?.loaderPath;
  if (locales && isInRole(file, locales))
    return { frontendRole: "locale-source" };
  const extension = path.posix.extname(file);
  const configured = getInspectionConfig(project)?.field(
    "frontend.pages.extensions",
  );
  const extensions =
    configured?.state === "absent"
      ? [".tsx", ".jsx", ".ts", ".js"]
      : configured?.state === "known" && Array.isArray(configured.value)
        ? configured.value
        : [];
  if (
    file.split("/").some((segment) => segment.startsWith(".")) ||
    !extensions.includes(extension) ||
    /\.(?:d|test|spec)\.[^/]+$/u.test(file)
  )
    return { frontendRole: "ordinary-source" };
  const errorDirectory = errors && relativeSource(project, errors.absolutePath);
  if (errorDirectory && isInRole(file, errorDirectory)) {
    const id = path.posix
      .relative(errorDirectory, file)
      .slice(0, -extension.length);
    return { frontendRole: "error-page", renderId: "error/" + id };
  }
  if (pages && isInRole(file, pages)) {
    const id = path.posix.relative(pages, file).slice(0, -extension.length);
    if (path.posix.basename(id) === "layout")
      return { frontendRole: "layout", renderId: path.posix.dirname(id) };
    if (path.posix.basename(id) !== "_document")
      return { frontendRole: "page", renderId: id, urlOwner: "route" };
  }
  return { frontendRole: "ordinary-source" };
}

function moduleSummary(file: string, text: string) {
  const module = createStaticModuleFromText(file, text);
  const exports: string[] = [];
  let defaultExport: unknown = { state: "absent" };
  for (const statement of module.program.body) {
    if (statement.type === "ExportDefaultDeclaration") {
      exports.push("default");
      const node = unwrapStaticExpression(statement.declaration);
      defaultExport = {
        kind: node.type,
        ...publicFact(
          staticFact(
            readStaticExpression(node, module.bindings, module.invalid),
            [file],
          ),
        ),
      };
    }
    if (statement.type === "ExportNamedDeclaration") {
      for (const specifier of statement.specifiers)
        exports.push(
          specifier.exported.type === "Identifier"
            ? specifier.exported.name
            : String(specifier.exported.value),
        );
      const declaration = statement.declaration;
      if (declaration?.type === "VariableDeclaration") {
        for (const item of declaration.declarations)
          if (item.id.type === "Identifier") exports.push(item.id.name);
      } else if (
        declaration &&
        "id" in declaration &&
        declaration.id?.type === "Identifier"
      )
        exports.push(declaration.id.name);
    }
  }
  return { exports: [...new Set(exports)].sort(), defaultExport };
}
