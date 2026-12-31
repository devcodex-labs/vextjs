export type VextDocsRendererName = "vext";

export type VextDocsDefaultView = "overview" | "api" | "code";

export type VextDocsTheme = "system" | "light" | "dark";

export type VextDocsDensity = "comfortable" | "compact";

export type VextDocsCodeScanMode = "lazy" | "background";

export type VextDocsAccessMode = "off" | "visibility-only" | "enforce";

export type VextDocsSourceKind =
  | "openapi"
  | "service"
  | "utils"
  | "model"
  | "component"
  | "job"
  | "plugin"
  | "middleware"
  | "locale"
  | "config"
  | "preload"
  | "style";

export interface VextDocsEndpointMap {
  page: string;
  openapi: string;
  config: string;
  code: string;
  search: string;
  source: string;
  appJs: string;
  styleCss: string;
  faviconSvg: string;
}

export interface VextDocsRequestContext {
  method?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  viewer?: unknown;
}

export interface VextDocsOpenAPIDocument {
  openapi?: string;
  info?: Record<string, unknown>;
  paths?: Record<string, unknown>;
  tags?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface VextCodeDocParam {
  name: string;
  type?: string;
  description?: string;
  optional?: boolean;
}

export interface VextCodeDocSourceLocation {
  file: string;
  line?: number;
  column?: number;
}

export interface VextModelFieldDoc {
  name: string;
  required?: boolean;
  type?: string;
  description?: string;
  enum?: string[];
  raw?: string;
}

export interface VextModelEnumDoc {
  name: string;
  values: string[];
}

export interface VextModelOptionDoc {
  name: string;
  value: string;
}

export interface VextModelIndexDoc {
  keys: string;
  unique?: boolean;
  options?: string;
}

export interface VextModelHookDoc {
  operation: string;
  phases: string[];
}

export interface VextModelDetails {
  registryKey: string;
  name?: string;
  collection?: string;
  connection?: Record<string, string>;
  depth?: number;
  fields?: VextModelFieldDoc[];
  enums?: VextModelEnumDoc[];
  options?: VextModelOptionDoc[];
  indexes?: VextModelIndexDoc[];
  methods?: {
    instance?: string[];
    static?: string[];
  };
  hooks?: VextModelHookDoc[];
  usage?: string;
  parseStatus?: "complete" | "partial" | "unavailable";
  parseNote?: string;
}

export interface VextPluginDetails {
  name?: string;
  dependencies?: string[];
  after?: string[];
  lifecycle?: {
    setup?: boolean;
    onReady?: boolean;
    onClose?: boolean;
  };
  extensions?: string[];
  globalMiddlewares?: boolean;
}

export interface VextMiddlewareDetails {
  name?: string;
  type?: "middleware" | "factory" | "unknown";
  defaultOptions?: string;
  usage?: string;
}

export interface VextJobDetails {
  name: string | null;
  inferredName?: string;
  parseState?: "complete" | "partial";
  parseNotes?: string[];
  fieldStates?: Record<string, "known" | "absent" | "unknown">;
  effectiveTimezone?: string;
  schedulingEnabled?: boolean;
  enabled?: boolean;
  cron?: string;
  leaseTtl?: number;
  effectiveLeaseTtl?: number;
  coordinationMode?: "auto" | "redis";
  moduleShapeState?: "known" | "unsupported" | "unknown";
  declarationCardinality?: number;
  moduleShapeReason?: string;
  runtimeVerified?: false;
  inputScope?: "source-input" | "emitted-input";
  timezone?: string;
}

export interface VextCodeDocItem {
  id: string;
  kind: VextDocsSourceKind;
  title: string;
  sourceFile?: string;
  sourceLocation?: VextCodeDocSourceLocation;
  exportName?: string;
  summary?: string;
  description?: string;
  params?: VextCodeDocParam[];
  returns?: { type?: string; description?: string };
  throws?: Array<{ type?: string; description?: string }>;
  examples?: string[];
  deprecated?: boolean | string;
  tags?: string[];
  model?: VextModelDetails;
  plugin?: VextPluginDetails;
  middleware?: VextMiddlewareDetails;
  job?: VextJobDetails;
}

export interface DeclaredModelDetails extends Omit<
  ModelDocsModel,
  "path" | "line"
> {
  sourceId: string;
  parserId: string;
}

export interface DeclaredModelDocItem extends Omit<VextCodeDocItem, "model"> {
  kind: "model";
  model: DeclaredModelDetails;
}

export type CodeDocsItem = VextCodeDocItem | DeclaredModelDocItem;

export interface VextCodeDocsDocument {
  items: CodeDocsItem[];
  generatedAt?: string;
}

export interface VextDocsMenuItem {
  id: string;
  title: string;
  kind: VextDocsSourceKind | "group";
  source?: VextDocsSourceKind;
  children?: VextDocsMenuItem[];
  descriptor?: VextDocsAccessDescriptor;
}

export interface VextDocsMenu {
  items: VextDocsMenuItem[];
}

export interface ResolvedVextDocsUiConfig {
  title: string;
  tryItOut: boolean;
  defaultView: VextDocsDefaultView;
  theme: VextDocsTheme;
  density: VextDocsDensity;
  language: "en" | "zh-CN";
}

export interface ResolvedVextCodeDocsConfig {
  enabled: boolean | "auto";
  services: boolean | VextCodeDocsSourceConfig;
  utils: boolean | VextCodeDocsSourceConfig;
  models: boolean | ResolvedModelDocsSourceConfig;
  components: boolean | VextCodeDocsSourceConfig;
  jobs: boolean | VextCodeDocsSourceConfig;
  plugins: boolean | VextCodeDocsSourceConfig;
  middlewares: boolean | VextCodeDocsSourceConfig;
  locales: boolean | VextCodeDocsSourceConfig;
  config: boolean | VextCodeDocsSourceConfig;
  preload: boolean | VextCodeDocsSourceConfig;
  styles: boolean | VextCodeDocsSourceConfig;
  scan: VextDocsCodeScanMode;
}

export interface ResolvedVextDocsAccessConfig {
  mode: VextDocsAccessMode;
  openapiJson: "filtered" | "public";
  resolver?: VextDocsAccessResolver;
}

export type VextDocsSameOriginServerMode = boolean | "auto";

export interface ResolvedVextDocsTryItOutConfig {
  hookScript?: string;
  hookGlobal: string;
  defaultServer?: string;
  sameOrigin: VextDocsSameOriginServerMode;
  customServer: boolean;
  customServerUrl?: string;
}

export interface VextDocsSourceCodeFilterConfig {
  include?: string[];
  exclude?: string[];
}

export interface VextDocsSourceConfig {
  id: string;
  label?: string;
  match: string | string[];
  version?: string;
  description?: string;
  default?: boolean;
  access?: VextRouteDocsAccessConfig | string;
  code?: VextDocsSourceCodeFilterConfig;
}

export interface ResolvedVextDocsSource {
  id: string;
  label: string;
  match: string[];
  version?: string;
  description?: string;
  default: boolean;
  auto?: boolean;
  operationCount?: number;
  /** Effective permission for the visible Docs source. */
  tryItOut?: boolean;
  access?: VextRouteDocsAccessConfig | string;
  code?: VextDocsSourceCodeFilterConfig;
}

export type VextDocsProjectScriptGroup =
  | "development"
  | "production"
  | "verification";

export interface VextDocsProjectScript {
  name: string;
  command: string;
  value: string;
  group: VextDocsProjectScriptGroup;
}

export interface VextDocsProjectInfo {
  name?: string;
  version?: string;
  type?: string;
  scripts: VextDocsProjectScript[];
}

export interface ResolvedVextDocsConfig {
  path: string;
  assetsPath: string;
  assetsPublicPath: string;
  specPath: string;
  specPublicPath: string;
  renderer: VextDocsRendererName;
  ui: ResolvedVextDocsUiConfig;
  code: ResolvedVextCodeDocsConfig;
  access: ResolvedVextDocsAccessConfig;
  tryItOut: ResolvedVextDocsTryItOutConfig;
  sources: ResolvedVextDocsSource[];
  endpoints: VextDocsEndpointMap;
  publicEndpoints: VextDocsEndpointMap;
  project?: VextDocsProjectInfo;
}

export interface VextCodeDocsSourceConfig {
  enabled?: boolean;
  dir?: string;
  include?: string[];
  exclude?: string[];
  title?: string;
}

export interface VextModelDocsSourceConfig extends VextCodeDocsSourceConfig {
  parsers?: readonly ModelDocsSourceEntry[];
}

export type ModelDocsSourceEntry =
  | "monsqlize"
  | "prisma"
  | {
      id?: string;
      parser: "prisma" | ModelDocsParser;
      root?: string;
      include?: readonly string[];
      exclude?: readonly string[];
    };

export interface ModelDocsFile {
  path: string;
  text: string;
}

export interface ModelDocsParser {
  readonly id: string;
  readonly include: readonly string[];
  parse(
    files: readonly Readonly<ModelDocsFile>[],
  ): ModelDocsParseResult | Promise<ModelDocsParseResult>;
}

export type ModelDocsParseStatus = "complete" | "partial" | "unavailable";

export interface ModelDocsField {
  name: string;
  type?: string;
  kind?: "scalar" | "relation" | "composite";
  nullable?: boolean;
  isList?: boolean;
  mappedName?: string;
  nativeType?: string;
  hasDefault?: boolean;
  enum?: readonly string[];
  description?: string;
}

export interface ModelDocsModel {
  name: string;
  path: string;
  line?: number;
  parseStatus: ModelDocsParseStatus;
  fields?: readonly ModelDocsField[];
  storage?: { kind?: "table" | "collection"; name: string };
  primaryKey?: readonly string[];
  indexes?: readonly { fields: readonly string[]; unique?: boolean }[];
}

export interface ModelDocsDiagnostic {
  code: "unrecognized" | "partial" | "parse-failed";
  path?: string;
  line?: number;
}

export interface ModelDocsParseResult {
  models: readonly ModelDocsModel[];
  diagnostics?: readonly ModelDocsDiagnostic[];
}

export interface ResolvedModelDocsSource {
  id: string;
  parserId: string;
  root: string;
  matches?: (path: string) => boolean;
  matchesDotDirectory?: (path: string) => boolean;
  parse: ModelDocsParser["parse"];
}

export interface ResolvedModelDocsSourceConfig extends VextCodeDocsSourceConfig {
  parsers?: readonly ("monsqlize" | ResolvedModelDocsSource)[];
}

export interface VextDocsUiConfig {
  title?: string;
  tryItOut?: boolean;
  defaultView?: VextDocsDefaultView;
  theme?: VextDocsTheme;
  density?: VextDocsDensity;
  /** Built-in Docs interface language. Defaults to English. */
  language?: "en" | "zh-CN";
}

export interface VextDocsConfig {
  path?: string;
  assetsPath?: string;
  assetsPublicPath?: string;
  renderer?: VextDocsRendererName;
  ui?: VextDocsUiConfig;
  code?: {
    enabled?: boolean | "auto";
    services?: boolean | VextCodeDocsSourceConfig;
    utils?: boolean | VextCodeDocsSourceConfig;
    models?: boolean | VextModelDocsSourceConfig;
    components?: boolean | VextCodeDocsSourceConfig;
    jobs?: boolean | VextCodeDocsSourceConfig;
    plugins?: boolean | VextCodeDocsSourceConfig;
    middlewares?: boolean | VextCodeDocsSourceConfig;
    locales?: boolean | VextCodeDocsSourceConfig;
    config?: boolean | VextCodeDocsSourceConfig;
    preload?: boolean | VextCodeDocsSourceConfig;
    styles?: boolean | VextCodeDocsSourceConfig;
    scan?: VextDocsCodeScanMode;
  };
  access?: VextDocsAccessConfig;
  tryItOut?: {
    hookScript?: string;
    hookGlobal?: string;
    defaultServer?: string;
    sameOrigin?: VextDocsSameOriginServerMode;
    customServer?: boolean;
    customServerUrl?: string;
  };
  sources?: VextDocsSourceConfig[];
}

export type VextDocsAccessDescriptor =
  | {
      kind: "operation";
      id: string;
      method: string;
      path: string;
      tags?: string[];
      operationId?: string;
      access?: VextRouteDocsAccessConfig | string;
    }
  | {
      kind: "service";
      id: string;
      serviceKey: string;
      member?: string;
    }
  | {
      kind: "utils";
      id: string;
      file: string;
      exportName: string;
    }
  | {
      kind: "model";
      id: string;
      modelKey: string;
    }
  | {
      kind: "component";
      id: string;
      file: string;
      exportName: string;
    }
  | {
      kind: "plugin";
      id: string;
      pluginName: string;
      file?: string;
    }
  | {
      kind: "middleware";
      id: string;
      middlewareName: string;
      file?: string;
      middlewareType?: "middleware" | "factory" | "unknown";
    }
  | {
      kind: "job" | "locale" | "config" | "preload" | "style";
      id: string;
      file?: string;
      title: string;
    }
  | {
      kind: "group";
      id: string;
      title: string;
      source: "openapi" | "code";
    }
  | {
      kind: "source";
      id: string;
      sourceId: string;
      title: string;
      match: string[];
      version?: string;
      access?: VextRouteDocsAccessConfig | string;
    };

export interface VextDocsAccessContext {
  descriptor: VextDocsAccessDescriptor;
  request?: VextDocsRequestContext;
  viewer?: unknown;
}

export type VextDocsAccessResult =
  | boolean
  | {
      visible?: boolean;
      tryItOut?: boolean;
    };

export type VextDocsAccessResolver = (
  context: VextDocsAccessContext,
) => VextDocsAccessResult | Promise<VextDocsAccessResult>;

export interface VextDocsAccessConfig {
  mode?: VextDocsAccessMode;
  resolver?: VextDocsAccessResolver;
  openapiJson?: "filtered" | "public";
}

export interface VextRouteDocsAccessConfig {
  roles?: string[];
  permissions?: string[];
  visible?: boolean;
  tryItOut?: boolean;
  group?: string;
}

/** @deprecated openapi.scalar is ignored by Vext Docs and only triggers a migration warning. */
export interface VextScalarConfig {
  [key: string]: unknown;
}
