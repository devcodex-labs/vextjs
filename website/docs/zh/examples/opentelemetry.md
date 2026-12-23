# OpenTelemetry 可观测性

`@devcodex/opentelemetry` 将 VextJS 应用的链路（Traces）、指标（Metrics）和日志（Logs）送到本地 JSONL 文件或 OTLP 接收端。本文使用插件 **2.2.0**。插件声明支持 Node.js `^18.19.0 || >=20.6.0`，VextJS peer 为 `>=0.2.5`。同时满足应用所用 VextJS 版本的 Node.js 要求。本文示例的验证基线是 **VextJS 2.2.1 / Node.js 24**，官网构建使用 Node.js 22。声明范围内的其他组合需按应用环境验证。

VextJS 负责加载插件、分发请求和关闭应用。插件负责请求观测、上下文关联、SDK 启动和导出配置。OpenTelemetry SDK 负责采样和批处理。网络负责传输，Collector 负责接收、处理和转发，Elastic、Jaeger 等后端负责相应信号的存储、查询和展示。

<a id="目录速览vextjs-only"></a>
<a id="快速开始vextjs-框架"></a>

## 快速开始

从[快速开始的 TypeScript API 项目](/zh/guide/quick-start)出发。下面三步使用普通模式，仅在应用配置中设置导出目标。

### 1. 安装

```sh
npm install @devcodex/opentelemetry@2.2.0
```

<a id="2-创建插件"></a>

### 2. 注册插件

创建 `src/plugins/otel.ts`。VextJS 会加载该文件的默认导出。

```ts
import { opentelemetryPlugin } from "@devcodex/opentelemetry/vextjs";

export default opentelemetryPlugin();
```

### 3. 配置导出

将以下配置片段合并到 `src/config/default.ts` 的现有默认导出。最终配置通过 `app.config.otel` 读取。它将三种信号写入本地文件，适合首次验证。

```ts
import type { VextConfig } from "vextjs";
import type { OpenTelemetryPluginOptions } from "@devcodex/opentelemetry/vextjs";

const otel: OpenTelemetryPluginOptions = {
  endpoint: "./otel-data",
  metricIntervalMs: 1000,
};

export default {
  otel,
} satisfies Partial<VextConfig>;
```

<a id="3-添加可验证路由并启动"></a>
<a id="4-验证默认状态"></a>
<a id="本地测试无需-docker"></a>
<a id="方案一导出到本地文件推荐"></a>

### 本地验证三种信号

添加完整文件 `src/routes/otel-demo.ts`。使用合成值验证请求日志、子 Span 和自定义计数器。

```ts
import { defineRoutes } from "vextjs";

export default defineRoutes((app) => {
  app.get("/", {}, async (req, res) => {
    const otel = app.otel;
    if (!otel) {
      res.json({ message: "Telemetry unavailable" }, 503);
      return;
    }

    await req.withSpan("otel.demo.operation", (span) => {
      span.setAttribute("demo.operation", "read");
      otel.meter
        .createCounter("otel.demo.requests", { unit: "1" })
        .add(1, { "demo.operation": "read" });
      app.logger.info({ "demo.operation": "read" }, "otel.demo.synthetic");
      res.json({ traceId: otel.getTraceId() });
    });
  });
});
```

在应用根目录运行第一组命令，在另一终端运行两条请求。需要空闲的本地 13000 端口；如果项目只监听其他地址，请改用实际监听地址。

```sh
npm run build
npm start -- --host 127.0.0.1 --port 13000
```

```sh
curl -fsS http://127.0.0.1:13000/otel-demo
curl -fsS http://127.0.0.1:13000/_otel/status
```

预期示例响应包含非空 `traceId`，状态为 `sdk: "initialized"`、`exportMode: "file"`。默认响应包装下字段位于 `data` 中。等待超过一个示例指标周期（1 秒），然后在应用终端按 Ctrl+C，让服务排空请求并刷新批次。在应用根目录的 `otel-data/` 检查当前进程对应的文件：

| 文件                  | 检查内容                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `traces.<pid>.jsonl`  | 请求 Span 和 `otel.demo.operation`；子 Span 与请求具有相同的 trace ID，且子 Span 的 `parentSpanId` 等于请求 Span 的 `spanId`。   |
| `metrics.<pid>.jsonl` | `otel.demo.requests` 的测量值和插件的 HTTP 请求指标。                                                                            |
| `logs.<pid>.jsonl`    | `otel.demo.synthetic` 和活跃 Span 上下文，其中 trace ID 与 span ID 对应 `otel.demo.operation`。若修改了日志级别，应允许 `info`。 |

用新的输出目录可以避免把旧进程的记录当作本次结果。文件验证只涉及本机，检查远程投递时应在接收端再次观察三种信号。

<a id="上报的数据内容"></a>
<a id="traces链路追踪"></a>
<a id="手动追踪业务操作withspan"></a>
<a id="vextjs-插件通过-appotelwithspan"></a>
<a id="c-深层字段自动出现在子-span-中"></a>

## Traces 链路追踪

SDK 的 HTTP 自动插桩在生效时创建请求 Span。VextJS 插件给正在记录的活跃 SERVER Span 添加路由模板、`http.request_id`、`vext.service` 和响应状态等属性，并将 Span 上下文写入 VextJS request context。SDK 自身产生的方法、URL、网络等属性取决于所用插桩和版本。插件中间件不会补建缺失的 SERVER Span。

用 `req.withSpan(name, fn, options?)` 或 `app.otel.withSpan(...)` 追踪业务操作。它们在活跃上下文中运行同步或异步回调，返回回调结果、结束 Span，并在回调抛出异常时记录异常、标记 ERROR 并重新抛出。不要把敏感值放入异常消息。第三个参数接受 OpenTelemetry `SpanOptions`，可设置 `attributes`、`kind` 等。如果手动调用 `app.otel.tracer.startSpan()`，负责结束 Span；`startSpan()` 不会将新 Span 设为活跃上下文。

在活跃上下文内运行下游调用，并验证对端收到传播头以及子 Span 的父级。VextJS 的 `fetch.propagateHeaders` 可转发现有头，生成新 Span 和传播新上下文取决于实际 OpenTelemetry 插桩。未采样的上下文仍可能有 ID，记录中的 ID 也不保证后端有对应 Span。参见 [VextJS 请求上下文](/zh/guide/request-context)。

<a id="metrics指标监控"></a>
<a id="自定义业务指标"></a>

## Metrics 指标监控

插件在请求进入和收口时记录以下指标。匹配路由使用模板作为 `http.route`。进入中间件但没有模板时使用 `<unmatched>`。路由处理器返回或抛出的 404 可计入。Native 未匹配 404 和某些前置短路可能绕过该中间件，SDK 自动插桩可有独立的 Span 和指标。早期 VextJS 的 dev 模式可能将跨 CJS/ESM 的框架错误分类为 500。

| OTLP 指标                     | 类型              | 默认标签                                        |
| ----------------------------- | ----------------- | ----------------------------------------------- |
| `http.server.duration`        | Histogram（ms）   | `http.method`、`http.status_code`、`http.route` |
| `http.server.request.total`   | Counter           | `http.method`、`http.status_code`、`http.route` |
| `http.server.active_requests` | UpDownCounter     | `http.method`                                   |
| `http.server.request.size`    | Histogram（字节） | `http.method`、`http.route`                     |
| `http.server.response.size`   | Histogram（字节） | `http.method`、`http.status_code`               |

大小使用可读的 `Content-Length`，不会为测量而读取流。下游抛出异常或请求取消时不记录响应大小。正常返回的 HTTP 错误响应仍可按响应头记录。时长分桶默认是 `[5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]` 毫秒。SDK 指标读取周期默认 `15000` 毫秒。Node.js 运行时指标来自 SDK 所启用的插桩，按实际导出确认可用名称。Prometheus 等后端可能把点转成下划线或添加单位和类型后缀，按接收端的转换配置查询。

通过 `app.otel.meter` 创建业务计数器或直方图。生产代码可在依赖 `opentelemetry` 的 VextJS 插件中创建并复用 instrument。用 `metrics.labels` 给请求时长和总数增加低基数标签，例如固定的业务类别。用户 ID、请求 ID、完整 URL 或自由输入不适合用作指标标签。

<a id="logs日志关联"></a>
<a id="日志字段规划"></a>
<a id="a-落地日志字段stdout--file-json"></a>
<a id="字段对照表"></a>
<a id="b-otel-logslogrecord--collector"></a>

## Logs 日志关联

VextJS 的 stdout 或本地日志由框架 logger 管理，可用 `requestId` 关联请求。默认 logger 还可读取插件写入 request context 的 `trace_id` 和 `span_id`。这些字段是请求上下文中的副本；进入子 Span 时，需在相应作用域读取 SDK 当前 ID。自定义 logger 可以覆盖这些字段，参见[日志指南](/zh/guide/logger)。

启用导出时，插件默认桥接根 `app.logger` 的 `debug`、`info`、`warn`、`error`、`fatal`，遵循当前日志级别，并保留原 logger 调用。OTel LogRecord 有独立正文、级别、属性和当前 Span 上下文。无活跃上下文的记录可导出，但没有可靠的 trace 关联。根 logger 的 `trace` 和 child logger 不经此桥接。

桥接只复制普通顶层标量属性，过滤常见认证、Cookie、口令、令牌、API key 和异常堆栈键，以及命中的 VextJS `logger.redactKeys` / `logger.redactPaths` 顶层字段；直接传入的 Error 只保留标准错误类别，常见框架错误诊断会替换正文。过滤也适用于配置的 `logs.globalAttributes`。原 logger 仍收到原始参数，应单独配置它的脱敏。应用自由文本、显式 `app.otel.logger.emit()` 的逐条属性、手动 Span 和第三方插桩有各自的输入边界，需在源头脱敏。

显式调用 `app.otel.logger.emit(level, message, attributes?)` 可直接发送 OTel 日志。逐条属性覆盖同名 `logs.globalAttributes`。用 `logs.bridgeAppLogger: false` 只关闭根桥接；仍可使用显式 API。跨三信号的静态字段放入 `resourceAttributes`。

<a id="声明式采集capture"></a>

## 声明式 capture

`capture` 只向正在记录的请求 Span 写属性。默认没有开启请求字段采集。headers 在开始阶段读取，query、params 和已解析的 body 在收口阶段读取。插件不会为采集额外解析请求体，也不会读取未缓存的流。

在 `src/config/default.ts` 中保留快速开始的类型导入及 `otel` 对象，使用下面的默认导出。只有实际收到相应字段时才可能采到值。

```ts
const capture: OpenTelemetryPluginOptions["capture"] = {
  headers: ["x-client-kind"],
  query: { fields: ["view"], exclude: ["debug"] },
  params: ["id"],
  body: {
    fields: {
      kind: { from: "item.kind", maxLength: 32 },
      reference: { from: "item.reference", redact: true },
    },
    output: "attributes",
  },
  maxValueLength: 128,
};

export default { otel: { ...otel, capture } } satisfies Partial<VextConfig>;
```

| 配置                                 | 行为                                                                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headers`、`query`、`params`、`body` | 每个来源可用字符串白名单、字段规则映射或来源选项。四类来源均可用 `true`、`"*"` 或 `{ mode: "all" }` 显式选择全量。                                                                                                                  |
| `mode`、`fields`、`exclude`          | 默认 `allowlist`，用 `fields` 选择或重命名字段，`exclude` 接受字符串和正则表达式。设置全量时用排除和脱敏明确限制采集。                                                                                                              |
| `from`、`redact`、`maxLength`        | 字段规则可映射源字段（body 支持点分路径）、用 `true` 或固定字符串脱敏，并限制字符串长度。                                                                                                                                           |
| `sensitiveKeys`、`maxValueLength`    | 来源配置优先于 capture 全局配置；内置敏感键规则仍生效。默认字符串长度上限为 256。                                                                                                                                                   |
| `maxDepth`、`maxItems`               | 默认深度 6、数组元素数 50，用于限制递归展开及快照清理。                                                                                                                                                                             |
| `output`、`snapshot`                 | `attributes`（默认）、`snapshot`、`both`。没有显式 `output` 时，`snapshot: true` 等同于 `both`。快照是经过筛选和清理的 JSON 字符串，键名为 `request.headers.raw`、`request.query.raw`、`request.params.raw` 或 `request.body.raw`。 |

快照按投影后的字段名执行清理，重命名时按输出字段名配置敏感键规则。单字段 `redact` 和 `maxLength` 只作用于展开属性。省略 `fields` 或给出空字段列表时，快照可能包含整个来源。序列化字符串可能被截断，因而不一定是有效 JSON。敏感来源应关闭快照。全量模式下，展开属性同样不执行单字段规则。`mode: "all"` 的保护依赖来源级排除和实际生效的敏感键规则。

展开属性的前缀依次是 `http.request.header.`、`http.request.query.`、`http.request.param.`、`http.request.body.`。优先使用白名单。全量或快照只适合受控排查，内置名称规则无法识别所有个人信息、业务凭据或自由文本中的秘密。

## tracing 与 lifecycle 回调

`tracing.startAttributes` / `endAttributes` 接受静态标量映射或同步 `(ctx, req) => attributes`，只给记录中的 SERVER Span 添加字段，同名自定义属性可覆盖本阶段的 capture 字段。`spanNameResolver(ctx, req)` 在开始和收口阶段都可调用，宜使用路由模板。`metrics.labels` 也接受映射或同步解析函数，在收口时用于时长和请求总数。

`tracing.ignorePaths` 接受精确路径字符串或正则表达式，同时跳过插件的 Span 标注和 HTTP 指标。SDK 自动插桩、生命周期回调仍可运行。`tracing.enabled: false` 关闭插件的 Span 标注，`metrics.enabled: false` 关闭插件的 HTTP 指标；它们分别控制各自的信号处理。

使用 `lifecycle.onStart(ctx, req)` 和 `onEnd(ctx, req, info)` 执行副作用，例如轻量诊断。回调不被等待，失败不会替换应用响应。`ctx` 包含阶段、方法、路径、模板、请求 ID 和可用请求数据；收口时还有状态、耗时和已知大小。`info` 带有 `traceId`、`statusCode`、整数毫秒 `latencyMs`，以及异常或取消时的可选 `error`。中间件对已进入的请求只收口一次。支持关闭钩子的 Adapter 在传输结束时收口，旧 Adapter 使用 `finally`；响应头发送前断连可按 499 记录。中间件转发业务异常。

沿用快速开始的类型导入与 `otel` 对象，改用下面的默认导出。同时启用 capture 时使用 `otel: { ...otel, capture, ...observation }`。示例的结束回调记录 HTTP 状态。

```ts
const observation: OpenTelemetryPluginOptions = {
  tracing: {
    ignorePaths: ["/health"],
    startAttributes: { "app.component": "api" },
    endAttributes: (ctx) => ({ "app.route": ctx.route ?? "<unmatched>" }),
    spanNameResolver: (ctx) =>
      ctx.route ? `${ctx.method} ${ctx.route}` : ctx.method,
  },
  metrics: {
    labels: { "app.component": "api" },
  },
  lifecycle: {
    onEnd(_ctx, req, info) {
      req.app.logger.info({ statusCode: info.statusCode }, "request.completed");
    },
  },
};

export default {
  otel: { ...otel, ...observation },
} satisfies Partial<VextConfig>;
```

<a id="配置方式vextjs"></a>
<a id="opentelemetryplugin-选项"></a>

## 完整配置参考

下面的字段可用于 `app.config.otel` 或 `opentelemetryPlugin(options)`。普通接入用应用配置统一管理。标为“早期”的 SDK 字段在 `package.json` 的 `vext.otel` 中也有对应项。

| 字段                          | 默认值与作用                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `enabled`（早期）             | 显式 `false` 跳过设置。普通模式显式 `true` 可在没有目标时启动 SDK，或允许通用环境目标回退。                      |
| `preloadSdk`（早期）          | 默认不强制早期启动。只有启动前的 `vext.otel.preloadSdk` 能启用早期路径，在应用配置或插件选项中提供它已经太晚。   |
| `serviceName`（早期）         | 显式配置 → `OTEL_SERVICE_NAME` → 应用包名 → `vext-app`。                                                         |
| `endpoint`（早期）            | 默认无目标。支持 `none`、本地目录和网络地址，见[导出方式与鉴权](#导出方式与鉴权)。                               |
| `protocol`（早期）            | `http`（默认）或 `grpc`。配置文件类型只接受这两个值。                                                            |
| `headers`、`insecure`（早期） | 网络鉴权头和 gRPC TLS 控制，按目标解析。                                                                         |
| `sampling.ratio`（早期）      | `0` 至 `1`；无自定义设置时默认使用 SDK 的 parent-based 默认采样。                                                |
| `metricIntervalMs`（早期）    | 正数，默认 `15000` 毫秒。                                                                                        |
| `resourceAttributes`（早期）  | 三信号共享的字符串、数字或布尔属性。插件默认提供版本和环境属性，最终服务名由 `serviceName` 决定。                |
| `statusEndpoint`              | 默认 `true`。置为 `false` 只禁用插件诊断路由。                                                                   |
| `tracing`                     | `enabled` 默认 `true`；`ignorePaths` 默认空；`spanNameResolver`、`startAttributes`、`endAttributes` 默认未配置。 |
| `metrics`                     | `enabled` 默认 `true`；`durationBuckets` 使用前述默认分桶，`labels` 默认无自定义标签。                           |
| `capture`、`lifecycle`        | 默认不采集请求字段、无用户回调。                                                                                 |
| `logs`                        | `globalAttributes` 默认空；有有效导出时 `bridgeAppLogger` 默认开启。                                             |

<a id="推荐顺序"></a>
<a id="不配置上报地址会怎样"></a>
<a id="第二层运行期插件行为srcpluginsotelts"></a>

### 普通模式优先级与开关

- 先检查禁用：插件选项、最终应用配置或 `vext.otel.enabled` 任一为 `false`，或进程级禁用开关开启，均可跳过插件 setup。
- SDK 目标和明确提供的标量按插件选项 → 最终 `app.config.otel` → `package.json vext.otel` → 适用的环境变量或默认值解析。无显式目标时，只有某一层明确设置 `enabled: true` 才使用 `OTEL_EXPORTER_OTLP_ENDPOINT` 回退。SDK 资源属性按 package → 应用 → 插件逐键覆盖。五个观测对象 `tracing`、`metrics`、`capture`、`lifecycle`、`logs` 使用一层浅合并，插件选项的同名字段胜出。
- 导出 `headers`、`insecure` 只从选中目标所在层或更高层选取。环境认证和 TLS 材料还要匹配实际目标和协议。更换目标时一并检查认证。
- 未配置目标且未显式启用时，普通 setup 仍可挂载观测接口，但不会自行启动 SDK；没有其他 SDK 时状态为 `noop`。`endpoint: "none"` 或明确的空字符串禁止目标回退；可配合 `enabled: true` 得到已启动但无出口的 SDK。插件彻底禁用则跳过其扩展、中间件、日志桥接和诊断路由；如采用早期模式，启动前用全局开关禁用 SDK。

<a id="先理解vextjs-配置入口与初始化顺序"></a>
<a id="第一层预加载阶段默认导出配置packagejson推荐"></a>
<a id="packagejson-vextotel"></a>

### 早期模式优先级与冲突

VextJS CLI 在应用加载前可从直接依赖发现包的 preload。默认 preload 仅注册 ESM loader hook，普通 SDK 到插件 setup 才启动。显式早期模式以 `package.json vext.otel` → 适用的进程环境变量 → 默认值解析 SDK 配置，可直接回退到环境目标。应用 setup 继续读取请求、日志及状态路由选项。

SDK 在同一进程由首次成功启动的配置持有。已经设置的服务名、资源、采样、时间间隔和出口不能用后到的配置替换。若检测到显式配置冲突，插件写入脱敏诊断并跳过应用观测，状态路由若开启仍可显示既有 SDK。早期 SDK 在没有出口且具备 deferred 挂载条件时，可在 setup 接入兼容的导出器；延迟挂载要求 SDK 解析后的目标为 `"none"`。显式空字符串也关闭导出，但不会让早期 SDK 进入可延迟挂载状态。延迟挂载不能替换已有出口，也不能补采此前的数据。不同应用需要隔离的 SDK 设置时，使用独立进程。

### 环境变量

| 变量                                                                                                          | 用途                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_SDK_DISABLED=true`、`VEXT_OTEL_DISABLED`                                                                | 启动前全局禁用。后者接受 `1`、`true`、`yes`、`on`。                                                                              |
| `VEXT_OTEL_PRELOAD=0`、`VEXT_OTEL_FORCE_SDK`                                                                  | 前者只跳过包 preload，普通 setup 可继续。后者用相同的真值显式强制早期 SDK。                                                      |
| `OTEL_NODE_ENABLED_INSTRUMENTATIONS`、`OTEL_NODE_DISABLED_INSTRUMENTATIONS`、`VEXT_OTEL_AUTO_INSTRUMENTATION` | 非空列表筛选 SDK 插桩并触发早期启动，使用逗号分隔的短名称。`VEXT_OTEL_AUTO_INSTRUMENTATION` 的真值触发早期启动，本身不筛选列表。 |
| `OTEL_SERVICE_NAME`、`OTEL_RESOURCE_ATTRIBUTES`、`OTEL_NODE_RESOURCE_DETECTORS`                               | 服务名回退、SDK 资源属性及 detector 选择；插件的 process detector 排除原始命令行及参数。                                         |
| `OTEL_EXPORTER_OTLP_ENDPOINT`、`OTEL_EXPORTER_OTLP_PROTOCOL`                                                  | 通用网络目标及协议回退。环境和早期 package 支持 `http/json`、`http/protobuf` 作为 HTTP 别名，均使用 JSON。                       |
| `OTEL_EXPORTER_OTLP_HEADERS`、`_CERTIFICATE`、`_CLIENT_CERTIFICATE`、`_CLIENT_KEY`（同一前缀）                | 目标绑定的头、CA、客户端证书和私钥文件；信号专属前缀及匹配规则见下文。                                                           |
| `OTEL_EXPORTER_OTLP_INSECURE`、`OTEL_EXPORTER_OTLP_TIMEOUT`                                                   | 前者在匹配通用环境目标时可以为早期裸 gRPC 地址选择明文；后者控制导出超时（毫秒），可由信号专属 timeout 覆盖。                    |
| `OTEL_TRACES_SAMPLER`、`OTEL_TRACES_SAMPLER_ARG`                                                              | 未设置有效配置比例时使用。有效且小于 1 的环境比例会选择插件的 parent-based 比例采样；否则将 sampler 选择交给 SDK。               |
| `OTEL_METRIC_EXPORT_INTERVAL`                                                                                 | 未配置 `metricIntervalMs` 时的 SDK 指标周期（毫秒）。                                                                            |

<a id="高级用法"></a>
<a id="底层-api自定义-spankind--processor-等高级场景"></a>

## 公开 API

| 入口                             | 可用能力                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@devcodex/opentelemetry/vextjs` | `opentelemetryPlugin()`、`OpenTelemetryPluginOptions`、`OtelAppExtension`、`OtelMetrics`。同一入口还导出底层 `createTracingMiddleware()`，普通应用由插件安装它。                                        |
| `app.otel`、`req.withSpan`       | `tracer`、`meter`、五个内置 `metrics` instrument、`logger`、`withSpan`、`getTraceId()`、`getStatus()`。先确认插件扩展已安装；请求方法由中间件注入。                                                     |
| `@devcodex/opentelemetry`        | `withSpan`、`createWithSpan(tracerName)`、`getActiveSpan()`、`getActiveTraceId()`、`getActiveSpanId()`、`getOtelStatus()`、`getOtelLogger()`，以及共享类型。没有活跃 Span 时 ID helper 返回空字符串。   |
| `@devcodex/opentelemetry/log`    | `createOtelLogBridge()` 和可选的 `createStructuredLogFormatter()`，用于自定义日志集成。格式化器输出应用 JSON 日志，不会自行导出 LogRecord。                                                             |
| 主入口的高级接口                 | `attachExporterToSdk()`、`getDeferredState()`、`DeferredSpanProcessor`、`DeferredMetricExporter`、`DeferredLogProcessor` 用于自有适配器或 SDK 集成。不要对已有 VextJS 插件设置重复挂载或配置 delegate。 |

<a id="endpoint--protocol-速查"></a>
<a id="方案二本地-jaeger有-docker-时"></a>
<a id="接入后端"></a>
<a id="本地开发"></a>
<a id="云厂商"></a>

## 导出方式与鉴权

| 目标      | 配置示例与行为                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| JSONL     | `"./otel-data"`、绝对路径、`"file"` / `"local"`（应用工作目录的 `otel-data/`），也接受 `file:` 兼容写法。三种信号分别写入带 PID 的文件。                                                         |
| OTLP/HTTP | `{ endpoint: "http://127.0.0.1:4318", protocol: "http" }`。用接收端基地址，可含路径前缀。插件为三种信号追加 `/v1/traces`、`/v1/metrics`、`/v1/logs`，统一使用 JSON。不要在基地址提前加信号路径。 |
| OTLP/gRPC | `{ endpoint: "https://collector.example:4317", protocol: "grpc" }`。三种信号走同一所选传输，支持 TLS 或 h2c。使用主机和端口，无自定义路径。                                                      |
| 无出口    | `"none"` 或显式空字符串。没有 Collector 投递，也不会写 JSONL。                                                                                                                                   |

普通 setup 或在 setup 阶段延迟挂载导出器时，裸 gRPC `host:port` 默认 h2c。在早期 SDK 启动时创建的导出器，裸地址默认 TLS，并受匹配目标的环境明文设置影响。生产环境的鉴权 gRPC 出口应显式使用 HTTPS 地址或 `insecure: false`，包括延迟挂载。`http://` 或 `insecure: true` 选明文，`https://` 或 `insecure: false` 选 TLS。前缀和开关冲突时该出口无效。HTTP 根据 URL scheme 选择 TLS。不要把用户信息、查询参数或 fragment 放入网络目标 URL。

从部署密钥配置注入同一目标的 `headers`。OTLP/HTTP 使用请求头，gRPC（含 h2c）使用 metadata。显式 `headers` 作为整项使用，不与环境头合并；框架保留的传输头不可在这里设置。也可将 `OTEL_EXPORTER_OTLP_HEADERS` 与同协议的通用环境 endpoint 配对，值为逗号分隔且可百分号编码的 `key=value`。

信号级环境前缀为 `OTEL_EXPORTER_OTLP_TRACES`、`OTEL_EXPORTER_OTLP_METRICS` 或 `OTEL_EXPORTER_OTLP_LOGS`。这些前缀下的 `_ENDPOINT` / `_PROTOCOL` 参与认证匹配，不改变实际出口。信号 endpoint 若显式设置，须匹配最终信号 URL（gRPC 匹配同一目标）；不匹配时不继承该信号的环境认证材料。可用的信号前缀优先于通用前缀。TLS 文件同样按匹配前缀选择；客户端证书和私钥须成对配置。

Collector 可将各信号分发到不同后端。Jaeger 适合查看链路，另外两种信号应在各自接收端验证。托管服务请核对实际区域、协议、接收路径和认证头。此插件的上述指标路径是 OTLP 推送；应用要提供 Prometheus 抓取端点时，需单独配置 [OpenTelemetry Prometheus exporter](https://www.npmjs.com/package/@opentelemetry/exporter-prometheus) 或由 Collector 暴露指标，普通 JSON 路由不提供 Prometheus 指标。

<a id="自动检测auto-instrumentation"></a>
<a id="安装"></a>
<a id="支持的库"></a>
<a id="效果示例"></a>
<a id="禁用特定检测"></a>
<a id="未安装时的行为"></a>

## 自动插桩与显式早期模式

已有依赖随插件安装，普通接入无需再安装自动插桩包。Node HTTP、Undici/fetch、Redis、MongoDB、PostgreSQL、MySQL、RabbitMQ、Kafka 和 gRPC 等均有相应的上游插桩。是否出 Span 取决于 SDK 启动时间、实际库版本、启用的插桩和采样。普通模式不能补采启动前的操作，也不能保证修补已经加载的库。自动插桩组件不可用时，可继续验证手动 Span 和插件指标；自动 Span 不具备相同覆盖。参见[上游插桩列表](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node)。

需要在加载应用配置或业务依赖前启动 SDK 时，保留相同的插件文件，将以下片段合并到应用的 `package.json`，并用 VextJS CLI 启动。早期 SDK 配置只留在启动前来源，应用配置保留观测选项。

```json
{
  "vext": {
    "otel": {
      "preloadSdk": true,
      "serviceName": "orders-api",
      "endpoint": "./otel-data",
      "metricIntervalMs": 1000
    }
  }
}
```

例如设置 `OTEL_NODE_DISABLED_INSTRUMENTATIONS=fs,dns` 可禁用指定插桩，且非空筛选列表会触发早期 SDK；插件已在默认组合中关闭 `fs`。已在其他 preload 中加载的库仍需检查顺序。直接执行 Node 入口会绕过 CLI 注入。在应用根目录使用 `node --import @devcodex/opentelemetry/instrumentation <入口文件>` 时，提前配置可用目标或早期启动触发项，例如 `vext.otel.preloadSdk: true`、`VEXT_OTEL_FORCE_SDK=1` 或非空插桩筛选列表。两者均缺失时，直接 preload 只注册 ESM loader hook。应用自行管理关闭路径。

### 自定义 instrumentation

VextJS 可同时加载项目 `src/preload/` 和直接依赖声明的 preload，项目 preload 先执行。应用自己的 `package.json vext.preload` 不是项目脚本入口。若应用拥有自己的 SDK，按 [Preload 指南](/zh/guide/preload)安排加载顺序并显式管理 provider、导出和关闭，避免与包的自动 SDK 重复启动。应用代码直接导入 `@opentelemetry/api` 或 `@opentelemetry/auto-instrumentations-node` 时，将其声明为应用直接依赖。

<a id="cluster-多进程"></a>

## Cluster、热重载与优雅关停

Cluster 的每个实际服务 Worker 在自己的进程中有 SDK 和导出器，JSONL 按 Worker PID 分开。汇总文件时保留进程身份及资源属性。不要将一个 Worker 的状态当作整个 Cluster 的覆盖或健康证明。

VextJS 在正常关闭时先排空请求，再等待普通 SDK 的关闭；包级早期 SDK 在 setup 交接后也遵循此顺序，包括检测到应用设置冲突的情况。显式 Node preload 保留自身信号处理，应用仍应管理请求排空与进程关闭。批次刷新可能失败，强制终止或收集端不可达时无法保证投递。为排空和导出预留终止宽限时间。

路由热重载可通过 `routes:ready` 恢复插件状态路由；同路径的文件 GET/ANY 路由优先。旧版 VextJS 或删除最后一份路由文件的重载可能没有发出 readiness；此时可重启。改变已启动的 SDK 资源、采样、指标周期或出口时重启对应进程。

<a id="采样降低开销"></a>
<a id="生产最佳实践"></a>

## 生产配置与数据安全

使用 TLS 连接生产接收端，按实际目标管理鉴权与证书。限制对诊断路由和 JSONL 文件的访问，为文件设置保留周期。启用请求头、请求体或业务字段前审查数据分类、字段名单及下游访问权限。避免采集秘密和个人信息，使用低基数标签，并审查运行时插桩自行收集的 URL、查询或数据库属性。

`sampling: { ratio: 0.1 }` 会使用 parent-based 比例采样，无父级的根 Span 按比例采样，有父级的请求遵循父级采样决定。该设置只控制 Trace 采样；指标和日志需要各自的过滤策略。在进程启动前设置或变更后重启。

<a id="_otelstatus-状态检查接口"></a>
<a id="常见问题"></a>
<a id="q-_otelstatus-返回-sdk-noop"></a>
<a id="q-endpoint-显示-localhost-但我配了其他地址"></a>
<a id="q-日志没有-trace_id"></a>
<a id="q-后端收不到数据"></a>
<a id="q-otel--export-failed-grpcsend-timeout"></a>
<a id="q-我直接用-node-distserverjs-启动为什么-sdk-没生效"></a>
<a id="q-测试环境如何彻底禁用"></a>

## 状态诊断与常见问题

默认 `GET /_otel/status` 返回 `sdk`、`serviceName`、`exportMode`、`exportTarget`、`protocol`、`autoInstrumentation` 和 `samplingRatio`，用于查看当前进程的 SDK 启动和出口状态。`autoInstrumentation` 表示有插桩注册，不能逐库证明覆盖。状态可能暴露内部目标；生产中使用 `statusEndpoint: false` 或在入口网关限制访问。插件直接向 Adapter 注册该路由，普通业务路由鉴权不能作为保护。

| 现象                                    | 检查                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sdk: "noop"`、SDK 初始化失败或状态 404 | 检查插件是否加载、全局或局部禁用、是否有目标或显式启用、启动日志、文件路由冲突与热重载。已有第三方 SDK 也可能让包的状态保持 `noop`。                              |
| 实际目标与应用设置不同                  | 查看配置来源、目标绑定和是否已有早期 SDK；冲突时状态仍显示原 SDK。修改启动配置后重启。                                                                            |
| 缺少 trace ID、Span 或子 Span           | 查验活跃上下文、采样决定、`ignorePaths`、库加载顺序、实际支持的库版本，以及是否需要早期模式。                                                                     |
| 接收端无信号、超时或 export failed      | 分别检查三种信号，核对地址、协议、TLS、认证、网络、批处理与指标周期，再查看接收端拒收、丢弃和转发情况。网络延时和接收端瓶颈需要各自的证据。                       |
| 需要在测试进程彻底停用                  | 从进程启动前设置 `OTEL_SDK_DISABLED=true`，或用 `VEXT_OTEL_DISABLED=1` 禁用此包的路径。单用 `endpoint: "none"` 只控制出口，`statusEndpoint: false` 只关诊断路由。 |

将 SDK 状态、Collector 接收、后端持久化分别核实。接收端应检查拒收及 OTLP `partial_success`，存储端应检查相应信号是否可查。一次成功响应、一次本地导出或一次远端接收都不足以证明所有信号已持久化。

## 从 v2.1.x 迁移到 v2.2.0

普通接入保留 `opentelemetryPlugin()` 注册。将旧的启动配置和运行期重复项合并到最终应用配置。例如，从 `package.json` 中移除以下旧片段（同时保留无关 `vext` 设置）：

```json
{
  "vext": {
    "otel": {
      "serviceName": "orders-api",
      "endpoint": "https://collector.example:4318"
    }
  }
}
```

把同一个目标放进 `src/config/default.ts`。沿用快速开始的类型导入，将下列 `otel` 属性纳入默认导出，并保留应用所用的其他配置。

```ts
const migratedOtel: OpenTelemetryPluginOptions = {
  serviceName: "orders-api",
  endpoint: "https://collector.example:4318",
  protocol: "http",
};

export default { otel: migratedOtel } satisfies Partial<VextConfig>;
```

| 旧配置或假设                                         | v2.2.0 迁移工作                                                                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 普通模式依赖 `package.json vext.otel` 和插件参数分层 | 使用 `app.config.otel` 集中配置。确实需要早期 SDK 时保留启动前字段，清除冲突的应用设置。                                                |
| 只设置环境目标就期望普通模式启动并导出               | 设置应用 endpoint，或明确用 `enabled: true` 允许环境目标回退。                                                                          |
| 早期 Logs 另走 HTTP，或 h2c 无鉴权                   | 为所有信号选择同一协议，重新核对认证与地址绑定。早期启动时创建的裸 gRPC 出口默认 TLS，普通 setup 和延迟挂载默认 h2c，迁移时请显式写明。 |
| 环境认证可能沿用旧目标                               | 按实际目标一起迁移认证和 TLS 凭据，核对每种信号。                                                                                       |
| 仪表盘按原始路径查询或依赖重复错误计数               | 改用路由模板和新的单次收口计数，分别验证经过与绕过插件中间件的请求。                                                                    |
| 状态正常即代表投递成功                               | 状态显示已生效的配置，另查 Collector 和存储。                                                                                           |

<a id="其他框架接入"></a>

## 相关文档

- [插件 2.2.0 README 与其他框架接入](https://github.com/devcodex-labs/opentelemetry/blob/v2.2.0/README.md)
- [插件 2.2.0 发布说明](https://github.com/devcodex-labs/opentelemetry/releases/tag/v2.2.0)
- [VextJS Preload](/zh/guide/preload)、[日志](/zh/guide/logger)和 [Cluster](/zh/guide/cluster)
