import { Redis, type RedisOptions } from "ioredis";
import type { VextPlugin } from "../../../types/plugin.js";
import { assertBorrowable, type RedisTarget } from "./config.js";

function managedClient(target: { url?: string; options: RedisOptions }): Redis {
  const options: RedisOptions = {
    ...target.options,
    lazyConnect: true,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    // Without replay, reject outstanding commands on the first disconnect.
    // Waiting another retry can strand promises when ioredis discards the old queue.
    maxRetriesPerRequest: 0,
  };
  return target.url ? new Redis(target.url, options) : new Redis(options);
}

/** No socket is opened until the existing loader has validated all names and dependencies. */
export function createRedisPlugin(target: RedisTarget): VextPlugin {
  return {
    name: "redis",
    async setup(app, { signal }) {
      const borrowed = "instance" in target;
      // Discovery and dependency checks can outlive the borrowed connection's ready state.
      if (borrowed) assertBorrowable(target.instance, target.keyPrefix);
      let stage = "create";
      let client: Redis | undefined;
      const logger = app.logger;
      // Setup rollback removes close hooks without running them. Also handle
      // aborts while connect/PING is pending, including late completion.
      const close = () => {
        signal.removeEventListener("abort", close);
        if (!client || borrowed) return;
        const owned = client;
        client = undefined;
        // SELECT may be followed by an INFO error from the pending ready
        // check. Keep the listener through shutdown to avoid raw SDK logs.
        if (stage === "SELECT")
          owned.once("end", () => owned.off("error", onError));
        else owned.off("error", onError);
        owned.disconnect();
      };
      const onError = (error: Error & { command?: { name?: string } }) => {
        if (!client) return;
        // ioredis can still signal ready after SELECT failed. Never serve DB 0
        // in place of the configured DB, even on a later reconnect.
        if (error.command?.name === "select") {
          stage = "SELECT";
          close();
          logger.warn("[vextjs] Business Redis SELECT failed (config.redis).");
          return;
        }
        logger.warn("[vextjs] Business Redis connection error");
      };
      try {
        const redis = borrowed ? target.instance : managedClient(target);
        client = redis;
        if (!borrowed) {
          redis.on("error", onError);
          signal.addEventListener("abort", close, { once: true });
          stage = "connect";
          await redis.connect();
          if (!client) throw new Error();
        }
        signal.throwIfAborted();
        stage = "PING";
        if ((await redis.ping()) !== "PONG" || !client) throw new Error();
        signal.throwIfAborted();
        if (borrowed) {
          stage = "instance validation";
          assertBorrowable(redis, target.keyPrefix);
        }
        stage = "app.redis registration";
        logger.debug(
          `[vextjs] Business Redis ready (${borrowed ? "borrowed" : "managed"}, ${redis.options.keyPrefix})`,
        );
        app.extend("redis", redis);
        if (!borrowed) app.onClose(close);
      } catch {
        close();
        throw new Error(
          `[vextjs] Business Redis ${stage} failed (config.redis).`,
        );
      }
    },
  };
}
