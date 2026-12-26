import type { PartialMessage, PartialNote, Plugin } from "esbuild";
import type { ErrorLabel } from "oxc-parser";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import MagicString from "magic-string";
import {
  assertPathInside,
  assertRealPathInside,
  isPathInside,
} from "../path-boundary.js";
import {
  parseSourceSyntax,
  SourceSyntaxError,
  walkSourceSyntax,
  type SyntaxNode,
} from "../source-syntax.js";

const MODULE_EXTENSION = /\.(?:ts|mts|cts|js|mjs|cjs)$/iu;

// Oxc offsets index the JS string. esbuild columns and lengths count UTF-8 bytes.
function sourceLocation(
  file: string,
  source: string,
  { start, end }: ErrorLabel,
) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  )
    return;
  const lines = source.slice(0, start).split(/\r\n|[\r\n\u2028\u2029]/u);
  const prefix = lines[lines.length - 1]!;
  const rest = source.slice(start).split(/[\r\n\u2028\u2029]/u, 1)[0]!;
  return {
    file,
    line: lines.length,
    column: Buffer.byteLength(prefix),
    length: Buffer.byteLength(rest.slice(0, end - start)),
    lineText: prefix + rest,
  };
}

function syntaxMessage(
  file: string,
  source: string,
  error: SourceSyntaxError,
): PartialMessage {
  const { labels, message, helpMessage } = error.diagnostic;
  const location = labels[0] && sourceLocation(file, source, labels[0]);
  const notes: PartialNote[] = [];
  for (const [index, label] of labels.entries()) {
    if (label.message)
      notes.push({
        text: label.message,
        location: index ? sourceLocation(file, source, label) : undefined,
      });
  }
  if (helpMessage) notes.push({ text: helpMessage });
  return {
    text: location ? message : `${file}: ${message}`,
    location,
    notes,
    detail: error,
  };
}

function isStaticString(node: SyntaxNode): boolean {
  return (
    (node.type === "Literal" && typeof node.value === "string") ||
    (node.type === "TemplateLiteral" && node.expressions.length === 0) ||
    (node.type === "BinaryExpression" &&
      node.operator === "+" &&
      isStaticString(node.left) &&
      isStaticString(node.right))
  );
}

/** 逐文件输出的动态路径由Node运行时解析，不让esbuild按尚不存在的.js源码枚举glob。 */
function preserveRuntimeImports(
  filename: string,
  source: string,
  scoped = false,
): string {
  const edited = new MagicString(source);
  const syntax = parseSourceSyntax(filename, source);
  if (scoped) {
    // shebang 必须仍在首行；位置取自共享 AST，避免二次解析和文本猜测。
    const start = syntax.hashbang?.end ?? 0;
    edited.appendLeft(
      start,
      `${start ? "\n" : ""}import "vext:dependency-scope";\n`,
    );
  }
  walkSourceSyntax(syntax, (node) => {
    const argument =
      node.type === "ImportExpression"
        ? node.source
        : node.type === "CallExpression" &&
            node.callee.type === "Identifier" &&
            node.callee.name === "require"
          ? node.arguments[0]
          : undefined;
    if (
      !argument ||
      !["BinaryExpression", "TemplateLiteral"].includes(argument.type) ||
      isStaticString(argument)
    )
      return;
    // 参数表达式仍在原词法作用域求值；包装函数只返回原值，不修改动态路径。
    edited.appendRight(argument.start, "((__vext_path) => __vext_path)(");
    edited.appendLeft(argument.end, ")");
  });
  if (!edited.hasChanged()) return source;
  const map = edited.generateMap({
    source: filename,
    includeContent: true,
    hires: true,
  });
  return `${edited.toString()}\n//# sourceMappingURL=${map.toUrl()}`;
}

/** 后端始终逐文件输出 CJS；引用映射必须与源文件的产物映射一致。 */
export function backendOutputPath(sourcePath: string): string {
  return sourcePath.replace(MODULE_EXTENSION, ".js");
}

/**
 * 借用 esbuild 的模块/tsconfig 解析，不把相邻模块合并到入口中。
 * 每个模块保持独立 require.cache 身份，使全量和增量重载使用相同路径。
 */
export function createBackendModulePlugin(
  srcDir: string,
  entryPoints: readonly string[],
  dependencyScope?: string,
  readValidatedSource?: (file: string) => string | undefined,
): Plugin {
  const outputs = new Map<string, string>();
  const resolving = Symbol("vext-backend-resolve");
  return {
    name: "vext-backend-modules",
    setup(build) {
      if (dependencyScope) {
        build.onResolve({ filter: /^vext:dependency-scope$/ }, (args) => ({
          path: args.importer,
          namespace: "vext-dependency-scope",
        }));
        build.onLoad(
          { filter: /.*/, namespace: "vext-dependency-scope" },
          (args) => {
            const output = path.resolve(
              build.initialOptions.outdir!,
              path.relative(srcDir, args.path),
            );
            let scope = path
              .relative(path.dirname(output), dependencyScope)
              .replaceAll("\\", "/");
            if (!scope.startsWith("./") && !scope.startsWith("../"))
              scope = `./${scope}`;
            // 虚拟 ESM 的副作用先于用户依赖执行；esbuild 负责标识符隔离及 sourcemap。
            return {
              contents: `import bind from ${JSON.stringify(scope)}; bind(module); export {};`,
              loader: "js",
            };
          },
        );
        build.onResolve(
          { filter: /.*/, namespace: "vext-dependency-scope" },
          (args) => ({
            path: args.path,
            external: true,
          }),
        );
      }
      build.onLoad({ filter: /\.(?:ts|mts|cts|js|mjs|cjs)$/i }, (args) => {
        const source =
          readValidatedSource?.(args.path) ?? readFileSync(args.path, "utf8");
        try {
          return {
            contents: preserveRuntimeImports(
              args.path,
              source,
              dependencyScope !== undefined,
            ),
            loader: /\.(?:ts|mts|cts)$/iu.test(args.path) ? "ts" : "js",
            resolveDir: path.dirname(args.path),
          };
        } catch (error) {
          if (!(error instanceof SourceSyntaxError)) throw error;
          return { errors: [syntaxMessage(args.path, source, error)] };
        }
      });
      const outputOwners = new Map<string, string>();
      for (const entry of entryPoints) {
        const source = assertPathInside(
          srcDir,
          path.resolve(srcDir, entry),
          "backend source",
        );
        assertRealPathInside(srcDir, source, "backend source");
        const output = backendOutputPath(source);
        const key =
          process.platform === "win32" ? output.toLowerCase() : output;
        const previous = outputOwners.get(key);
        if (previous && previous !== source) {
          throw new Error(
            `[vextjs] Backend output collision: ${previous} and ${source} produce ${output}`,
          );
        }
        outputOwners.set(key, source);
        outputs.set(realpathSync(source), output);
      }

      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.kind === "entry-point" || args.pluginData === resolving)
          return;
        const resolved = await build.resolve(args.path, {
          kind: args.kind,
          importer: args.importer,
          namespace: args.namespace,
          resolveDir: args.resolveDir,
          with: args.with,
          pluginData: resolving,
        });
        // 原生解析器知道该require是否处于try/catch；由它判定可选缺失或真正编译错误。
        if (resolved.errors.length > 0) return;
        if (resolved.external) return resolved;
        if (
          resolved.path.endsWith(".json") &&
          !isPathInside(srcDir, resolved.path)
        ) {
          const root = path.dirname(srcDir);
          assertPathInside(root, resolved.path, "backend runtime resource");
          assertRealPathInside(root, resolved.path, "backend runtime resource");
          const outDir = build.initialOptions.outdir;
          if (!outDir)
            throw new Error(
              "[vextjs] Backend resource mapping requires an output directory.",
            );
          const importerOutput = path.resolve(
            outDir,
            path.relative(srcDir, args.importer),
          );
          let resource = path
            .relative(path.dirname(importerOutput), resolved.path)
            .replaceAll("\\", "/");
          if (!resource.startsWith(".")) resource = `./${resource}`;
          return { path: resource, external: true };
        }
        assertPathInside(srcDir, resolved.path, "backend import source");
        assertRealPathInside(srcDir, resolved.path, "backend import source");
        const output = outputs.get(realpathSync(resolved.path));
        if (!output) {
          throw new Error(
            `[vextjs] Unsupported backend import ${args.path}: ${resolved.path} is excluded or has no independent backend output. Check frontend, source-role, and module-extension settings.`,
          );
        }
        let relative = path
          .relative(path.dirname(args.importer), output)
          .replaceAll("\\", "/");
        if (!relative.startsWith("./") && !relative.startsWith("../")) {
          relative = `./${relative}`;
        }
        return { path: relative, external: true, warnings: resolved.warnings };
      });
    },
  };
}
