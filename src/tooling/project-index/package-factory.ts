import {
  sourceValueReferences,
  walkSourceSyntax,
  type SyntaxNode,
} from "../../lib/source-syntax.js";

type Program = Extract<SyntaxNode, { type: "Program" }>;

// Only the specifier's syntax is known. Bare specifiers can be aliases,
// workspace packages or built-ins, and their target can also be absent.
const PACKAGE_SPECIFIER =
  /^(?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*(?:\/[.\w@~-]+)*$/u;

export function classifyPackageFactory(
  program: Program,
  value: SyntaxNode,
): "package-factory" | "ambiguous-factory-binding" | undefined {
  if (
    value.type !== "CallExpression" ||
    value.optional ||
    value.callee.type !== "Identifier"
  ) {
    return undefined;
  }
  const name = value.callee.name;
  let imports = 0;
  let packageBinding = false;
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration") continue;
    for (const specifier of node.specifiers) {
      if (specifier.local.name !== name) continue;
      imports++;
      if (
        node.importKind === "value" &&
        (specifier.type === "ImportDefaultSpecifier" ||
          (specifier.type === "ImportSpecifier" &&
            specifier.importKind === "value")) &&
        PACKAGE_SPECIFIER.test(node.source.value) &&
        !node.source.value
          .split("/")
          .some((part) => part === "." || part === "..")
      ) {
        packageBinding = true;
      }
    }
  }
  if (!packageBinding) return undefined;
  if (imports !== 1) return "ambiguous-factory-binding";

  // Oxc can produce an AST for duplicate declarations and writes to imports.
  // A possible competing binding or write is enough to keep the warning.
  let ambiguous = false;
  walkSourceSyntax(program, (node) => {
    if (ambiguous || node.type === "ImportDeclaration") return false;
    if (
      node.type === "FunctionDeclaration" ||
      node.type === "ClassDeclaration" ||
      node.type === "TSEnumDeclaration" ||
      node.type === "TSModuleDeclaration" ||
      node.type === "TSImportEqualsDeclaration"
    ) {
      ambiguous = node.id?.type === "Identifier" && node.id.name === name;
    }
    const target =
      node.type === "VariableDeclarator"
        ? node.id
        : node.type === "AssignmentExpression" ||
            node.type === "ForInStatement" ||
            node.type === "ForOfStatement"
          ? node.left
          : node.type === "UpdateExpression"
            ? node.argument
            : undefined;
    if (target && target.type !== "MemberExpression") {
      ambiguous ||= sourceValueReferences(target).includes(name);
    }
  });
  return ambiguous ? "ambiguous-factory-binding" : "package-factory";
}
