import type { RouteOptions, VextOpenAPIConfig } from "../../types/app.js";
import type { VextAuthSource } from "../../types/auth.js";
import {
  authRequirementToOpenApiSecurity,
  requiresRouteAuth,
} from "../auth.js";
import type { SecurityScheme } from "./types.js";

export function resolveSecuritySchemes(config: {
  securitySchemes?: Record<string, SecurityScheme>;
}) {
  return (
    config.securitySchemes ?? {
      bearerAuth: {
        type: "http" as const,
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "JWT Bearer Token authentication",
      },
    }
  );
}

/** Project the managed authentication declaration before changing the adapter. */
export function projectManagedSecurity(
  options: RouteOptions,
  identity: { name: string; source?: VextAuthSource } | undefined,
  config: VextOpenAPIConfig,
  route: string,
  warn: (message: string) => void,
): Array<Record<string, string[]>> | undefined {
  const auth = options.auth;
  const requirement = typeof auth === "object" ? auth : undefined;
  const requiresIdentity =
    auth === true ||
    (requirement !== undefined && requiresRouteAuth(requirement));
  const explicit =
    options.docs?.security ??
    (requirement?.security !== undefined
      ? authRequirementToOpenApiSecurity(requirement)
      : undefined);
  if (explicit !== undefined) {
    const allowsAnonymous =
      explicit.length === 0 ||
      explicit.some((item) => Object.keys(item).length === 0);
    if (
      (requiresIdentity && allowsAnonymous) ||
      (!requiresIdentity && !allowsAnonymous) ||
      (auth === false && explicit.some((item) => Object.keys(item).length > 0))
    ) {
      warn(
        `[vextjs] ${route} OpenAPI security override differs from route auth.`,
      );
    }
    // The generator already handles both explicit forms with their existing precedence.
    return;
  }
  if (auth === false) return [];
  if (!identity) return;
  const { name, source } = identity;
  const map = config.guardSecurityMap;
  const mapped = map && Object.hasOwn(map, name) ? map[name] : undefined;
  const schemes = resolveSecuritySchemes(config);
  const schemeName = mapped ?? "bearerAuth";
  const scheme = Object.hasOwn(schemes, schemeName)
    ? schemes[schemeName]
    : undefined;
  if (!mapped && source && source !== "bearer") {
    throw new Error(
      `[vextjs] ${route} requires openapi.guardSecurityMap for auth.middleware "${name}" (${source}) or an explicit security declaration.`,
    );
  }
  if (!scheme) {
    throw new Error(
      `[vextjs] ${route} openapi.guardSecurityMap for auth.middleware "${name}" resolves to missing security scheme "${schemeName}".`,
    );
  }
  const bearer =
    scheme.type === "http" && scheme.scheme?.toLowerCase() === "bearer";
  if (
    (!mapped && !bearer) ||
    (source === "apiKey" && scheme.type !== "apiKey") ||
    (source === "session" &&
      (scheme.type !== "apiKey" || scheme.in !== "cookie"))
  ) {
    throw new Error(
      `[vextjs] ${route} OpenAPI security scheme "${schemeName}" does not describe auth.middleware "${name}".`,
    );
  }
  const security = { [schemeName]: [] };
  return requiresIdentity ? [security] : [{}, security];
}
