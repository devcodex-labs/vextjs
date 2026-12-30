import path from "node:path";
import type * as esbuild from "esbuild";
import type { ArtifactDraft } from "../../lib/project/artifact-draft.js";

type Build = esbuild.BuildOptions & { write: false; metafile: true };
type Resolve = Parameters<esbuild.PluginBuild["onResolve"]>;
type Load = Parameters<esbuild.PluginBuild["onLoad"]>;

interface Binding {
  entry: string;
  draft: ArtifactDraft;
  resolve: Resolve[];
  load: Load[];
}

interface Slot {
  signature: string;
  context: esbuild.BuildContext<Build>;
  bind(options: Build, entry: string, draft: ArtifactDraft): void;
  clear(): void;
}

/** A context sees only the draft bound for its current, serialized rebuild. */
export class DevBuildContexts {
  private readonly slots = new Map<"browser" | "server", Slot>();

  async build(
    kind: "browser" | "server",
    options: Build,
    entry: string,
    draft: ArtifactDraft,
    signal?: AbortSignal,
  ): Promise<esbuild.BuildResult<Build>> {
    signal?.throwIfAborted();
    const stable = path.join(
      path.dirname(path.dirname(entry)),
      "active",
      path.basename(entry),
    );
    const outfile = options.outfile;
    const activeOut = outfile
      ? path.join(path.dirname(outfile), "active.cjs")
      : undefined;
    const { plugins = [], ...settings } = {
      ...options,
      entryPoints: [stable],
      ...(activeOut ? { outfile: activeOut } : {}),
    };
    const signature = JSON.stringify(settings);
    let slot = this.slots.get(kind);
    if (slot?.signature !== signature) {
      await slot?.context.dispose();
      this.slots.delete(kind);
      slot = await this.create(stable, settings, signature);
      this.slots.set(kind, slot);
    }
    signal?.throwIfAborted();
    slot.bind({ ...settings, plugins }, entry, draft);
    const context = slot.context;
    let cancellation: Promise<void> | undefined;
    const cancel = () => {
      cancellation ??= context.cancel();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      signal?.throwIfAborted();
      const result = await context.rebuild();
      signal?.throwIfAborted();
      const outputs = Object.fromEntries(
        Object.entries(result.metafile.outputs).map(([file, output]) => [
          outfile &&
          activeOut &&
          (path.resolve(file) === activeOut ||
            path.resolve(file) === activeOut + ".map")
            ? path.relative(
                process.cwd(),
                outfile + (file.endsWith(".map") ? ".map" : ""),
              )
            : file,
          output.entryPoint && path.resolve(output.entryPoint) === stable
            ? { ...output, entryPoint: path.relative(process.cwd(), entry) }
            : output,
        ]),
      );
      return {
        ...result,
        metafile: { ...result.metafile, outputs },
        outputFiles: result.outputFiles.map((file) => {
          if (!outfile || !activeOut) return file;
          if (file.path === activeOut + ".map")
            return { ...file, path: outfile + ".map" };
          if (file.path !== activeOut) return file;
          const text = file.text.replace(
            /(\/\/# sourceMappingURL=)active\.cjs\.map/g,
            (_, prefix: string) => prefix + path.basename(outfile) + ".map",
          );
          return { ...file, path: outfile, contents: Buffer.from(text), text };
        }),
      };
    } finally {
      signal?.removeEventListener("abort", cancel);
      await cancellation;
      slot.clear();
    }
  }

  async close(): Promise<void> {
    const slots = [...this.slots.values()];
    this.slots.clear();
    await Promise.all(slots.map(({ context }) => context.dispose()));
  }

  private async create(
    stable: string,
    settings: Build,
    signature: string,
  ): Promise<Slot> {
    let binding: Binding | undefined;
    let host!: esbuild.PluginBuild;
    const { context } = await import("esbuild");
    const compiler = await context({
      ...settings,
      plugins: [
        {
          name: "vext-dev-current-draft",
          setup(build) {
            host = build;
            build.onResolve({ filter: /.*/ }, async (args) => {
              if (args.kind === "entry-point" && args.path === stable)
                return { path: stable };
              const current =
                binding && args.importer === stable
                  ? { ...args, importer: binding.entry }
                  : args;
              for (const [rule, callback] of binding?.resolve ?? []) {
                if (
                  (rule.namespace && rule.namespace !== current.namespace) ||
                  !rule.filter.test(current.path)
                )
                  continue;
                const result = await callback(current);
                if (result) return result;
              }
            });
            build.onLoad({ filter: /.*/ }, async (args) => {
              if (!binding)
                throw new Error("[vext dev] Build callback outside its draft.");
              if (args.path === stable) {
                return {
                  contents: binding.draft.read(binding.entry),
                  resolveDir: path.dirname(binding.entry),
                  loader: binding.entry.endsWith(".tsx") ? "tsx" : "ts",
                };
              }
              for (const [rule, callback] of binding.load) {
                if (
                  (rule.namespace && rule.namespace !== args.namespace) ||
                  !rule.filter.test(args.path)
                )
                  continue;
                const result = await callback(args);
                if (result) return result;
              }
            });
          },
        },
      ],
    });
    return {
      signature,
      context: compiler,
      bind(options, entry, draft) {
        const current: Binding = { entry, draft, resolve: [], load: [] };
        for (const plugin of options.plugins ?? []) {
          plugin.setup({
            ...host,
            initialOptions: options,
            onResolve: (...args) => {
              current.resolve.push(args);
            },
            onLoad: (...args) => {
              current.load.push(args);
            },
          });
        }
        binding = current;
      },
      clear() {
        binding = undefined;
      },
    };
  }
}
