# Nacos 接入示例

`@devcodex/nacos` 支持在 VextJS 中按需使用启动配置、运行期动态配置、服务注册与发现。本页使用插件 v0.3.0，验收基线为 `vextjs@2.2.1`。已有 v0.2.12 项目可以继续使用显式 Provider、显式实例端口和默认 setup 注册。

本示例要求 Node.js **`^20.19.0 || >=22.12.0`**。

```sh
npm install @devcodex/nacos@0.3.0
```

## 配置连接及能力

在 `src/config/default.ts` 声明 Nacos 配置，不同环境可在 profile 中覆盖。以下配置只读取配置并发现其他服务。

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

认证字段按服务端配置成对提供，非默认命名空间填写实际 ID。环境变量名是示例，插件从应用配置获取值。Group 和 Data ID 沿用项目既有命名。

### 启动配置

使用启动配置时，在 `src/config/bootstrap.ts` 声明 Provider 和加载策略。

```ts
import { defineBootstrapConfig } from "vextjs";
import { createNacosBootstrapProvider } from "@devcodex/nacos";

export default defineBootstrapConfig({
  providers: [
    createNacosBootstrapProvider({ required: true, timeoutMs: 5_000 }),
  ],
});
```

Provider 从本地默认配置与 profile 合并得到的基础配置读取 `nacos.bootstrap`，补丁由框架合并到最终 `app.config`。可以用 `allowKeys: ["database", "redis"]` 限制顶层配置键，具体键名按项目配置选择。整个读取共用一个预算。必需 Provider 失败会阻止启动，可选 Provider 按框架规则回退本地配置。上下文模式在构建时跳过远程读取。现有显式 Provider 仍可直调 `load()`，并保留历史构建和快照回退语义。

**公共 Redis 配置**　`db-config/config.json` 下发 `redis.client` 时，每个读取它的服务都会满足[业务 Redis](/zh/guide/plugins#redis) 自动启用条件。建议把目标移到 `db-config/redis.json`，仅让需要的服务在 `nacos.bootstrap.configs` 添加 `{ group: "db-config", dataId: "redis.json" }`。公共来源不写 `enabled` 或 `namespace`。无需求的服务可设 `redis.enabled: false`，确认后续来源不覆盖它。空对象不会清除已合并的目标。`allowKeys` 拒绝未列出的根键会导致整个 Provider 失败。强依赖服务可在本地设 `redis.enabled: true` 防止最终目标缺失。运行期订阅无法补足启动配置，改动后需重启。

### 运行期配置、注册与发现

使用任一运行期能力时，在 `src/plugins/nacos.ts` 加入插件。

```ts
import { nacosPlugin } from "@devcodex/nacos";

export default nacosPlugin();
```

在路由或 Service 中使用 `app.remoteConfig?.features?.couponEnabled === true` 读取功能开关。运行期设置挂在稳定的顶层对象上。初拉都失败时初始值为 `{}`，后续有效订阅可恢复。多组可使用同一 Data ID，`config` 先合并，后声明来源优先，数组整体替换。

`await app.nacos?.discover("user-service", "DEFAULT_GROUP")` 返回实例 HTTP 基地址。追加业务路径时编码路径段，例如 `encodeURIComponent(userId)`。发现返回健康、启用且权重为正的候选实例，选择为均匀随机。SDK 实例列表可滞后，最后一个实例下线后仍可能查到旧记录，列表不适合作为探活。无可用实例或查询失败时按业务策略处理拒绝。

只在需要注册应用自身时增加下列配置。

```ts
// nacos 对象内
service: {
  name: "order-service",
  ip: "127.0.0.1",
  group: "DEFAULT_GROUP",
},
registrationMode: "ready",
```

选择消费者能够访问的 IP。省略 `service.port` 会使用最终应用端口，对外映射端口应显式填写。默认 `setup` 在监听前注册，失败阻止启动。单进程 `ready` 在监听后尝试注册，失败时发现不可用，HTTP 和动态配置继续运行。

Cluster Worker 应由部署侧独立 owner 管理注册。Worker 省略 `service` 并使用 `discovery: true` 时，不负责自身注册、续约或注销。Worker 拒绝 `ready`，旧 `setup` 路径保留，共享注册身份在滚动替换时可能重叠。

## 验证连接与退出

使用合成数据先验证 Nacos 权限、命名空间、Group 和 Data ID。分别确认 HTTP 实际监听、注册实例的可达地址、服务关闭后的注销，以及订阅变更是否生效。开发侧根据 SDK 返回实例观察配置结果，探活应直接请求业务服务。SDK 2.6.3 使用旧 HTTP API，服务端兼容以实测为准。

隔离 Nacos 2.5.2 开启默认鉴权后，0.2.12 与 0.3.0 均通过有效最小权限账号的配置读取，错误密码的服务端负对照返回 HTTP 403。旧显式 Provider 在切换到不可达地址后仍可读回旧地址的快照，上下文模式不使用该快照。SDK verbose debug 可能含配置正文，Naming 处理畸形响应时关闭 DEBUG 也可能向 stderr 写入正文片段。v0.3.0 保留这些 SDK 限制。 [插件仓库](https://github.com/devcodex-labs/nacos)
