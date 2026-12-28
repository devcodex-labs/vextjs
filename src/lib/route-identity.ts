export const VEXT_ROUTE_METHODS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
] as const;
export type VextRouteMethod = (typeof VEXT_ROUTE_METHODS)[number];
const METHODS = new Set<string>(VEXT_ROUTE_METHODS);
export function isVextRouteMethod(value: string): value is VextRouteMethod {
  return METHODS.has(value);
}

/** Adapters differ in case and trailing-slash matching. Share one registration key. */
export function normalizeRouteIdentityPath(path: string): string {
  return (path.length > 1 ? path.replace(/\/+$/u, "") : path).toLocaleLowerCase(
    "en-US",
  );
}

export function createCanonicalRouteIdentity(
  method: string,
  path: string,
): string {
  return `${method.toUpperCase()} ${normalizeRouteIdentityPath(path)}`;
}
