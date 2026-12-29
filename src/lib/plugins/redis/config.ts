import { isIP } from "node:net";
import type { Redis, RedisOptions } from "ioredis";
import type { VextConfig } from "../../../types/app.js";
import { isPlainObject } from "../../config-loader.js";
import {
  resolveRedisUrl,
  resolveVextRedisKeyPrefix,
  sanitizeRedisNamespace,
} from "../../redis/index.js";
import type { RuntimeMode } from "../../config-profile.js";

export interface RedisContext {
  rootDir: string;
  configProfile: string;
  runtimeMode: RuntimeMode;
}

export type RedisTarget =
  | { instance: Redis; keyPrefix: string }
  | { url?: string; options: RedisOptions };

const sources = ["url", "uri", "client", "instance"] as const;
const clientKeys = ["host", "port", "username", "password", "db", "tls"];

function invalid(path: string, reason: string): never {
  // Never include the original value, URL or a URL parser exception.
  throw new Error(`[vextjs] config.redis${path} ${reason}`);
}

function validHost(host: unknown): host is string {
  return (
    typeof host === "string" &&
    (isIP(host) !== 0 ||
      (host.length <= 254 &&
        host
          .replace(/\.$/, "")
          .split(".")
          .every((label) =>
            /^[a-z\d_](?:[a-z\d_-]{0,61}[a-z\d_])?$/i.test(label),
          )))
  );
}

function checkUrl(value: unknown, field: string): string {
  const bad = () =>
    invalid(
      "." + field,
      "requires a redis:// or rediss:// URL with host, optional port and numeric database",
    );
  if (
    typeof value !== "string" ||
    !/^rediss?:\/\/[^/?#\s]+(?:\/\d*)?$/.test(value)
  )
    return bad();
  try {
    const url = new URL(value);
    if (
      !validHost(url.hostname.replace(/^\[|\]$/g, "")) ||
      url.port === "0" ||
      /:(?:\/\d*)?$/.test(value) ||
      !Number.isSafeInteger(Number(url.pathname.slice(1)))
    )
      return bad();
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    return value;
  } catch {
    return bad();
  }
}

function checkClient(value: unknown): RedisOptions {
  if (!isPlainObject(value) || !validHost(value.host))
    invalid(".client.host", "requires a hostname or IP address");
  if (Object.keys(value).some((key) => !clientKeys.includes(key)))
    invalid(".client", "contains unsupported connection options");
  const { port, db, username, password, tls } = value;
  if (
    port !== undefined &&
    (typeof port !== "number" ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535)
  )
    invalid(".client.port", "must be an integer from 1 to 65535");
  if (
    db !== undefined &&
    (typeof db !== "number" || !Number.isSafeInteger(db) || db < 0)
  )
    invalid(".client.db", "must be a nonnegative integer");
  if (username !== undefined && typeof username !== "string")
    invalid(".client.username", "must be a string");
  if (password !== undefined && typeof password !== "string")
    invalid(".client.password", "must be a string");
  // ioredis merges TLS options into the transport options after choosing the target.
  if (
    tls !== undefined &&
    (!isPlainObject(tls) ||
      ["host", "port", "path", "socket"].some((key) => Object.hasOwn(tls, key)))
  )
    invalid(".client.tls", "requires TLS options without a connection target");
  return { host: value.host, port, db, username, password, tls };
}

export function assertBorrowable(client: Redis, keyPrefix: string): void {
  if (client.status !== "ready" || client.mode !== "normal")
    invalid(".instance", "requires a ready ioredis client in normal mode");
  if (client.options?.keyPrefix !== keyPrefix)
    invalid(
      ".instance.options.keyPrefix",
      "must match the application Redis prefix",
    );
}

function checkInstance(
  value: unknown,
  keyPrefix: string,
  config: VextConfig,
): Redis {
  const client = value as Redis | null;
  // Multiple installed copies of ioredis may have different constructors.
  if (
    !client ||
    isPlainObject(client) ||
    typeof client.sendCommand !== "function" ||
    typeof client.duplicate !== "function" ||
    typeof client.ping !== "function" ||
    typeof client.pipeline !== "function" ||
    typeof client.get !== "function" ||
    typeof client.set !== "function"
  )
    invalid(".instance", "requires a ready ioredis client in normal mode");
  assertBorrowable(client, keyPrefix);
  const store = config.rateLimit?.store;
  const hub = config.cache?.cacheHub;
  if (
    config.rateLimit?.enabled &&
    typeof store === "object" &&
    store?.client === client
  )
    invalid(".instance", "is already used by rateLimit.store.client");
  if (config.jobs?.enabled !== false && config.jobs?.redis?.client === client)
    invalid(".instance", "is already used by jobs.redis.client");
  if (
    config.cache?.enabled !== false &&
    (hub?.mode === "redis" || hub?.mode === "multi-level")
  ) {
    const primary = hub.mode === "redis" ? hub.client : hub.redis?.client;
    const publisher = hub.distributed;
    if (
      primary === client ||
      (typeof publisher === "object" &&
        publisher?.enabled !== false &&
        publisher?.redis === client)
    )
      invalid(".instance", "is already used by cache.cacheHub");
  }
  return client;
}

/** Only the application plugin loader resolves the fully merged business target. */
export function resolveAppRedis(
  config: VextConfig,
  context: RedisContext,
): RedisTarget | undefined {
  if (!Object.hasOwn(config, "redis") || !isPlainObject(config.redis)) return;
  const redis = config.redis;
  const enabled = Object.hasOwn(redis, "enabled") ? redis.enabled : undefined;
  if (enabled === false) return;
  if (enabled !== undefined && enabled !== true)
    invalid(".enabled", "must be a boolean");
  const present = sources.filter((key) => Object.hasOwn(redis, key));
  if (!present.length && enabled !== true) return;
  if (present.length !== 1)
    invalid("", "requires exactly one of url, uri, client or instance");
  const allowed = ["enabled", "namespace", ...sources];
  if (Object.keys(redis).some((key) => !allowed.includes(key)))
    invalid("", "contains unsupported options");
  const namespace = Object.hasOwn(redis, "namespace")
    ? redis.namespace
    : undefined;
  if (
    namespace !== undefined &&
    (typeof namespace !== "string" ||
      !/^[a-zA-Z0-9_.-]+$/.test(namespace) ||
      sanitizeRedisNamespace(namespace) !== namespace)
  )
    invalid(
      ".namespace",
      "must be a stable nonempty identifier using letters, numbers, dots, underscores or hyphens",
    );
  const keyPrefix = resolveVextRedisKeyPrefix({
    ...context,
    module: "app",
    namespace,
  });
  const source = present[0]!;
  if (source === "instance")
    return {
      instance: checkInstance(redis.instance, keyPrefix, config),
      keyPrefix,
    };
  if (source === "client")
    return { options: { ...checkClient(redis.client), keyPrefix } };
  return {
    url: checkUrl(resolveRedisUrl({ [source]: redis[source] }, {}), source),
    options: { keyPrefix },
  };
}
