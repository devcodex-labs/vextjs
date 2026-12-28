import { execFile } from "node:child_process";
import { addAbortListener } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const entry = fileURLToPath(import.meta.url);
const run = promisify(execFile);
const compile = "--compile-source-types";

// Keep compiler execution outside Vitest's V8 coverage process. The calling
// tests still own their budgets and assert the real compiler diagnostics.
async function compileInChild(root, input, signal) {
  signal.throwIfAborted();
  const payload = JSON.stringify(input);
  const useStdin = input.kind === "mcp";
  const args = useStdin ? [entry, compile] : [entry, compile, payload];
  const execution = run(process.execPath, args, {
    cwd: root,
    killSignal: "SIGKILL",
  });
  const child = execution.child;
  // On Node 22 execFile's AbortSignal takes the spawn default (SIGTERM),
  // independently of execFile's timeout/maxBuffer killSignal.
  const abort = addAbortListener(signal, () => child.kill("SIGKILL"));
  // A callback error can arrive before close. Keep temporary inputs until
  // the compiler has stopped and its stdio is closed.
  const closed = new Promise((resolve) => child.once("close", resolve));
  let inputError;
  if (useStdin && child?.stdin) {
    child.stdin.on("error", (error) => {
      inputError = error;
      child.kill("SIGKILL");
    });
    child.stdin.end(payload);
  }
  let stdout;
  try {
    ({ stdout } = await execution);
  } catch (error) {
    if (signal.aborted) {
      throw Object.assign(
        new Error("The operation was aborted", { cause: signal.reason }),
        { name: "AbortError", code: "ABORT_ERR" },
      );
    }
    throw inputError ?? error;
  } finally {
    await closed;
    abort[Symbol.dispose]();
  }
  signal.throwIfAborted();
  if (inputError) throw inputError;
  return JSON.parse(stdout).diagnostics;
}

export async function checkDocumentationExampleTypes(
  root,
  files,
  resolveAdapters = false,
  signal,
) {
  const diagnostics = await compileInChild(
    root,
    {
      kind: "documentation",
      files,
      resolveAdapters,
    },
    signal,
  );
  if (typeof diagnostics !== "string") {
    throw new Error("Missing documentation example compiler diagnostics");
  }
  return diagnostics;
}

export async function checkVirtualTypeProbe(
  root,
  file,
  source,
  signal,
  monSQLize = false,
) {
  const diagnostics = await compileInChild(
    root,
    { kind: "virtual", file, source, monSQLize },
    signal,
  );
  if (
    !Array.isArray(diagnostics) ||
    !diagnostics.every((diagnostic) => typeof diagnostic === "string")
  ) {
    throw new Error("Missing virtual type probe compiler diagnostics");
  }
  return diagnostics;
}

export async function checkMcpConsumerTypesInChild(root, files, signal) {
  const diagnostics = await compileInChild(
    root,
    {
      kind: "mcp",
      files: [...files],
    },
    signal,
  );
  if (
    !Array.isArray(diagnostics) ||
    !diagnostics.every(
      (item) =>
        item && Number.isInteger(item.code) && typeof item.message === "string",
    )
  ) {
    throw new Error("Missing MCP consumer compiler diagnostics");
  }
  return diagnostics;
}

function documentationDiagnostics(ts, root, { files, resolveAdapters }) {
  const config = ts.readConfigFile(
    path.join(root, "tsconfig.json"),
    ts.sys.readFile,
  );
  const converted = ts.convertCompilerOptionsFromJson(
    config.config.compilerOptions,
    root,
  );
  const program = ts.createProgram(files, {
    ...converted.options,
    rootDir: root,
    noEmit: true,
    declaration: false,
    skipLibCheck: true,
    baseUrl: root,
    paths: {
      // Match the package's public type entries. The framework build checks
      // the implementation once before these consumer examples run.
      vextjs: ["dist/index.d.ts"],
      ...(resolveAdapters && {
        "vextjs/adapters/*": ["dist/adapters/*/index.d.ts"],
      }),
    },
  });
  return ts.formatDiagnosticsWithColorAndContext(
    ts.getPreEmitDiagnostics(program),
    {
      getCurrentDirectory: () => root,
      getCanonicalFileName: (name) => name,
      getNewLine: () => "\n",
    },
  );
}

function virtualDiagnostics(ts, root, { file, source, monSQLize }) {
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: monSQLize,
    types: ["node"],
  };
  const entryFile = path.normalize(path.join(root, file));
  const host = ts.createCompilerHost(options, true);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const isProbe = (fileName) => path.normalize(fileName) === entryFile;
  host.fileExists = (fileName) => isProbe(fileName) || fileExists(fileName);
  host.readFile = (fileName) =>
    isProbe(fileName) ? source : readFile(fileName);
  host.getSourceFile = (fileName, languageVersion) => {
    const text = host.readFile(fileName);
    return text === undefined
      ? undefined
      : ts.createSourceFile(fileName, text, languageVersion, true);
  };

  const program = ts.createProgram([entryFile], options, host);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((diagnostic) => {
      if (!diagnostic.file) return false;
      const fileName = diagnostic.file.fileName;
      return (
        isProbe(fileName) ||
        (monSQLize &&
          diagnostic.code === 2430 &&
          path
            .normalize(fileName)
            .endsWith(path.normalize("src/lib/plugins/monsqlize/types.ts")))
      );
    })
    .map((diagnostic) => {
      const message = ts.flattenDiagnosticMessageText(
        diagnostic.messageText,
        "\n",
      );
      if (diagnostic.start === undefined) return message;
      const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(
        diagnostic.start,
      );
      return `${diagnostic.file.fileName}:${line + 1}:${character + 1} ${message}`;
    });
}

async function mcpDiagnostics(ts, _root, { files }) {
  const { compileMcpConsumerTypes } =
    await import("./mcp-consumer-program.mjs");
  function project(diagnostic) {
    return {
      code: diagnostic.code,
      category: diagnostic.category,
      fileName: diagnostic.file?.fileName,
      start: diagnostic.start,
      length: diagnostic.length,
      messageText: diagnostic.messageText,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      relatedInformation: diagnostic.relatedInformation?.map(project),
    };
  }
  return compileMcpConsumerTypes(new Map(files)).map(project);
}

async function readPayload() {
  if (process.argv[3] !== undefined) return process.argv[3];
  // Virtual projects can exceed platform command-line argument limits.
  const chunks = [];
  for await (const chunk of process.stdin.setEncoding("utf8"))
    chunks.push(chunk);
  return chunks.join("");
}

if (process.argv[2] === compile) {
  const { default: ts } = await import("typescript");
  const input = JSON.parse(await readPayload());
  const check = {
    documentation: documentationDiagnostics,
    virtual: virtualDiagnostics,
    mcp: mcpDiagnostics,
  }[input.kind];
  const diagnostics = await check(ts, process.cwd(), input);
  process.stdout.write(JSON.stringify({ diagnostics }));
}
