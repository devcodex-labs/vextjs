import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTestApp,
  createTestJobScheduler,
} from "../../src/testing/index.js";
import { defineJob } from "../../src/lib/jobs/define-job.js";

const url = process.env.VEXT_TEST_REDIS_URL ?? "redis://127.0.0.1:6379";
let rootDir: string;
let namespace: string;
const cleanup: (() => Promise<void>)[] = [];
beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "vext-redis-real-"));
  namespace = "orders-" + randomUUID();
  writeFileSync(
    join(rootDir, "package.json"),
    JSON.stringify({ name: "@demo/" + namespace }),
  );
});
afterEach(async () => {
  try {
    while (cleanup.length) await cleanup.pop()!();
  } finally {
    vi.restoreAllMocks();
    rmSync(rootDir, { recursive: true, force: true });
  }
});
async function open(redis: unknown, adapter = "native") {
  const test = await createTestApp({
    rootDir,
    plugins: true,
    services: false,
    middlewares: false,
    routes: false,
    config: { adapter, redis, logger: { level: "silent" } },
  });
  cleanup.push(test.close);
  return test.app.redis as Redis;
}
describe("business Redis on a real server", () => {
  it("fails closed when the configured DB cannot be selected", async () => {
    const invalid = new URL(url);
    invalid.pathname = "/2147483647";
    await expect(open({ url: invalid.href })).rejects.toThrow(/SELECT/);
  });

  it("rejects an in-flight write on disconnect without replaying it", async () => {
    const writer = await open({ url, namespace });
    const observer = await open({ url, namespace });
    const stream = writer.stream;
    await observer.set("pending", "0", "EX", 30);
    stream.pause();
    const ready = new Promise<void>((resolve) => writer.once("ready", resolve));
    let outcome = "pending";
    void writer.incr("pending").then(
      () => {
        outcome = "resolved";
      },
      () => {
        outcome = "rejected";
      },
    );
    try {
      await vi.waitFor(async () =>
        expect(await observer.get("pending")).toBe("1"),
      );
    } finally {
      stream.destroy();
    }
    await ready;
    expect(await writer.ping()).toBe("PONG");
    expect(outcome).toBe("rejected");
    expect(await observer.get("pending")).toBe("1");
    await observer.del("pending");
  });

  it("reserves the distributed cache publisher for its owner", async () => {
    const client = await open({ url, namespace });
    const redis = { instance: client, namespace };
    for (const mode of ["redis", "multi-level"] as const) {
      const distributed = { redis: client, channel: namespace };
      const cacheHub =
        mode === "redis"
          ? { mode, url, distributed }
          : { mode, redis: { url }, distributed };
      const start = (enabled: boolean) =>
        createTestApp({
          rootDir,
          plugins: true,
          services: false,
          routes: false,
          middlewares: false,
          config: {
            redis,
            logger: { level: "silent" },
            cache: {
              cacheHub: {
                ...cacheHub,
                distributed: { ...distributed, enabled },
              },
            },
          },
        });
      const started = await start(true).then(
        async (t) => {
          await t.close();
          return "accepted";
        },
        (e: Error) => e.message,
      );
      expect(started).toMatch(/cache.cacheHub/);
      const noPublisher = await start(false);
      await noPublisher.close();
      expect(await client.ping()).toBe("PONG");
    }
  });
  it("shares keys across replicas without sharing sockets or overwriting other services", async () => {
    const a = await open({ url });
    mkdirSync(join(rootDir, "src/plugins"), { recursive: true });
    const b = await open({ uri: url });
    const c = await open({ url, namespace });
    expect(a.options.keyPrefix).toBe(`vext:demo.${namespace}:test:test:app:`);
    expect(c.options.keyPrefix).toBe(`vext:${namespace}:app:`);
    expect(a).not.toBe(b);
    expect(a.options).toMatchObject({
      enableOfflineQueue: false,
      autoResendUnfulfilledCommands: false,
      maxRetriesPerRequest: 0,
    });
    expect(await a.set("tenant:1:key", "a", "EX", 30)).toBe("OK");
    expect(await b.get("tenant:1:key")).toBe("a");
    expect(await b.get("tenant:2:key")).toBeNull();
    expect(await c.get("tenant:1:key")).toBeNull();
    await c.set("tenant:1:key", "c", "EX", 30);
    expect(await a.del("tenant:1:key")).toBe(1);
    expect(await c.get("tenant:1:key")).toBe("c");
    expect(await c.ttl("tenant:1:key")).toBeGreaterThan(0);
    const results = await a
      .pipeline()
      .incr("n")
      .expire("n", 30)
      .hset("h", "key", "v")
      .expire("h", 30)
      .exec();
    expect(results?.every(([err]) => err === null)).toBe(true);
    expect(await b.incr("n")).toBe(2);
    expect(await b.hgetall("h")).toEqual({ key: "v" });
    expect(await b.del("n", "h")).toBe(2);
    await c.del("tenant:1:key");
  });
  it("serves both an undeclared early consumer and a declared dependency", async () => {
    const dir = join(rootDir, "src/plugins");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "alpha.js"),
      `module.exports = {
      name: "alpha",
      async setup(app) {
        await app.redis.set("fixture", "can-read", "EX", 30);
        app.extend("earlyClient", app.redis);
      }
    }`,
    );
    writeFileSync(
      join(dir, "reader.js"),
      `module.exports = {
      name: "reader", dependencies: ["redis", "alpha"],
      async setup(app) {
        if (app.redis !== app.earlyClient || await app.redis.get("fixture") !== "can-read")
          throw new Error("consumer did not see the shared client");
      }
    }`,
    );
    const client = await open({ url, namespace });
    expect(await client.del("fixture")).toBe(1);
  });
  it("borrows only the exact ready client and keeps it usable after failures and shutdown", async () => {
    const owned = new Redis(url, {
      lazyConnect: true,
      keyPrefix: `vext:${namespace}:app:`,
    });
    cleanup.push(async () => owned.disconnect());
    const redis = { namespace, instance: owned };
    await expect(open(redis)).rejects.toThrow(/ready/);
    await owned.connect();
    const duplicate = vi.spyOn(owned, "duplicate");
    const connect = vi.spyOn(owned, "connect");
    const disconnect = vi.spyOn(owned, "disconnect");
    const ping = vi.spyOn(owned, "ping");
    await expect(open({ ...redis, namespace: "wrong" })).rejects.toThrow(
      /keyPrefix/,
    );
    await expect(
      createTestApp({
        rootDir,
        plugins: true,
        config: { redis, jobs: { redis: { client: owned } } },
      }),
    ).rejects.toThrow(/jobs.redis.client/);
    expect(ping).not.toHaveBeenCalled();
    expect(await open(redis)).toBe(owned);
    expect(ping).toHaveBeenCalledTimes(1);
    await cleanup.pop()!();
    expect(duplicate).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    expect(await owned.ping()).toBe("PONG");
  });
  it("does not attach or close a borrowed client that changed mode during PING", async () => {
    const owned = new Redis(url, { keyPrefix: `vext:${namespace}:app:` });
    cleanup.push(async () => owned.disconnect());
    await owned.ping();
    const disconnect = vi.spyOn(owned, "disconnect");
    const ping = owned.ping.bind(owned);
    vi.spyOn(owned, "ping").mockImplementationOnce(async () => {
      const result = await ping();
      await owned.subscribe(namespace);
      return result;
    });
    await expect(open({ namespace, instance: owned })).rejects.toThrow(
      /instance validation/,
    );
    expect(disconnect).not.toHaveBeenCalled();
    await owned.unsubscribe(namespace);
    expect(await owned.ping()).toBe("PONG");
  });
  it("shares the same live client with jobs while keeping the scheduler independent", async () => {
    const tick = vi.fn();
    const now = new Date("2026-01-01T00:00:00Z");
    const test = await createTestJobScheduler({
      rootDir,
      now,
      plugins: true,
      services: false,
      middlewares: false,
      config: { redis: { namespace, url }, logger: { level: "silent" } },
      jobs: [
        defineJob({
          name: "probe",
          cron: "* * * * * *",
          async handler({ app }) {
            const client = app.redis as Redis;
            tick(client, await client.ping());
          },
        }),
      ],
    });
    cleanup.push(test.close);
    await test.tick(new Date(+now + 1000));
    expect(tick).toHaveBeenCalledWith(test.app.redis, "PONG");
  });
  it.each(["hono", "koa", "fastify", "express", "native"])(
    "reuses a single %s client across concurrent operations",
    async (adapter) => {
      const client = await open({ namespace, url }, adapter);
      const id = await client.client("ID");
      const reads = await Promise.all(
        Array.from({ length: 20 }, async (_, i) => {
          await client.set("k" + i, "ok", "EX", 10);
          return client.get("k" + i);
        }),
      );
      expect(reads.every((value) => value === "ok")).toBe(true);
      expect(await client.client("ID")).toEqual(id);
      await client.del(...reads.map((_, i) => "k" + i));
    },
  );
});
