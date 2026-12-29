import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/lib/app.js";
import { loadRawConfig } from "../../../src/lib/config-loader.js";
import { resolveAppRedis } from "../../../src/lib/plugins/redis/config.js";
import {
  createTestApp,
  createTestJobScheduler,
} from "../../../src/testing/index.js";
import type { VextConfig } from "../../../src/types/app.js";

const url = "redis://127.0.0.1:6379/0";
let rootDir: string;
beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "vext-business-redis-"));
  writeFileSync(
    join(rootDir, "package.json"),
    JSON.stringify({ name: "@pay/order" }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(rootDir, { force: true, recursive: true });
});

function resolve(redis: unknown, other: Partial<VextConfig> = {}) {
  return resolveAppRedis(
    { ...DEFAULT_CONFIG, ...other, redis },
    { rootDir, configProfile: "sit", runtimeMode: "production" },
  );
}
function plugin(name: string, body: string, dependencies: string[] = []) {
  const dir = join(rootDir, "src", "plugins");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, name + ".js"),
    `module.exports = { name:"${name}", dependencies:${JSON.stringify(dependencies)}, async setup(app) { ${body} } };`,
  );
}
function start(redis: unknown, setupTimeout = 1000) {
  return createTestApp({
    rootDir,
    plugins: true,
    services: false,
    middlewares: false,
    routes: false,
    config: { logger: { level: "silent" }, plugin: { setupTimeout }, redis },
  });
}
function mockClient() {
  const connect = vi
    .spyOn(Redis.prototype, "connect")
    .mockResolvedValue(undefined);
  const ping = vi.spyOn(Redis.prototype, "ping").mockResolvedValue("PONG");
  const disconnect = vi
    .spyOn(Redis.prototype, "disconnect")
    .mockImplementation(() => {});
  return { connect, ping, disconnect };
}

describe("business Redis configuration", () => {
  it("does not infer a business connection from modules, environment or legacy data", () => {
    vi.stubEnv("REDIS_URL", url);
    vi.stubEnv("VEXT_REDIS_URL", url);
    for (const value of [
      undefined,
      {},
      null,
      url,
      { namespace: "orders" },
      { host: "cache" },
      { enabled: false, url, client: null, namespace: " " },
    ]) {
      expect(resolve(value, { jobs: { redis: { url } } })).toBeUndefined();
    }
  });
  it("uses the project root and resolved profile unless the complete scope is supplied", () => {
    expect(resolve({ url })).toEqual({
      url,
      options: { keyPrefix: "vext:pay.order:sit:production:app:" },
    });
    expect(
      resolve({
        enabled: true,
        uri: "rediss://[::1]:6380/2",
        namespace: "x.sit",
      }),
    ).toMatchObject({
      url: "rediss://[::1]:6380/2",
      options: { keyPrefix: "vext:x.sit:app:" },
    });
    expect(
      resolve({
        client: {
          host: "cache",
          username: "default",
          tls: { servername: "cache" },
        },
      }),
    ).toMatchObject({
      options: { host: "cache", tls: { servername: "cache" } },
    });
  });
  it.each([
    { enabled: true },
    { enabled: "false", url },
    { enabled: 1 },
    { enabled: null },
    { url, uri: url },
    { url, client: {} },
    { url, instance: null },
    { instance: null },
    { client: null },
    { client: {} },
    { client: { host: " " } },
    { client: { host: "redis://cache" } },
    { client: { host: "cache", port: 65536 } },
    { client: { host: "cache", port: "6379" } },
    { client: { host: "cache", db: -1 } },
    { client: { host: "cache", tls: { port: 123 } } },
    { client: { host: "cache", lazyConnect: true } },
    { client: { host: "cache", keyPrefix: "other" } },
    { url: undefined },
    { url: "" },
    { url: "redis:///0" },
    { url: "http://cache" },
    { url: "redis://cache:0" },
    { url: "redis://cache:/1" },
    { url: "redis://cache:" },
    { url: "redis://cache/1.5" },
    { url: "redis://cache/0?keyPrefix=foo" },
    { uri: url + "#x" },
    { url, namespace: "" },
    { url, namespace: "a:b" },
    { url, namespace: "a..b" },
    { url, namespace: " order " },
    { url, namespace: "a/b" },
    { url, keyPrefix: "x" },
    { url, builtin: true },
  ])("rejects invalid final config %#", (value) =>
    expect(() => resolve(value)).toThrow(/config.redis/),
  );
  it("ignores an inherited target and accepts an own null-prototype record", () => {
    const context = {
      rootDir,
      configProfile: "test",
      runtimeMode: "test",
    } as const;
    const config = Object.create({ redis: { url } }) as VextConfig;
    expect(resolveAppRedis(config, context)).toBeUndefined();
    expect(resolve(Object.assign(Object.create(null), { url }))).toMatchObject({
      url,
    });
  });
  it("keeps parser exceptions and credentials out of diagnostics", () => {
    expect(() => resolve({ url: "redis://user:private%ZZ@host/0" })).toThrow(
      /^\[vextjs\] config.redis.url (?!.*private)/,
    );
  });

  it("honours final bootstrap order including inherited fields, false overrides and conflicting sources", async () => {
    const dir = join(rootDir, "src", "config");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "default.js"),
      "module.exports={redis:{enabled:false}}",
    );
    writeFileSync(
      join(dir, "bootstrap.js"),
      `module.exports = {providers:[
      {name:"shared",load:()=>({redis:{client:{host:"cache"}}})},
      {name:"private",load:({configProfile})=>({redis:configProfile==="off"?{}:configProfile==="dual"?{enabled:true,url:"redis://other"}:{enabled:true,namespace:"orders.sit"}})}
    ]};`,
    );
    const merged = async (configProfile: string) =>
      (
        await loadRawConfig(dir, {
          rootDir,
          configProfile,
          env: {},
          command: "start",
        })
      ).redis;
    expect(resolve(await merged("off"))).toBeUndefined();
    expect(resolve(await merged("on"))).toMatchObject({
      options: { host: "cache", keyPrefix: "vext:orders.sit:app:" },
    });
    const dual = await merged("dual");
    expect(() => resolve(dual)).toThrow(/exactly one/);
  });
});

describe("Redis plugin ownership and dependency graph", () => {
  it("leaves default tests and manual setup in control", async () => {
    const { connect } = mockClient();
    const options = {
      rootDir,
      services: false,
      routes: false,
      middlewares: false,
      config: { redis: { url } },
    };
    const no = await createTestApp(options);
    expect(no.app.redis).toBeUndefined();
    await no.close();
    const scheduler = await createTestJobScheduler({ ...options, jobs: [] });
    expect(scheduler.app.redis).toBeUndefined();
    await scheduler.close();
    const manual = await createTestApp({
      ...options,
      plugins: true,
      setupPlugins(app) {
        app.extend("redis", "stub");
      },
    });
    expect(manual.app.redis).toBe("stub");
    await manual.close();
    expect(connect).not.toHaveBeenCalled();
  });
  it("rejects duplicate names before connecting, even if legacy setup would return early", async () => {
    const { connect } = mockClient();
    plugin(
      "redis",
      'if(!app.config.redis.enabled)return; app.extend("redis","old")',
    );
    await expect(start({ url })).rejects.toThrow(/already registered/);
    expect(connect).not.toHaveBeenCalled();
  });
  it("allows the previous owner and consumer with the built-in disabled", async () => {
    const { connect } = mockClient();
    plugin("redis", 'app.extend("redis",{get:()=>app.config.redis.url})');
    plugin("reader", 'app.extend("legacyRead",app.redis.get())', ["redis"]);
    const test = await start({ enabled: false, url });
    expect(test.app.legacyRead).toBe(url);
    await test.close();
    expect(connect).not.toHaveBeenCalled();
  });
  it("detects a consumer of a legacy provider that also skipped on enabled=false", async () => {
    plugin(
      "redis",
      'if(!app.config.redis.enabled)return; app.extend("redis","old")',
    );
    plugin("reader", 'if(!app.redis)throw Error("missing client")', ["redis"]);
    await expect(start({ enabled: false, url })).rejects.toThrow(
      /missing client/,
    );
  });
  it("validates missing and cyclic dependencies before connecting", async () => {
    const { connect } = mockClient();
    plugin("a", "", ["b"]);
    await expect(start({ url })).rejects.toThrow(/not found/);
    plugin("b", "", ["a"]);
    await expect(start({ url })).rejects.toThrow(/Circular/);
    expect(connect).not.toHaveBeenCalled();
  });
  it.each([
    'app.extend("redis",{})',
    "app.redis = {}",
    "delete app.redis",
    'throw Error("later")',
  ])("cleans up on a later conflict or failure %#", async (body) => {
    const { disconnect } = mockClient();
    plugin("alpha", body);
    await expect(start({ url })).rejects.toThrow(/redis|later/i);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
  it("shares the client, releases consumers first and disconnects once", async () => {
    const { disconnect, connect, ping } = mockClient();
    plugin("alpha", 'app.extend("first",app.redis)');
    plugin(
      "consumer",
      'app.extend("second",app.redis);app.onClose(()=>app.redis.ping())',
      ["redis"],
    );
    const app = await start({ url });
    expect(app.app.first).toBe(app.app.redis);
    expect(app.app.second).toBe(app.app.redis);
    expect(connect).toHaveBeenCalledTimes(1);
    await app.close();
    await app.close();
    expect(ping).toHaveBeenCalledTimes(2);
    expect(ping.mock.invocationCallOrder[1]).toBeLessThan(
      disconnect.mock.invocationCallOrder[0]!,
    );
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
  it.each(["connect", "PING"])(
    "reclaims clients on %s failure without passing on raw errors",
    async (stage) => {
      const { disconnect, connect, ping } = mockClient();
      (stage === "connect" ? connect : ping).mockRejectedValueOnce(
        new Error("private"),
      );
      await expect(start({ url })).rejects.toMatchObject({
        message: `[vextjs] Business Redis ${stage} failed (config.redis).`,
      });
      expect(disconnect).toHaveBeenCalledTimes(1);
    },
  );
  it("aborts a timed-out connect and never probes or mounts on late completion", async () => {
    const { connect, disconnect, ping } = mockClient();
    let finish!: () => void;
    connect.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await expect(start({ url }, 25)).rejects.toThrow(/timed out/);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(ping).not.toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
