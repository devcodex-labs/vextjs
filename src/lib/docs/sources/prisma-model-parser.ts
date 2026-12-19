import type {
  ModelDocsDiagnostic,
  ModelDocsField,
  ModelDocsFile,
  ModelDocsModel,
  ModelDocsParser,
} from "../types.js";

interface Token {
  kind: "word" | "string" | "symbol" | "invalid";
  value: string;
  line: number;
}

interface Declaration {
  kind: string;
  name: string;
  line: number;
  path: string;
  body: Token[];
  closed: boolean;
}

interface Attribute {
  name: string;
  args?: Token[];
}

const SCALARS = new Set([
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "DateTime",
  "Json",
  "Bytes",
]);
const TABLE_PROVIDERS = new Set([
  "postgresql",
  "mysql",
  "sqlite",
  "sqlserver",
  "cockroachdb",
]);

// Prisma is not a JS/TS source grammar. Keep only tokens needed for declarations
// and metadata, and consume comments and strings before testing delimiters.
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  for (const [raw] of text.matchAll(
    /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\r\n]|\\[^\r\n])*"?|[A-Za-z_][A-Za-z0-9_]*|@@|\r\n|\s+|./gsu,
  )) {
    const startLine = line;
    line += raw.match(/\r\n|[\r\n]/gu)?.length ?? 0;
    if (raw.startsWith("//") || /^\s/u.test(raw)) continue;
    if (raw.startsWith("/*")) {
      if (!raw.endsWith("*/") || raw.length === 3) {
        tokens.push({ kind: "invalid", value: "", line: startLine });
      }
      continue;
    }
    if (raw.startsWith('"')) {
      try {
        tokens.push({
          kind: "string",
          value: JSON.parse(raw) as string,
          line: startLine,
        });
      } catch {
        tokens.push({ kind: "invalid", value: "", line: startLine });
      }
      continue;
    }
    tokens.push({
      kind: /^[A-Za-z_]/u.test(raw) ? "word" : "symbol",
      value: raw,
      line: startLine,
    });
  }
  return tokens;
}

function symbol(token: Token | undefined, value: string): boolean {
  return token?.kind === "symbol" && token.value === value;
}

function word(token: Token | undefined): string | undefined {
  return token?.kind === "word" ? token.value : undefined;
}

function closeGroup(tokens: readonly Token[], start: number): number {
  const closers: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
  const stack: string[] = [];
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind !== "symbol") continue;
    const closer = closers[token.value];
    if (closer) stack.push(closer);
    else if (
      token.value === "}" ||
      token.value === ")" ||
      token.value === "]"
    ) {
      if (stack.pop() !== token.value) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

function declarations(
  file: ModelDocsFile,
  diagnostics: ModelDocsDiagnostic[],
): Declaration[] {
  const tokens = tokenize(file.text);
  const result: Declaration[] = [];
  for (let i = 0; i < tokens.length; ) {
    const kind = word(tokens[i]);
    const name = word(tokens[i + 1]);
    if (kind && name && symbol(tokens[i + 2], "{")) {
      // Delimit declarations by braces independently of field syntax. A broken
      // attribute can then leave a subsequent, brace-delimited model recoverable.
      let depth = 1;
      let end = i + 3;
      for (; end < tokens.length; end++) {
        if (symbol(tokens[end], "{")) depth++;
        if (symbol(tokens[end], "}") && --depth === 0) break;
      }
      result.push({
        kind,
        name,
        path: file.path,
        line: tokens[i]!.line,
        body: tokens.slice(i + 3, end),
        closed: depth === 0,
      });
      if (depth !== 0 && kind !== "model") {
        diagnostics.push({
          code: "parse-failed",
          path: file.path,
          line: tokens[i]!.line,
        });
      }
      i = end + 1;
    } else {
      const line = tokens[i]!.line;
      diagnostics.push({
        code:
          tokens[i]!.kind === "invalid" || kind === "model"
            ? "parse-failed"
            : "unrecognized",
        path: file.path,
        line,
      });
      while (i < tokens.length && tokens[i]!.line === line) {
        if (symbol(tokens[i], "{")) {
          const end = closeGroup(tokens, i);
          i = end < 0 ? tokens.length : end + 1;
          break;
        }
        i++;
      }
    }
  }
  return result;
}

// A newline ends a declaration only outside balanced groups. Attribute tokens
// may continue a field on another line, including the opening argument list.
function* statements(tokens: Token[]): Generator<Token[]> {
  for (let start = 0; start < tokens.length; ) {
    let end = start + 1;
    for (; end < tokens.length; end++) {
      const token = tokens[end]!;
      if (
        token.line > tokens[end - 1]!.line &&
        !symbol(token, "@") &&
        !symbol(token, "(") &&
        !(
          symbol(token, "{") &&
          end === start + 2 &&
          word(tokens[start]) === "model"
        )
      )
        break;
      if (symbol(token, "(") || symbol(token, "[") || symbol(token, "{")) {
        const close = closeGroup(tokens, end);
        if (close < 0) {
          end = tokens.length;
          break;
        }
        end = close;
      }
    }
    yield tokens.slice(start, end);
    start = end;
  }
}

function readAttribute(
  tokens: Token[],
  start: number,
): { attr: Attribute; end: number } | undefined {
  if (!symbol(tokens[start], "@") && !symbol(tokens[start], "@@")) return;
  let name = word(tokens[start + 1]);
  if (!name) return;
  let end = start + 2;
  if (symbol(tokens[end], ".")) {
    const suffix = word(tokens[end + 1]);
    if (!suffix) return;
    name += `.${suffix}`;
    end += 2;
  }
  const attr: Attribute = { name };
  if (symbol(tokens[end], "(")) {
    const closing = closeGroup(tokens, end);
    if (closing < 0) return;
    attr.args = tokens.slice(end + 1, closing);
    if (attr.args.some((token) => token.kind === "invalid")) return;
    end = closing + 1;
  }
  return { attr, end };
}

function stringArgument(args: Token[] | undefined): string | undefined {
  return args?.length === 1 && args[0]?.kind === "string" && args[0].value
    ? args[0].value
    : undefined;
}

function fieldGroup(args: Token[] | undefined) {
  if (!args || !symbol(args[0], "[")) return;
  const end = closeGroup(args, 0);
  if (end < 0) return;
  const fields: string[] = [];
  let partial = end + 1 < args.length;
  for (let i = 1; i < end; ) {
    const field = word(args[i++]);
    if (!field || fields.includes(field)) return;
    fields.push(field);
    if (symbol(args[i], "(")) {
      i = closeGroup(args, i) + 1;
      partial = true;
      if (i === 0) return;
    }
    if (i === end) break;
    if (!symbol(args[i++], ",")) return;
  }
  return fields.length ? { fields, partial } : undefined;
}

function enumValues(declaration: Declaration) {
  const values = new Set<string>();
  let partial = !declaration.closed;
  for (const entry of statements(declaration.body)) {
    if (symbol(entry[0], "@@")) {
      const map = readAttribute(entry, 0);
      if (
        map?.attr.name !== "map" ||
        map.end !== entry.length ||
        !stringArgument(map.attr.args)
      ) {
        partial = true;
      }
      continue;
    }
    const value = word(entry[0]);
    const map = readAttribute(entry, 1);
    if (value && !values.has(value)) values.add(value);
    else partial = true;
    if (
      entry.length > 1 &&
      (map?.attr.name !== "map" ||
        map.end !== entry.length ||
        !stringArgument(map.attr.args))
    )
      partial = true;
  }
  return { values: [...values], partial: partial || values.size === 0 };
}

function storageKind(declarations: Declaration[]) {
  const sources = declarations.filter(({ kind }) => kind === "datasource");
  const [source] = sources;
  if (sources.length !== 1 || !source?.closed) return;
  const providers = [...statements(source.body)].filter(
    (entry) => word(entry[0]) === "provider",
  );
  if (providers.length !== 1) return;
  const [provider] = providers;
  const value = symbol(provider?.[1], "=")
    ? stringArgument(provider?.slice(2))
    : undefined;
  if (value === "mongodb") return "collection";
  if (value && TABLE_PROVIDERS.has(value)) return "table";
}

function parseModel(
  declaration: Declaration,
  types: ReadonlyMap<string, Declaration | undefined>,
  enums: ReadonlyMap<string, ReturnType<typeof enumValues>>,
  kind: ReturnType<typeof storageKind>,
): ModelDocsModel {
  const { path, line, name } = declaration;
  const fields = new Map<string, ModelDocsField>();
  const keys: string[][] = [];
  const indexes: NonNullable<ModelDocsModel["indexes"]>[number][] = [];
  let partial = !declaration.closed;
  let mappedName: string | undefined;
  let hasMap = false;
  for (const entry of statements(declaration.body)) {
    if (symbol(entry[0], "@@")) {
      const block = readAttribute(entry, 0);
      if (!block || block.end !== entry.length) {
        partial = true;
        continue;
      }
      const { name, args } = block.attr;
      if (name === "map") {
        mappedName = hasMap ? undefined : stringArgument(args);
        hasMap = true;
        if (!mappedName) partial = true;
      } else if (name === "id" || name === "unique" || name === "index") {
        const group = fieldGroup(args);
        if (!group) {
          partial = true;
          continue;
        }
        partial ||= group.partial;
        if (name === "id") keys.push(group.fields);
        else indexes.push({ fields: group.fields, unique: name === "unique" });
      } else partial = true;
      continue;
    }

    const fieldName = word(entry[0]);
    const type = word(entry[1]);
    if (!fieldName || !type || fields.has(fieldName)) {
      partial = true;
      continue;
    }
    let end = 2;
    if (type === "Unsupported" && symbol(entry[end], "(")) {
      const closing = closeGroup(entry, end);
      if (closing < 0) {
        partial = true;
        continue;
      }
      end = closing + 1;
    }
    const nullable = symbol(entry[end], "?");
    const isList = symbol(entry[end], "[") && symbol(entry[end + 1], "]");
    end += nullable ? 1 : isList ? 2 : 0;
    if (end < entry.length && !symbol(entry[end], "@")) {
      partial = true;
      continue;
    }
    const field: ModelDocsField = { name: fieldName, type, nullable, isList };
    fields.set(fieldName, field);
    const declared = types.get(type);
    if (SCALARS.has(type)) field.kind = "scalar";
    else if (declared?.kind === "model") field.kind = "relation";
    else if (declared?.kind === "type") field.kind = "composite";
    else if (declared?.kind === "enum") {
      const enumeration = enums.get(type)!;
      field.kind = "scalar";
      if (enumeration.values.length) field.enum = enumeration.values;
      partial ||= enumeration.partial;
    } else partial = true;
    let valid = true;
    const attributes = new Map<string, Token[] | undefined>();
    while (end < entry.length) {
      const parsed = symbol(entry[end], "@")
        ? readAttribute(entry, end)
        : undefined;
      if (!parsed || attributes.has(parsed.attr.name)) {
        valid = false;
        break;
      }
      attributes.set(parsed.attr.name, parsed.attr.args);
      end = parsed.end;
    }
    partial ||= !valid;
    for (const [attribute, args] of attributes) {
      if (attribute === "id") keys.push([field.name]);
      else if (attribute === "unique")
        indexes.push({ fields: [field.name], unique: true });
      else if (attribute === "map") {
        field.mappedName = stringArgument(args);
        if (!field.mappedName) partial = true;
      } else if (attribute.startsWith("db.")) {
        if (field.nativeType) partial = true;
        else field.nativeType = attribute.slice(3);
      } else if (
        attribute !== "default" &&
        attribute !== "relation" &&
        attribute !== "updatedAt"
      ) {
        partial = true;
      }
    }
    const defaultArgs = attributes.get("default");
    if (defaultArgs?.length) field.hasDefault = true;
    else if (!attributes.has("default") && valid) field.hasDefault = false;
    else if (attributes.has("default")) partial = true;
  }

  const known = (group: readonly string[]) =>
    group.every((field) => fields.has(field));
  const key = keys.length === 1 && known(keys[0]!) ? keys[0] : undefined;
  const knownIndexes = indexes.filter((index) => known(index.fields));
  partial ||= (keys.length > 0 && !key) || knownIndexes.length < indexes.length;
  return {
    path,
    name,
    line,
    parseStatus: !fields.size
      ? "unavailable"
      : partial
        ? "partial"
        : "complete",
    fields: fields.size ? [...fields.values()] : undefined,
    storage: mappedName
      ? { name: mappedName, ...(kind && { kind }) }
      : undefined,
    primaryKey: key ?? (fields.size && !partial ? [] : undefined),
    indexes: knownIndexes.length ? knownIndexes : undefined,
  };
}

export const prismaModelParser: ModelDocsParser = {
  id: "prisma",
  include: ["**/*.prisma"],
  parse(files) {
    const diagnostics: ModelDocsDiagnostic[] = [];
    const blocks = files.flatMap((file) => declarations(file, diagnostics));
    const types = new Map<string, Declaration | undefined>();
    for (const block of blocks) {
      if (
        block.kind === "model" ||
        block.kind === "type" ||
        block.kind === "enum"
      ) {
        types.set(block.name, types.has(block.name) ? undefined : block);
      }
    }
    const enums = new Map(
      [...types].flatMap(([name, block]) =>
        block?.kind === "enum" ? [[name, enumValues(block)] as const] : [],
      ),
    );
    const kind = storageKind(blocks);
    const models: ModelDocsModel[] = [];
    for (const block of blocks) {
      if (block.kind !== "model") continue;
      const model = parseModel(block, types, enums, kind);
      models.push(model);
      if (model.parseStatus !== "complete") {
        diagnostics.push({
          code: model.parseStatus === "partial" ? "partial" : "parse-failed",
          path: block.path,
          line: block.line,
        });
      }
    }
    return { models, diagnostics };
  },
};
