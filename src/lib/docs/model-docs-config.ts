import { assertGlobBudget } from "../glob-budget.js";
import { expandPatterns } from "../glob-tasks.js";
import { normalizeSafeRelativePath } from "../path-boundary.js";
import micromatch from "../safe-micromatch.js";
import { prismaModelParser } from "./sources/prisma-model-parser.js";
import type { ModelDocsParser, ResolvedModelDocsSource } from "./types.js";

const SOURCE_ID = /^[a-z][a-z0-9_-]*$/u;

function invalid(label: string, rule: string): never {
  throw new Error(`[vextjs] ${label} ${rule}.`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function globMatcher(value: unknown, label: string) {
  if (
    !Array.isArray(value) ||
    !value.every((entry) => typeof entry === "string" && entry.length > 0)
  ) {
    invalid(label, "must be an array of non-empty glob strings");
  }
  try {
    assertGlobBudget(value);
    // Expansion leaves an unclosed brace as a literal. Check its syntax
    // before handing the expanded patterns to the brace-disabled matcher.
    for (const rule of value) {
      if (rule.includes("{")) micromatch.parse(rule, { strictBrackets: true });
    }
    const expanded = expandPatterns(value);
    for (const glob of expanded) {
      // Source rules match a discovered POSIX path. Separate exclude rules
      // express exclusions, so a leading negation cannot invert a boundary.
      if (
        glob.includes("\\") ||
        /^!(?!\()/u.test(glob) ||
        /[|(](?:\/|[a-z]:|\.\.(?:[/|)]|$))/iu.test(glob)
      ) {
        invalid(label, "must use relative, non-negated POSIX glob rules");
      }
      normalizeSafeRelativePath(glob.replace(/^\.\//u, ""), label);
      // Directory pruning uses the scanner's path parts. An extglob spanning
      // directories hides intermediate ancestors inside a single part.
      const { parts = [] } = micromatch.scan(glob, { parts: true });
      if (
        parts.some(
          (part) =>
            part.includes("/") &&
            micromatch.scan(part, { scanToEnd: true, noparen: true }).isExtglob,
        )
      ) {
        invalid(label, "must keep extglobs within a single path segment");
      }
    }
    return expanded.length > 0
      ? {
          expanded,
          matches: micromatch.matcher(expanded, {
            strictBrackets: true,
            nobrace: true,
          }),
        }
      : undefined;
  } catch {
    invalid(label, "contains an invalid or unbounded relative glob rule");
  }
}

function dotDirectoryMatcher(patterns: readonly string[]) {
  const prefixes = new Set<string>();
  for (const pattern of patterns) {
    const { parts = [] } = micromatch.scan(pattern, { parts: true });
    // Only directory prefixes can authorize descent. A trailing globstar
    // cannot itself consume a dot segment with the usual dot:false matcher.
    let prefix = "";
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (part !== "**") prefixes.add(prefix);
    }
  }
  const matchers = [...prefixes].map((prefix) =>
    micromatch.matcher(prefix, { nobrace: true }),
  );
  return (path: string) => matchers.some((match) => match(path));
}

export function resolveModelDocsSources(
  entries: unknown,
  label = "config.openapi.docs.code.models.parsers",
): ("monsqlize" | ResolvedModelDocsSource)[] | undefined {
  if (entries === undefined) return undefined;
  if (!Array.isArray(entries)) invalid(label, "must be an array");

  const ids = new Set<string>();
  return Array.from(entries, (value: unknown, index) => {
    const itemLabel = `${label}[${index}]`;
    const source =
      value === "prisma" || value === "monsqlize" ? { parser: value } : value;
    if (!isObject(source))
      invalid(itemLabel, "must be an internal parser name or source object");
    const parser = source.parser;
    if (value === "monsqlize") {
      if (ids.has(value)) invalid(itemLabel, "duplicates a model source ID");
      ids.add(value);
      return value;
    }

    let parserId: string;
    let parserPatterns: unknown;
    let parse: ModelDocsParser["parse"];
    if (parser === "prisma") {
      parserId = prismaModelParser.id;
      parserPatterns = prismaModelParser.include;
      parse = prismaModelParser.parse;
    } else if (
      isObject(parser) &&
      typeof parser.id === "string" &&
      SOURCE_ID.test(parser.id) &&
      parser.id !== "prisma" &&
      parser.id !== "monsqlize" &&
      typeof parser.parse === "function"
    ) {
      parserId = parser.id;
      parserPatterns = parser.include;
      parse = parser.parse.bind(parser) as ModelDocsParser["parse"];
    } else {
      invalid(
        `${itemLabel}.parser`,
        "must name an internal parser or supply a parser with a valid, non-reserved ID and parse callback",
      );
    }

    const id = source.id === undefined ? parserId : source.id;
    if (typeof id !== "string" || !SOURCE_ID.test(id) || id === "monsqlize") {
      invalid(
        `${itemLabel}.id`,
        "must be a valid, non-reserved model source ID",
      );
    }
    if (ids.has(id)) invalid(itemLabel, "duplicates a model source ID");
    ids.add(id);

    const root = source.root === undefined ? "src/models" : source.root;
    if (typeof root !== "string")
      invalid(`${itemLabel}.root`, "must be a relative directory");
    const parserMatch = globMatcher(
      parserPatterns,
      `${itemLabel}.parser.include`,
    );
    const include =
      source.include === undefined
        ? undefined
        : globMatcher(source.include, `${itemLabel}.include`);
    const exclude =
      source.exclude === undefined
        ? undefined
        : globMatcher(source.exclude, `${itemLabel}.exclude`);
    const resolved = {
      id,
      parserId,
      root: normalizeSafeRelativePath(root, `${itemLabel}.root`),
      parse,
    };
    if (!parserMatch || (source.include !== undefined && !include))
      return resolved;

    const parserDirectories = dotDirectoryMatcher(parserMatch.expanded);
    const includeDirectories = include && dotDirectoryMatcher(include.expanded);
    return {
      ...resolved,
      matches: (path: string) =>
        parserMatch.matches(path) &&
        (include?.matches(path) ?? true) &&
        !exclude?.matches(path),
      matchesDotDirectory: (path: string) =>
        parserDirectories(path) && (includeDirectories?.(path) ?? true),
    };
  });
}
