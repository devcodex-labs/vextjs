import type { RouteOptions } from "../types/app.js";
import {
  isVextRouteMethod,
  normalizeRouteIdentityPath,
  VEXT_ROUTE_METHODS,
  type VextRouteMethod,
} from "./route-identity.js";
import { normalizePathShape } from "./route-priority.js";

type RulesField = "routes" | "exclude";
type ManagedAuth = Exclude<RouteOptions["auth"], undefined>;

interface Selector {
  path: string;
  scope: boolean;
  methods: ReadonlySet<VextRouteMethod>;
  source: string;
}

const PARAMETER = /^:[A-Za-z_][A-Za-z0-9_]*$/u;
const ALL_METHODS = new Set(VEXT_ROUTE_METHODS);

function invalid(location: string, message: string): never {
  throw new Error(`[vextjs] config.${location} ${message}`);
}

function assertObject(
  value: unknown,
  location: string,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  ) {
    invalid(location, "must be a plain object.");
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) invalid(`${location}.${key}`, "is not supported.");
  }
}

function readSelectors(
  value: unknown,
  field: RulesField,
  warn?: (message: string) => void,
): Selector[] {
  const location = `auth.${field}`;
  if (!Array.isArray(value) || (field === "routes" && value.length === 0)) {
    invalid(
      location,
      field === "routes" ? "must be a non-empty array." : "must be an array.",
    );
  }
  return Array.from(value, (item: unknown, index): Selector => {
    const source = `${location}[${index}]`;
    const selector = typeof item === "string" ? { path: item } : item;
    assertObject(selector, source, ["path", "methods"]);
    const { path } = selector;
    const pathField = typeof item === "string" ? source : `${source}.path`;
    if (
      typeof path !== "string" ||
      !path.startsWith("/") ||
      path.includes("//") ||
      /[\s\\?#%\[\]{}()|^$+\u0000-\u001f\u007f]/u.test(path)
    ) {
      invalid(
        pathField,
        "must be an exact registered template or a trailing /** scope.",
      );
    }
    const normalized = normalizeRouteIdentityPath(path);
    const scope = normalized.endsWith("/**");
    const base = scope ? normalized.slice(0, -3) || "/" : normalized;
    if (
      base
        .split("/")
        .some(
          (segment) =>
            segment === "." ||
            segment === ".." ||
            segment.includes("*") ||
            (segment.includes(":") && !PARAMETER.test(segment)),
        )
    ) {
      invalid(pathField, "contains an invalid path segment.");
    }
    let methods: ReadonlySet<VextRouteMethod> = ALL_METHODS;
    if (Object.hasOwn(selector, "methods")) {
      if (!Array.isArray(selector.methods) || selector.methods.length === 0) {
        invalid(`${source}.methods`, "must be a non-empty array.");
      }
      const selected = new Set<VextRouteMethod>();
      for (const [index, method] of selector.methods.entries()) {
        const location = `${source}.methods[${index}]`;
        const lower = typeof method === "string" ? method.toLowerCase() : "";
        if (!isVextRouteMethod(lower)) {
          invalid(
            location,
            "must be GET, POST, PUT, PATCH, DELETE, HEAD, or OPTIONS.",
          );
        }
        if (selected.has(lower))
          warn?.(
            `config.${location} duplicates ${lower.toUpperCase()} in config.${source}.methods.`,
          );
        selected.add(lower);
      }
      methods = selected;
    }
    return { path: base, scope, methods, source };
  });
}

function readConfig(value: unknown, warn?: (message: string) => void) {
  if (value === undefined || value === false) return;
  assertObject(value, "auth", ["middleware", "routes", "exclude"]);
  const { middleware } = value;
  if (
    typeof middleware !== "string" ||
    !middleware ||
    middleware.trim() !== middleware
  ) {
    invalid(
      "auth.middleware",
      "must be a non-empty registered middleware name.",
    );
  }
  return {
    middleware,
    routes: Object.hasOwn(value, "routes")
      ? readSelectors(value.routes, "routes", warn)
      : undefined,
    exclude: Object.hasOwn(value, "exclude")
      ? readSelectors(value.exclude, "exclude", warn)
      : [],
  };
}

/** Validate the merged config without creating a registration index. */
export function validateRouteAuthConfig(value: unknown): void {
  readConfig(value);
}

type Index = Map<string, Selector[]>;

function selectorPattern(selector: Selector): string {
  if (!selector.scope) return selector.path;
  return selector.path === "/" ? "/**" : `${selector.path}/**`;
}

function add(index: Index, key: string, selector: Selector): void {
  const list = index.get(key);
  if (list) list.push(selector);
  else index.set(key, [selector]);
}

function indexSelectors(
  selectors: Selector[],
  warn: (message: string) => void,
) {
  const exact: Index = new Map();
  const scopes: Index = new Map();
  const exactShapes: Index = new Map();
  const scopeShapes: Index = new Map();
  const seen = new Map<string, Map<VextRouteMethod, string>>();
  for (const selector of selectors) {
    const index = selector.scope ? scopes : exact;
    const key = selectorPattern(selector);
    let methods = seen.get(key);
    if (!methods) seen.set(key, (methods = new Map()));
    for (const method of selector.methods) {
      const previous = methods.get(method);
      if (previous) {
        warn(
          `config.${selector.source} duplicates config.${previous} for ${method.toUpperCase()} "${key}".`,
        );
      } else {
        methods.set(method, selector.source);
      }
    }
    add(index, selector.path, selector);
    if (selector.path.split("/").some((segment) => PARAMETER.test(segment))) {
      add(
        selector.scope ? scopeShapes : exactShapes,
        normalizePathShape(selector.path),
        selector,
      );
    }
  }
  return { exact, scopes, exactShapes, scopeShapes };
}

function lookup(
  exact: Index,
  scopes: Index,
  method: VextRouteMethod,
  template: string,
  byShape = false,
): Selector[] {
  const matches: Selector[] = [];
  if (exact.size === 0 && scopes.size === 0) return matches;
  function append(index: Index, path: string) {
    // Only compare shapes whose parameter segments have unambiguous names.
    if (byShape && !path.split("/").some((segment) => PARAMETER.test(segment)))
      return;
    if (
      byShape &&
      path
        .split("/")
        .some(
          (segment) => /[:*\[\]{}]/u.test(segment) && !PARAMETER.test(segment),
        )
    )
      return;
    const candidates = index.get(byShape ? normalizePathShape(path) : path);
    if (candidates) {
      for (const rule of candidates) {
        if (rule.methods.has(method) && (!byShape || rule.path !== path))
          matches.push(rule);
      }
    }
  }
  append(exact, template);
  for (
    let path = template;
    path !== "/";
    path = path.slice(0, path.lastIndexOf("/")) || "/"
  ) {
    append(scopes, path);
  }
  append(scopes, "/");
  return matches;
}

interface Coverage {
  effective?: string;
  ineffective?: string;
}

/** Compiled once per route load. The policy and its diagnostics never read request URLs. */
export function compileRouteAuthPolicy(
  value: unknown,
  warn: (message: string) => void,
) {
  const config = readConfig(value, warn);
  if (!config) return;

  const routes = config.routes && indexSelectors(config.routes, warn);
  const exclude = indexSelectors(config.exclude, warn);
  const coverage = new Map<Selector, Map<VextRouteMethod, Coverage>>();

  function observe(
    selectors: Selector[],
    method: VextRouteMethod,
    route: string,
    explanation?: string,
  ) {
    for (const selector of selectors) {
      let methods = coverage.get(selector);
      if (!methods) coverage.set(selector, (methods = new Map()));
      let record = methods.get(method);
      if (!record) methods.set(method, (record = {}));
      if (explanation) record.ineffective ??= `${route} (${explanation})`;
      else record.effective ??= route;
    }
  }

  return {
    middleware: config.middleware,
    resolve(
      method: string,
      fullPath: string,
      declared: RouteOptions["auth"],
    ): ManagedAuth | undefined {
      const lower = method.toLowerCase();
      if (!isVextRouteMethod(lower)) return declared;
      const path = normalizeRouteIdentityPath(fullPath);
      const route = `${method.toUpperCase()} ${fullPath}`;
      const selected = routes
        ? lookup(routes.exact, routes.scopes, lower, path)
        : [];
      const excluded = lookup(exclude.exact, exclude.scopes, lower, path);
      const inScope = !routes || selected.length > 0;
      if (routes && routes.exactShapes.size + routes.scopeShapes.size > 0) {
        for (const rule of lookup(
          routes.exactShapes,
          routes.scopeShapes,
          lower,
          path,
          true,
        )) {
          const message = `config.${rule.source} parameter names in "${selectorPattern(rule)}" differ from registered ${route}.`;
          if (!inScope && declared === undefined)
            throw new Error(`[vextjs] ${message}`);
          warn(message);
        }
      }
      const explicit =
        declared !== undefined
          ? "explicit route auth takes precedence"
          : undefined;
      observe(
        selected,
        lower,
        route,
        explicit ??
          (excluded.length
            ? `excluded by ${excluded.map((rule) => `config.${rule.source}`).join(", ")}`
            : undefined),
      );
      observe(
        excluded,
        lower,
        route,
        !inScope ? "outside auth.routes" : explicit,
      );
      if (declared !== undefined) return declared;
      if (inScope) return excluded.length === 0;
    },
    reportDiagnostics(): void {
      for (const selector of [...(config.routes ?? []), ...config.exclude]) {
        const methods = coverage.get(selector);
        const unmatched: string[] = [];
        // Unrestricted selectors report only matching methods, or all if none match.
        for (const method of selector.methods) {
          const record = methods?.get(method);
          if (!record) {
            if (selector.methods !== ALL_METHODS || !methods)
              unmatched.push(method.toUpperCase());
          } else if (record.ineffective) {
            warn(
              `config.${selector.source} is ${record.effective ? "partly" : "fully"} ineffective for ${record.ineffective}.`,
            );
          }
        }
        if (unmatched.length) {
          warn(
            `config.${selector.source} matches no registered route at "${selectorPattern(selector)}" for ${unmatched.join(", ")}.`,
          );
        }
      }
    },
  };
}
