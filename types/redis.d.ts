import type { Redis, RedisOptions } from "ioredis";
import type {} from "vextjs";

type ClientOptions = Pick<
  RedisOptions,
  "host" | "port" | "db" | "username" | "password" | "tls"
> & { host: string };
type Connection =
  | { url: string; uri?: never; client?: never; instance?: never }
  | { uri: string; url?: never; client?: never; instance?: never }
  | { client: ClientOptions; url?: never; uri?: never; instance?: never }
  | { instance: Redis; url?: never; uri?: never; client?: never };

/** Complete application configuration. Use type-only imports to opt in to app.redis. */
type VextRedisConfig = {
  /** Replaces the complete package/profile/mode scope. */
  namespace?: string;
} & (
  | (Connection & { enabled?: boolean })
  | {
      enabled: false;
      url?: never;
      uri?: never;
      client?: never;
      instance?: never;
    }
);

declare module "vextjs" {
  interface VextApp {
    /** Available after automatic plugin setup when a Redis target is configured. */
    readonly redis: Redis;
  }
  interface VextPluginContext {
    /** Declare dependencies: ["redis"] on consumers. */
    readonly redis: Redis;
  }
}

export type { VextRedisConfig };
