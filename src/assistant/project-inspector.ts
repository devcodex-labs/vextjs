import { findWorkspaceSourceDeclarations } from "../tooling/project-index/workspace-sources.js";
import {
  inspectProjectDependencies,
  type ProjectDependencyFact,
} from "../tooling/project-index/dependencies.js";
import { createHash } from "node:crypto";
import { projectIdentityDigest } from "../lib/project/identity.js";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { parse, type ParseError } from "jsonc-parser";
import { resolvePathInside } from "../lib/path-boundary.js";
import { readProjectFile } from "../lib/project/read-project-file.js";
import type { SourceLimits, SourceView } from "../tooling/source-view/types.js";
import {
  collectProjectAnalysisContext,
  ASSISTANT_SOURCE_ROOT,
} from "../tooling/project-index/analysis-source.js";
import {
  resolveAssistantRoles,
  isInRole,
} from "../tooling/project-index/roles.js";
import {
  resolveAssistantPolicy,
  applyAssistantDiagnosticPolicy,
} from "./policy.js";
import {
  inspectImplementationIdentity,
  type ImplementationIdentity,
} from "./implementation-identity.js";
import {
  inspectStaticJobs,
  MCP_JOBS_UNKNOWN_REASON,
} from "./jobs-inspection.js";
import { publicDependency, publicVersion } from "./public-facts.js";
import { SourceViewError } from "../tooling/source-view/types.js";
import {
  projectStaticConfig,
  type StaticConfigProjection,
} from "../tooling/project-index/config-projection.js";
import type { StaticFact } from "../tooling/project-index/static-values.js";
import type { ConfiguredSourceLayout } from "../tooling/project-index/layout-projection.js";
import {
  normalizeDevMcpConfig,
  normalizePolicyPatch,
  normalizeWorkspaceConfig,
  type NormalizedVextDevMcpConfig,
  type VextMcpConfigTarget,
  type VextAssistantWorkspaceConfig,
  type NormalizedVextAssistantPolicy,
  type VextAssistantPolicyPatch,
} from "./contracts.js";
import {
  collectVextProjectDiagnostics,
  type VextMcpProjectDiagnostic,
} from "./project-diagnostics.js";

export type {
  VextMcpProjectDiagnostic,
  VextMcpProjectDiagnosticSeverity,
} from "./project-diagnostics.js";

export type VextMcpSourceState =
  | "complete"
  | "metadata-only"
  | "partial"
  | "unavailable";

export interface VextMcpProjectIdentity {
  projectId: string;
  contextRevision: string | null;
  rootDir: string;
  packageName: string | null;
  packageVersion: string | null;
  frameworkVersion: string;
  sourceState: VextMcpSourceState;
  sourceRevision: string | null;
  implementationDigest: string | null;
  policyDigest: string;
  dependencyDigest: string;
}

export interface VextMcpProjectInspection {
  schemaVersion: 2;
  status: "ok";
  identity: VextMcpProjectIdentity;
  snapshot: {
    language: "ts" | "js" | "unknown";
    packageManager: string | null;
    sections: Record<string, VextMcpSectionSummary>;
  };
  framework: {
    knowledgeVersion: string;
    declaredRange: string | null;
    installedVersion: string | null;
    installation: "matched" | "version-mismatch" | "not-installed" | "unknown";
    nextStep: string | null;
  };
  dependencies: ProjectDependencyFact[];
  partitions: VextMcpSectionSummary[];
  structureDecisions: VextMcpStructureDecision[];
  assistant: VextMcpAssistantContext;
  policy: NormalizedVextAssistantPolicy;
  diagnostics: VextMcpProjectDiagnostic[];
  warnings: string[];
  implementation: ImplementationIdentity;
  analysis: {
    sourceMode: "auto" | "baseline";
    freshSourceRead: true;
    refreshRequested: boolean;
    runtimeVerified: false;
  };
}

export interface VextMcpSectionSummary {
  section: string;
  state: "known" | "not-detected" | "unknown";
  actualPath: string | null;
  defaultPath: string;
  resolvedPath: string;
  runtimePath: string | null;
  loaderPath: string | null;
  loaderSourceRefs: string[];
  readRootId: string;
  loading: import("../tooling/project-index/roles.js").AssistantRoleMode;
  fileCount: number;
  notes: string[];
}

export interface VextMcpStructureDecision {
  role: string;
  actualPath: string | null;
  defaultPath: string;
  editable: boolean;
  source: "actual" | "default" | "policy";
  notes: string[];
}

export interface VextMcpAssistantContext {
  contractVersion: 1;
  devMcp: NormalizedVextDevMcpConfig;
  devMcpSources: string[];
  devMcpState: StaticFact["state"];
  workspace: {
    rootDir: string;
    path: string;
    digest: string;
    config: VextAssistantWorkspaceConfig;
    policyDefaultsDigest: string | null;
  } | null;
}

export function publicAssistantPolicy(policy: NormalizedVextAssistantPolicy) {
  const {
    scripts: _scripts,
    sourceRefs: _sourceRefs,
    architecture,
    ...patch
  } = policy.patch;
  return {
    ...policy,
    patch: {
      ...patch,
      architecture: architecture && {
        style: architecture.style,
        featureRoot: architecture.featureRoot,
      },
    },
  };
}

export function publicAssistantContext(project: VextMcpProjectInspection) {
  const { workspace, ...assistant } = project.assistant;
  if (!workspace) return { ...assistant, workspace: null };
  const { policyDefaults: _policyDefaults, ...config } = workspace.config;
  return { ...assistant, workspace: { ...workspace, config } };
}

const inspectionRoles = new WeakMap<
  VextMcpProjectInspection,
  readonly import("../tooling/project-index/roles.js").ResolvedAssistantRole[]
>();
export function getInspectionRoles(project: VextMcpProjectInspection) {
  return inspectionRoles.get(project);
}

const inspectionSources = new WeakMap<VextMcpProjectInspection, SourceView>();
const inspectionLayouts = new WeakMap<
  VextMcpProjectInspection,
  ConfiguredSourceLayout
>();

export function getInspectionLayout(project: VextMcpProjectInspection) {
  return inspectionLayouts.get(project);
}
const inspectionConfig = new WeakMap<
  VextMcpProjectInspection,
  StaticConfigProjection
>();

export function getInspectionConfig(
  project: VextMcpProjectInspection,
): StaticConfigProjection | undefined {
  return inspectionConfig.get(project);
}

/** 内部消费者复用封存字节；源码视图不会序列化进 MCP 响应。 */
export function getInspectionSources(
  project: VextMcpProjectInspection,
): SourceView | undefined {
  return inspectionSources.get(project);
}

export async function inspectVextProject(input: {
  rootDir: string;
  frameworkVersion: string;
  signal?: AbortSignal;
  limits?: Partial<SourceLimits>;
  policyPatch?: VextAssistantPolicyPatch;
  sourceMode?: "auto" | "baseline";
  configTarget?: VextMcpConfigTarget;
  refresh?: boolean;
  /** Host synchronization is an explicit local CLI operation with its own configuration scope. */
  publicOnly?: boolean;
}): Promise<VextMcpProjectInspection> {
  const rootDir = realpathSync(path.resolve(input.rootDir));
  const publicOnly = input.publicOnly !== false;
  const warnings: string[] = [];
  const implementation = inspectImplementationIdentity();
  if (implementation.state !== "current")
    warnings.push(
      "Installed MCP implementation changed or cannot be verified. Restart MCP before generating or validating changes.",
    );
  const workspace = readWorkspaceConfig(
    rootDir,
    warnings,
    undefined,
    publicOnly,
  );
  const policy = resolveAssistantPolicy(
    workspace?.config.policyDefaults,
    input.policyPatch,
  );
  let roles = resolveAssistantRoles(policy.patch);
  let sourceView: SourceView | undefined;
  let layout: ConfiguredSourceLayout | undefined;
  const mode =
    input.configTarget === "production" ? "production" : "development";
  try {
    const context = await collectProjectAnalysisContext(rootDir, {
      ...input,
      publicOnly,
      roles,
      workspace: workspace?.config,
      mode,
    });
    sourceView = context.view;
    roles = context.roles;
    layout = context.layout;
  } catch (error) {
    if (input.signal?.aborted) throw error;
    sourceView = undefined;
    warnings.push(
      publicOnly
        ? error instanceof SourceViewError && error.code === "VEXT_SOURCE_LIMIT"
          ? "VEXT_SOURCE_LIMIT: Source inventory is incomplete because collection exceeded its budget. Narrow the analysis or review the source limits."
          : "MCP source paths must remain inside the verified project or workspace read scope; the source inventory could not be verified."
        : errorMessage(error),
    );
  }
  const packageJson = sourceView
    ? parseJsonObject(sourceView.read(ASSISTANT_SOURCE_ROOT, "package.json"))
    : null;
  if (!packageJson) warnings.push("package.json is missing or invalid.");
  const packageName = readString(packageJson?.name);
  const declaredVersion = readString(packageJson?.version);
  const packageVersion = publicOnly
    ? publicVersion(declaredVersion)
    : declaredVersion;
  const declaredFramework = detectFrameworkDependency(packageJson);
  const frameworkDependency = publicOnly
    ? publicVersion(declaredFramework)
    : declaredFramework;
  const language = detectLanguage(
    sourceView,
    roles
      .filter((role) => role.id.startsWith("frontend"))
      .map((role) => role.path),
  );
  const packageManager = detectPackageManager(packageJson, sourceView);
  const dependencies = inspectProjectDependencies(
    rootDir,
    packageJson,
    input.signal,
    publicOnly ? (workspace?.rootDir ?? rootDir) : undefined,
  );
  const localFramework = dependencies.facts.find(
    (fact) => fact.name === "vextjs",
  );
  const installedVersion = publicVersion(localFramework?.version ?? null);
  const installation =
    localFramework?.state === "resolved" && installedVersion
      ? installedVersion === input.frameworkVersion
        ? "matched"
        : "version-mismatch"
      : packageJson && localFramework?.state === "not-installed"
        ? "not-installed"
        : "unknown";
  const framework = {
    knowledgeVersion: input.frameworkVersion,
    declaredRange: frameworkDependency,
    installedVersion,
    installation,
    nextStep:
      installation === "matched"
        ? null
        : installation === "version-mismatch"
          ? "Select the project-local Vext CLI for the installed version and reconnect MCP."
          : "Verify the selected app root and the project-local Vext package entry. Install or rebuild the project dependency as needed, then reconnect MCP.",
  } satisfies VextMcpProjectInspection["framework"];
  const configProjection = sourceView
    ? projectStaticConfig(sourceView, {
        publicOnly,
        mode,
      })
    : undefined;
  if (configProjection) warnings.push(...configProjection.warnings);
  const assistant = sourceView
    ? inspectAssistantContext(rootDir, warnings, sourceView, configProjection!)
    : {
        contractVersion: 1 as const,
        devMcp: disabledDevMcpConfig(),
        devMcpSources: [],
        devMcpState: "unknown" as const,
        workspace,
      };
  if (assistant.workspace?.digest !== workspace?.digest) {
    sourceView = undefined;
    warnings.push(
      "Workspace policy changed during source collection. Inspect again.",
    );
  }
  const sections: Record<string, VextMcpSectionSummary> = {};
  const structureDecisions: VextMcpStructureDecision[] = [];
  for (const definition of roles) {
    const { id: role, defaultPath, mode } = definition;
    let exists = false;
    try {
      const absolute = definition.externalRootId
        ? definition.runtimePath!
        : resolvePathInside(rootDir, definition.path, "MCP role", {
            realpath: true,
          });
      exists = existsSync(absolute) && statSync(absolute).isDirectory();
    } catch (error) {
      warnings.push(
        publicOnly
          ? "A source role path could not be verified."
          : errorMessage(error),
      );
    }
    const section: VextMcpSectionSummary = {
      section: role,
      state:
        sourceView && !definition.unresolved
          ? exists
            ? "known"
            : "not-detected"
          : "unknown",
      actualPath: exists
        ? definition.externalRootId
          ? definition.runtimePath!
          : definition.path
        : null,
      runtimePath: definition.runtimePath ?? null,
      loaderPath:
        (mode === "loader" || mode === "static") &&
        definition.runtimePath &&
        !definition.unresolved
          ? path
              .relative(rootDir, definition.runtimePath)
              .split(path.sep)
              .join("/")
          : null,
      loaderSourceRefs: layout?.directories[role]?.sourceRefs ?? [],
      readRootId: definition.externalRootId ?? ASSISTANT_SOURCE_ROOT,
      defaultPath,
      resolvedPath: definition.path,
      loading: mode,
      fileCount:
        sourceView
          ?.list()
          .filter((file) =>
            definition.externalRootId
              ? file.rootId === definition.externalRootId
              : file.rootId === ASSISTANT_SOURCE_ROOT &&
                isInRole(file.path, definition.path),
          ).length ?? 0,
      notes: [
        definition.purpose,
        ...roleNotes(role, exists),
        ...(definition.unresolved ? [definition.unresolved] : []),
        ...(definition.externalRootId
          ? [
              "Configured external source root is read-only and cannot receive generated candidates.",
            ]
          : []),
      ],
    };
    if (definition.source === "policy" && mode === "loader") {
      section.notes.push(
        "Policy selects source placement; verify the matching runtime loader/config or explicit import. Policy alone does not reconfigure the framework.",
      );
    }
    sections[role] = section;
    structureDecisions.push({
      role,
      actualPath: section.actualPath,
      defaultPath,
      editable: definition.candidate,
      source:
        definition.source === "policy"
          ? "policy"
          : exists
            ? "actual"
            : "default",
      notes: section.notes,
    });
  }
  const hasConfig =
    sections.config?.state === "known" &&
    configProjection?.sourceFiles.some((file) =>
      /^src\/config\/default\.(?:ts|js|mjs|cjs)$/u.test(file),
    );
  const hasSource = existsSync(path.join(rootDir, "src"));
  const workspaceInvalid =
    !assistant.workspace &&
    !!sourceView
      ?.list()
      .some(
        (file) =>
          (file.rootId === ASSISTANT_SOURCE_ROOT ||
            file.rootId === "workspace") &&
          /^vext\.workspace\.jsonc?$/u.test(file.path),
      );
  const sourceState: VextMcpSourceState = !sourceView
    ? "partial"
    : packageJson
      ? hasSource &&
        hasConfig &&
        !workspaceInvalid &&
        !roles.some((role) => role.unresolved)
        ? "complete"
        : hasSource
          ? "partial"
          : "metadata-only"
      : "unavailable";
  const identityInput = JSON.stringify({
    rootDir,
    packageName,
    packageVersion,
    frameworkDependency,
    frameworkVersion: input.frameworkVersion,
    sourceState,
    language,
    assistant,
    sourceRevision: sourceView?.revision ?? null,
    implementation,
    policyDigest: policy.digest,
    roles: roles.map(({ id, path, runtimePath, source, unresolved }) => ({
      id,
      path,
      runtimePath,
      source,
      unresolved,
    })),
    dependencyDigest: dependencies.digest,
    sections: Object.fromEntries(
      Object.entries(sections).map(([key, value]) => [key, value.fileCount]),
    ),
  });
  const projectId = projectIdentityDigest(rootDir, packageName);
  const contextRevision =
    sourceState === "complete" ? sha256(identityInput) : null;
  const diagnostics = applyAssistantDiagnosticPolicy(
    sourceView
      ? collectVextProjectDiagnostics(rootDir, sourceView, roles, {
          includeGenerated: input.sourceMode !== "baseline",
          configTarget: input.configTarget,
          publicOnly,
        })
      : [],
    policy,
  );
  const result: VextMcpProjectInspection = {
    schemaVersion: 2,
    status: "ok",
    identity: {
      projectId,
      contextRevision,
      rootDir,
      packageName,
      packageVersion,
      frameworkVersion: input.frameworkVersion,
      sourceState,
      sourceRevision: sourceView?.revision ?? null,
      implementationDigest: implementation.loadedDigest,
      policyDigest: policy.digest,
      dependencyDigest: dependencies.digest,
    },
    snapshot: {
      language,
      packageManager,
      sections,
    },
    framework,
    dependencies: publicOnly
      ? dependencies.facts.map(publicDependency)
      : dependencies.facts,
    partitions: Object.values(sections),
    structureDecisions,
    assistant,
    policy,
    diagnostics,
    warnings,
    implementation,
    analysis: {
      sourceMode: input.sourceMode ?? "auto",
      freshSourceRead: true,
      refreshRequested: input.refresh === true,
      runtimeVerified: false,
    },
  };
  if (sourceView) inspectionSources.set(result, sourceView);
  if (sourceView && layout) inspectionLayouts.set(result, layout);
  inspectionRoles.set(result, roles);
  if (configProjection) inspectionConfig.set(result, configProjection);
  return result;
}

export function resolveMcpProjectRoot(startDir: string): string {
  let dir = realpathSync(path.resolve(startDir));
  if (!statSync(dir).isDirectory())
    throw new Error("[vextjs] MCP requires a project directory.");
  while (true) {
    if (existsSync(path.join(dir, "package.json"))) return realpathSync(dir);
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`[vextjs] Cannot find package.json from ${startDir}.`);
    }
    dir = parent;
  }
}

const inspectionJobs = new WeakMap<
  VextMcpProjectInspection,
  ReturnType<typeof readVextProjectJobDetails>
>();
export function inspectVextProjectJobDetails(
  project: VextMcpProjectInspection,
) {
  let result = inspectionJobs.get(project);
  if (!result) {
    result = readVextProjectJobDetails(project);
    inspectionJobs.set(project, result);
  }
  return result;
}

function readVextProjectJobDetails(project: VextMcpProjectInspection) {
  const view = getInspectionSources(project);
  const projection = getInspectionConfig(project);
  if (!view || !projection)
    return {
      jobs: [],
      fileCount: 0,
      truncated: false,
      sourceState: "unknown",
      config: null,
      operations: ["vext start", "vext dev"],
      deploymentNotes: createJobDeploymentNotes(),
      warnings: ["Jobs source/configuration is unavailable."],
      readiness: {
        projectState: "unknown" as const,
        missingPrerequisites: ["Inspect complete project sources."],
        runtimeVerified: false,
        reason: MCP_JOBS_UNKNOWN_REASON,
      },
    };
  const result = inspectStaticJobs(view, projection, project.identity.rootDir);
  const {
    dir: _dir,
    include: _include,
    exclude: _exclude,
    enabled,
    redis,
    ...config
  } = result.config;
  return {
    ...result,
    jobs: result.jobs.map(
      ({
        definition: _definition,
        description: _description,
        tags: _tags,
        reasons: _reasons,
        moduleShapeReason: _shapeReason,
        enabled: declaredEnabled,
        effectiveTimezone: staticTimezone,
        effectiveLeaseTtl: staticLeaseTtl,
        coordinationMode: staticCoordinationMode,
        ...job
      }) => ({
        ...job,
        declaredEnabled,
        staticTimezone,
        staticLeaseTtl,
        staticCoordinationMode,
      }),
    ),
    moduleShapes: result.moduleShapes.map(
      ({ reason: _reason, ...shape }) => shape,
    ),
    truncated: false,
    config: {
      ...config,
      declarationScope: "public-source",
      declaredEnabled: typeof enabled === "boolean" ? enabled : null,
      timezone: publicTimezone(config.timezone),
      redis: summarizeJobRedis(redis),
    },
    operations: ["vext start", "vext dev"],
    deploymentNotes: createJobDeploymentNotes(),
  };
}

function inspectAssistantContext(
  rootDir: string,
  warnings: string[],
  sourceView: SourceView,
  configProjection: StaticConfigProjection,
): VextMcpAssistantContext {
  const devMcp = readStaticDevMcp(configProjection, warnings);
  const normalizedDevMcp = normalizeDevMcpConfig(devMcp.value, {
    declared: devMcp.declared,
  });
  const finalDevMcp = normalizedDevMcp.ok
    ? normalizedDevMcp.value
    : disabledDevMcpConfig();
  if (!normalizedDevMcp.ok) {
    warnings.push(
      configProjection.publicOnly
        ? `VEXT_MCP_CONFIG_INVALID: ${normalizedDevMcp.failure.message}`
        : `dev.mcp is invalid: ${normalizedDevMcp.failure.message}`,
    );
  } else {
    warnings.push(
      ...normalizedDevMcp.warnings.map((item) => `dev.mcp: ${item}`),
    );
  }
  return {
    contractVersion: 1,
    devMcp: finalDevMcp,
    devMcpSources: devMcp.sources,
    devMcpState: normalizedDevMcp.ok ? devMcp.state : "invalid",
    workspace: readWorkspaceConfig(
      rootDir,
      warnings,
      sourceView,
      configProjection.publicOnly,
    ),
  };
}

function disabledDevMcpConfig(): NormalizedVextDevMcpConfig {
  const normalized = normalizeDevMcpConfig(undefined, { declared: false });
  if (!normalized.ok) {
    throw new Error("Internal dev.mcp disabled defaults must be valid.");
  }
  return normalized.value;
}

function readStaticDevMcp(
  projection: StaticConfigProjection,
  warnings: string[],
): {
  declared: boolean;
  value: unknown;
  sources: string[];
  state: StaticFact["state"];
} {
  const fact = projection.field("dev.mcp");
  if (fact.state === "unknown" || fact.state === "invalid")
    warnings.push(
      `dev.mcp is ${fact.state}: ${projection.publicOnly ? "review the public declaration and runtime evidence" : (fact.reason ?? "runtime evidence is required")}.`,
    );
  return {
    declared: fact.state !== "absent",
    value: fact.state === "known" ? fact.value : undefined,
    sources: fact.state === "absent" ? [] : fact.sourceRefs,
    state: fact.state,
  };
}

function readWorkspaceConfig(
  rootDir: string,
  warnings: string[],
  sourceView?: SourceView,
  publicOnly = false,
): VextMcpAssistantContext["workspace"] {
  let declaration: ReturnType<typeof findWorkspaceSourceDeclarations>;
  try {
    declaration = findWorkspaceSourceDeclarations(rootDir);
  } catch (error) {
    warnings.push(
      publicOnly
        ? "Workspace source declarations could not be verified."
        : errorMessage(error),
    );
    return null;
  }
  if (!declaration) return null;
  const workspaceRootDir = declaration.rootDir;
  for (const relative of [declaration.file]) {
    const absolute = path.join(workspaceRootDir, relative);
    if (!existsSync(absolute)) continue;
    let raw: string;
    try {
      const text = sourceView
        ? sourceView.read(
            workspaceRootDir === rootDir ? ASSISTANT_SOURCE_ROOT : "workspace",
            relative,
          )
        : readProjectFile(
            workspaceRootDir,
            relative,
            2 * 1024 * 1024,
          )?.toString("utf8");
      if (text === undefined) continue;
      raw = text;
    } catch (error) {
      warnings.push(
        publicOnly
          ? "Workspace metadata could not be read."
          : `${relative} cannot be read: ${errorMessage(error)}.`,
      );
      return null;
    }
    const errors: ParseError[] = [];
    const parsed = parse(raw, errors, {
      allowTrailingComma: true,
      disallowComments: false,
    }) as unknown;
    if (errors.length) {
      warnings.push(`${relative} contains invalid JSONC.`);
      return null;
    }
    const normalized = normalizeWorkspaceConfig(parsed);
    if (!normalized.ok) {
      warnings.push(
        publicOnly
          ? "Workspace metadata is invalid; inspect the workspace declaration."
          : `${relative} is invalid: ${normalized.failure.message}`,
      );
      return null;
    }
    if (!publicOnly)
      warnings.push(
        ...normalized.warnings.map((item) => `${relative}: ${item}`),
      );
    return {
      rootDir: workspaceRootDir,
      path: relative,
      digest: sha256(JSON.stringify(normalized.value)),
      config: normalized.value,
      policyDefaultsDigest: readPolicyDefaultsDigest(parsed),
    };
  }
  return null;
}

function readPolicyDefaultsDigest(value: unknown): string | null {
  if (!isRecord(value) || value.policyDefaults === undefined) return null;
  const normalized = normalizePolicyPatch(value.policyDefaults);
  return normalized.ok ? normalized.value.digest : null;
}

function summarizeJobRedis(value: unknown) {
  if (!isRecord(value)) return null;
  return {
    declared: true,
    ...(Number.isSafeInteger(value.leaseTtl)
      ? { leaseTtl: value.leaseTtl }
      : {}),
    ...(typeof value.namespace === "string" &&
    /^[a-z][a-z0-9.:-]{0,63}$/iu.test(value.namespace)
      ? { namespace: value.namespace }
      : {}),
  };
}

function publicTimezone(value: unknown) {
  if (typeof value !== "string" || value.length > 64) return undefined;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
      .timeZone;
  } catch {
    return undefined;
  }
}

function createJobDeploymentNotes(): string[] {
  return [
    "Scheduled jobs start automatically after application readiness; no separate scheduler or worker process is required.",
    "Jobs are Cron-only, one default SDK Job per selected file. Auto chooses Local, trusted built-in Master IPC without Redis, or Redis when configured. All built-in modes require handshake and matching ready-set manifests; Workers start future timers on matching activation and ACK, then Master reports overall readiness after valid ACKs and a membership recheck. Stopped Workers reject delayed activation. Independent hosts explicitly share Redis.",
    "Per-job Redis leaseTtl overrides global TTL and defaults to 30000ms (safe integer >=1000). Failed, late or expired renewal permanently quarantines Worker admissions and initiates shutdown; reconnect cannot revive them. No retries, downtime catch-up or immediate startup execution are provided.",
    "MCP reads source and static configuration only; it never starts timers or executes handlers.",
  ];
}

function detectLanguage(
  sourceView: SourceView | undefined,
  frontendDirectories: string[],
): "ts" | "js" | "unknown" {
  if (!sourceView) return "unknown";
  // 声明文件、测试与前端 TS 不要求后端使用 TS；无需第二次磁盘扫描。
  const backend = sourceView
    .list({ rootId: ASSISTANT_SOURCE_ROOT })
    .filter(
      (file) =>
        file.path.startsWith("src/") &&
        !frontendDirectories.some((directory) =>
          isInRole(file.path, directory),
        ) &&
        !file.path.startsWith("src/preload/") &&
        !/\.(?:d\.[cm]?ts|test\.[cm]?[jt]s|spec\.[cm]?[jt]s)$/u.test(file.path),
    );
  return backend.some((file) => /\.[cm]?ts$/u.test(file.path)) ? "ts" : "js";
}

function detectPackageManager(
  manifest: Record<string, unknown> | null,
  view: SourceView | undefined,
): string | null {
  const declared =
    typeof manifest?.packageManager === "string"
      ? manifest.packageManager.split("@")[0]
      : undefined;
  if (declared && ["npm", "pnpm", "yarn", "bun"].includes(declared))
    return declared;
  const detected = [
    ["pnpm", "pnpm-lock.yaml"],
    ["yarn", "yarn.lock"],
    ["bun", "bun.lock"],
    ["npm", "package-lock.json"],
  ].filter(([, file]) => view?.record(ASSISTANT_SOURCE_ROOT, file!));
  return detected.length === 1 ? detected[0]![0]! : null;
}

function detectFrameworkDependency(
  packageJson: Record<string, unknown> | null,
): string | null {
  const fields = ["dependencies", "devDependencies", "peerDependencies"];
  for (const field of fields) {
    const deps = packageJson?.[field];
    if (deps && typeof deps === "object" && !Array.isArray(deps)) {
      const value = (deps as Record<string, unknown>).vextjs;
      if (typeof value === "string") return value;
    }
  }
  return packageJson?.name === "vextjs" ? "workspace-self" : null;
}

function roleNotes(role: string, exists: boolean): string[] {
  if (!exists)
    return [
      "Default path is available as a recommendation; it is not created automatically.",
    ];
  if (role === "locales")
    return [
      "Locales may be grouped by feature module and nested subdirectory.",
    ];
  if (role === "jobs")
    return [
      "Scheduled job definitions are discovered without starting timers.",
    ];
  if (role === "docs")
    return [
      "Docs/OpenAPI source is inspected statically; runtime endpoints are not requested.",
    ];
  return [];
}

function parseJsonObject(
  source: string | undefined,
): Record<string, unknown> | null {
  if (source === undefined) return null;
  try {
    const value: unknown = JSON.parse(source.replace(/^\uFEFF/u, ""));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
