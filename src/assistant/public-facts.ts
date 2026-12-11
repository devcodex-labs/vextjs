import type { ProjectDependencyFact } from "../tooling/project-index/dependencies.js";
import type { StaticFact } from "../tooling/project-index/static-values.js";
import type { VextRouteSchemaContractV1 } from "../frontend/contract/types.js";

/** Keep package versions and ordinary ranges. Source URLs and file specifiers are unnecessary here. */
export function publicVersion(value: string | null): string | null {
  return value &&
    value.length <= 120 &&
    /^(?:(?:workspace:)?[~^<>=*v0-9xX .|+-]+(?:-[0-9A-Za-z.-]+)?|latest|next)$/u.test(
      value,
    )
    ? value
    : null;
}

export function publicDependency(
  fact: ProjectDependencyFact,
): ProjectDependencyFact {
  return {
    ...fact,
    declaredRange: publicVersion(fact.declaredRange),
    version: publicVersion(fact.version),
    resolvedRoot: null,
  };
}

export function publicFact(fact?: StaticFact, value?: unknown) {
  return {
    state: fact?.state ?? "unknown",
    sourceRefs: fact?.sourceRefs ?? [],
    ...(value === undefined ? {} : { value }),
    ...(fact?.state === "unknown" || fact?.state === "invalid"
      ? {
          reason:
            fact.state === "invalid"
              ? "The declaration is invalid. Inspect the referenced source."
              : "The declaration requires additional static or runtime evidence.",
        }
      : {}),
  };
}

export function publicRouteSchema(schema: VextRouteSchemaContractV1) {
  const shape = (node: unknown, depth = 0): unknown => {
    if (!node || typeof node !== "object" || depth === 7) return {};
    const { type, properties, required, items } = node as Record<
      string,
      unknown
    >;
    return {
      ...(typeof type === "string" &&
      /^(?:array|boolean|integer|null|number|object|string)$/u.test(type)
        ? { type }
        : {}),
      ...(properties &&
      typeof properties === "object" &&
      !Array.isArray(properties)
        ? {
            properties: Object.fromEntries(
              Object.entries(properties)
                .slice(0, 50)
                .map(([key, value]) => [key, shape(value, depth + 1)]),
            ),
          }
        : {}),
      ...(Array.isArray(required)
        ? {
            required: required
              .filter((item) => typeof item === "string")
              .slice(0, 50),
          }
        : {}),
      ...(items && !Array.isArray(items)
        ? { items: shape(items, depth + 1) }
        : {}),
    };
  };
  return {
    schemaVersion: schema.schemaVersion,
    request: Object.fromEntries(
      Object.entries(schema.request).map(([key, entry]) => [
        key,
        shape(entry.schema),
      ]),
    ),
    responses: schema.responses.map(
      ({ status, contentType, schema: entry }) => ({
        status,
        contentType,
        schema: entry ? shape(entry.schema) : undefined,
      }),
    ),
  };
}
