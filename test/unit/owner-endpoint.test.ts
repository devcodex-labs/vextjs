import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, it } from "vitest";

const execute = promisify(execFile);
const unix = process.platform === "linux" || process.platform === "darwin";
const fallbackDirectories = new Set<string>();
let bundleRoot: string;
let bundle: string;
let root: string;

beforeAll(async () => {
  bundleRoot = await mkdtemp(path.join(tmpdir(), "vext-ipc-bundle-"));
  bundle = path.join(bundleRoot, "owner.cjs");
  await build({
    stdin: {
      contents: `
        export * from "./src/lib/project/owner-endpoint.ts";
        export { withOwnerRegistry } from "./src/lib/project/owner-registry.ts";
        export { acquireProjectOwner } from "./src/lib/project/owner.ts";
      `,
      resolveDir: process.cwd(),
    },
    platform: "node",
    format: "cjs",
    bundle: true,
    outfile: bundle,
    plugins:
      process.platform === "linux"
        ? [
            {
              name: "linux-kernel-lock-for-darwin-tests",
              setup(builder) {
                builder.onResolve(
                  { filter: /^\.\/darwin-owner-lock\.js$/ },
                  () => ({
                    path: path.resolve("test/fixtures/owner-lock-linux.cjs"),
                  }),
                );
              },
            },
          ]
        : [],
  });
  if (unix) {
    // Use the short spelling so the tests can construct an exact 100-byte path
    // even when the test runner's own TMPDIR is long.
    root = await mkdtemp("/tmp/vext-ipc-");
    await symlink("/tmp", path.join(root, "system-temp"), "dir");
  }
});

afterAll(async () => {
  for (const directory of fallbackDirectories)
    await rm(directory, { recursive: true, force: true });
  if (root) await rm(root, { recursive: true, force: true });
  if (bundleRoot) await rm(bundleRoot, { recursive: true, force: true });
});

function temporaryDirectory(bytes: number, multibyte = false): string {
  const base = path.join(root, "t-");
  const remaining = bytes - Buffer.byteLength(base);
  return multibyte
    ? base + "临".repeat(Math.floor(remaining / 3)) + "x".repeat(remaining % 3)
    : base + "x".repeat(remaining);
}

function run(
  platform: NodeJS.Platform,
  label: string,
  temp: string,
  assertions: string,
) {
  // A unique username keeps the real fallback directory separate from
  // live Vext processes and from other runs of this suite.
  const username = `test-${path.basename(bundleRoot)}-${label}`;
  const userHash = createHash("sha256")
    .update(username)
    .digest("hex")
    .slice(0, 16);
  const directoryName = `vextjs-owners-v1-${userHash}`;
  const fallback = unix ? path.join("/tmp", directoryName) : "";
  if (unix && platform === "darwin") fallbackDirectories.add(fallback);
  return execute(
    process.execPath,
    [
      "--eval",
      `
        const assert = require("node:assert/strict");
        const fs = require("node:fs");
        const os = require("node:os");
        const path = require("node:path");
        const { setTimeout: delay } = require("node:timers/promises");
        const [bundle, platform, username, temp, directoryName, fallback] = process.argv.slice(1);
        const user = { ...os.userInfo(), username };
        os.userInfo = () => user;
        Object.defineProperty(process, "platform", { value: platform });
        const owner = require(bundle);
        const { fork } = require("node:child_process");
        const { once } = require("node:events");
        const children = new Set();
        function launch(operation, project, key = "") {
          const child = fork(${JSON.stringify(path.resolve("test/fixtures/owner-darwin-process.cjs"))},
            [bundle, username, operation, project, key], { execArgv: [], stdio: ["ignore", "ignore", "inherit", "ipc"] });
          children.add(child);
          const exit = once(child, "exit").then(result => {
            children.delete(child);
            return result;
          });
          const reply = Promise.race([
            once(child, "message").then(([message]) => message),
            exit.then(() => { throw new Error("Owner child exited before replying"); }),
          ]);
          return { child, exit, reply };
        }
        async function stop(running, signal) {
          if (children.has(running.child)) {
            if (signal) running.child.kill(signal);
            else running.child.send("release");
          }
          return running.exit;
        }
        process.once("SIGTERM", () => {
          for (const child of children) child.kill("SIGKILL");
          process.exit(1);
        });
        (async () => {
          ${assertions}
        })().catch(error => {
          console.error(error);
          process.exitCode = 1;
        }).finally(() => {
          for (const child of children) child.kill("SIGKILL");
        });
      `,
      bundle,
      platform,
      username,
      temp,
      directoryName,
      fallback,
    ],
    { env: { ...process.env, TMPDIR: temp }, timeout: 12_000 },
  );
}

describe.skipIf(!unix)("macOS filesystem owner endpoints", () => {
  it.each([
    { bytes: 94, multibyte: false },
    { bytes: 100, multibyte: false },
    { bytes: 101, multibyte: false },
    { bytes: 112, multibyte: false },
    { bytes: 100, multibyte: true },
    { bytes: 101, multibyte: true },
  ])(
    "uses the expected socket directory at $bytes bytes (multibyte=$multibyte)",
    async ({ bytes, multibyte }) => {
      const temp = temporaryDirectory(bytes - 64, multibyte);
      await run(
        "darwin",
        `path-${bytes}-${multibyte}`,
        temp,
        `
      fs.mkdirSync(temp, { mode: 0o700 });
      const legacy = path.join(temp, directoryName, owner.ownerKey("one").slice(0, 24) + ".sock");
      assert.equal(Buffer.byteLength(legacy), ${bytes});
      const endpoint = owner.ownerEndpointPath("one");
      const directory = owner.ownerRegistryDirectory();
      assert.equal(directory, ${bytes} <= 100 ? path.dirname(legacy) : fallback);
      assert.equal(endpoint, path.join(directory, path.basename(legacy)));
      assert.notEqual(endpoint, owner.ownerEndpointPath("two"));
      if (endpoint !== legacy) assert.equal(fs.existsSync(path.dirname(legacy)), false);
      const stat = fs.lstatSync(directory);
      assert.equal(stat.uid, user.uid);
      assert.equal(stat.mode & 0o777, 0o700);
      const lease = await owner.listenOwnerEndpoint("one", value => value);
      try {
        assert.equal(lease.path, endpoint);
        assert.equal(fs.lstatSync(endpoint).isSocket(), true);
        assert.deepEqual(await owner.requestOwnerEndpoint("one", { hello: 1 }), { hello: 1 });
      } finally {
        await lease.close();
      }
      assert.equal(fs.existsSync(endpoint), false);
      fs.rmSync(temp, { recursive: true });
    `,
      );
    },
  );

  it.each(["link", "permissions", "owner", "file"])(
    "rejects an unsafe fallback directory (%s) before binding",
    async (condition) => {
      await run(
        "darwin",
        condition,
        temporaryDirectory(48),
        `
        const makeUnsafe = {
          link: () => fs.symlinkSync(path.dirname(temp), fallback, "dir"),
          permissions: () => { fs.mkdirSync(fallback); fs.chmodSync(fallback, 0o755); },
          owner: () => { fs.mkdirSync(fallback, { mode: 0o700 }); user.uid++; },
          file: () => fs.writeFileSync(fallback, "keep"),
        };
        makeUnsafe[${JSON.stringify(condition)}]();
        await assert.rejects(owner.listenOwnerEndpoint("one", () => null), {
          code: "VEXT_OWNER_UNVERIFIED",
        });
        assert.equal(fs.existsSync(temp), false);
      `,
      );
    },
  );

  it("rejects a system temporary directory with no sticky bit", async () => {
    await run(
      "darwin",
      "system-permissions",
      temporaryDirectory(48),
      `
      const parent = fs.realpathSync("/tmp");
      const lstat = fs.lstatSync;
      fs.lstatSync = file => {
        const stat = lstat(file);
        if (file === parent) stat.mode &= ~0o1000;
        return stat;
      };
      assert.throws(() => owner.ownerRegistryDirectory(), { code: "VEXT_OWNER_UNVERIFIED" });
      assert.equal(fs.existsSync(fallback), false);
    `,
    );
  });

  it("shares one registry mutex across processes and releases it after an error", async () => {
    const firstTemp = temporaryDirectory(48);
    const secondTemp = temporaryDirectory(49, true);
    const ready = JSON.stringify(path.join(root, "ready"));
    const competing = JSON.stringify(path.join(root, "competing"));
    const leaving = JSON.stringify(path.join(root, "leaving"));
    const holder = run(
      "darwin",
      "mutex",
      firstTemp,
      `
      const failure = new Error("operation failed");
      await assert.rejects(owner.withOwnerRegistry(async () => {
        fs.writeFileSync(${ready}, "");
        const deadline = Date.now() + 5000;
        while (!fs.existsSync(${competing}) && Date.now() < deadline) await delay(10);
        assert.equal(fs.existsSync(${competing}), true);
        await delay(100);
        fs.writeFileSync(${leaving}, "");
        throw failure;
      }), failure);
    `,
    );
    const contender = run(
      "darwin",
      "mutex",
      secondTemp,
      `
      const deadline = Date.now() + 5000;
      while (!fs.existsSync(${ready}) && Date.now() < deadline) await delay(10);
      assert.equal(fs.existsSync(${ready}), true);
      const mutexKey = "registry:" + fallback;
      assert.deepEqual(await owner.requestOwnerEndpoint(mutexKey, null), { protocolVersion: 1 });
      await assert.rejects(owner.listenOwnerEndpoint(mutexKey, () => null), { code: "EADDRINUSE" });
      process.env.TMPDIR = ${JSON.stringify(path.join(root, "system-temp"))};
      assert.equal(owner.ownerRegistryDirectory(), fallback);
      assert.deepEqual(await owner.requestOwnerEndpoint(mutexKey, null), { protocolVersion: 1 });
      fs.writeFileSync(${competing}, "");
      await owner.withOwnerRegistry(async records => {
        assert.deepEqual(records, []);
        assert.equal(fs.existsSync(${leaving}), true);
      });
      assert.equal(fs.existsSync(owner.ownerEndpointPath(mutexKey)), false);
    `,
    );
    const outcomes = await Promise.allSettled([holder, contender]);
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") throw outcome.reason;
    }
  });
  it.each([36, 48])(
    "recovers registry, project and output leases after SIGKILL with a $0-byte TMPDIR",
    async (bytes) => {
      await run(
        "darwin",
        `crash-${bytes}`,
        temporaryDirectory(bytes),
        `
      fs.mkdirSync(temp);
      const project = fs.mkdtempSync(path.join(path.dirname(temp), "project-"));
      const directory = owner.ownerRegistryDirectory();
      const record = () => JSON.parse(fs.readFileSync(path.join(directory, "registry.json"))).records;
      const registry = launch("registry", project);
      assert.equal(await registry.reply, "ready");
      assert.deepEqual(await stop(registry, "SIGKILL"), [null, "SIGKILL"]);
      assert.deepEqual(await owner.withOwnerRegistry(async records => records), []);

      const lost = launch("project", project);
      assert.equal(await lost.reply, "ready");
      const old = record()[0].identity.instanceId;
      assert.ok(record()[0].outputs.includes(path.join(fs.realpathSync(project), "dist")));
      lost.child.kill("SIGSTOP");
      await assert.rejects(owner.listenOwnerEndpoint("root:" + fs.realpathSync(project), () => null), { code: "EADDRINUSE" });
      assert.deepEqual(await stop(lost, "SIGKILL"), [null, "SIGKILL"]);

      const pair = [launch("project", project), launch("project", project)];
      const outcomes = await Promise.all(pair.map(entry => entry.reply));
      assert.equal(outcomes.filter(reply => reply === "ready").length, 1);
      assert.equal(outcomes.find(reply => reply !== "ready").code, "VEXT_OWNER_BUSY");
      assert.notEqual(record()[0].identity.instanceId, old);
      assert.deepEqual(await stop(pair[outcomes.indexOf("ready")]), [0, null]);
      await Promise.all(pair.map(entry => entry.exit));
      assert.deepEqual(record(), []);
      assert.equal(fs.readdirSync(directory).some(file => /\\.(sock|hold)$/.test(file)), false);
    `,
      );
    },
  );

  it("recovers a transaction lease again after its first recovery is killed", async () => {
    await run(
      "darwin",
      "interrupted",
      temporaryDirectory(48),
      `
      const key = "artifact-transaction:" + path.dirname(temp);
      const lost = launch("socket", ".", key);
      assert.equal(await lost.reply, "ready");
      await stop(lost, "SIGKILL");
      const interrupted = launch("interrupt", ".", key);
      assert.equal(await interrupted.reply, "paused");
      assert.equal(fs.existsSync(owner.ownerEndpointPath(key)), false);
      await stop(interrupted, "SIGKILL");
      const lease = await owner.listenOwnerEndpoint(key, () => "new");
      assert.equal(await owner.requestOwnerEndpoint(key, null), "new");
      await lease.close();
      assert.equal(fs.existsSync(lease.path), false);
    `,
    );
  });

  it("holds a legacy registry's key when its temporary directory is an alias", async () => {
    await run(
      "darwin",
      "legacy-alias",
      path.join(root, "system-temp"),
      `
      const rawKey = "registry:" + path.join(temp, directoryName);
      const canonicalKey = "registry:" + fallback;
      assert.notEqual(rawKey, canonicalKey);
      const holder = launch("registry", ".");
      assert.equal(await holder.reply, "ready");
      assert.deepEqual(await owner.requestOwnerEndpoint(rawKey, null), { protocolVersion: 1 });
      assert.deepEqual(await owner.requestOwnerEndpoint(canonicalKey, null), { protocolVersion: 1 });
      assert.deepEqual(await stop(holder), [0, null]);
      assert.equal(fs.existsSync(owner.ownerEndpointPath(rawKey)), false);
    `,
    );
  });

  it("preserves a legacy listener that binds during recovery", async () => {
    await run(
      "darwin",
      "legacy-race",
      temporaryDirectory(48),
      `
      const net = require("node:net");
      const key = "legacy-race";
      const lost = launch("socket", ".", key);
      assert.equal(await lost.reply, "ready");
      await stop(lost, "SIGKILL");
      const recovery = launch("before-link", ".", key);
      assert.equal(await recovery.reply, "paused");
      const endpoint = owner.ownerEndpointPath(key);
      const legacy = net.createServer();
      await new Promise((resolve, reject) => {
        legacy.once("error", reject);
        legacy.listen(endpoint, resolve);
      });
      try {
        const inode = fs.lstatSync(endpoint, { bigint: true }).ino;
        const collision = once(recovery.child, "message");
        recovery.child.kill("SIGCONT");
        assert.equal((await collision)[0].code, "EADDRINUSE");
        await recovery.exit;
        assert.equal(fs.lstatSync(endpoint, { bigint: true }).ino, inode);
        await assert.rejects(owner.listenOwnerEndpoint(key, () => null), { code: "EADDRINUSE" });
      } finally {
        await new Promise(resolve => legacy.close(resolve));
      }
      const lease = await owner.listenOwnerEndpoint(key, () => "after legacy");
      await lease.close();
    `,
    );
  });

  it.each(["regular", "link", "legacy-stale", "other-user"])(
    "preserves an unverified socket pathname (%s)",
    async (scenario) => {
      await run(
        "darwin",
        `unverified-${scenario}`,
        temporaryDirectory(48),
        `
        const kind = ${JSON.stringify(scenario)};
        const key = "unverified";
        const endpoint = owner.ownerEndpointPath(key);
        if (kind === "regular") fs.writeFileSync(endpoint, "keep");
        if (kind === "link") fs.symlinkSync(path.dirname(temp), endpoint);
        if (kind === "legacy-stale") {
          const source = launch("legacy", ".", key);
          assert.equal(await source.reply, "ready");
          await stop(source, "SIGKILL");
        }
        const bound = endpoint.slice(0, -5) + ".hold";
        if (kind === "other-user") {
          const source = launch("socket", ".", key);
          assert.equal(await source.reply, "ready");
          await stop(source, "SIGKILL");
          const lstat = fs.lstatSync;
          fs.lstatSync = (file, options) => {
            const output = lstat(file, options);
            if (file === bound) output.uid += 1n;
            return output;
          };
        }
        const previous = fs.lstatSync(endpoint, { bigint: true });
        await assert.rejects(owner.listenOwnerEndpoint(key, () => null), { code: "EADDRINUSE" });
        assert.equal(fs.lstatSync(endpoint, { bigint: true }).ino, previous.ino);
        if (kind === "regular") assert.equal(fs.readFileSync(endpoint, "utf8"), "keep");
        if (kind === "link") assert.equal(fs.readlinkSync(endpoint), path.dirname(temp));
      `,
      );
    },
  );
});

it("keeps the Linux abstract socket and Windows named pipe independent of TMPDIR", async () => {
  await run(
    "linux",
    "linux",
    tmpdir(),
    `
    const name = "vext-owner-v1-" + owner.ownerKey("one");
    assert.equal(owner.ownerEndpointPath("one"), String.fromCharCode(0) + name);
    assert.equal(owner.ownerRegistryDirectory(), path.join(temp, directoryName));
  `,
  );
  await run(
    "win32",
    "win32",
    tmpdir(),
    `
    const name = "vext-owner-v1-" + owner.ownerKey("one");
    assert.equal(owner.ownerEndpointPath("one"), ${JSON.stringify("\\\\.\\pipe\\")} + name);
    assert.equal(owner.ownerRegistryDirectory(), path.join(temp, directoryName));
  `,
  );
});
