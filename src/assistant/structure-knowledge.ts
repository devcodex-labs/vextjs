import {
  ASSISTANT_ROLES,
  type AssistantRoleMode,
} from "../tooling/project-index/roles.js";
import type { VextMcpCatalogItem } from "./catalog.js";

const explicitRoles = [
  [
    "routes",
    "src/lib/router-loader.ts",
    "fixed source convention",
    "Recursive .ts/.js/.mjs; excludes underscore/dot paths, declarations, tests and private route files. A default route factory registers handlers under the file prefix.",
    "RouteOptions / VextHandler",
  ],
  [
    "services",
    "src/lib/service-loader.ts",
    "fixed source convention",
    "Supported service modules are loaded recursively; nested file names determine app.services keys. A facade can export the service while feature internals remain ordinary imports.",
    "VextServices and service-owned input/output types",
  ],
  [
    "middlewares",
    "src/lib/middleware-loader.ts",
    "middlewares whitelist and mount declarations",
    "The whitelist resolves .ts/.js/.mjs/.cjs files; definitions and actual global or route mounting are separate.",
    "VextMiddlewareDecl / VextMiddlewareRef",
  ],
  [
    "plugins",
    "src/lib/plugin-loader.ts",
    "fixed source convention",
    "Recursive .ts/.js/.mjs/.cjs definitions use a default definePlugin export, declared dependencies and setup/ready/close.",
    "VextPlugin",
  ],
  [
    "models",
    "src/lib/plugins/monsqlize/model-loader.ts",
    "database.models.dir",
    "Configured or default model directory. Public model key, collection, database and pool depend on each definition and database configuration.",
    "Model document and MonSQLize types",
  ],
  [
    "jobs",
    "src/lib/jobs/job-loader.ts",
    "jobs.dir / jobs.include / jobs.exclude",
    "One default defineJob per file; include/exclude globs are applied to the actual source or built extensions. Starting scheduling requires ready application coordination.",
    "VextJobDefinition",
  ],
  [
    "config",
    "src/lib/config-loader.ts",
    "selected default and profile plus runtime-only layers",
    ".ts/.js/.mjs/.cjs in Loader priority; the CLI, provider and eligible local overrides may change effective settings.",
    "VextConfig / VextUserConfig",
  ],
  [
    "locales",
    "src/lib/i18n-loader.ts",
    "locale.directory",
    "The backend locale Loader reads supported language files; locale and namespace meanings follow the runtime layout.",
    "Backend locale dictionaries",
  ],
  [
    "frontend",
    "src/frontend/tooling/config-resolver.ts",
    "frontend.root",
    "A configured frontend source root groups build and rendering inputs. It is not itself a page registry.",
    "VextFrontendConfig",
  ],
  [
    "frontend-pages",
    "src/frontend/tooling/render-registry-writer.ts",
    "frontend.pages.dir / frontend.pages.extensions",
    "The render registry scans configured page extensions and excludes layouts, error entries, document, declarations and test files. Route registration owns the URL.",
    "Page component and route-owned props",
  ],
  [
    "frontend-locales",
    "src/frontend/tooling/config-resolver.ts",
    "frontend.i18n.source",
    "Locale registry resolves source relative to the frontend root. Locale support is optional and follows frontend.i18n.enabled.",
    "Locale dictionaries and frontend hooks",
  ],
  [
    "frontend-components",
    "src/lib/project/layout.ts",
    "frontend.componentsDir",
    "Component search/import location; ordinary components need a consumer and are not pages.",
    "React component props",
  ],
  [
    "frontend-styles",
    "src/lib/project/layout.ts",
    "frontend.styles.entry",
    "Only the configured entry and reachable style imports are build inputs. A style file is not globally registered by its location.",
    "Vext style or CSS modules",
  ],
  [
    "frontend-assets",
    "src/lib/project/layout.ts",
    "frontend.assetsDir",
    "Processed assets need a reachable reference; fixed URL public files follow a different contract.",
    "Frontend asset declarations",
  ],
  [
    "public",
    "src/frontend/tooling/config-resolver.ts",
    "frontend.publicDir",
    "The frontend public directory serves fixed URL files. Application code owns ordinary uploads separately.",
    "Static assets",
  ],
] as const;
const files = [
  [
    "project-preload",
    "src/preload/, with legacy preload/ fallback",
    "src/cli/utils/preload.ts",
    "Project startup import order uses sorted top-level .js/.mjs/.ts/.mts. The source and legacy directories cannot both provide preload source; host startup handles build/compilation and failures.",
  ],
  [
    "package-preload",
    "package.json#vext.preload in selected direct dependencies",
    "src/cli/utils/preload.ts",
    "The CLI resolves string or string-array entries from the actual dependency package after project preloads, then deduplicates. Package resolution warnings and source compilation errors have distinct semantics.",
  ],
  [
    "bootstrap-config",
    "src/config/bootstrap.{ts,js,mjs,cjs}",
    "src/lib/bootstrap-config.ts",
    "Runtime provider input may alter effective configuration. MCP can report the selected source but never evaluates its result.",
  ],
  [
    "frontend-layout",
    "<frontend.pages.dir>/**/layout.<page-extension>",
    "src/frontend/tooling/render-registry-writer.ts",
    "Nested layouts are scoped by directory and rendered in the page's layout chain. A reusable component in frontend/layouts is an ordinary import.",
  ],
  [
    "frontend-document",
    "frontend.pages.document, default <pages.dir>/_document.html",
    "src/lib/project/layout.ts",
    "HTML document template resolved relative to frontend.root when explicit. It is separate from a route page or layout component.",
  ],
  [
    "frontend-error",
    "frontend.pages.errorDir, default <pages.dir>/error",
    "src/frontend/tooling/render-registry-writer.ts",
    "Error render entries have separate registry IDs; numeric filenames provide status metadata and are excluded from the ordinary page list.",
  ],
  [
    "frontend-entry",
    "frontend.entry, default .vext/generated/frontend/browser-entry.tsx",
    "src/lib/project/layout.ts",
    "Explicit entry paths are project-relative. The generated default is owned by the build and may be absent from the source snapshot.",
  ],
  [
    "frontend-style-entry",
    "frontend.styles.entry, default <frontend.root>/styles/index.css",
    "src/lib/project/layout.ts",
    "The actual style entry is selected by config; adjacent ordinary styles must be imported.",
  ],
  [
    "frontend-locale",
    "frontend.i18n.source, default <frontend.root>/locales",
    "src/frontend/tooling/config-resolver.ts",
    "Locale files participate in the frontend registry when supported. Backend locales use locale.directory separately.",
  ],
] as const;

const placement: Record<AssistantRoleMode, string> = {
  loader: "The Loader or configuration determines registration and naming.",
  import:
    "Use explicit imports. Language extensions, naming and exports follow the consuming module.",
  script:
    "Run through the selected project script or test runner. Match its actual file pattern and options.",
  static: "Fixed URL assets. No application module registration.",
  generated:
    "Produced by the applicable CLI or build. Edit the typed or source input owned by the producer.",
  runtime: "Runtime-owned data. The project source index excludes its content.",
};

export const STRUCTURE_CONTRACTS = ASSISTANT_ROLES.map((role) => {
  const specific = explicitRoles.find(([id]) => id === role.id);
  return {
    id: "struct." + role.id,
    role: role.id,
    defaultPath: role.defaultPath,
    placementMode: role.mode,
    purpose: role.purpose,
    candidate: role.candidate,
    configuration: specific?.[2] ?? null,
    registration: specific?.[3] ?? placement[role.mode],
    typeOwnership:
      specific?.[4] ?? (role.id.endsWith("types") ? role.purpose : null),
    sourceRefs: [specific?.[1] ?? "src/tooling/project-index/roles.ts"],
  };
});

export const SPECIAL_FILE_CONTRACTS = files.map(
  ([id, path, source, contract]) => ({
    id: "struct.file." + id,
    path,
    contract,
    sourceRefs: [source],
  }),
);

export const STRUCTURE_KNOWLEDGE: VextMcpCatalogItem[] = [
  ...STRUCTURE_CONTRACTS.map((role) => ({
    id: role.id,
    kind: "knowledge" as const,
    title: role.role,
    summary: role.purpose,
    body: [
      role.defaultPath,
      role.configuration,
      role.registration,
      role.typeOwnership,
    ]
      .filter(Boolean)
      .join("\n"),
    status: "available" as const,
    domains: ["structure" as const],
    sourceRefs: role.sourceRefs,
  })),
  ...SPECIAL_FILE_CONTRACTS.map((entry) => ({
    id: entry.id,
    kind: "knowledge" as const,
    title: entry.path,
    summary: entry.contract,
    body: entry.contract,
    status: "available" as const,
    domains: ["structure" as const],
    sourceRefs: entry.sourceRefs,
  })),
];
