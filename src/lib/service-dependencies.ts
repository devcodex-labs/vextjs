import type { Node, Program } from "oxc-parser";
import { createSourceBindings, type SourceBinding } from "./source-bindings.js";
import { parseSourceSyntax, walkSourceSyntax } from "./source-syntax.js";

const unwrap = (value: Node): Node => {
  while (
    [
      "TSAsExpression",
      "TSSatisfiesExpression",
      "TSNonNullExpression",
      "TSTypeAssertion",
      "ParenthesizedExpression",
    ].includes(value.type)
  )
    value = (value as Node & { expression: Node }).expression;
  return value;
};
const keyOf = (node: Node): string | null =>
  node.type === "Identifier"
    ? node.name
    : node.type === "Literal" && typeof node.value === "string"
      ? node.value
      : null;
const memberKey = (node: Node): string | null =>
  node.type === "MemberExpression"
    ? !node.computed
      ? keyOf(node.property)
      : node.property.type === "Literal"
        ? keyOf(node.property)
        : null
    : null;

// esbuild keepNames wraps arrow functions, and can inline the wrapper call.
// Verify its bound Object.defineProperty implementation, not a helper name.
function unwrapNamedFunction(
  call: Extract<Node, { type: "CallExpression" }>,
  bindings: ReturnType<typeof createSourceBindings>,
  changed: ReadonlySet<SourceBinding>,
): Node {
  const initializer = (id: Node) => {
    if (id.type !== "Identifier") return;
    const b = bindings.resolve(id);
    if (
      b &&
      !changed.has(b) &&
      b.declaration.type === "VariableDeclarator" &&
      b.declaration.id === b.identifier
    )
      return b.declaration.init;
  };
  const [fn, name] = call.arguments;
  if (
    call.arguments.length !== 2 ||
    !fn ||
    name?.type !== "Literal" ||
    typeof name.value !== "string"
  )
    return call;
  const wrap = initializer(call.callee);
  if (
    wrap?.type !== "ArrowFunctionExpression" ||
    wrap.async ||
    wrap.params.length !== 2 ||
    wrap.body.type !== "CallExpression"
  )
    return call;
  const define = initializer(wrap.body.callee);
  const [target, key, descriptor] = wrap.body.arguments;
  if (
    define?.type !== "MemberExpression" ||
    memberKey(define) !== "defineProperty" ||
    define.object.type !== "Identifier" ||
    define.object.name !== "Object" ||
    bindings.resolve(define.object) ||
    wrap.params[0]?.type !== "Identifier" ||
    wrap.params[1]?.type !== "Identifier" ||
    target?.type !== "Identifier" ||
    bindings.resolve(target)?.identifier !== wrap.params[0] ||
    key?.type !== "Literal" ||
    key.value !== "name" ||
    descriptor?.type !== "ObjectExpression" ||
    wrap.body.arguments.length !== 3 ||
    wrap.body.optional
  )
    return call;
  return fn;
}

export interface DependencyIssue {
  offset: number;
  reason: "opaque" | "dynamic";
}

export function dependencyWarning(
  file: string,
  source: string,
  issue?: DependencyIssue,
): string {
  const before = source.slice(0, issue?.offset ?? 0);
  const location = issue
    ? `${file}:${before.split("\n").length}:${before.length - before.lastIndexOf("\n")}`
    : file;
  const hint =
    issue?.reason === "opaque"
      ? "Cannot trace app or services passed to this call. Pass only the required configuration or a specific service."
      : issue?.reason === "dynamic"
        ? "Cannot resolve the service key. Use a static service path when possible."
        : "Cannot resolve app injection or service access. Check the constructor and service references.";
  return `Service dependency analysis is incomplete: ${location}. ${hint}`;
}

/** 运行时与Doctor共用的有限依赖图。只认默认导出构造函数的注入来源，无法证明则 incomplete。 */
export function collectServiceDependencies(
  source: string,
  filePath: string,
  serviceKey: string,
  knownKeys: ReadonlySet<string>,
  resolved?: { program: Program; definition: Node },
  loadedDefinition?: string,
): { dependencies: Set<string>; incomplete: boolean; issue?: DependencyIssue } {
  const program = resolved?.program ?? parseSourceSyntax(filePath, source);
  const bindings = createSourceBindings(program);
  const dependencies = new Set<string>();
  let incomplete = false;
  let issue: DependencyIssue | undefined;
  const mark = (node: Node, reason: DependencyIssue["reason"]) => {
    incomplete = true;
    issue ??= { offset: node.start, reason };
  };
  const dereference = (node: Node, seen = new Set<Node>()): Node => {
    node = unwrap(node);
    if (node.type !== "Identifier" || seen.has(node)) return node;
    seen.add(node);
    const declaration = bindings.resolve(node)?.declaration;
    if (declaration?.type === "VariableDeclarator" && declaration.init)
      return dereference(declaration.init, seen);
    return declaration ?? node;
  };
  let exported: Node | undefined;
  for (const statement of program.body) {
    if (statement.type === "ExportDefaultDeclaration")
      exported = statement.declaration;
    if (statement.type === "ExportNamedDeclaration")
      for (const item of statement.specifiers)
        if (keyOf(item.exported) === "default") exported = item.local;
  }
  // CJS直接导出，以及本框架esbuild输出的default getter。只读语法，不调用getter。
  if (!exported) {
    walkSourceSyntax(program, (node, _parent, ancestors) => {
      if (ancestors.some((n) => /Function/.test(n.type))) return false;
      if (
        node.type === "AssignmentExpression" &&
        node.operator === "=" &&
        node.left.type === "MemberExpression"
      ) {
        const left = node.left;
        if (
          (left.object.type === "Identifier" &&
            left.object.name === "exports" &&
            memberKey(left) === "default") ||
          (left.object.type === "Identifier" &&
            left.object.name === "module" &&
            memberKey(left) === "exports" &&
            node.right.type !== "CallExpression")
        )
          exported = node.right;
      }
      if (
        node.type === "CallExpression" &&
        node.callee.type === "Identifier" &&
        /^__export\d*$/.test(node.callee.name) &&
        node.arguments[1]?.type === "ObjectExpression"
      ) {
        const item = node.arguments[1].properties.find(
          (p) => p.type === "Property" && keyOf(p.key) === "default",
        );
        if (
          item?.type === "Property" &&
          item.value.type === "ArrowFunctionExpression" &&
          item.value.body.type !== "BlockStatement"
        )
          exported = item.value.body;
      }
    });
  }
  // Minified CJS may rename __export. Keep the real module scope only
  // when the loaded constructor uniquely matches a definition in this AST.
  if (!resolved && !exported && loadedDefinition) {
    const matches: Node[] = [];
    walkSourceSyntax(program, (node) => {
      if (
        (node.type === "ClassExpression" ||
          node.type === "ClassDeclaration" ||
          node.type === "FunctionExpression" ||
          node.type === "FunctionDeclaration") &&
        source.slice(node.start, node.end) === loadedDefinition
      )
        matches.push(node);
    });
    if (matches.length === 1) exported = matches[0];
  }
  const definition =
    resolved?.definition ?? (exported && dereference(exported));
  if (!definition) return { dependencies, incomplete: true };
  const isClass =
    definition.type === "ClassDeclaration" ||
    definition.type === "ClassExpression";
  const constructor = isClass
    ? definition.body.body.find(
        (item) =>
          item.type === "MethodDefinition" && item.kind === "constructor",
      )
    : undefined;
  const factory =
    constructor?.type === "MethodDefinition"
      ? constructor.value
      : definition.type === "FunctionDeclaration" ||
          definition.type === "FunctionExpression" ||
          definition.type === "ArrowFunctionExpression"
        ? definition
        : undefined;
  if (!isClass && !factory) return { dependencies, incomplete: true };
  if (isClass && definition.superClass) incomplete = true;
  const first = factory?.params[0];
  const parameter =
    first?.type === "TSParameterProperty" ? first.parameter : first;
  const parameterId =
    parameter?.type === "AssignmentPattern" ? parameter.left : parameter;
  const appBinding =
    parameterId?.type === "Identifier"
      ? bindings.resolve(parameterId)
      : undefined;
  if (parameterId && !appBinding) incomplete = true;
  const properties = new Map<string, Node>();
  if (
    first?.type === "TSParameterProperty" &&
    parameterId?.type === "Identifier"
  )
    properties.set(parameterId.name, parameterId);
  const writes = new Set<SourceBinding>();
  const uncertainProperties = new Set<string>();
  const ownsThis = (ancestors: readonly Node[]): boolean => {
    for (let index = ancestors.length - 1; index >= 0; index--) {
      const ancestor = ancestors[index]!;
      if (
        ancestor.type === "FunctionExpression" ||
        ancestor.type === "FunctionDeclaration"
      ) {
        const method = ancestors[index - 1];
        return (
          ancestor === factory ||
          (method?.type === "MethodDefinition" &&
            !method.static &&
            ancestors[index - 2] === (isClass ? definition.body : undefined))
        );
      }
      if (ancestor.type === "PropertyDefinition")
        return (
          !ancestor.static &&
          ancestors[index - 1] === (isClass ? definition.body : undefined)
        );
    }
    return false;
  };
  walkSourceSyntax(definition, (node, _parent, ancestors) => {
    if (
      node !== definition &&
      (node.type === "ClassDeclaration" || node.type === "ClassExpression")
    )
      return false;
    const target =
      node.type === "AssignmentExpression"
        ? node.left
        : node.type === "UpdateExpression"
          ? node.argument
          : undefined;
    if (target?.type === "Identifier") {
      const binding = bindings.resolve(target);
      if (binding) writes.add(binding);
    }
    if (
      target?.type !== "MemberExpression" ||
      target.object.type !== "ThisExpression" ||
      !ownsThis(ancestors)
    )
      return;
    const key = memberKey(target);
    if (key === null) {
      incomplete = true;
      return;
    }
    const directConstructorAssignment =
      node.type === "AssignmentExpression" &&
      node.operator === "=" &&
      ancestors.at(-1)?.type === "ExpressionStatement" &&
      ancestors.at(-2) === factory?.body;
    if (directConstructorAssignment && !properties.has(key))
      properties.set(key, node.right);
    else uncertainProperties.add(key);
  });

  // null为已知非app；undefined为无法证明；数组是从真实app起始的访问路径。
  const pathOf = (
    input: Node,
    ancestors: readonly Node[],
    seen = new Set<Node>(),
  ): (string | null)[] | null | undefined => {
    const node = unwrap(input);
    if (seen.has(node)) return undefined;
    seen.add(node);
    if (node.type === "Identifier") {
      const binding = bindings.resolve(node);
      if (!binding || writes.has(binding)) return undefined;
      if (binding === appBinding) return [];
      if (
        binding.declaration.type === "VariableDeclarator" &&
        binding.declaration.init
      ) {
        const { id, init } = binding.declaration;
        const base = pathOf(init, ancestors, seen);
        if (!Array.isArray(base) || id.type === "Identifier") return base;
        // A destructured binding projects a property, never the entire initializer.
        if (id.type === "ObjectPattern") {
          for (const part of id.properties) {
            if (part.type !== "Property" || part.value !== binding.identifier)
              continue;
            const key =
              !part.computed || part.key.type === "Literal"
                ? keyOf(part.key)
                : null;
            if (key !== null) return [...base, key];
          }
        }
        mark(node, "dynamic");
      }
      return undefined;
    }
    if (node.type === "MemberExpression") {
      const key = memberKey(node);
      if (node.object.type === "ThisExpression") {
        if (
          !ownsThis(ancestors) ||
          key === null ||
          uncertainProperties.has(key)
        )
          return undefined;
        const value = properties.get(key);
        return value ? pathOf(value, ancestors, seen) : undefined;
      }
      const parent = pathOf(node.object, ancestors, seen);
      return Array.isArray(parent) ? [...parent, key] : parent;
    }
    if (
      [
        "ObjectExpression",
        "ArrayExpression",
        "Literal",
        "NewExpression",
      ].includes(node.type)
    )
      return null;
    return undefined;
  };

  const record = (parts: (string | null)[], node: Node) => {
    if (parts[0] === null) mark(node, "dynamic");
    if (parts[0] !== "services") return;
    const keys = parts.slice(1);
    const dependency = [...knownKeys]
      .filter((key) => {
        const segments = key.split(".");
        return (
          segments.length <= keys.length &&
          segments.every((part, i) => keys[i] === part)
        );
      })
      .sort((a, b) => b.length - a.length)[0];
    if (dependency && dependency !== serviceKey) dependencies.add(dependency);
    if (!dependency || keys.includes(null)) mark(node, "dynamic");
  };

  // Follow only a direct, single-return projection. No evaluation, imports,
  // recursive expansion or inference about the effects of unknown callbacks.
  let reassigned: Set<SourceBinding> | undefined;
  const tracedMembers = new Set<Node>();
  const unknownMembers: Node[] = [];
  const traceHelper = (
    call: Extract<Node, { type: "CallExpression" }>,
    index: number,
    origin: (string | null)[],
  ) => {
    if (call.arguments.some((arg) => arg.type === "SpreadElement"))
      return false;
    if (!reassigned) {
      const changed = new Set<SourceBinding>();
      walkSourceSyntax(program, (node) => {
        const target =
          node.type === "AssignmentExpression" ||
          node.type === "ForInStatement" ||
          node.type === "ForOfStatement"
            ? node.left
            : node.type === "UpdateExpression"
              ? node.argument
              : null;
        if (target && target.type !== "MemberExpression")
          walkSourceSyntax(target, (id) => {
            if (id.type === "Identifier") {
              const value = bindings.resolve(id);
              if (value) changed.add(value);
            }
          });
      });
      reassigned = changed;
    }
    const callee = unwrap(call.callee);
    let fn = callee;
    if (callee.type === "Identifier") {
      const binding = bindings.resolve(callee);
      if (!binding || reassigned.has(binding)) return false;
      const decl = binding.declaration;
      // Parameter bindings also point at the containing function.
      if (decl.type === "FunctionDeclaration" && decl.id === binding.identifier)
        fn = decl;
      else if (
        decl.type === "VariableDeclarator" &&
        decl.id.type === "Identifier" &&
        decl.init
      )
        fn = unwrap(decl.init);
      else return false;
    }
    if (fn.type === "CallExpression")
      fn = unwrapNamedFunction(fn, bindings, reassigned);
    if (
      fn.type !== "FunctionDeclaration" &&
      fn.type !== "FunctionExpression" &&
      fn.type !== "ArrowFunctionExpression"
    )
      return false;
    if (
      fn === factory ||
      fn.params.some((param) => param.type !== "Identifier")
    )
      return false;
    const param = fn.params[index];
    if (param?.type !== "Identifier" || !fn.body) return false;
    const returned =
      fn.body.type !== "BlockStatement"
        ? fn.body
        : fn.body.body.length === 1 &&
            fn.body.body[0]?.type === "ReturnStatement"
          ? fn.body.body[0].argument
          : null;
    if (!returned) return false;
    const parameterBinding = bindings.resolve(param);
    const simple = (arg: Node) =>
      arg.type === "Literal" ||
      (arg.type === "Identifier" &&
        arg.name !== "arguments" &&
        bindings.resolve(arg) !== parameterBinding);
    let value = unwrap(returned);
    const called = value.type === "CallExpression";
    const simpleArgs =
      value.type !== "CallExpression" || value.arguments.every(simple);
    if (value.type === "CallExpression") value = unwrap(value.callee);
    const member = value;
    const path: (string | null)[] = [];
    while (value.type === "MemberExpression") {
      if (value.computed && !simple(value.property)) return false;
      path.push(memberKey(value));
      value = unwrap(value.object);
    }
    if (
      !parameterBinding ||
      value.type !== "Identifier" ||
      bindings.resolve(value) !== parameterBinding
    )
      return false;
    const parts = [...origin, ...path.reverse()];
    if (parts[0] === "services") {
      // Unknown arguments cannot erase a proven callee edge.
      tracedMembers.add(member);
      record(parts, returned);
      return simpleArgs;
    }
    return !called && (parts[0] === "config" || parts[0] === "remoteConfig");
  };

  walkSourceSyntax(definition, (node, parent, ancestors) => {
    if (
      node !== definition &&
      (node.type === "ClassDeclaration" || node.type === "ClassExpression")
    )
      return false;
    if (node.type === "CallExpression" || node.type === "NewExpression") {
      for (const [index, argument] of node.arguments.entries()) {
        const origin = pathOf(argument, ancestors);
        // Passing the app or its service namespace to opaque code loses complete dependency evidence.
        if (
          Array.isArray(origin) &&
          (origin.length === 0 ||
            (origin.length === 1 && origin[0] === "services"))
        ) {
          if (origin.length === 1) tracedMembers.add(unwrap(argument));
          if (
            node.type !== "CallExpression" ||
            !traceHelper(node, index, origin)
          )
            mark(argument, "opaque");
        }
      }
    }
    if (node.type !== "MemberExpression") return;
    if (parent?.type === "MemberExpression" && parent.object === node) return;
    const parts = pathOf(node, ancestors);
    if (!Array.isArray(parts)) {
      if (parts === undefined) {
        let current: Node = node;
        while (current.type === "MemberExpression") {
          if (memberKey(current) === "services") {
            unknownMembers.push(node);
            break;
          }
          current = current.object;
        }
      }
      return;
    }
    if (!tracedMembers.has(node)) record(parts, node);
  });
  // A nested helper may be declared before its call site.
  for (const node of unknownMembers)
    if (!tracedMembers.has(node)) mark(node, "dynamic");
  return { dependencies, incomplete, ...(issue && { issue }) };
}

/** 同一图在Loader与Doctor使用同一环路判定；自引用由收集器按既有合同排除。 */
export function findServiceDependencyCycles(
  graph: ReadonlyMap<string, ReadonlySet<string>>,
): string[][] {
  const visited = new Set<string>();
  const stack = new Set<string>();
  const cycles: string[][] = [];
  const visit = (key: string, path: string[]): void => {
    if (stack.has(key)) {
      cycles.push([...path.slice(path.indexOf(key)), key]);
      return;
    }
    if (visited.has(key)) return;
    visited.add(key);
    stack.add(key);
    for (const dependency of graph.get(key) ?? [])
      visit(dependency, [...path, key]);
    stack.delete(key);
  };
  for (const key of graph.keys()) visit(key, []);
  return cycles;
}
