import { createHash } from "node:crypto";
import frameworkKnowledge from "./knowledge/framework.json" with { type: "json" };
import officialRules from "./knowledge/official-rules.json" with { type: "json" };
import { STRUCTURE_KNOWLEDGE } from "./structure-knowledge.js";
import { catalogDomains } from "./catalog-domains.js";
import {
  normalizeAnalysisDomain,
  type AnalysisDomain,
} from "../tooling/diagnostics/contracts.js";
import { VEXT_RECIPE_DEFINITIONS } from "./recipe-registry.js";
import { createRequire } from "node:module";
import { DEPENDENCY_KNOWLEDGE } from "./knowledge/index.js";
import {
  knowledgeApplicability,
  type DependencyKnowledge,
  type DependencyKnowledgeEntry,
} from "./knowledge/contracts.js";
import type { ProjectDependencyFact } from "../tooling/project-index/dependencies.js";

export const VEXT_MCP_SCHEMA_VERSION = 2 as const;

export const VEXT_MCP_TOOL_NAMES = [
  "vext_project_inspect",
  "vext_knowledge_search",
  "vext_capability_check",
  "vext_generate_changes",
  "vext_validate_changes",
  "vext_project_check",
  "vext_runtime_inspect",
] as const;

export type VextMcpToolName = (typeof VEXT_MCP_TOOL_NAMES)[number];

export const VEXT_MCP_RESOURCE_URIS = [
  "vext://catalog/capabilities",
  "vext://catalog/rules",
  "vext://catalog/recipes",
  "vext://catalog/workflows",
  "vext://project/snapshot",
  "vext://project/routes",
  "vext://project/services",
  "vext://project/frontend",
  "vext://project/ownership",
  "vext://project/structure",
  "vext://runtime/snapshot",
] as const;

export type VextMcpResourceUri = (typeof VEXT_MCP_RESOURCE_URIS)[number];

export const VEXT_MCP_PROMPT_NAMES = [
  "create-vext-module",
  "diagnose-vext-project",
  "review-vext-changes",
  "check-vext-production-readiness",
] as const;

export type VextMcpPromptName = (typeof VEXT_MCP_PROMPT_NAMES)[number];

export interface VextMcpCatalogItem {
  id: string;
  kind: "capability" | "rule" | "recipe" | "knowledge" | "workflow";
  title: string;
  summary: string;
  body: string;
  status: "available" | "partial" | "planned";
  sourceRefs: string[];
  localizedTitles?: { en: string; zh: string };
  level?: string;
  frameworkSupport?: FrameworkSupport;
  relatedIds?: string[];
  limitations?: string[];
  domains?: AnalysisDomain[];
  dependency?: DependencyKnowledge & {
    declaredRange: string | null;
    applicability: ReturnType<typeof knowledgeApplicability>;
  };
}

export const VEXT_MCP_KNOWLEDGE: VextMcpCatalogItem[] =
  DEPENDENCY_KNOWLEDGE.map(dependencyKnowledge);

export const VEXT_MCP_RECIPES: VextMcpCatalogItem[] =
  VEXT_RECIPE_DEFINITIONS.map((definition) => ({
    id: definition.id,
    domains: catalogDomains(definition.id),
    kind: "recipe",
    title: definition.name,
    summary: definition.summary,
    body: `${definition.summary}\nOptions schema: ${JSON.stringify(definition.optionsSchema)}\nProduces create-only candidates. Scaffold and prerequisites are explicit; missing business inputs return incomplete. The host applies and runs validation.`,
    status: "available",
    sourceRefs: ["vext://catalog/recipes"],
  }));

export const VEXT_MCP_WORKFLOWS: VextMcpCatalogItem[] = [
  workflow(
    "WF-01",
    "create-vext-module",
    "inspect → capability → generate ChangeSet → validate directories/identity/overwrite → 宿主应用 → 按 requiredHostSteps 检查/测试/文档。",
  ),
  workflow(
    "WF-02",
    "diagnose-vext-project",
    "事实采集 → 可选运行态 → 宿主复现 → 根因 → 修改 → 回归。",
  ),
  workflow(
    "WF-03",
    "review-vext-changes",
    "基线/候选 → 兼容性/消费者 → 正反证据 → 审查结论。",
  ),
  workflow(
    "WF-04",
    "check-vext-production-readiness",
    "依赖/配置 → 构建身份 → 生产/cluster/资产/缺证据检查。",
  ),
];

export type FrameworkSupport =
  | "supported"
  | "partial"
  | "experimental"
  | "planned"
  | "excluded"
  | "removed"
  | "unknown";

const frameworkItems: VextMcpCatalogItem[] = frameworkKnowledge.map((item) => ({
  id: item.id,
  kind: item.id.startsWith("fw.") ? "capability" : "knowledge",
  title: item.title,
  summary: item.body,
  body: item.body,
  status: "available",
  domains: [item.domain as AnalysisDomain],
  sourceRefs: [
    ...item.sources,
    ...item.documents.flatMap((slug) =>
      ["en", "zh"].map((locale) => `website/docs/${locale}/${slug}.md`),
    ),
  ],
  ...(item.id.startsWith("fw.")
    ? { frameworkSupport: "supported" as const }
    : {}),
  limitations: [item.limit],
}));

export const VEXT_MCP_CAPABILITIES = frameworkItems.filter(
  (item) => item.kind === "capability",
);

const officialRuleItems: VextMcpCatalogItem[] = officialRules.map((item) => ({
  id: item.id,
  kind: "rule",
  title: item.title.en,
  localizedTitles: item.title,
  summary: item.title.en,
  body: `${item.id} [${item.level}] ${item.title.en} / ${item.title.zh}`,
  level: item.level,
  status: "available",
  domains: [item.domain as AnalysisDomain],
  sourceRefs: Object.values(item.sources).map(
    (source) => `${source}#${item.anchor}`,
  ),
}));

export const VEXT_MCP_RULES: VextMcpCatalogItem[] = [
  ...officialRuleItems,
  rule(
    "R01",
    "fixed-root",
    "MCP 进程绑定单个项目根，Tool 不接受 root/cwd/shell 参数。",
  ),
  rule(
    "R02",
    "host-executes",
    "启动、重启、测试、构建、应用变更由 AI 宿主执行，MCP 只提供流程和候选。",
  ),
  rule(
    "R03",
    "no-arbitrary-file-resource",
    "Resources 不开放任意 file URI 或路径模板。",
  ),
  rule(
    "R04",
    "baseline-required",
    "生成/校验可携带 expectedIdentity；过期项目身份返回 VEXT_CONTEXT_STALE，ChangeSet baseIdentity 不匹配会 invalid。",
  ),
  rule(
    "R05",
    "default-not-forced",
    "默认目录是建议，不强制创建空目录；候选目录从项目 section 与 workspace 派生，用户项目规范优先。",
  ),
  rule(
    "R06",
    "managed-mcp-update",
    "项目需求、API、配置、依赖、目录、脚本、测试/文档流程变化时必须判定 MCP 知识、Recipe、Resources、Prompts、校验和报告是否同步。",
  ),
];

export function buildMcpCatalog() {
  const items = [
    ...frameworkItems,
    ...STRUCTURE_KNOWLEDGE,
    ...VEXT_MCP_RULES,
    ...VEXT_MCP_KNOWLEDGE,
    ...VEXT_MCP_RECIPES,
    ...VEXT_MCP_WORKFLOWS,
  ].map((item) => ({
    ...item,
    domains: item.domains ?? catalogDomains(item.id),
  }));
  const digest = createHash("sha256")
    .update(JSON.stringify(items))
    .digest("hex");
  return { schemaVersion: VEXT_MCP_SCHEMA_VERSION, digest, items };
}

export function searchMcpCatalog(
  input: {
    query?: string;
    ids?: string[];
    kinds?: string[];
    domain?: string;
    locale?: "en" | "zh";
    limit?: number;
  },
  dependencies?: readonly ProjectDependencyFact[],
) {
  const catalog = buildMcpCatalog();
  const domain = normalizeAnalysisDomain(input.domain);
  if (!domain) throw new Error(`Unknown knowledge domain: ${input.domain}`);
  const limit = Math.min(Math.max(input.limit ?? 5, 1), 10);
  const kinds = new Set(input.kinds ?? []);
  const unknownIds: string[] = [];
  let matches: (VextMcpCatalogItem & { score: number })[];
  if (input.ids?.length) {
    matches = input.ids.flatMap((id) => {
      const item = catalog.items.find((entry) => entry.id === id);
      if (!item) {
        unknownIds.push(id);
        return [];
      }
      return [{ ...item, score: 100 }];
    });
  } else {
    const query = (input.query ?? "").trim().toLowerCase();
    matches = catalog.items
      .map((item) => ({ ...item, score: scoreCatalogItem(item, query) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }
  matches = matches.filter(
    (item) =>
      (!kinds.size || kinds.has(item.kind)) &&
      (domain === "all" || item.domains?.includes(domain)),
  );
  const locale = input.locale ?? "zh";
  return {
    catalogDigest: catalog.digest,
    domain,
    localization: {
      requested: locale,
      status: "partial",
      contentLanguage: "mixed",
      notice:
        locale === "zh"
          ? "检索正文保留随包的原始中英文与 API 示例；未提供逐条完整翻译，宿主可按用户语言解释，不能改写契约。"
          : "Entries preserve packaged Chinese/English prose and API examples. Full per-entry translation is unavailable; the host may explain them in the requested language without changing contracts.",
    },
    matches: matches.slice(0, limit).map((item) =>
      item.dependency
        ? {
            ...item,
            dependency: {
              ...item.dependency,
              applicability: knowledgeApplicability(
                item.dependency,
                dependencies,
              ),
            },
          }
        : item,
    ),
    unknownIds,
    totalMatches: matches.length,
    truncated: matches.length > limit,
  };
}

function scoreCatalogItem(item: VextMcpCatalogItem, query: string): number {
  if (!query) return 1;
  const haystack =
    `${item.id} ${item.title} ${item.summary} ${item.body} ${item.sourceRefs.join(" ")}`.toLowerCase();
  if (item.id.toLowerCase() === query) return 100;
  if (haystack.includes(query)) return 20 + query.length;
  return query
    .split(/\s+/)
    .filter(Boolean)
    .reduce((score, token) => score + (haystack.includes(token) ? 3 : 0), 0);
}

function rule(id: string, title: string, summary: string): VextMcpCatalogItem {
  return {
    id,
    domains: catalogDomains(id),
    kind: "rule",
    title,
    summary,
    body: `${title}：${summary}`,
    status: "available",
    sourceRefs: ["vext://catalog/rules"],
  };
}

function dependencyKnowledge(
  entry: DependencyKnowledgeEntry,
): VextMcpCatalogItem {
  const knowledge = entry.dependency;
  const declaredRange =
    readPackageDependencyVersions()[knowledge.packageName] ?? null;
  return {
    id: entry.id,
    domains: catalogDomains(entry.id),
    kind: "knowledge",
    title: knowledge.packageName,
    summary: `${entry.summary} 知识审查版本：${knowledge.reviewedVersions.join(", ")}；框架声明范围：${declaredRange ?? "unknown"}。`,
    body: [
      entry.summary,
      ...knowledge.guidance,
      ...knowledge.examples.map(
        (example) => `${example.purpose}\n${example.code}`,
      ),
    ].join("\n"),
    status: "available",
    sourceRefs: knowledge.evidence.officialUrls,
    limitations: knowledge.limitations,
    dependency: {
      ...knowledge,
      declaredRange,
      applicability: knowledgeApplicability(knowledge),
    },
  };
}

function readPackageDependencyVersions(): Record<string, string> {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../../package.json") as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
  } catch {
    return {};
  }
}

function workflow(
  id: string,
  title: string,
  summary: string,
): VextMcpCatalogItem {
  return {
    id,
    domains: catalogDomains(id),
    kind: "workflow",
    title,
    summary,
    body: `${title} 工作流：${summary}`,
    status: "available",
    sourceRefs: ["vext://catalog/workflows"],
  };
}
