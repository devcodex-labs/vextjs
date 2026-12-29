# Nacos integration

Use `@devcodex/nacos` to load bootstrap config, subscribe to runtime config, or register and discover services in VextJS. These examples use plugin v0.3.0, verified with `vextjs@2.2.1`. Existing v0.2.12 projects can retain explicit Providers, explicit instance ports, and default setup registration.

This example requires Node.js **`^20.19.0 || >=22.12.0`**.

```sh
npm install @devcodex/nacos@0.3.0
```

## Configure the connection and capabilities

Declare Nacos settings in `src/config/default.ts` and override them in environment profiles as needed. This example loads configuration and discovers other services.

```ts
import type { VextUserConfig } from "vextjs";

export default {
  port: 3000,
  nacos: {
    serverAddr: "127.0.0.1:8848",
    namespace: "public",
    username: process.env.NACOS_USERNAME,
    password: process.env.NACOS_PASSWORD,
    bootstrap: { configs: [{ dataId: "config.json", group: "db-config" }] },
    configs: [
      { dataId: "config.json", group: "common-config" },
      { dataId: "config.json", group: "order-service" },
    ],
    discovery: true,
  },
} satisfies VextUserConfig;
```

Provide both credentials when required by the server. Use the actual namespace ID for a custom namespace. The environment variable names are examples. The plugin reads values from application config and works with existing groups and data IDs.

### Bootstrap configuration

For bootstrap config, declare the Provider and its loading policy in `src/config/bootstrap.ts`.

```ts
import { defineBootstrapConfig } from "vextjs";
import { createNacosBootstrapProvider } from "@devcodex/nacos";

export default defineBootstrapConfig({
  providers: [
    createNacosBootstrapProvider({ required: true, timeoutMs: 5_000 }),
  ],
});
```

The Provider reads `nacos.bootstrap` from the merged base config. VextJS merges the returned patch into the final `app.config`. Use an optional `allowKeys: ["database", "redis"]` to restrict top-level keys to those used by your project. All sources share one time budget. A required Provider failure stops startup. An optional failure follows the framework's fallback rules. Context mode skips remote reads during build. Existing explicit Providers still support direct `load()`, build-time reads and the historical snapshot fallback.

**Shared Redis configuration** — A `redis.client` in `db-config/config.json` activates [business Redis](/guide/plugins#redis) for every reader unless disabled. Move the target to `db-config/redis.json` and add `{ group: "db-config", dataId: "redis.json" }` to `nacos.bootstrap.configs` only in services that need it. Keep `enabled` and `namespace` out of shared data. Other services can set `redis.enabled: false` if no later source overrides it. An empty object retains merged fields. An unlisted root key fails the entire Provider under `allowKeys`. Set `redis.enabled: true` locally to require a final target. Runtime subscriptions cannot supply startup settings. Restart to apply changes.

### Runtime config, registration and discovery

For any runtime capability, add the plugin to `src/plugins/nacos.ts`.

```ts
import { nacosPlugin } from "@devcodex/nacos";

export default nacosPlugin();
```

Use `app.remoteConfig?.features?.couponEnabled === true` to read a feature flag in a route or Service. Runtime config keeps a stable top-level object. If all initial reads fail, the object starts empty and valid subscription updates can populate it. Multiple groups can share a data ID. The plugin applies `config` first, then sources in `configs` in order. Later values win and arrays are replaced.

`await app.nacos?.discover("user-service", "DEFAULT_GROUP")` returns the instance's HTTP base address. Encode path segments such as `encodeURIComponent(userId)` when constructing the business URL. Discovery selects uniformly among healthy, enabled, positive-weight instances. The SDK can retain the final removed instance in its cache. Use a direct application health request for health checks and handle rejected discovery calls.

Add the following settings if this application should register itself.

```ts
// Inside nacos
service: {
  name: "order-service",
  ip: "127.0.0.1",
  group: "DEFAULT_GROUP",
},
registrationMode: "ready",
```

Choose an IP callers can reach. Omitting `service.port` uses the final application port. Set it explicitly when an external mapping exposes a different port. The default `setup` mode registers before listening and stops startup on failure. In a standard single-process entry, `ready` attempts registration after listening. A registration failure disables discovery for that owner while HTTP and runtime config continue.

In Cluster, assign registration to a separate deployment owner. Workers with `discovery: true` and no `service` do not register, renew or deregister themselves. Cluster workers reject `ready`. The existing `setup` mode remains available, and shared registration identities can overlap during rolling replacement.

## Verify connectivity and shutdown

Use synthetic data to verify Nacos permissions, namespace, group and data ID. Verify the live HTTP listener, reachability of the registered instance, deregistration on shutdown, and subscription updates. SDK 2.6.3 uses the legacy HTTP API. Server support depends on verified behavior.

On isolated Nacos 2.5.2 with default authentication enabled, versions 0.2.12 and 0.3.0 both read configuration with a valid least-privilege account. The wrong-password control returned HTTP 403. A legacy explicit Provider can read a snapshot from its previous address after switching to an unreachable address. Context mode skips disk snapshots. SDK verbose debug can expose config bodies. Naming can emit parts of malformed replies to stderr even with debug disabled. These SDK limitations remain in v0.3.0. [Plugin repository](https://github.com/devcodex-labs/nacos)
