import type {
  ArrowFunctionExpression,
  Function as FunctionNode,
} from "oxc-parser";
import type { createSourceBindings } from "../../lib/source-bindings.js";
import { walkSourceSyntax, type SyntaxNode } from "../../lib/source-syntax.js";
import {
  extensionKeyName,
  unwrapExtensionExpression as unwrap,
} from "./app-extension-lifecycle.js";

type Bindings = ReturnType<typeof createSourceBindings>;
type Identifier = Extract<SyntaxNode, { type: "Identifier" }>;
type Call = Extract<SyntaxNode, { type: "CallExpression" }>;
type Block = Extract<SyntaxNode, { type: "BlockStatement" }>;
export type ExtensionProxyMethod = FunctionNode | ArrowFunctionExpression;

const refersTo = (
  node: SyntaxNode | undefined,
  id: Identifier,
  lexical: Bindings,
) => node?.type === "Identifier" && lexical.resolve(node)?.identifier === id;

// Only expressions whose evaluation cannot call user code may sit between
// creating the proxy and handing it to setup.
function isLocalConfigData(
  initializer: SyntaxNode,
  lexical: Bindings,
  excluded: ReadonlySet<Identifier>,
): boolean {
  const pending = [initializer];
  while (pending.length) {
    const node = unwrap(pending.pop()!);
    switch (node.type) {
      case "Literal":
        if (
          node.value !== null &&
          !["boolean", "number", "string"].includes(typeof node.value)
        )
          return false;
        break;
      case "Identifier": {
        const binding = lexical.resolve(node);
        if (!binding && node.name === "undefined") break;
        if (!binding || excluded.has(binding.identifier)) return false;
        const owner = binding.declaration;
        if (
          owner.type === "VariableDeclarator" &&
          owner.id === binding.identifier &&
          owner.end <= node.start
        )
          break;
        if (
          (owner.type === "FunctionExpression" ||
            owner.type === "ArrowFunctionExpression" ||
            owner.type === "FunctionDeclaration") &&
          owner.params.includes(binding.identifier)
        )
          break;
        return false;
      }
      case "ObjectExpression":
        for (const property of node.properties) {
          if (
            property.type !== "Property" ||
            property.kind !== "init" ||
            property.method ||
            property.computed ||
            extensionKeyName(property.key) === "__proto__"
          )
            return false;
          pending.push(property.value);
        }
        break;
      case "ArrayExpression":
        for (const item of node.elements) {
          if (item?.type === "SpreadElement") return false;
          if (item) pending.push(item);
        }
        break;
      case "ConditionalExpression":
        pending.push(node.test, node.consequent, node.alternate);
        break;
      case "LogicalExpression":
        pending.push(node.left, node.right);
        break;
      case "BinaryExpression":
        if (node.operator !== "===" && node.operator !== "!==") return false;
        pending.push(node.left, node.right);
        break;
      case "UnaryExpression":
        if (node.operator !== "!" && node.operator !== "void") return false;
        pending.push(node.argument);
        break;
      default:
        return false;
    }
  }
  return true;
}

function receiverIsContained(
  creation: Call,
  ancestors: readonly SyntaxNode[],
  lexical: Bindings,
  self?: Identifier | null,
): boolean {
  // The declaration and its one use must belong to the same block. This can
  // be a callback block inside setup. Do not follow the proxy across scopes.
  const scope = [...ancestors].reverse();
  const declaration = scope.find((node) => node.type === "VariableDeclarator");
  const block = scope.find((node) => node.type === "BlockStatement");
  if (
    !declaration?.init ||
    unwrap(declaration.init) !== creation ||
    declaration.id.type !== "Identifier" ||
    !block
  )
    return false;
  const proxy = declaration.id;
  const index = block.body.findIndex(
    (node) =>
      node.type === "VariableDeclaration" &&
      node.kind === "const" &&
      node.declarations.length === 1 &&
      node.declarations[0] === declaration,
  );
  if (index < 0) return false;
  const initializers: SyntaxNode[] = [];
  let next = index + 1;
  for (; next < block.body.length; next++) {
    const item = block.body[next]!;
    if (item.type !== "VariableDeclaration" || item.kind !== "const") break;
    for (const binding of item.declarations) {
      if (binding.id.type !== "Identifier" || !binding.init) return false;
      initializers.push(binding.init);
    }
  }
  const statement = block.body[next];
  if (!statement) return false;
  const expression =
    statement.type === "ExpressionStatement"
      ? statement.expression
      : statement.type === "ReturnStatement"
        ? statement.argument
        : undefined;
  if (!expression) return false;
  const call = unwrap(
    expression.type === "AwaitExpression" ? expression.argument : expression,
  );
  if (
    call.type !== "CallExpression" ||
    call.optional ||
    call.arguments.length < 1 ||
    call.arguments.length > 2 ||
    call.arguments.some((arg) => arg.type === "SpreadElement") ||
    !refersTo(call.arguments[0], proxy, lexical)
  )
    return false;
  const callee = unwrap(call.callee);
  if (
    callee.type !== "MemberExpression" ||
    callee.optional ||
    callee.computed ||
    extensionKeyName(callee.property) !== "setup"
  )
    return false;
  let instance = unwrap(callee.object);
  let local: Identifier | undefined;
  if (instance.type === "Identifier") {
    const binding = lexical.resolve(instance);
    const source = binding?.declaration;
    if (
      !binding ||
      source?.type !== "VariableDeclarator" ||
      !source.init ||
      !block.body
        .slice(0, index)
        .some(
          (node) =>
            node.type === "VariableDeclaration" &&
            node.kind === "const" &&
            node.declarations.includes(source),
        )
    )
      return false;
    local = binding.identifier;
    instance = unwrap(source.init);
  }
  if (
    instance.type !== "CallExpression" ||
    instance.optional ||
    instance.callee.type !== "Identifier"
  )
    return false;
  const factory = lexical.resolve(instance.callee);
  const imported = factory?.declaration;
  if (
    !factory ||
    imported?.type !== "ImportDeclaration" ||
    imported.importKind === "type" ||
    !/^(?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/u.test(
      imported.source.value,
    ) ||
    !imported.specifiers.some(
      (item) =>
        item.local === factory.identifier &&
        (item.type !== "ImportSpecifier" || item.importKind !== "type"),
    )
  )
    return false;

  if (initializers.length) {
    const excluded = new Set([proxy, factory.identifier]);
    if (local) excluded.add(local);
    if (self) excluded.add(self);
    for (const argument of [creation.arguments[0], call.arguments[1]]) {
      if (!argument) continue;
      const reference = unwrap(argument);
      if (reference.type !== "Identifier") continue;
      const binding = lexical.resolve(reference);
      if (binding) excluded.add(binding.identifier);
    }
    if (
      !initializers.every((init) => isLocalConfigData(init, lexical, excluded))
    )
      return false;
  }

  let uses = 0;
  let instanceUses = 0;
  let selfUsed = false;
  walkSourceSyntax(block, (node) => {
    if (node.type !== "Identifier" || !lexical.isReference(node)) return;
    if (refersTo(node, proxy, lexical)) uses++;
    if (local && refersTo(node, local, lexical)) instanceUses++;
    // Recursion or exporting the method can bypass the observed setup call.
    if (self && refersTo(node, self, lexical)) selfUsed = true;
  });
  return !selfUsed && uses === 1 && (!local || instanceUses === 1);
}

function keyTest(
  node: SyntaxNode,
  key: Identifier,
  lexical: Bindings,
): boolean {
  const test = unwrap(node);
  if (
    test.type !== "BinaryExpression" ||
    (test.operator !== "===" && test.operator !== "!==")
  )
    return false;
  const left = unwrap(test.left);
  const right = unwrap(test.right);
  return (
    (refersTo(left, key, lexical) &&
      right.type === "Literal" &&
      typeof right.value === "string") ||
    (refersTo(right, key, lexical) &&
      left.type === "Literal" &&
      typeof left.value === "string")
  );
}

function bareReturn(node: SyntaxNode | undefined): boolean {
  return node?.type === "ReturnStatement" && !node.argument;
}

/** A forward path may pass literal guards, including a disjoint early return. */
function forwardPath(
  path: readonly SyntaxNode[],
  key: Identifier,
  lexical: Bindings,
): boolean {
  return path.slice(0, -1).every((node, index) => {
    const next = path[index + 1];
    switch (node.type) {
      case "BlockStatement": {
        const child = node.body.indexOf(next as Block["body"][number]);
        if (child < 0) return false;
        return (
          node.body
            .slice(0, child)
            .every(
              (statement) =>
                statement.type === "EmptyStatement" ||
                (statement.type === "IfStatement" &&
                  !statement.alternate &&
                  keyTest(statement.test, key, lexical) &&
                  (bareReturn(statement.consequent) ||
                    (statement.consequent.type === "BlockStatement" &&
                      bareReturn(statement.consequent.body.at(-1))))),
            ) &&
          node.body
            .slice(child + 1)
            .every(
              (statement) =>
                statement.type === "EmptyStatement" || bareReturn(statement),
            )
        );
      }
      case "IfStatement":
        return (
          (next === node.consequent || next === node.alternate) &&
          keyTest(node.test, key, lexical)
        );
      case "ExpressionStatement":
        return next === node.expression;
      case "ReturnStatement":
        return next === node.argument;
      default:
        return false;
    }
  });
}

export function isPlainExtensionForward(
  call: Call,
  path: readonly SyntaxNode[],
  method: ExtensionProxyMethod,
  creation: Call,
  creationPath: readonly SyntaxNode[],
  lexical: Bindings,
  writes: ReadonlySet<SyntaxNode>,
): boolean {
  const [key, value] = method.params;
  const callee = unwrap(call.callee);
  if (
    method.params.length !== 2 ||
    key?.type !== "Identifier" ||
    value?.type !== "Identifier" ||
    method.async ||
    ("generator" in method && method.generator) ||
    call.optional ||
    callee.type !== "MemberExpression" ||
    callee.optional ||
    callee.computed ||
    call.arguments.length !== 2 ||
    !refersTo(call.arguments[0], key, lexical) ||
    !refersTo(call.arguments[1], value, lexical) ||
    writes.has(key) ||
    writes.has(value)
  )
    return false;

  return (
    forwardPath(
      [...path.slice(path.lastIndexOf(method) + 1), call],
      key,
      lexical,
    ) &&
    receiverIsContained(
      creation,
      creationPath,
      lexical,
      method.type === "FunctionExpression" ? method.id : undefined,
    )
  );
}
