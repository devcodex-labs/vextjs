import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createFrontendWatchLayout,
  isFrontendWatchLayout,
  createProjectWatchLayout,
  isProjectWatchLayout,
} from "../../src/lib/project/layout.js";
import {
  classifyChange,
  matchGlobPattern,
} from "../../src/lib/dev/change-classifier.js";
import {
  VextFileWatcher,
  type FileChangeEvent,
} from "../../src/lib/dev/file-watcher.js";
import { readWatchSnapshot } from "../../src/lib/dev/watch-snapshot.js";
import { withProjectOwner } from "../../src/lib/project/owner.js";
import { withTemporaryArtifact } from "../../src/lib/project/temporary-artifact.js";

const roots: string[] = [];
const watchers: VextFileWatcher[] = [];
afterEach(async () => {
  for (const watcher of watchers.splice(0)) watcher.stop();
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

function nextChange(
  watcher: VextFileWatcher,
  file: string,
  type?: string,
): Promise<FileChangeEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      watcher.off("change", listener);
      reject(new Error(`No watcher event for ${file} (${type ?? "any"})`));
    }, 5000);
    const listener = (event: FileChangeEvent) => {
      if (
        !event.files.some(
          (item) => item.path === file && (!type || item.type === type),
        )
      )
        return;
      clearTimeout(timer);
      watcher.off("change", listener);
      resolve(event);
    };
    watcher.on("change", listener);
  });
}

describe("dev watcher resolved layout", () => {
  it.each([false, true])(
    "ignores executable config temporaries while observing real config changes (poll=%s)",
    async (usePolling) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-watch-temporary-"));
      roots.push(root);
      const directory = path.join(root, "src/config");
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, "default.ts"), "export default {};");
      const watcher = new VextFileWatcher({
        root,
        usePolling,
        pollInterval: 30,
        debounce: 15,
      });
      watchers.push(watcher);
      const events: FileChangeEvent[] = [];
      watcher.on("change", (event) => events.push(event));
      await withProjectOwner(root, "dev", [directory], async () => {
        await withTemporaryArtifact(
          {
            rootDir: root,
            logicalPath: path.join(directory, "default.mjs"),
            contents: "export default {};",
          },
          async (temporary) => {
            const relative = path
              .relative(root, temporary)
              .replaceAll("\\", "/");
            expect(
              classifyChange(relative, { coldPatterns: ["src/**"] }).action,
            ).toBe("ignore");
            expect((await readWatchSnapshot(root)).has(relative)).toBe(false);
            await watcher.start();
          },
        );
        await withTemporaryArtifact(
          {
            rootDir: root,
            logicalPath: path.join(directory, "default.cjs"),
            contents: "module.exports = {};",
          },
          async (temporary) => {
            const relative = path
              .relative(root, temporary)
              .replaceAll("\\", "/");
            expect((await readWatchSnapshot(root)).has(relative)).toBe(false);
            const changed = nextChange(
              watcher,
              "src/config/default.ts",
              "modify",
            );
            await writeFile(
              path.join(directory, "default.ts"),
              "export default { port: 3123 };",
            );
            expect((await changed).action).toBe("cold");
          },
        );
        const added = nextChange(watcher, "src/config/development.ts", "add");
        await writeFile(
          path.join(directory, "development.ts"),
          "export default {};",
        );
        await added;
      });
      expect(
        events
          .flatMap((event) => event.files)
          .some((file) => file.path.includes(".vext-exec-")),
      ).toBe(false);
      expect(classifyChange("src/config/.env.local").action).toBe("cold");
      expect(classifyChange("src/config/.vext-exec-user.mjs").action).toBe(
        "cold",
      );
    },
  );

  it.each([false, true])(
    "observes locale JSON and explicit external model sources through the real watcher (poll=%s)",
    async (usePolling) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-watch-backend-"));
      roots.push(root);
      const shared = await mkdtemp(path.join(tmpdir(), "vext-watch-shared-"));
      roots.push(shared);
      await mkdir(path.join(root, "src/translations/order"), {
        recursive: true,
      });
      await writeFile(
        path.join(root, "src/translations/order/en-US.json"),
        '{"title":"before"}',
      );
      await writeFile(
        path.join(shared, "user.ts"),
        'export default { collection: "users" };',
      );
      const layout = createProjectWatchLayout(root, {
        localeDirectory: "src/translations",
        modelsDirectory: shared,
      });
      expect(isProjectWatchLayout(layout)).toBe(true);
      expect(
        classifyChange("src/frontend/helper.ts", { ...layout, rootDir: root })
          .action,
      ).toBe("soft");
      const watcher = new VextFileWatcher({
        root,
        usePolling,
        pollInterval: 30,
        debounce: 15,
        classifierOptions: layout,
      });
      watchers.push(watcher);
      await watcher.start();
      const changed = nextChange(
        watcher,
        "src/translations/order/en-US.json",
        "modify",
      );
      await writeFile(
        path.join(root, "src/translations/order/en-US.json"),
        '{"title":"after"}',
      );
      expect((await changed).action).toBe("soft");
      const added = nextChange(
        watcher,
        "src/translations/order/zh-CN.json",
        "add",
      );
      await writeFile(
        path.join(root, "src/translations/order/zh-CN.json"),
        '{"title":"新文案"}',
      );
      expect((await added).action).toBe("soft");
      const deleted = nextChange(
        watcher,
        "src/translations/order/en-US.json",
        "delete",
      );
      await rm(path.join(root, "src/translations/order/en-US.json"));
      expect((await deleted).action).toBe("soft");
      const sharedChange = nextChange(
        watcher,
        path.relative(root, path.join(shared, "user.ts")).replaceAll("\\", "/"),
      );
      await writeFile(
        path.join(shared, "user.ts"),
        'export default { collection: "users", fields: { name: "string" } };',
      );
      expect((await sharedChange).action).toBe("cold");
    },
  );

  it("projects only portable paths and preserves explicit classification overrides", () => {
    const root = path.resolve("project");
    const layout = createFrontendWatchLayout(root, {
      enabled: true,
      root: "web",
      publicDir: "static",
    });
    expect(isFrontendWatchLayout(layout)).toBe(true);
    expect(classifyChange("web/pages/home.tsx", layout).action).toBe("client");
    expect(classifyChange("static/robots.txt", layout).action).toBe("client");
    expect(classifyChange("src/services/user.ts", layout).action).toBe("soft");
    expect(
      classifyChange("web/pages/home.tsx", {
        ...layout,
        ignorePatterns: ["web/**"],
      }).action,
    ).toBe("ignore");
    expect(
      classifyChange("web/pages/home.tsx", {
        ...layout,
        coldPatterns: ["web/**"],
      }).action,
    ).toBe("cold");
    expect(matchGlobPattern("src/x.ts", "src/?.ts")).toBe(false);
    expect(
      isFrontendWatchLayout({
        frontendDirectories: ["../other"],
        frontendFiles: [],
      }),
    ).toBe(false);
    expect(
      isFrontendWatchLayout({
        frontendDirectories: ["C:\\other"],
        frontendFiles: [],
      }),
    ).toBe(false);
  });

  it.each([false, true])(
    "observes custom paths, arbitrary public files and .mts deletion (poll=%s)",
    async (usePolling) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-watch-layout-"));
      roots.push(root);
      await mkdir(path.join(root, "src/services"), { recursive: true });
      await mkdir(path.join(root, "web/pages"), { recursive: true });
      await mkdir(path.join(root, "static"), { recursive: true });
      await writeFile(
        path.join(root, "src/services/user.mts"),
        "export const count = 1;",
      );
      await writeFile(
        path.join(root, "web/pages/index.tsx"),
        "export default () => 'hello';",
      );
      await writeFile(path.join(root, "static/robots.txt"), "User-agent: *");
      const layout = createFrontendWatchLayout(root, {
        enabled: true,
        root: "web",
        publicDir: "static",
      });
      const watcher = new VextFileWatcher({
        root,
        usePolling,
        pollInterval: 30,
        debounce: 15,
        classifierOptions: layout,
      });
      watchers.push(watcher);
      await watcher.start();
      const page = nextChange(watcher, "web/pages/index.tsx");
      await writeFile(
        path.join(root, "web/pages/index.tsx"),
        "export default () => 'updated';",
      );
      expect((await page).action).toBe("client");
      const robots = nextChange(watcher, "static/robots.txt");
      await writeFile(
        path.join(root, "static/robots.txt"),
        "User-agent: *\nDisallow: /private",
      );
      expect((await robots).action).toBe("client");
      const binary = nextChange(watcher, "static/catalog.blob", "add");
      await writeFile(
        path.join(root, "static/catalog.blob"),
        Buffer.from([0, 1, 2]),
      );
      expect((await binary).action).toBe("client");
      const deleted = nextChange(watcher, "src/services/user.mts", "delete");
      await rm(path.join(root, "src/services/user.mts"));
      expect((await deleted).action).toBe("soft");
    },
  );

  it("updates native watch roots after a new worker configuration", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-watch-update-"));
    roots.push(root);
    await mkdir(path.join(root, "src"));
    await mkdir(path.join(root, "web/pages"), { recursive: true });
    const watcher = new VextFileWatcher({ root, debounce: 15 });
    watchers.push(watcher);
    await watcher.start();
    watcher.updateClassifierOptions(
      createFrontendWatchLayout(root, { enabled: true, root: "web" }),
    );
    const event = nextChange(watcher, "web/pages/new.tsx");
    await writeFile(
      path.join(root, "web/pages/new.tsx"),
      "export default () => 'new';",
    );
    expect((await event).action).toBe("client");
  });
  it.each([false, true])(
    "baselines new coverage and preserves real edits on both sides of the handoff (poll=%s)",
    async (usePolling) => {
      const root = await mkdtemp(path.join(tmpdir(), "vext-watch-transition-"));
      roots.push(root);
      const write = async (file: string) => {
        const target = path.join(root, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, file);
      };
      await Promise.all(
        [
          "src/locales/.gitkeep",
          "src/locales/dictionary.json",
          "src/models/probe.prisma",
          "src/models/schema.prisma",
          "src/routes/modify.js",
          "src/routes/remove.js",
          "src/routes/before.js",
        ].map(write),
      );
      const watcher = new VextFileWatcher({
        root,
        usePolling,
        pollInterval: 30,
        debounce: 15,
      });
      watchers.push(watcher);
      const events: FileChangeEvent[] = [];
      watcher.on("change", (event: FileChangeEvent) => events.push(event));
      await watcher.start();
      const layout = createProjectWatchLayout(root, {});
      writeFileSync(
        path.join(root, "src/routes/modify.js"),
        "// changed before layout",
      );
      rmSync(path.join(root, "src/routes/remove.js"));
      renameSync(
        path.join(root, "src/routes/before.js"),
        path.join(root, "src/routes/after.js"),
      );
      watcher.updateClassifierOptions(layout);
      watcher.updateClassifierOptions(layout);
      writeFileSync(
        path.join(root, "src/locales/dictionary.json"),
        '{"key":"changed"}',
      );
      writeFileSync(
        path.join(root, "src/models/probe.prisma"),
        "// changed after layout",
      );
      rmSync(path.join(root, "src/models/schema.prisma"));
      writeFileSync(
        path.join(root, "src/models/new.prisma"),
        "// new after layout",
      );
      const expected = [
        { path: "src/locales/dictionary.json", type: "modify" },
        { path: "src/models/new.prisma", type: "add" },
        { path: "src/models/probe.prisma", type: "modify" },
        { path: "src/models/schema.prisma", type: "delete" },
        { path: "src/routes/after.js", type: "add" },
        { path: "src/routes/before.js", type: "delete" },
        { path: "src/routes/modify.js", type: "modify" },
        { path: "src/routes/remove.js", type: "delete" },
      ];
      await vi.waitFor(() => {
        expect(events.flatMap((event) => event.files)).toEqual(
          expect.arrayContaining(expected),
        );
      });
      expect(events.every((event) => event.action === "soft")).toBe(true);
      expect(
        events
          .flatMap((event) => event.files)
          .every((file) =>
            expected.some(
              (entry) => entry.path === file.path && entry.type === file.type,
            ),
          ),
      ).toBe(true);
    },
  );

  it("projects overlapping roles, external roots and client paths through adjacent and settled updates", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "vext-watch-overlap-"));
    roots.push(base);
    const root = path.join(base, "project");
    const external = path.join(base, "models");
    const write = async (file: string, contents: string) => {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, contents);
    };
    await Promise.all([
      write(path.join(root, "src/.hidden/ui/card.asset"), "client"),
      write(path.join(root, "src/models/nested/schema.prisma"), "nested"),
      write(path.join(root, "src/models/.vext/generated.prisma"), "ignored"),
      write(path.join(external, "probe.prisma"), "external"),
      write(path.join(root, ".env"), "MODE=old"),
    ]);
    const watcher = new VextFileWatcher({
      root,
      usePolling: true,
      pollInterval: 30,
    });
    watchers.push(watcher);
    const events: FileChangeEvent[] = [];
    watcher.on("change", (event: FileChangeEvent) => events.push(event));
    await watcher.start();
    const layout = {
      frontendDirectories: ["src/.hidden"],
      coldPatterns: ["../models/**"],
      backendDirectories: [
        { path: external, action: "cold" as const },
        { path: path.join(root, "src/models"), action: "soft" as const },
        { path: path.join(root, "src/models/nested"), action: "cold" as const },
      ],
    };
    watcher.updateClassifierOptions(layout);
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(events).toEqual([]);
    // A transient contraction cannot discard the preceding committed stamp.
    watcher.updateClassifierOptions({});
    writeFileSync(path.join(external, "probe.prisma"), "between layouts");
    watcher.updateClassifierOptions(layout);
    await vi.waitFor(() =>
      expect(events).toEqual([
        {
          action: "cold",
          files: [{ path: "../models/probe.prisma", type: "modify" }],
        },
      ]),
    );
    events.length = 0;
    watcher.updateClassifierOptions({
      ...layout,
      backendDirectories: [
        { path: path.join(root, "src/models/nested"), action: "cold" },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 90));
    writeFileSync(
      path.join(external, "probe.prisma"),
      "outside observed coverage",
    );
    watcher.updateClassifierOptions(layout);
    watcher.updateClassifierOptions(layout);
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(events).toEqual([]);
    const nested = nextChange(
      watcher,
      "src/models/nested/schema.prisma",
      "modify",
    );
    writeFileSync(
      path.join(root, "src/models/nested/schema.prisma"),
      "still watched",
    );
    expect((await nested).action).toBe("soft");
    const asset = nextChange(watcher, "src/.hidden/ui/card.asset", "modify");
    writeFileSync(
      path.join(root, "src/.hidden/ui/card.asset"),
      "changed client resource",
    );
    expect((await asset).action).toBe("client");
    const config = nextChange(watcher, ".env", "modify");
    writeFileSync(path.join(root, ".env"), "MODE=new");
    expect((await config).action).toBe("cold");
  });
  it("preserves a true deletion when a regular subtree becomes a link during a layout change", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vext-watch-link-"));
    roots.push(root);
    const source = path.join(root, "src", "formerly-regular");
    await mkdir(path.join(source, "narrow"), { recursive: true });
    await mkdir(path.join(root, "target"));
    await mkdir(path.join(root, "src/models"));
    await writeFile(path.join(source, "known.js"), "export {};");
    await writeFile(
      path.join(root, "src/models/schema.prisma"),
      "// historical",
    );
    const watcher = new VextFileWatcher({
      root,
      usePolling: true,
      pollInterval: 25,
      classifierOptions: {
        backendDirectories: [
          { path: path.join(source, "narrow"), action: "cold" },
        ],
      },
    });
    watchers.push(watcher);
    const events: FileChangeEvent[] = [];
    watcher.on("change", (event: FileChangeEvent) => events.push(event));
    await watcher.start();
    rmSync(source, { recursive: true });
    await symlink(
      path.join(root, "target"),
      source,
      process.platform === "win32" ? "junction" : "dir",
    );
    watcher.updateClassifierOptions(createProjectWatchLayout(root, {}));
    await vi.waitFor(() => {
      expect(events.flatMap((event) => event.files)).toEqual([
        { path: "src/formerly-regular/known.js", type: "delete" },
      ]);
    });
  });
});
