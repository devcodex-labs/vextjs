import type {
  RouteDocsExample,
  RouteDocsInputExample,
  RouteDocsRequestConfig,
} from "../../types/app.js";
import type { OpenAPIOperation, OpenAPIParameter } from "./types.js";

type Warn = (message: string) => void;
const locations = {
  param: "path",
  query: "query",
  header: "header",
  cookie: "cookie",
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isJsonValue(value: unknown): boolean {
  // Reject values that JSON would silently drop or coerce, including cycles.
  try {
    return (
      JSON.stringify(value, (_key, item: unknown) => {
        if (
          item === undefined ||
          typeof item === "function" ||
          typeof item === "symbol" ||
          (typeof item === "number" && !Number.isFinite(item))
        )
          throw new TypeError("Non-JSON example");
        return item;
      }) !== undefined
    );
  } catch {
    return false;
  }
}

function readNamedExample(value: unknown): RouteDocsExample | undefined {
  if (
    !isRecord(value) ||
    !Object.hasOwn(value, "value") ||
    !isJsonValue(value.value)
  )
    return;
  return {
    ...(typeof value.summary === "string" ? { summary: value.summary } : {}),
    ...(typeof value.description === "string"
      ? { description: value.description }
      : {}),
    value: value.value,
  };
}

export function readDocsExamples(
  input: RouteDocsInputExample | undefined,
  warn: Warn,
  project: (value: unknown) => unknown = (value) => value,
): RouteDocsInputExample {
  if (!input) return {};
  const named: [string, RouteDocsExample][] = [];
  for (const [name, raw] of Object.entries(input.examples ?? {})) {
    const item = readNamedExample(raw);
    if (name && item)
      named.push([name, { ...item, value: project(item.value) }]);
    else warn(`ignored invalid named example ${JSON.stringify(name)}`);
  }
  if (named.length) {
    if (Object.hasOwn(input, "example"))
      warn("both example and examples are present; using named examples");
    return { examples: Object.fromEntries(named) };
  }
  if (Object.hasOwn(input, "example")) {
    if (isJsonValue(input.example)) return { example: project(input.example) };
    warn("ignored invalid example");
  }
  return {};
}

function matchingParameters(
  operation: OpenAPIOperation,
  location: OpenAPIParameter["in"],
  name: string,
): OpenAPIParameter[] {
  return (operation.parameters ?? []).filter(
    (param) =>
      param.in === location &&
      (location === "header"
        ? param.name.toLowerCase() === name.toLowerCase()
        : param.name === name),
  );
}

function assignDocsExamples(
  target: RouteDocsInputExample,
  input: RouteDocsInputExample,
  warn: Warn,
): void {
  const examples = readDocsExamples(input, warn);
  if (!Object.keys(examples).length) return;
  if (Object.hasOwn(target, "example") || Object.hasOwn(target, "examples")) {
    warn("preserved existing example metadata");
    return;
  }
  Object.assign(target, examples);
}

export function projectRequestExamples(
  operation: OpenAPIOperation,
  request: RouteDocsRequestConfig,
  warn: Warn,
): void {
  for (const [key, location] of Object.entries(locations) as [
    keyof typeof locations,
    OpenAPIParameter["in"],
  ][]) {
    for (const [name, input] of Object.entries(request[key] ?? {})) {
      const label = `request.${key}.${name}`;
      const [parameter, duplicate] = matchingParameters(
        operation,
        location,
        name,
      );
      const alias =
        location === "header" &&
        Object.keys(request[key] ?? {}).some(
          (other) =>
            other !== name && other.toLowerCase() === name.toLowerCase(),
        );
      if (!parameter || duplicate || alias) {
        warn(
          `${label}: ${parameter ? "ambiguous parameter target" : "target is not declared"}`,
        );
        continue;
      }
      if (typeof input?.description === "string")
        parameter.description = input.description;
      assignDocsExamples(parameter, input, (message) =>
        warn(`${label}: ${message}`),
      );
    }
  }

  if (request.body !== undefined) {
    const media = Object.values(operation.requestBody?.content ?? {});
    if (media.length !== 1)
      warn("request.body: expected exactly one declared media type");
    else
      assignDocsExamples(media[0]!, request.body, (message) =>
        warn(`request.body: ${message}`),
      );
  }
}

const groupsExtension = "x-vext-docs-request-groups";

type RequestGroup = {
  param?: string[];
  query?: string[];
  header?: string[];
  body?: string;
};

export function projectRequestGroups(
  operation: OpenAPIOperation,
  request: RouteDocsRequestConfig,
  schemes: Record<string, { type: string; in?: string; name?: string }>,
  warn: Warn,
): void {
  if (!request.examples) return;
  const occupied = Object.hasOwn(operation, groupsExtension);
  const groups = new Map<string, RequestGroup>();
  for (const [key, raw] of Object.entries(request.examples)) {
    const issue = (message: string): void =>
      warn(`request.examples.${key}: ${message}`);
    const example = readNamedExample(raw);
    if (!key || !example || !isRecord(example.value)) {
      issue("ignored invalid request group");
      continue;
    }
    const value = example.value;
    const group: RequestGroup = {};
    const members = new Map<RouteDocsInputExample, unknown>();
    let invalid = false;
    for (const [location, inputs] of Object.entries(value)) {
      if (location === "body") {
        const content = Object.entries(operation.requestBody?.content ?? {});
        const body = content.length === 1 ? content[0] : undefined;
        if (!body || body[0].toLowerCase().startsWith("multipart/")) {
          invalid = true;
          break;
        }
        group.body = body[0];
        members.set(body[1], inputs);
      } else if (
        (location === "param" ||
          location === "query" ||
          location === "header") &&
        isRecord(inputs)
      ) {
        const names: string[] = [];
        for (const [name, input] of Object.entries(inputs)) {
          const [parameter, duplicate] = matchingParameters(
            operation,
            locations[location],
            name,
          );
          const sensitive =
            (location === "header" || location === "query") &&
            (/(?:authorization|cookie|api[-_]?key|token|secret|password|signature)/iu.test(
              name,
            ) ||
              Object.values(schemes).some(
                (scheme) =>
                  scheme.type === "apiKey" &&
                  scheme.in === location &&
                  (location === "header"
                    ? scheme.name?.toLowerCase() === name.toLowerCase()
                    : scheme.name === name),
              ));
          if (!parameter || duplicate || sensitive || members.has(parameter)) {
            invalid = true;
            break;
          }
          names.push(parameter.name);
          members.set(parameter, input);
        }
        if (names.length) group[location] = names;
      } else {
        invalid = true;
        break;
      }
    }
    if (invalid || !members.size) {
      issue("ignored group with invalid, sensitive or undeclared members");
      continue;
    }
    if (
      (members.size > 1 && occupied) ||
      [...members.keys()].some(
        (member) =>
          Object.hasOwn(member, "example") ||
          Object.hasOwn(member.examples ?? {}, key),
      )
    ) {
      issue("ignored group that conflicts with existing example metadata");
      continue;
    }
    for (const [entry, memberValue] of members) {
      entry.examples = Object.fromEntries([
        ...Object.entries(entry.examples ?? {}),
        [key, { ...example, value: memberValue }],
      ]);
    }
    if (members.size > 1) groups.set(key, group);
  }
  if (groups.size) operation[groupsExtension] = Object.fromEntries(groups);
}
