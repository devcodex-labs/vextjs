import {
  parseSync,
  type Argument,
  type CallExpression,
  type Node,
} from "oxc-parser";
import type {
  ModelDocsDiagnostic,
  ModelDocsField,
  ModelDocsModel,
  ModelDocsParser,
} from "vextjs";

function literal(node: Node | undefined) {
  return node?.type === "Literal" ? node.value : undefined;
}

function member(node: Node | undefined) {
  if (
    node?.type !== "MemberExpression" ||
    node.computed ||
    node.optional ||
    node.object.type !== "Identifier" ||
    node.property.type !== "Identifier"
  )
    return;
  return { object: node.object.name, property: node.property.name };
}

function properties(node: Argument | undefined) {
  const values = new Map<string, Argument | undefined>();
  if (node?.type !== "ObjectExpression") return { values, partial: true };
  let partial = false;
  for (const property of node.properties) {
    const key =
      property.type === "Property"
        ? !property.computed && property.key.type === "Identifier"
          ? property.key.name
          : literal(property.key)
        : undefined;
    if (typeof key !== "string" || !key) {
      // An unknown key can overwrite preceding properties, but cannot
      // overwrite an explicit property that appears after it.
      values.clear();
      partial = true;
    } else if (property.type === "Property") {
      if (property.method || property.kind !== "init") {
        values.set(key, undefined);
        partial = true;
      } else values.set(key, property.value);
    }
  }
  return { values, partial };
}

function fieldType(node: Node | undefined) {
  const type = member(node?.type === "CallExpression" ? node.callee : node);
  return type?.object === "DataTypes" ? type.property : undefined;
}

function describeCall(
  call: CallExpression,
  target: { object: string; property: string },
  path: string,
  line: number,
): ModelDocsModel | undefined {
  const define = target.property === "define";
  const options = call.arguments[define ? 2 : 1];
  const attrs = properties(call.arguments[define ? 1 : 0]);
  const { values, partial: dynamicOptions } = options
    ? properties(options)
    : {
        values: new Map<string, Argument | undefined>(),
        partial: false,
      };
  const name = define
    ? literal(call.arguments[0])
    : values.has("modelName")
      ? literal(values.get("modelName"))
      : dynamicOptions
        ? undefined
        : target.object;
  if (typeof name !== "string" || !name) return;

  const tableName = literal(values.get("tableName"));
  const hasTable = typeof tableName === "string" && tableName.length > 0;
  let partial =
    attrs.partial || dynamicOptions || (values.has("tableName") && !hasTable);
  let keyUncertain = attrs.partial;
  const fields: ModelDocsField[] = [];
  const keys: string[] = [];
  for (const [name, definition] of attrs.values) {
    const field: ModelDocsField = { name };
    fields.push(field);
    if (definition?.type !== "ObjectExpression") {
      field.type = fieldType(definition);
      if (field.type) field.kind = "scalar";
      else {
        partial = true;
        keyUncertain = true;
      }
      continue;
    }
    const { values, partial: dynamic } = properties(definition);
    const type = fieldType(values.get("type"));
    const nullable = literal(values.get("allowNull"));
    const mapped = literal(values.get("field"));
    const key = literal(values.get("primaryKey"));
    if (type) {
      field.type = type;
      field.kind = "scalar";
    }
    if (typeof nullable === "boolean") field.nullable = nullable;
    if (typeof mapped === "string" && mapped) field.mappedName = mapped;
    if (key === true) keys.push(name);
    const dynamicKey = values.has("primaryKey")
      ? typeof key !== "boolean"
      : dynamic;
    keyUncertain ||= dynamicKey;
    partial ||=
      dynamic ||
      !type ||
      (values.has("allowNull") && field.nullable === undefined) ||
      (values.has("field") && field.mappedName === undefined) ||
      dynamicKey;
  }

  return {
    path,
    line,
    name,
    parseStatus: partial ? "partial" : "complete",
    fields: attrs.partial && !fields.length ? undefined : fields,
    storage: hasTable ? { name: tableName, kind: "table" } : undefined,
    // The runtime can add an implicit key. Only report explicit key fields
    // when the declaration makes their full list available.
    primaryKey: keys.length && !keyUncertain ? keys : undefined,
  };
}

function calls(node: Node | undefined): CallExpression[] {
  if (node?.type === "VariableDeclaration") {
    return node.declarations.flatMap(({ init }) =>
      init?.type === "CallExpression" ? [init] : [],
    );
  }
  if (
    node?.type === "ExpressionStatement" &&
    node.expression.type === "CallExpression"
  ) {
    return [node.expression];
  }
  return node?.type === "CallExpression" ? [node] : [];
}

// Independent example for Sequelize v6's direct sequelize.define and Model.init
// forms. The source is parsed as JS or TS and its modules are never imported.
export const sequelizeModelParser: ModelDocsParser = {
  id: "sequelize",
  include: ["**/*.js", "**/*.ts"],
  parse(files) {
    const models: ModelDocsModel[] = [];
    const diagnostics: ModelDocsDiagnostic[] = [];
    for (const { path, text } of files) {
      const parsed = parseSync(path, text, {
        astType: "ts",
        sourceType: "unambiguous",
        preserveParens: false,
      });
      if (parsed.errors.length) {
        diagnostics.push({ code: "parse-failed", path });
        continue;
      }
      const body = parsed.program.body.map((node) => {
        if (
          node.type === "ExportNamedDeclaration" ||
          node.type === "ExportDefaultDeclaration"
        ) {
          return node.declaration ?? undefined;
        }
        return node;
      });
      const localObjectReceiver = body.some(
        (node) =>
          node?.type === "VariableDeclaration" &&
          node.kind === "const" &&
          node.declarations.some(
            ({ id, init }) =>
              id.type === "Identifier" &&
              id.name === "sequelize" &&
              init?.type === "ObjectExpression",
          ),
      );
      const classes = new Set<string>();
      for (const node of body) {
        if (
          node?.type === "ClassDeclaration" &&
          node.id &&
          node.superClass?.type === "Identifier" &&
          node.superClass.name === "Model"
        ) {
          classes.add(node.id.name);
        }
      }
      for (const node of body) {
        for (const call of calls(node)) {
          const target = member(call.callee);
          if (
            !target ||
            call.optional ||
            !(
              (!localObjectReceiver &&
                target.object === "sequelize" &&
                target.property === "define") ||
              (classes.has(target.object) && target.property === "init")
            )
          )
            continue;
          const line = text.slice(0, call.start).split(/\r\n|[\r\n]/u).length;
          const model = describeCall(call, target, path, line);
          if (!model) diagnostics.push({ code: "unrecognized", path, line });
          else {
            models.push(model);
            if (model.parseStatus === "partial")
              diagnostics.push({ code: "partial", path, line });
          }
        }
      }
    }
    return { models, diagnostics };
  },
};
