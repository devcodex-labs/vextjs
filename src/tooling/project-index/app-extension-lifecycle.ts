import {
  isPlainExtensionForward,
  type ExtensionProxyMethod,
} from "./app-extension-hints.js";
import type { createSourceBindings } from "../../lib/source-bindings.js";
import {
  sourceValueReferences,
  walkSourceSyntax,
  type SyntaxNode,
} from "../../lib/source-syntax.js";
import { isRuntimeAppExtensionKey } from "../typegen/property-key.js";
import type { ReportExtensionIssue } from "./index.js";

type Bindings = ReturnType<typeof createSourceBindings>;
type Identifier = Extract<SyntaxNode, { type: "Identifier" }>;
type Call = Extract<SyntaxNode, { type: "CallExpression" }>;

export interface ExtensionRegistration {
  call: Call;
  key: string;
  conditional: boolean;
}

export interface ExtensionLifecycle {
  bindings: Map<string, Extract<SyntaxNode, { type: "VariableDeclarator" }>>;
  mutable: Set<string>;
  registrations: ExtensionRegistration[];
  getters: Map<Call, string>;
  pairs: Map<Call, Call>;
  forwardedHints: ReadonlySet<number>;
  blocksFallback: (key: string) => boolean;
}

export function extensionKeyName(
  node: SyntaxNode,
  computed = false,
): string | undefined {
  if (node.type === "Identifier" && !computed) return node.name;
  if (node.type === "Literal" && typeof node.value === "string")
    return node.value;
  return undefined;
}

export function unwrapExtensionExpression(node: SyntaxNode): SyntaxNode {
  while (isExpressionWrapper(node)) node = node.expression;
  return node;
}

function isExpressionWrapper(node: SyntaxNode): node is Extract<
  SyntaxNode,
  {
    type:
      | "TSAsExpression"
      | "TSSatisfiesExpression"
      | "TSNonNullExpression"
      | "TSTypeAssertion"
      | "ParenthesizedExpression";
  }
> {
  return (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSTypeAssertion" ||
    node.type === "ParenthesizedExpression"
  );
}

function isFunction(node: SyntaxNode): boolean {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

function usesProxyReceiver(fn: SyntaxNode): boolean {
  let usesReceiver = false;
  walkSourceSyntax(fn, (node) => {
    if (node.type === "ThisExpression" || node.type === "Super")
      usesReceiver = true;
    if (usesReceiver) return false;
  });
  return usesReceiver;
}

function writeTarget(node: SyntaxNode): SyntaxNode | undefined {
  if (node.type === "AssignmentExpression") return node.left;
  if (node.type === "UpdateExpression") return node.argument;
  if (node.type === "UnaryExpression" && node.operator === "delete")
    return node.argument;
  if (node.type === "ForInStatement" || node.type === "ForOfStatement")
    return node.left;
  return undefined;
}

function rootExpression(node: SyntaxNode): SyntaxNode {
  let root = unwrapExtensionExpression(node);
  while (root.type === "MemberExpression")
    root = unwrapExtensionExpression(root.object);
  return root;
}

function tsRuntimeName(node: SyntaxNode): string | undefined {
  if (
    (node.type === "TSEnumDeclaration" ||
      node.type === "TSModuleDeclaration" ||
      node.type === "TSImportEqualsDeclaration") &&
    node.id.type === "Identifier"
  )
    return node.id.name;
  return undefined;
}

export function createExtensionBuiltinCheck(
  program: SyntaxNode,
  lexical: Bindings,
): (node: SyntaxNode, name: "Object" | "undefined") => boolean {
  let unstable: Set<string> | undefined;
  return (node, name) => {
    if (
      node.type !== "Identifier" ||
      node.name !== name ||
      lexical.resolve(node)
    )
      return false;
    if (!unstable) {
      const modified = new Set<string>();
      walkSourceSyntax(program, (current, parent) => {
        // These TS declarations can introduce runtime values. Keep the
        // conservative guard local to extension projection.
        const name = tsRuntimeName(current);
        if (name) modified.add(name);
        const write = writeTarget(current);
        if (write) {
          const root = rootExpression(write);
          if (
            root.type === "Identifier" &&
            !lexical.resolve(root) &&
            (root.name === "Object" ||
              root.name === "globalThis" ||
              root.name === "global")
          )
            modified.add("Object");
        }
        if (
          current.type === "Identifier" &&
          ["Object", "globalThis", "global"].includes(current.name) &&
          lexical.isReference(current) &&
          !lexical.resolve(current) &&
          (!(
            parent?.type === "MemberExpression" && parent.object === current
          ) ||
            (current.name !== "Object" &&
              extensionKeyName(parent.property, parent.computed) === "Object"))
        )
          modified.add("Object");
      });
      unstable = modified;
    }
    return !unstable.has(name);
  };
}

function argumentExpression(call: Call, index: number): SyntaxNode | undefined {
  const argument = call.arguments[index];
  if (argument && argument.type !== "SpreadElement")
    return unwrapExtensionExpression(argument);
  return undefined;
}

function staticValueProperty(
  object: SyntaxNode | undefined,
  name: string,
): SyntaxNode | undefined {
  if (object?.type !== "ObjectExpression" || object.properties.length !== 1)
    return undefined;
  const property = object.properties[0];
  if (
    property?.type === "Property" &&
    !property.computed &&
    property.kind === "init" &&
    extensionKeyName(property.key) === name
  )
    return unwrapExtensionExpression(property.value);
  return undefined;
}

function statementCall(node: SyntaxNode | null): Call | undefined {
  if (node?.type === "BlockStatement")
    node = node.body.length === 1 ? node.body[0]! : null;
  if (node?.type !== "ExpressionStatement") return undefined;
  const value = unwrapExtensionExpression(node.expression);
  return value.type === "CallExpression" && !value.optional ? value : undefined;
}

export function analyzeExtensionLifecycle(
  body: SyntaxNode,
  app: Identifier,
  lexical: Bindings,
  builtin: ReturnType<typeof createExtensionBuiltinCheck>,
  report: ReportExtensionIssue,
): ExtensionLifecycle {
  const writes = new Set<SyntaxNode>();
  const writesToMembers = new Set<SyntaxNode>();
  const literalConstants = new Map<SyntaxNode, string>();
  const shadowedRanges: SyntaxNode[] = [];
  let appReassigned = false;
  let appEscaped = false;
  let earliestReturn = Infinity;
  const registrations: ExtensionRegistration[] = [];
  const getters = new Map<Call, string>();
  const pairs = new Map<Call, Call>();
  const sequentialBlocks: Extract<SyntaxNode, { type: "BlockStatement" }>[] =
    [];
  // A dynamic forwarding call can exclude one key on a proven branch.
  // Unrestricted escapes or writes block all getter fallbacks in this plugin.
  const effects: Array<string | undefined> = [];
  const bindings: ExtensionLifecycle["bindings"] = new Map();
  const mutable = new Set<string>();
  if (body.type === "BlockStatement")
    for (const statement of body.body)
      if (
        statement.type === "VariableDeclaration" &&
        statement.kind === "const"
      )
        for (const item of statement.declarations)
          if (item.id.type === "Identifier" && item.init)
            bindings.set(item.id.name, item);
  const hasMutableInitializer = (name: string): boolean => {
    const init = bindings.get(name)?.init;
    return !!init && unwrapExtensionExpression(init).type !== "Literal";
  };

  const isApp = (value: SyntaxNode): boolean => {
    const node = unwrapExtensionExpression(value);
    return (
      node.type === "Identifier" &&
      lexical.resolve(node)?.identifier === app &&
      !shadowedRanges.some(
        (scope) => scope.start <= node.start && node.end <= scope.end,
      )
    );
  };
  const stringValue = (value: SyntaxNode | undefined): string | undefined => {
    if (!value) return undefined;
    if (value.type === "Literal" && typeof value.value === "string")
      return value.value;
    if (value.type !== "Identifier") return undefined;
    const binding = lexical.resolve(value);
    if (
      binding &&
      binding.declaration.end <= value.start &&
      !writes.has(binding.identifier)
    )
      return literalConstants.get(binding.declaration);
    return undefined;
  };
  const memberName = (
    member: Extract<SyntaxNode, { type: "MemberExpression" }>,
  ) =>
    member.computed
      ? stringValue(unwrapExtensionExpression(member.property))
      : extensionKeyName(member.property);
  const reportAppEffect = (
    node: SyntaxNode,
    detail: "app-escape" | "app-write" | "extend-reference" | "dynamic-member",
    propertyKey?: string,
  ) => {
    effects.push(undefined);
    appEscaped = true;
    report("dynamic-app-extension", node, detail, propertyKey);
  };

  walkSourceSyntax(body, (node, _parent, ancestors) => {
    if (tsRuntimeName(node) === app.name) {
      const scope = [...ancestors]
        .reverse()
        .find(
          (part) =>
            part.type === "BlockStatement" ||
            part.type === "TSModuleBlock" ||
            part.type === "SwitchStatement",
        );
      if (scope) shadowedRanges.push(scope);
    }
    if (
      node.type === "BlockStatement" &&
      ancestors.every((scope) => scope.type === "BlockStatement")
    )
      sequentialBlocks.push(node);
    if (node.type === "ReturnStatement" && !ancestors.some(isFunction))
      earliestReturn = Math.min(earliestReturn, node.end);
    if (node.type === "VariableDeclaration" && node.kind === "const") {
      for (const item of node.declarations) {
        const value = item.init && unwrapExtensionExpression(item.init);
        if (
          item.id.type === "Identifier" &&
          value?.type === "Literal" &&
          typeof value.value === "string"
        )
          literalConstants.set(item, value.value);
      }
    }
    if (bindings.size > 0 && node.type === "CallExpression") {
      const callee = unwrapExtensionExpression(node.callee);
      const frameworkCall =
        callee.type === "MemberExpression" &&
        isApp(callee.object) &&
        (!callee.computed || memberName(callee) === "extend");
      if (!frameworkCall)
        for (const argument of node.arguments)
          for (const reference of sourceValueReferences(argument))
            if (hasMutableInitializer(reference)) mutable.add(reference);
    }
    const target = writeTarget(node);
    if (!target) return;
    const root = rootExpression(target);
    if (root.type === "Identifier") {
      mutable.add(root.name);
      const binding = lexical.resolve(root);
      // A property write also changes the value a proxy might forward.
      if (binding && root !== unwrapExtensionExpression(target))
        writesToMembers.add(binding.identifier);
    }
    const markWrite = (identifier: Identifier) => {
      const binding = lexical.resolve(identifier);
      if (binding) writes.add(binding.identifier);
      if (binding?.identifier === app) {
        appReassigned = true;
        reportAppEffect(node, "app-write");
      }
    };
    if (root.type === "ArrayPattern" || root.type === "ObjectPattern") {
      walkSourceSyntax(root, (identifier) => {
        if (identifier.type === "Identifier" && lexical.isReference(identifier))
          markWrite(identifier);
      });
    } else if (root.type === "Identifier") {
      if (root === unwrapExtensionExpression(target)) markWrite(root);
      else if (isApp(root)) {
        const member = unwrapExtensionExpression(target);
        const name = member.type === "MemberExpression" && memberName(member);
        reportAppEffect(
          node,
          "app-write",
          name && isRuntimeAppExtensionKey(name) ? name : undefined,
        );
        if (
          member.type === "MemberExpression" &&
          isApp(member.object) &&
          (member.computed || name === "extend")
        )
          appReassigned = true;
      }
    }
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, declaration] of bindings)
      for (const reference of sourceValueReferences(declaration.init!)) {
        if (
          !hasMutableInitializer(reference) ||
          mutable.has(name) === mutable.has(reference)
        )
          continue;
        mutable.add(name);
        mutable.add(reference);
        changed = true;
      }
  }

  const extend = (call: Call) => {
    const callee = unwrapExtensionExpression(call.callee);
    return (
      callee.type === "MemberExpression" &&
      isApp(callee.object) &&
      memberName(callee) === "extend"
    );
  };
  const knownKey = (call: Call) => stringValue(argumentExpression(call, 0));
  const excludedKey = (key: Identifier, ancestors: readonly SyntaxNode[]) => {
    const binding = lexical.resolve(key);
    const owner = binding?.declaration;
    // The forwarding guard can only protect a parameter owned by a
    // function inside this lifecycle. Outer mutable state can change outside
    // the scanned body, including between the guard and the call.
    if (
      !binding ||
      !owner ||
      (owner.type !== "FunctionDeclaration" &&
        owner.type !== "FunctionExpression" &&
        owner.type !== "ArrowFunctionExpression") ||
      !owner.params.some((param) => param === binding.identifier) ||
      owner.start < body.start ||
      owner.end > body.end ||
      writes.has(binding.identifier)
    )
      return undefined;
    for (const [index, node] of ancestors.entries()) {
      if (node.type !== "IfStatement") continue;
      const test = unwrapExtensionExpression(node.test);
      if (test.type !== "BinaryExpression") continue;
      const branch = ancestors[index + 1];
      if (
        !(test.operator === "===" && branch === node.alternate) &&
        !(test.operator === "!==" && branch === node.consequent)
      )
        continue;
      for (const [tested, other] of [
        [test.left, test.right],
        [test.right, test.left],
      ] as const) {
        const value = unwrapExtensionExpression(tested);
        if (value.type === "Identifier" && lexical.resolve(value) === binding)
          return stringValue(unwrapExtensionExpression(other));
      }
    }
    return undefined;
  };
  const handledReferences = new WeakSet<SyntaxNode>();
  // An own extend method alone does not rule out access to the prototype.
  // Only an already reported guarded forwarding call covers this receiver.
  const proxyReceivers = new Map<SyntaxNode, SyntaxNode>();
  const proxyCreations = new Map<
    SyntaxNode,
    { call: Call; path: readonly SyntaxNode[] }
  >();
  const potentialForwards = new Map<
    Call,
    {
      offset: number;
      path: readonly SyntaxNode[];
      method: ExtensionProxyMethod;
      creation: { call: Call; path: readonly SyntaxNode[] };
    }
  >();
  walkSourceSyntax(body, (node, parent, ancestors) => {
    if (node.type === "CallExpression") {
      const callee = unwrapExtensionExpression(node.callee);
      if (
        callee.type === "Identifier" &&
        callee.name === "eval" &&
        !lexical.resolve(callee)
      )
        reportAppEffect(node, "app-write");
      if (extend(node) && !appReassigned) {
        const keyNode = argumentExpression(node, 0);
        const key = knownKey(node);
        if (key === undefined) {
          const excluded =
            keyNode?.type === "Identifier"
              ? excludedKey(keyNode, ancestors)
              : undefined;
          effects.push(excluded);
          if (excluded && proxyReceivers.size) {
            const owner = [...ancestors].reverse().find(isFunction);
            if (owner) proxyReceivers.delete(owner);
          }
          if (keyNode?.type === "Identifier") {
            const method = [...ancestors].reverse().find(isFunction);
            const creation = method && proxyCreations.get(method);
            if (
              creation &&
              (method?.type === "FunctionExpression" ||
                method?.type === "ArrowFunctionExpression")
            )
              potentialForwards.set(node, {
                offset: keyNode.start,
                path: ancestors,
                method,
                creation,
              });
          }
          report("dynamic-app-extension", keyNode ?? node, "dynamic-key");
        } else if (isRuntimeAppExtensionKey(key)) {
          const conditional =
            node.optional ||
            (callee.type === "MemberExpression" && callee.optional) ||
            node.start >= earliestReturn ||
            ancestors.some((ancestor, index) => {
              if (ancestor.type === "IfStatement") {
                if ((ancestors[index + 1] ?? node) === ancestor.test)
                  return false;
                const left = statementCall(ancestor.consequent);
                const right = statementCall(ancestor.alternate);
                return !(
                  left &&
                  right &&
                  (left === node || right === node) &&
                  extend(left) &&
                  extend(right) &&
                  knownKey(left) === key &&
                  knownKey(right) === key
                );
              }
              if (ancestor.type === "LogicalExpression")
                return (ancestors[index + 1] ?? node) !== ancestor.left;
              if (ancestor.type === "ConditionalExpression")
                return (ancestors[index + 1] ?? node) !== ancestor.test;
              if (
                ancestor.type === "AssignmentExpression" &&
                ["&&=", "||=", "??="].includes(ancestor.operator)
              )
                return (ancestors[index + 1] ?? node) === ancestor.right;
              return (
                isFunction(ancestor) ||
                (ancestor.type === "PropertyDefinition" && !ancestor.static) ||
                ancestor.type === "ChainExpression" ||
                ancestor.type === "LabeledStatement" ||
                ancestor.type === "SwitchStatement" ||
                ancestor.type === "ForStatement" ||
                ancestor.type === "ForOfStatement" ||
                ancestor.type === "ForInStatement" ||
                ancestor.type === "WhileStatement" ||
                ancestor.type === "DoWhileStatement" ||
                ancestor.type === "TryStatement"
              );
            });
          registrations.push({ call: node, key, conditional });
        }
      }
      if (
        !appReassigned &&
        !node.optional &&
        callee.type === "MemberExpression" &&
        !callee.optional &&
        !callee.computed &&
        (memberName(callee) === "create" ||
          memberName(callee) === "defineProperty") &&
        builtin(callee.object, "Object")
      ) {
        const target = argumentExpression(node, 0);
        if (target && isApp(target)) {
          if (memberName(callee) === "create" && node.arguments.length === 2) {
            const extendValue = staticValueProperty(
              staticValueProperty(argumentExpression(node, 1), "extend"),
              "value",
            );
            if (
              extendValue &&
              isFunction(extendValue) &&
              !usesProxyReceiver(extendValue)
            ) {
              proxyReceivers.set(extendValue, target);
              proxyCreations.set(extendValue, { call: node, path: ancestors });
              handledReferences.add(target);
            }
          }
          if (
            memberName(callee) === "defineProperty" &&
            node.arguments.length === 3
          ) {
            const key = argumentExpression(node, 1);
            const getter = staticValueProperty(
              argumentExpression(node, 2),
              "get",
            );
            if (
              key?.type === "Literal" &&
              typeof key.value === "string" &&
              isRuntimeAppExtensionKey(key.value) &&
              getter &&
              isFunction(getter)
            ) {
              getters.set(node, key.value);
              handledReferences.add(target);
            }
          }
        }
      }
    }
    if (
      node.type !== "Identifier" ||
      node.name !== app.name ||
      !lexical.isReference(node) ||
      !isApp(node) ||
      handledReferences.has(node)
    )
      return;
    let value: SyntaxNode = node;
    let index = ancestors.length - 1;
    let outer = parent;
    while (outer && isExpressionWrapper(outer) && outer.expression === value) {
      value = outer;
      outer = ancestors[--index] ?? null;
    }
    if (outer?.type === "MemberExpression" && outer.object === value) {
      const name = memberName(outer);
      if (name !== undefined && name !== "extend") return;
      let receiver: SyntaxNode = outer;
      let call = ancestors[--index];
      while (
        call &&
        isExpressionWrapper(call) &&
        call.expression === receiver
      ) {
        receiver = call;
        call = ancestors[--index];
      }
      if (
        !appReassigned &&
        name === "extend" &&
        call?.type === "CallExpression" &&
        call.callee === receiver
      )
        return;
      reportAppEffect(
        outer,
        name === "extend" ? "extend-reference" : "dynamic-member",
      );
    } else {
      reportAppEffect(node, "app-escape");
    }
  });

  const forwardedHints = new Set<number>();
  // Keep the legacy escape diagnostic from the prototype path independent.
  // It must not prevent labeling the separate call in a contained proxy.
  if (!appReassigned && !appEscaped && potentialForwards.size) {
    const modified = new Set([...writes, ...writesToMembers]);
    for (const [call, { offset, path, method, creation }] of potentialForwards)
      if (
        isPlainExtensionForward(
          call,
          path,
          method,
          creation.call,
          creation.path,
          lexical,
          modified,
        )
      )
        forwardedHints.add(offset);
  }
  for (const target of proxyReceivers.values())
    reportAppEffect(target, "app-escape");

  // Only adjacent statements in a straight-line block can prove the pair.
  // A prior return can prevent both statements from running, so the fallback
  // never promises presence.
  for (const { body: statements } of getters.size ? sequentialBlocks : []) {
    for (let index = 1; index < statements.length; index++) {
      const getterStatement = statements[index]!;
      const placeholderStatement = statements[index - 1]!;
      if (
        getterStatement.type !== "ExpressionStatement" ||
        placeholderStatement.type !== "ExpressionStatement"
      )
        continue;
      const getter = statementCall(getterStatement);
      const placeholder = statementCall(placeholderStatement);
      if (
        !getter ||
        !placeholder ||
        !extend(placeholder) ||
        placeholder.arguments.length !== 2
      )
        continue;
      const key = getters.get(getter);
      const literal = placeholder.arguments[0];
      const value = placeholder.arguments[1];
      const callee = unwrapExtensionExpression(placeholder.callee);
      if (
        key !== undefined &&
        literal?.type === "Literal" &&
        literal.value === key &&
        value &&
        builtin(value, "undefined") &&
        callee.type === "MemberExpression" &&
        !callee.optional
      )
        pairs.set(placeholder, getter);
    }
  }
  return {
    bindings,
    mutable,
    registrations,
    getters,
    pairs,
    forwardedHints,
    blocksFallback: (key) => effects.some((excluded) => excluded !== key),
  };
}
