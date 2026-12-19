import type {
  DeclaredModelDetails,
  DeclaredModelDocItem,
  ModelDocsField,
  ModelDocsFile,
  ResolvedModelDocsSource,
} from "../types.js";

const STATUSES = ["complete", "partial", "unavailable"] as const;
const FIELD_KINDS = ["scalar", "relation", "composite"] as const;
const STORAGE_KINDS = ["table", "collection"] as const;
const DIAGNOSTICS = ["unrecognized", "partial", "parse-failed"] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function allowed<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return values.some((item) => item === value);
}

function stringList(value: unknown): string[] {
  return projectList(value, (entry) => {
    if (typeof entry !== "string") throw new Error("Expected string");
    return entry;
  });
}

function projectList<T>(value: unknown, project: (entry: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Expected array");
  return Array.from(value, project);
}

function projectField(value: unknown): ModelDocsField {
  if (!record(value) || !validString(value.name))
    throw new Error("Invalid field");
  const field: ModelDocsField = { name: value.name };
  for (const key of [
    "type",
    "mappedName",
    "nativeType",
    "description",
  ] as const) {
    const property = value[key];
    if (property === undefined) continue;
    if (typeof property !== "string") throw new Error("Invalid field text");
    field[key] = property;
  }
  for (const key of ["nullable", "isList", "hasDefault"] as const) {
    const property = value[key];
    if (property === undefined) continue;
    if (typeof property !== "boolean") throw new Error("Invalid field flag");
    field[key] = property;
  }
  if (value.kind !== undefined) {
    if (!allowed(value.kind, FIELD_KINDS))
      throw new Error("Invalid field kind");
    field.kind = value.kind;
  }
  if (value.enum !== undefined) field.enum = stringList(value.enum);
  return field;
}

function projectIndex(value: unknown) {
  if (!record(value)) throw new Error("Invalid index");
  const fields = stringList(value.fields);
  if (value.unique === undefined) return { fields };
  if (typeof value.unique !== "boolean")
    throw new Error("Invalid index uniqueness");
  return { fields, unique: value.unique };
}

function projectDetails(
  value: Record<string, unknown>,
  source: ResolvedModelDocsSource,
): DeclaredModelDetails {
  if (!validString(value.name) || !allowed(value.parseStatus, STATUSES))
    throw new Error("Invalid model");
  const model: DeclaredModelDetails = {
    sourceId: source.id,
    parserId: source.parserId,
    name: value.name,
    parseStatus: value.parseStatus,
  };
  if (value.fields !== undefined)
    model.fields = projectList(value.fields, projectField);
  if (value.primaryKey !== undefined)
    model.primaryKey = stringList(value.primaryKey);
  if (value.indexes !== undefined)
    model.indexes = projectList(value.indexes, projectIndex);
  if (value.storage !== undefined) {
    const storage = value.storage;
    if (!record(storage) || !validString(storage.name))
      throw new Error("Invalid storage");
    model.storage = { name: storage.name };
    if (storage.kind !== undefined) {
      if (!allowed(storage.kind, STORAGE_KINDS))
        throw new Error("Invalid storage kind");
      model.storage.kind = storage.kind;
    }
  }
  return model;
}

export function projectModelDocsResult(
  source: ResolvedModelDocsSource,
  relativeRoot: string,
  files: readonly ModelDocsFile[],
  result: unknown,
  report: (code: string, file?: string, line?: number) => void,
): DeclaredModelDocItem[] {
  if (
    !record(result) ||
    !Array.isArray(result.models) ||
    (result.diagnostics !== undefined && !Array.isArray(result.diagnostics))
  ) {
    throw new Error("Invalid model parser result envelope");
  }
  const inputs = new Map(
    files.map((file) => [file.path, file.text.split(/\r\n|[\r\n]/u).length]),
  );
  const position = (value: Record<string, unknown>, path: string) => {
    const length = inputs.get(path);
    if (length === undefined) throw new Error("Position outside model input");
    if (value.line === undefined) return undefined;
    if (
      typeof value.line !== "number" ||
      !Number.isSafeInteger(value.line) ||
      value.line < 1 ||
      value.line > length
    ) {
      throw new Error("Invalid model position");
    }
    return value.line;
  };

  for (const diagnostic of result.diagnostics ?? []) {
    try {
      if (!record(diagnostic) || !allowed(diagnostic.code, DIAGNOSTICS))
        throw new Error("Invalid diagnostic");
      const path = diagnostic.path;
      if (typeof path === "string")
        report(diagnostic.code, path, position(diagnostic, path));
      else if (path === undefined && diagnostic.line === undefined)
        report(diagnostic.code);
      else throw new Error("Invalid diagnostic position");
    } catch {
      report("invalid-diagnostic");
    }
  }

  const models = new Map<string, DeclaredModelDocItem | null>();
  for (const value of result.models) {
    try {
      if (!record(value) || typeof value.path !== "string")
        throw new Error("Invalid model position");
      const line = position(value, value.path);
      const model = projectDetails(value, source);
      const id = `model:${source.id}:${encodeURIComponent(model.name)}#default`;
      if (models.has(id)) {
        models.set(id, null);
        report("duplicate-model", value.path, line);
        continue;
      }
      const sourceFile = `${relativeRoot}/${value.path}`;
      models.set(id, {
        id,
        kind: "model",
        title: `${source.id} / ${model.name}`,
        sourceFile,
        sourceLocation:
          line === undefined
            ? { file: sourceFile }
            : { file: sourceFile, line },
        model,
      });
    } catch {
      report("invalid-model");
    }
  }

  return [...models.values()]
    .filter((model) => model !== null)
    .sort((left, right) => {
      const leftFile = left.sourceFile!;
      const rightFile = right.sourceFile!;
      if (leftFile !== rightFile) return leftFile < rightFile ? -1 : 1;
      const lineOrder =
        (left.sourceLocation?.line ?? 0) - (right.sourceLocation?.line ?? 0);
      if (lineOrder !== 0) return lineOrder;
      return left.id < right.id ? -1 : 1;
    });
}
