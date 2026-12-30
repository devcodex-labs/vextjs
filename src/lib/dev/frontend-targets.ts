import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { VextRenderOptions } from "../../types/response.js";
import type { ResolvedVextFrontendConfig } from "../../frontend/contract/types.js";
import {
  resolveLayoutIds,
  type DevFrontendRenderSource,
  type FrontendRendererAssets,
} from "../../frontend/runtime/renderer.js";
import type { FrontendRegistryEntries } from "../../frontend/tooling/render-registry-writer.js";
import type {
  BuildFrontendClientResult,
  DevFrontendBrowserRuntime,
  DevFrontendGeneration,
  DevFrontendMetadata,
  DevFrontendTargetArtifacts,
} from "../../frontend/tooling/client-build-compiler.js";
import type { ProjectOwner } from "../project/owner.js";
import type { ArtifactCandidate } from "../project/artifact-transaction.js";
import { isPathInside } from "../path-boundary.js";
import { classifyChange } from "./change-classifier.js";
import { frontendInputPath } from "./frontend-inputs.js";
import type { DevOperationQueue } from "./operation-queue.js";
import { buildDevFrontendGeneration } from "./frontend-client-build.js";
import { DevBuildContexts } from "../../frontend/tooling/dev-build-contexts.js";
import type { DevRouteManifestPayload } from "./route-manifest.js";
import type { DevBrowserTargetVersion } from "../../frontend/runtime/dev-events.js";
import { HttpError } from "../../types/errors.js";
import { readDevPreflightFingerprint } from "./watch-snapshot.js";
import type { FileChangeInfo } from "./file-watcher.js";
import {
  measureDevAssetCompression,
  type AssetCompression,
  type MeasureAssetCompression,
} from "../../frontend/tooling/size-report.js";

interface Target {
  id: string;
  page: string;
  layout?: VextRenderOptions["layout"];
  entries: FrontendRegistryEntries;
}

interface ReadyTarget {
  target: Target;
  artifacts: DevFrontendTargetArtifacts;
}

interface StagedFrontend {
  revision: number;
  registry: FrontendRegistryEntries;
  ready: Map<string, ReadyTarget>;
  runtime?: DevFrontendBrowserRuntime;
  changed: Set<string>;
  rebuilt: Set<string>;
  deferred: Target[];
  approval?: string;
  retire: boolean;
}

const RETIRED_ASSET_TTL_MS = 60_000;
const MAX_RETIRED_ASSETS = 256;
const MAX_RETIRED_BYTES = 16 * 1024 * 1024;

interface RetiredAsset {
  file: ArtifactCandidate;
  expires: number;
}

export class DevFrontendBuildError extends Error {
  constructor(
    cause: unknown,
    readonly target: DevBrowserTargetVersion,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/** Explicit entries keep their existing bundling and mount semantics. */
export function supportsDevFrontendTargets(
  config: ResolvedVextFrontendConfig,
): boolean {
  return (
    config.enabled &&
    // This explicit strategy can throw through the caller's synchronous
    // render() catch block. The original renderer must remain available.
    config.render.fallback !== "error" &&
    config.entry ===
      path.join(
        config.projectRoot,
        ".vext/generated/frontend/browser-entry.tsx",
      ) &&
    config.build.client.splitting &&
    config.build.client.entryNames === "[name]-[hash]" &&
    !config.deploy.assetBaseUrl &&
    [config.build.client.chunkNames, config.build.client.assetNames].every(
      (name) => name.includes("[hash]"),
    )
  );
}

/** One Worker owns the published targets. Request data stays in the renderer. */
export class DevFrontendTargets implements DevFrontendRenderSource {
  private readonly buildId = randomUUID();
  private readonly ready = new Map<string, ReadyTarget>();
  private readonly contexts = new DevBuildContexts();
  private readonly inFlight = new Map<
    string,
    Promise<FrontendRendererAssets>
  >();
  private registry!: FrontendRegistryEntries;
  private metadataSnapshot!: DevFrontendMetadata;
  private browserRuntime?: DevFrontendBrowserRuntime;
  private revision = 0;
  private readonly unapproved = new Set<string>();
  private readonly removed = new Set<string>();
  private revoked = new Set<string>();
  private readonly withdrawnPaths = new Set<string>();
  private retired = new Map<string, RetiredAsset>();
  private retirementTimer?: ReturnType<typeof setTimeout>;
  private readonly measurements = new Map<string, Promise<AssetCompression>>();
  private contractDigest?: string;
  private readonly pendingDependencies = new Map<
    string,
    { page: string; paths: Set<string> }
  >();

  invalidate(generation: number, files: readonly FileChangeInfo[]): void {
    if (generation <= this.revision) return;
    this.revision = generation;
    for (const file of files) {
      const source = path.resolve(this.config.projectRoot, file.path);
      this.unapproved.add(source);
      if (file.type === "delete") this.removed.add(source);
    }
    if (
      this.removed.size ||
      files.some(
        (file) =>
          !isPathInside(
            this.config.root,
            path.resolve(this.config.projectRoot, file.path),
          ),
      )
    ) {
      for (const name of this.retired.keys()) this.revoked.add(name);
    }
    if (this.removed.size) {
      const unaffected = new Set(this.browserRuntime?.publicFiles);
      for (const entry of this.ready.values()) {
        if (this.isAvailable(entry))
          for (const name of entry.artifacts.publicFiles) unaffected.add(name);
      }
      for (const entry of this.ready.values()) {
        if (!this.isAvailable(entry))
          for (const name of entry.artifacts.publicFiles) {
            if (!unaffected.has(name)) this.revoked.add(name);
          }
      }
    }
    this.withdrawPrerenders(
      files.some(({ path: file }) => classifyChange(file).action === "cold"),
    );
  }

  private withdrawPrerenders(cold: boolean): void {
    const snapshot = this.metadataSnapshot;
    if (!snapshot) return;
    const removedPages = new Set(
      this.registry.pages
        .filter(({ file }) =>
          this.removed.has(path.resolve(this.config.projectRoot, file)),
        )
        .map(({ id }) => id),
    );
    for (const artifact of snapshot.prerenders) {
      if (
        !cold &&
        !removedPages.has(artifact.page) &&
        (!artifact.routeSource || !this.unapproved.has(artifact.routeSource))
      )
        continue;
      this.withdrawnPaths.add(artifact.routePath);
      this.revoked.add(artifact.html);
      if (artifact.data) this.revoked.add(artifact.data);
    }
    // The committed sitemap can still advertise a withdrawn route until a new
    // generation commits. Keep unrelated HTML and page data available.
    if (this.withdrawnPaths.size)
      for (const file of snapshot.sitemapFiles) this.revoked.add(file);
  }

  private assertCurrent(revision: number): void {
    if (revision !== this.revision)
      throw new Error("[vext dev] Frontend input changed during preparation.");
  }

  private async assertApproved(
    revision: number,
    approval: string | undefined,
  ): Promise<void> {
    this.assertCurrent(revision);
    if (
      approval &&
      approval !== (await readDevPreflightFingerprint(this.config.projectRoot))
    )
      throw new HttpError(503, "Frontend inputs changed after dev preflight.");
    this.assertCurrent(revision);
  }

  constructor(
    private readonly owner: ProjectOwner,
    private readonly operations: DevOperationQueue,
    private readonly config: ResolvedVextFrontendConfig,
    private readonly explicitStaticAuth: boolean,
    private readonly log: (message: string) => void,
    private approval?: string,
    private readonly observeDependencies?: (
      inputs: { path: string; digest: string | null }[],
      signal: AbortSignal,
    ) => Promise<void>,
    private readonly retainDependencies?: (paths: string[]) => Promise<void>,
  ) {}

  get metadata(): FrontendRendererAssets {
    return this.metadataSnapshot;
  }

  isPublicFile(relative: string): boolean {
    const retired = this.retired.get(relative);
    return (
      !this.revoked.has(relative) && (!retired || retired.expires > Date.now())
    );
  }

  isPrerenderWithdrawn(pathname: string): boolean {
    return this.withdrawnPaths.has(pathname.replace(/\/+$/u, "") || "/");
  }

  versions(selection?: ReadonlySet<string>): DevBrowserTargetVersion[] {
    return [...this.ready.values()]
      .filter(({ target }) => !selection || selection.has(target.id))
      .map(({ target, artifacts }) => {
        const route = artifacts.routes.find(
          (item) => item.page === target.page,
        );
        return {
          page: target.page,
          layouts: target.entries.layouts.map((entry) => entry.id),
          templateVersion: artifacts.assets.devTemplateVersion,
          assets: [
            ...new Set([
              ...(route?.scripts ?? []),
              ...(route?.styles ?? []),
              ...(route?.assets ?? []),
              ...(route?.externalScripts ?? []),
            ]),
          ],
        };
      });
  }

  async close(): Promise<void> {
    clearTimeout(this.retirementTimer);
    this.retired.clear();
    await this.contexts.close();
    this.ready.clear();
    this.inFlight.clear();
    this.pendingDependencies.clear();
    this.browserRuntime = undefined;
    this.measurements.clear();
  }

  async start(signal?: AbortSignal): Promise<BuildFrontendClientResult> {
    const registry = await this.scan();
    const revision = this.revision;
    const result = await this.build(
      {
        buildId: this.buildId,
        registry,
        retained: [],
        assertCurrent: () => this.assertApproved(revision, this.approval),
      },
      signal,
    );
    this.registry = registry;
    this.metadataSnapshot = result.devMetadata!;
    this.contractDigest = result.devContractDigest;
    await this.prepareStatic(
      result,
      registry,
      signal ?? this.operations.signal,
    );
    return result;
  }

  resolve(
    page: string,
    layout?: VextRenderOptions["layout"],
    beforePrepare?: () => void,
  ): FrontendRendererAssets | Promise<FrontendRendererAssets> {
    const target = this.select(page, layout, this.registry);
    const ready = this.ready.get(target.id);
    if (ready && this.isAvailable(ready)) return ready.artifacts.assets;
    if (this.unapproved.size)
      throw new HttpError(
        503,
        "Frontend inputs are waiting for dev preflight.",
      );
    beforePrepare?.();
    const active = this.inFlight.get(target.id);
    if (active) return active;
    const revision = this.revision;
    const task = this.operations.run(async (signal) => {
      this.assertCurrent(revision);
      if (this.unapproved.size)
        throw new HttpError(
          503,
          "Frontend inputs are waiting for dev preflight.",
        );
      const current = this.select(page, layout, this.registry);
      return (
        this.ready.get(current.id)?.artifacts.assets ??
        (await this.prepare(current, this.registry, signal, revision)).artifacts
          .assets
      );
    });
    this.inFlight.set(target.id, task);
    void task
      .finally(() => {
        if (this.inFlight.get(target.id) === task)
          this.inFlight.delete(target.id);
      })
      .catch(() => {});
    return task;
  }

  peek(
    page: string,
    layout?: VextRenderOptions["layout"],
  ): FrontendRendererAssets | undefined {
    if (!this.hasPage(this.registry, page)) return;
    const ready = this.ready.get(this.select(page, layout, this.registry).id);
    return ready && this.isAvailable(ready)
      ? ready.artifacts.assets
      : undefined;
  }

  private isAvailable({ target, artifacts }: ReadyTarget): boolean {
    return (
      ![
        ...target.entries.pages,
        ...target.entries.errorPages,
        ...target.entries.layouts,
      ].some(({ file }) =>
        this.removed.has(path.resolve(this.config.projectRoot, file)),
      ) && !artifacts.inputs.some((file) => this.removed.has(file))
    );
  }

  async stageRefresh(
    files: readonly string[],
    signal: AbortSignal,
    generation = this.revision,
    backend = false,
    approval = this.approval,
  ): Promise<StagedFrontend> {
    await this.assertApproved(generation, approval);
    const registry = await this.scan();
    const changed = new Set(
      files.map((file) => path.resolve(this.config.projectRoot, file)),
    );
    const stage: StagedFrontend = {
      revision: generation,
      registry,
      ready: new Map(this.ready),
      runtime: this.browserRuntime,
      changed,
      rebuilt: new Set(),
      deferred: [],
      approval,
      retire: !backend && !this.removed.size,
    };
    if (
      !backend &&
      changed.size === 1 &&
      changed.has(this.config.indexHtml) &&
      frontendInputPath(this.config.projectRoot, this.config.indexHtml)
    ) {
      if (stage.ready.size) {
        const { readDevDocumentUpdate } =
          await import("../../frontend/tooling/client-build-compiler.js");
        const update = await readDevDocumentUpdate(this.config);
        for (const [id, entry] of stage.ready) {
          stage.ready.set(id, {
            target: entry.target,
            artifacts: update(entry.artifacts),
          });
          stage.rebuilt.add(id);
        }
      }
      return stage;
    }
    if (stage.runtime) {
      const { styleFiles, styleInputs } = stage.runtime;
      if (
        changed.has(this.config.styles.entry) ||
        styleInputs.some((file) => changed.has(file))
      ) {
        stage.runtime = undefined;
      } else if (this.config.styles.jscss.enabled && files.length) {
        const { scanJscssFiles } =
          await import("../../frontend/tooling/jscss-extractor.js");
        const current = await scanJscssFiles(this.config);
        if (JSON.stringify(current) !== JSON.stringify(styleFiles))
          stage.runtime = undefined;
      }
    }
    const affected: ReadyTarget[] = [];
    for (const entry of stage.ready.values()) {
      const { target, artifacts } = entry;
      if (!this.hasPage(registry, target.page)) {
        stage.ready.delete(target.id);
        continue;
      }
      const next = this.select(target.page, target.layout, registry);
      if (
        next.id !== target.id ||
        artifacts.inputs.some((file) => changed.has(file)) ||
        changed.has(this.config.indexHtml) ||
        stage.runtime !== this.browserRuntime ||
        JSON.stringify(next.entries.locales) !==
          JSON.stringify(target.entries.locales)
      ) {
        if (next.id !== target.id) stage.ready.delete(target.id);
        affected.push({ target: next, artifacts });
      }
    }
    for (const { target, artifacts } of affected) {
      if (backend && this.usesContract(artifacts)) {
        stage.deferred.push(target);
        continue;
      }
      await this.stageTarget(stage, target, signal);
    }
    return stage;
  }

  async publishRefresh(
    stage: StagedFrontend,
    signal: AbortSignal,
    routeManifest?: DevRouteManifestPayload,
  ): Promise<BuildFrontendClientResult> {
    this.assertCurrent(stage.revision);
    const candidate = this.generation(stage, routeManifest);
    const metadata = await this.build(
      { ...candidate, prepareOnly: true },
      signal,
    );
    if (routeManifest) {
      const contractChanged =
        metadata.devContractDigest !== this.contractDigest;
      const rebuild = new Map(
        stage.deferred.map((target) => [target.id, target]),
      );
      if (contractChanged) {
        for (const file of this.contractFiles()) stage.changed.add(file);
      }
      for (const { target, artifacts } of [...stage.ready.values()]) {
        if (!this.usesContract(artifacts)) continue;
        if (
          contractChanged ||
          (!stage.rebuilt.has(target.id) &&
            artifacts.inputs.some((file) => stage.changed.has(file)))
        ) {
          rebuild.set(
            target.id,
            this.select(target.page, target.layout, stage.registry),
          );
        }
      }
      // A preliminary build can discover an SDK import absent from the old target.
      for (const target of rebuild.values())
        await this.stageTarget(stage, target, signal, routeManifest);
    }
    for (const page of metadata.devStaticPages ?? []) {
      const target = this.select(page, undefined, stage.registry);
      if (!stage.ready.has(target.id))
        await this.stageTarget(stage, target, signal, routeManifest);
    }
    const retiring = stage.retire
      ? this.retiringAssets(stage)
      : new Map<string, RetiredAsset>();
    const result = await this.build(
      {
        ...this.generation(stage, routeManifest),
        retired: this.retiredCandidates(retiring),
        verify: [...stage.rebuilt].map(
          (id) => stage.ready.get(id)!.artifacts.fingerprints,
        ),
      },
      signal,
    );
    this.assertCurrent(stage.revision);
    const removedTargets = this.versions(
      new Set([...this.ready.keys()].filter((id) => !stage.ready.has(id))),
    ).map((target) => ({ ...target, assets: [], removed: true }));
    this.ready.clear();
    for (const [key, entry] of stage.ready) this.ready.set(key, entry);
    this.registry = stage.registry;
    this.browserRuntime = stage.runtime;
    this.contractDigest = result.devContractDigest;
    this.metadataSnapshot = result.devMetadata!;
    this.approval = stage.approval;
    this.unapproved.clear();
    this.removed.clear();
    this.revoked.clear();
    this.withdrawnPaths.clear();
    this.updateRetirement(retiring, result);
    await this.reconcileDependencies();
    result.devUpdates = [...this.versions(stage.rebuilt), ...removedTargets];
    return result;
  }

  private scan(): Promise<FrontendRegistryEntries> {
    return import("../../frontend/tooling/render-registry-writer.js").then(
      ({ scanFrontendRegistry }) =>
        scanFrontendRegistry({
          rootDir: this.config.projectRoot,
          config: this.config,
        }),
    );
  }

  private async prepareStatic(
    result: BuildFrontendClientResult,
    registry: FrontendRegistryEntries,
    signal: AbortSignal,
  ): Promise<void> {
    for (const page of result.devStaticPages ?? []) {
      const target = this.select(page, undefined, registry);
      if (!this.ready.has(target.id))
        await this.prepare(target, registry, signal);
    }
  }

  private hasPage(entries: FrontendRegistryEntries, page: string): boolean {
    return (
      entries.pages.some((entry) => entry.id === page) ||
      entries.errorPages.some((entry) => entry.id === page)
    );
  }

  private select(
    page: string,
    layout: VextRenderOptions["layout"],
    registry: FrontendRegistryEntries,
  ): Target {
    if (!this.hasPage(registry, page))
      throw new Error(
        `[vextjs] frontend page "${page}" was not found in render-manifest.json.`,
      );
    const ids = resolveLayoutIds(
      registry,
      page,
      layout ?? this.config.render.layout,
    );
    const layouts = ids.map(
      (id) => registry.layouts.find((entry) => entry.id === id)!,
    );
    const entries = {
      ...registry,
      pages: registry.pages.filter((entry) => entry.id === page),
      errorPages: registry.errorPages.filter((entry) => entry.id === page),
      layouts,
    };
    const id = createHash("sha256")
      .update(
        JSON.stringify([page, entries.pages, entries.errorPages, layouts]),
      )
      .digest("hex")
      .slice(0, 24);
    return { id, page, layout, entries };
  }

  private async prepare(
    target: Target,
    registry: FrontendRegistryEntries,
    signal: AbortSignal,
    revision = this.revision,
  ) {
    await this.assertApproved(revision, this.approval);
    const retained = [...this.ready.values()]
      .filter(({ target: previous }) => previous.id !== target.id)
      .map(({ artifacts }) => artifacts);
    const retiring = this.liveRetirement();
    const result = await this.build(
      {
        buildId: this.buildId,
        registry,
        target,
        retained,
        retired: this.retiredCandidates(retiring),
        browserRuntime: this.browserRuntime,
        assertCurrent: () => this.assertApproved(revision, this.approval),
      },
      signal,
    );
    this.assertCurrent(revision);
    const artifacts = result.devTarget!;
    this.browserRuntime = result.devBrowserRuntime;
    this.ready.set(target.id, { target, artifacts });
    this.metadataSnapshot = result.devMetadata!;
    this.updateRetirement(retiring, result);
    await this.reconcileDependencies();
    this.log(`[vext dev] prepared frontend target ${target.page} ${target.id}`);
    return { result, artifacts };
  }

  private usesContract(artifacts: DevFrontendTargetArtifacts): boolean {
    return this.contractFiles().some((file) => artifacts.inputs.includes(file));
  }

  private contractFiles(): string[] {
    return [
      "api.generated.ts",
      "client-contract.json",
      "route-contract.json",
    ].map((name) => path.join(this.config.outDir, name));
  }

  private liveRetirement(): Map<string, RetiredAsset> {
    return new Map(
      [...this.retired].filter(([name]) => this.isPublicFile(name)),
    );
  }

  private retiringAssets(stage: StagedFrontend): Map<string, RetiredAsset> {
    const current = new Set(stage.runtime?.publicFiles);
    for (const { artifacts } of stage.ready.values()) {
      for (const name of artifacts.publicFiles) current.add(name);
    }
    const retired = new Map<string, RetiredAsset>();
    const expires = Date.now() + RETIRED_ASSET_TTL_MS;
    const directory = path.resolve(
      this.config.outDir,
      this.config.build.client.assetsDir,
    );
    for (const { target, artifacts } of this.ready.values()) {
      if (
        !this.isAvailable({ target, artifacts }) ||
        !this.hasPage(stage.registry, target.page)
      )
        continue;
      const emitted = new Set(artifacts.publicFiles);
      for (const file of artifacts.files) {
        const name = path
          .relative(this.config.outDir, file.path)
          .replaceAll("\\", "/");
        if (
          emitted.has(name) &&
          !current.has(name) &&
          isPathInside(directory, file.path) &&
          /[A-Z0-9]{8}\.[a-z0-9]+(?:\.map)?$/u.test(name)
        ) {
          retired.set(name, { file, expires });
        }
      }
    }
    for (const [name, entry] of this.liveRetirement()) {
      if (!current.has(name) && !retired.has(name)) retired.set(name, entry);
    }
    const bounded = new Map<string, RetiredAsset>();
    let bytes = 0;
    for (const [name, entry] of retired) {
      const length = Buffer.byteLength(entry.file.contents);
      if (
        bytes + length > MAX_RETIRED_BYTES ||
        bounded.size >= MAX_RETIRED_ASSETS
      )
        continue;
      bytes += length;
      bounded.set(name, entry);
    }
    return bounded;
  }

  private retiredCandidates(retired: ReadonlyMap<string, RetiredAsset>) {
    return new Map([...retired].map(([name, { file }]) => [name, file]));
  }

  private updateRetirement(
    retired: Map<string, RetiredAsset>,
    result: BuildFrontendClientResult,
  ): void {
    this.retired = new Map(
      [...retired].filter(([name]) => result.devRetiredFiles?.has(name)),
    );
    clearTimeout(this.retirementTimer);
    if (!this.retired.size) return;
    const due = Math.min(
      ...[...this.retired.values()].map((asset) => asset.expires),
    );
    this.retirementTimer = setTimeout(
      () => {
        void this.operations
          .run(async (signal) => {
            if (this.unapproved.size) return;
            const revision = this.revision;
            const retiring = this.liveRetirement();
            const pruned = await this.build(
              {
                buildId: this.buildId,
                registry: this.registry,
                browserRuntime: this.browserRuntime,
                retained: [...this.ready.values()].map(
                  ({ artifacts }) => artifacts,
                ),
                retired: this.retiredCandidates(retiring),
                assertCurrent: () =>
                  this.assertApproved(revision, this.approval),
              },
              signal,
            );
            this.metadataSnapshot = pruned.devMetadata!;
            this.updateRetirement(retiring, pruned);
          })
          .catch((error: unknown) => {
            if (!this.operations.signal.aborted)
              this.log(
                `[vext dev] Retired frontend asset cleanup deferred: ${String(error)}`,
              );
          });
      },
      Math.max(1, due - Date.now()),
    );
    this.retirementTimer.unref();
  }

  private generation(
    stage: StagedFrontend,
    routeManifest?: DevRouteManifestPayload,
  ): DevFrontendGeneration {
    return {
      buildId: this.buildId,
      registry: stage.registry,
      retained: [...stage.ready.values()].map(({ artifacts }) => artifacts),
      browserRuntime: stage.runtime,
      changedFiles: stage.changed,
      routeManifest,
      assertCurrent: () => this.assertApproved(stage.revision, stage.approval),
    };
  }

  private async stageTarget(
    stage: StagedFrontend,
    target: Target,
    signal: AbortSignal,
    routeManifest?: DevRouteManifestPayload,
  ): Promise<void> {
    const generation = this.generation(stage, routeManifest);
    const result = await this.build(
      {
        ...generation,
        target,
        prepareOnly: true,
        retained: [...stage.ready.values()]
          .filter((entry) => entry.target.id !== target.id)
          .map(({ artifacts }) => artifacts),
      },
      signal,
    ).catch((cause: unknown) => {
      signal.throwIfAborted();
      throw new DevFrontendBuildError(cause, {
        page: target.page,
        layouts: target.entries.layouts.map(({ id }) => id),
        assets: [],
      });
    });
    stage.runtime = result.devBrowserRuntime;
    stage.ready.set(target.id, { target, artifacts: result.devTarget! });
    stage.rebuilt.add(target.id);
  }

  private build(generation: DevFrontendGeneration, signal?: AbortSignal) {
    const revision = this.revision;
    return this.owner.run(() =>
      buildDevFrontendGeneration(
        this.config,
        {
          ...generation,
          assertRevision: () => this.assertCurrent(revision),
          contexts: this.contexts,
          measureAsset: this.measureAsset,
          observeInputs:
            generation.target && this.observeDependencies
              ? async (fingerprints) => {
                  const { id, entries } = generation.target!;
                  const page = (entries.pages[0] ?? entries.errorPages[0])!.id;
                  const inputs = this.extraInputs(fingerprints);
                  if (inputs.length) {
                    const pending = this.pendingDependencies.get(id) ?? {
                      page,
                      paths: new Set<string>(),
                    };
                    for (const input of inputs) pending.paths.add(input.path);
                    this.pendingDependencies.set(id, pending);
                    await this.observeDependencies!(
                      inputs,
                      signal ?? this.operations.signal,
                    );
                  }
                }
              : undefined,
        },
        this.explicitStaticAuth,
        signal,
      ),
    );
  }

  private extraInputs(fingerprints: ReadonlyMap<string, string | null>) {
    return [...fingerprints].flatMap(([file, digest]) => {
      const relative = this.extraInputPath(file);
      return relative ? [{ path: relative, digest }] : [];
    });
  }

  private extraInputPath(file: string): string | undefined {
    const relative = frontendInputPath(this.config.projectRoot, file);
    return relative && classifyChange(relative).action === "ignore"
      ? relative
      : undefined;
  }

  private async reconcileDependencies(): Promise<void> {
    if (!this.retainDependencies) return;
    const paths = new Set<string>();
    for (const [id, { artifacts }] of this.ready) {
      this.pendingDependencies.delete(id);
      for (const input of artifacts.inputs) {
        const file = this.extraInputPath(input);
        if (file) paths.add(file);
      }
    }
    for (const [id, failure] of this.pendingDependencies) {
      if (!this.hasPage(this.registry, failure.page))
        this.pendingDependencies.delete(id);
      else for (const file of failure.paths) paths.add(file);
    }
    await this.retainDependencies([...paths]).catch((error: unknown) => {
      if (!this.operations.signal.aborted)
        this.log(
          `[vext dev] Frontend watch cleanup deferred: ${String(error)}`,
        );
    });
  }

  private readonly measureAsset: MeasureAssetCompression = (read, digest) => {
    if (!digest) return measureDevAssetCompression(read);
    const previous = this.measurements.get(digest);
    if (previous) return previous;
    const work = measureDevAssetCompression(read);
    this.measurements.set(digest, work);
    if (this.measurements.size > 2048) {
      const oldest = this.measurements.keys().next();
      if (!oldest.done) this.measurements.delete(oldest.value);
    }
    void work.catch(() => {
      if (this.measurements.get(digest) === work)
        this.measurements.delete(digest);
    });
    return work;
  };
}
