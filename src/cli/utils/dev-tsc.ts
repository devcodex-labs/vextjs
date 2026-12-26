import { createRequire } from "node:module";
import type ts from "typescript";

// Use the project's own command-line driver and its already checked program.
// These hooks are optional across TS versions. Never start a second check.
type CheckedProgram = ts.Program | ts.BuilderProgram;
type Compiler = typeof ts & {
  createDiagnosticReporter?(
    sys: ts.System,
    pretty?: boolean,
  ): ts.DiagnosticReporter;
  getErrorSummaryText?(
    count: number,
    files: unknown[],
    newline: string,
    sys: ts.System,
  ): string;
  emitFilesAndReportErrorsAndGetExitStatus?(
    program: CheckedProgram,
    report: ts.DiagnosticReporter,
    write: (line: string) => void,
    summary?: (count: number, files: unknown[]) => void,
  ): number;
  executeCommandLine?(
    sys: ts.System,
    done: (result: CheckedProgram) => void,
    args: string[],
  ): void;
};

function inspect(
  ts: Compiler,
  program: ts.Program & {
    getSuggestionDiagnostics?(file: ts.SourceFile): readonly ts.Diagnostic[];
  },
  files: string[],
): void {
  if (!program.getSuggestionDiagnostics || program.getCompilerOptions().noCheck)
    return;
  const missing = new Map<string, string>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    const exp = source.statements.find(ts.isExportAssignment);
    if (!exp || exp.isExportEquals || !ts.isCallExpression(exp.expression))
      continue;
    const callee = exp.expression.expression;
    if (!ts.isIdentifier(callee)) continue;
    const checker = program.getTypeChecker();
    const binding = checker.getSymbolAtLocation(callee)?.declarations?.[0];
    const spec = ts.findAncestor(
      binding,
      ts.isImportDeclaration,
    )?.moduleSpecifier;
    // Only the factory import itself counts. JS with inferred types can also
    // produce suggestion 7016, but has an actual module symbol.
    if (!spec || !ts.isStringLiteral(spec) || checker.getSymbolAtLocation(spec))
      continue;
    if (
      program
        .getSuggestionDiagnostics(source)
        .some((d) => d.code === 7016 && d.start === spec.getStart(source))
    )
      missing.set(spec.text, file);
  }
  if (missing.size) process.send?.([...missing]);
}

// TS 5.4 ships its CLI driver separately. Use the same config reader,
// diagnostic reporter and exit calculation on one program in that case.
function checkLegacyProject(
  ts: Compiler,
  done: (result: CheckedProgram) => void,
  entry: string,
) {
  const {
    sys,
    createDiagnosticReporter,
    emitFilesAndReportErrorsAndGetExitStatus: check,
    getErrorSummaryText,
  } = ts;
  if (!createDiagnosticReporter || !check || !getErrorSummaryText)
    return createRequire(entry)(entry);
  const { options } = ts.parseCommandLine(sys.args);
  const report = createDiagnosticReporter(sys, options.pretty === true);
  const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", options, {
    ...sys,
    onUnRecoverableConfigFileDiagnostic: report,
  });
  if (!config) return sys.exit(1);
  const inputs = {
    rootNames: config.fileNames,
    options: config.options,
    projectReferences: config.projectReferences,
    configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(config),
  };
  const program =
    (config.options.incremental ?? config.options.composite)
      ? ts.createIncrementalProgram(inputs)
      : ts.createProgram(inputs);
  const status = check(
    program,
    report,
    (line) => sys.write(line + sys.newLine),
    options.pretty
      ? (count, files) =>
          sys.write(getErrorSummaryText(count, files, sys.newLine, sys))
      : undefined,
  );
  if (status === 0) done(program);
  sys.exit(status);
}

process.once("message", (files: string[]) => {
  // Present the original bin/tsc command and flags to TypeScript.
  process.argv.splice(1, 1);
  const entry = process.argv[1]!;
  const require = createRequire(entry);
  let compiler: Compiler;
  try {
    compiler = require("..");
  } catch {
    return require(entry);
  }
  (compiler.sys as ts.System & { setBlocking?(): void })?.setBlocking?.();
  const done = (result: CheckedProgram) => {
    try {
      inspect(
        compiler,
        "getProgram" in result ? result.getProgram() : result,
        files,
      );
    } catch {
      // An incompatible suggestion API must not change the compiler result.
    }
  };
  if (compiler.executeCommandLine)
    compiler.executeCommandLine(compiler.sys, done, compiler.sys.args);
  else checkLegacyProject(compiler, done, entry);
});
