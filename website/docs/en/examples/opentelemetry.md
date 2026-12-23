# OpenTelemetry Observability

`@devcodex/opentelemetry` exports VextJS traces, metrics, and logs to local JSONL files or an OTLP receiver. This guide uses plugin **2.2.0**. The plugin declares Node.js `^18.19.0 || >=20.6.0` and a VextJS peer range of `>=0.2.5`. Also meet the Node.js requirement of your VextJS version. The example verification baseline is **VextJS 2.2.1 / Node.js 24**. The documentation build uses Node.js 22. Verify other combinations in your application environment.

VextJS loads plugins, dispatches requests, and shuts down the application. The plugin handles request observation, context correlation, SDK startup, and exporter configuration. The OpenTelemetry SDK handles sampling and batching. The network carries exports, the Collector receives, processes, and forwards them, and backends such as Elastic and Jaeger store and expose the signals they support.

<a id="directory-overview-vextjs-only"></a>
<a id="quick-start-vextjs-framework"></a>

## Quick start

Start with the [TypeScript API project in Quick Start](/guide/quick-start). These three steps use ordinary mode and set the export target in the application config.

<a id="1-installation"></a>

### 1. Install

```sh
npm install @devcodex/opentelemetry@2.2.0
```

<a id="2-create-plug-in"></a>

### 2. Register the plugin

Create `src/plugins/otel.ts`. VextJS loads the default export from this file.

```ts
import { opentelemetryPlugin } from "@devcodex/opentelemetry/vextjs";

export default opentelemetryPlugin();
```

### 3. Configure export

Merge this fragment into the existing default export in `src/config/default.ts`. The plugin reads the final value from `app.config.otel`. The configuration writes all three signals to local files for initial verification.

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

<a id="3-add-a-verifiable-route-and-start"></a>
<a id="4-verify-the-default-state"></a>
<a id="local-testing-no-docker-required"></a>
<a id="option-1-export-to-local-files-recommended"></a>

### Verify all three signals locally

Add the complete file `src/routes/otel-demo.ts`. It uses synthetic values to verify a request log, a child span, and a custom counter.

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

Run the first block from the application root, then send both requests from another terminal. This example needs a free local port 13000. Use the actual listening address if your project binds elsewhere.

```sh
npm run build
npm start -- --host 127.0.0.1 --port 13000
```

```sh
curl -fsS http://127.0.0.1:13000/otel-demo
curl -fsS http://127.0.0.1:13000/_otel/status
```

Expect a nonempty `traceId` in the demo response and `sdk: "initialized"` and `exportMode: "file"` in the status response. With default response wrapping, these fields are under `data`. Wait longer than one example metric interval (one second), then press Ctrl+C in the application terminal so the service can drain and flush pending batches. Inspect the files for the current process under `otel-data/` in the application root.

| File                  | What to check                                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `traces.<pid>.jsonl`  | The request span and `otel.demo.operation`. Both have the same trace ID, and the child's `parentSpanId` matches the request span's `spanId`.          |
| `metrics.<pid>.jsonl` | A measurement for `otel.demo.requests` and the plugin's HTTP request metrics.                                                                         |
| `logs.<pid>.jsonl`    | `otel.demo.synthetic` and its active span context, with the trace and span IDs of `otel.demo.operation`. If you changed logging levels, allow `info`. |

Use a fresh output directory to distinguish this run from older processes. Repeat the three-signal check at the receiver when verifying remote delivery.

<a id="reported-data-content"></a>
<a id="traces-link-tracing"></a>
<a id="manually-track-business-operations-withspan"></a>
<a id="vextjs-plugin-via-appotelwithspan"></a>
<a id="c-deeper-fields-in-child-spans"></a>

## Traces

When active, the SDK's HTTP instrumentation creates request spans. The VextJS plugin adds the route template, `http.request_id`, `vext.service`, and response status to an active recording SERVER span. It also copies its context into VextJS request context. Method, URL, and network attributes produced by the SDK depend on its instrumentation and version. The plugin middleware requires an existing SERVER span for request annotation.

Use `req.withSpan(name, fn, options?)` or `app.otel.withSpan(...)` to trace business operations. Both run a synchronous or asynchronous callback in the active context, return its result, and end the span. If the callback throws, the helper records the exception, marks the span ERROR, and rethrows. Keep sensitive values out of exception messages. The third parameter accepts OpenTelemetry `SpanOptions`, including `attributes` and `kind`. With `app.otel.tracer.startSpan()`, end the span yourself and explicitly activate it if child operations need its context.

Run downstream calls in the active context and verify the received propagation headers and the child's parent. VextJS `fetch.propagateHeaders` can forward existing headers. Creating an outbound span and propagating its context depends on the active OpenTelemetry instrumentation. Unsampled contexts can still have IDs, and an ID in a log is insufficient evidence that the backend has its span. See [VextJS request context](/guide/request-context).

<a id="metrics-metric-monitoring"></a>
<a id="custom-business-metrics"></a>

## Metrics

The plugin records these metrics as requests enter and settle. Matched routes use the template for `http.route`. Requests that reach the middleware without a template use `<unmatched>`. A route handler's returned or thrown 404 can count. Native unmatched 404s and some early exits can bypass this middleware. Independent SDK instrumentation can emit its own spans and metrics. Older VextJS dev setups can classify framework errors crossing CJS/ESM boundaries as 500.

| OTLP metric                   | Type              | Default labels                                  |
| ----------------------------- | ----------------- | ----------------------------------------------- |
| `http.server.duration`        | Histogram (ms)    | `http.method`, `http.status_code`, `http.route` |
| `http.server.request.total`   | Counter           | `http.method`, `http.status_code`, `http.route` |
| `http.server.active_requests` | UpDownCounter     | `http.method`                                   |
| `http.server.request.size`    | Histogram (bytes) | `http.method`, `http.route`                     |
| `http.server.response.size`   | Histogram (bytes) | `http.method`, `http.status_code`               |

Sizes come from available `Content-Length` headers. Streams are not read for measurement. The plugin omits response size when downstream execution throws or the request is aborted. A normally returned HTTP error status can still have a size. Default duration bucket boundaries are `[5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]` milliseconds. The SDK reads metrics every `15000` milliseconds by default. Node.js runtime metrics come from the instrumentation the SDK enables. Inspect actual output for names. Backends such as Prometheus can replace dots with underscores and add unit or type suffixes. Use the names produced by your receiver configuration.

Create business counters and histograms with `app.otel.meter`. Production code can create and reuse instruments in a VextJS plugin that depends on `opentelemetry`. Use `metrics.labels` for low-cardinality categories on request duration and total. Keep user IDs, request IDs, full URLs, and arbitrary input out of metric labels.

<a id="logs-log-correlation"></a>
<a id="log-field-planning"></a>
<a id="a-application-log-fields-stdout--file-json"></a>
<a id="field-reference"></a>
<a id="b-otel-logs-logrecord--collector"></a>

## Logs

VextJS manages stdout and local application output through its logger. Use `requestId` to correlate a request. The default logger can also read `trace_id` and `span_id` copied into VextJS request context. These copies do not follow child spans. Read the current IDs from the SDK within the relevant scope. A custom logger can override these fields. See the [Logger guide](/guide/logger).

With export configured, the plugin bridges root `app.logger` calls at `debug`, `info`, `warn`, `error`, and `fatal` by default. It honors the current log level and preserves the original logger call. The OTel LogRecord has its own body, severity, attributes, and active span context. Records can be exported without an active context, with no reliable trace link. Root `trace` calls and child loggers stay on the application logger path.

The bridge copies ordinary top-level scalar attributes. It filters common authentication, cookie, password, token, API key, and error stack keys, plus matching top-level VextJS `logger.redactKeys` and `logger.redactPaths` entries. A directly passed Error contributes only a standard error type, and the bridge substitutes generic bodies for common framework error diagnostics. Configured `logs.globalAttributes` are filtered too. Configure application log redaction independently because the original logger receives the original arguments. Redact free text, per-record attributes passed to `app.otel.logger.emit()`, manual span data, and third-party instrumentation data at the source.

Call `app.otel.logger.emit(level, message, attributes?)` to emit an OTel record directly. Per-record attributes override matching `logs.globalAttributes`. Set `logs.bridgeAppLogger: false` to disable the root bridge while retaining explicit emission. Use `resourceAttributes` for static attributes shared by all three signals.

<a id="declarative-capture-capture"></a>

## Declarative capture

`capture` adds attributes to recording request spans. Request-field capture is off by default. It reads headers at request start and query, params, and the already-parsed body at settlement. Body capture uses the parsed value supplied by VextJS and leaves unread request streams alone.

In `src/config/default.ts`, keep the quick-start type imports and `otel` object and replace the default export with the one below. Only request fields present at runtime can produce values.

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

| Configuration                        | Behavior                                                                                                                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headers`, `query`, `params`, `body` | Each source accepts a string allowlist, a field-rule map, or source options. All four accept an explicit full selection with `true`, `"*"`, or `{ mode: "all" }`.                                                                                             |
| `mode`, `fields`, `exclude`          | Defaults to `allowlist`. Use `fields` to select or rename fields and `exclude` for strings or regular expressions. Set exclusions and redaction when using full capture.                                                                                      |
| `from`, `redact`, `maxLength`        | A field rule can select a source field (dotted paths for body), redact using `true` or a replacement string, and limit string length.                                                                                                                         |
| `sensitiveKeys`, `maxValueLength`    | Source settings take precedence over capture-wide settings. Built-in sensitive-key rules still apply. The default string limit is 256.                                                                                                                        |
| `maxDepth`, `maxItems`               | Default depth 6 and array item limit 50 constrain recursive expansion and snapshot sanitization.                                                                                                                                                              |
| `output`, `snapshot`                 | `attributes` (default), `snapshot`, or `both`. Without an explicit `output`, `snapshot: true` means `both`. Snapshots are projected and sanitized JSON strings under `request.headers.raw`, `request.query.raw`, `request.params.raw`, or `request.body.raw`. |

Snapshot sanitization uses projected names, so configure sensitive-key rules for renamed fields under their output names. Per-field `redact` and `maxLength` apply to expanded attributes only. With empty or omitted `fields`, snapshot output can include the entire source. The serialized string can also be truncated and may stop being valid JSON. Keep snapshot output off for sensitive sources. Full capture also skips individual field rules for expanded attributes. With `mode: "all"`, protection relies on source exclusions and effective sensitive-key rules.

Expanded attributes use `http.request.header.`, `http.request.query.`, `http.request.param.`, and `http.request.body.` respectively. Prefer allowlists. Reserve full capture and snapshots for controlled diagnostics. Built-in key patterns only recognize known names and cannot reliably identify personal data, application credentials, or secrets in arbitrary text.

## tracing and lifecycle callbacks

`tracing.startAttributes` and `endAttributes` take a static scalar map or synchronous `(ctx, req) => attributes`. They annotate only a recording SERVER span and can override capture attributes with the same key in that phase. `spanNameResolver(ctx, req)` can run at start and settlement. Use a route template for stable names. `metrics.labels` also accepts a map or synchronous resolver and applies to duration and request-total metrics at settlement.

`tracing.ignorePaths` accepts exact path strings or regular expressions and skips both plugin span annotation and plugin HTTP metrics. SDK instrumentation and lifecycle callbacks can still run. `tracing.enabled: false` disables the plugin's span annotation, and `metrics.enabled: false` disables the plugin's HTTP metrics.

Use `lifecycle.onStart(ctx, req)` and `onEnd(ctx, req, info)` for side effects such as lightweight diagnostics. The middleware does not await them. Their failures leave the application response intact. `ctx` contains the phase, method, path, template, request ID, and available request data. At settlement it also contains status, latency, and known sizes. `info` contains `traceId`, `statusCode`, integer `latencyMs`, and optional `error` on failure or cancellation. The middleware settles each request that enters it once. Adapters with a close hook settle at transport completion. Older adapters use `finally`. A disconnect before response headers can be recorded as 499. Business errors continue to propagate.

With the quick-start imports and `otel` object in scope, use the default export below. To combine this with capture, use `otel: { ...otel, capture, ...observation }`. The example end callback logs the HTTP status.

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

<a id="configuration-method-vextjs"></a>
<a id="complete-configuration-reference"></a>
<a id="opentelemetryplugin-options"></a>

## Configuration reference

These fields can be supplied in `app.config.otel` or `opentelemetryPlugin(options)`. Use application configuration to centralize ordinary setup. SDK fields marked “early” are also available in `package.json` under `vext.otel`.

| Field                         | Default and behavior                                                                                                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled` (early)             | Explicit `false` skips setup. In ordinary mode, explicit `true` allows SDK startup without a target or fallback to the generic environment target.                                       |
| `preloadSdk` (early)          | Early startup is off by default. Set `vext.otel.preloadSdk` before startup. Application configuration and plugin options are evaluated too late for early startup.                       |
| `serviceName` (early)         | Explicit setting → `OTEL_SERVICE_NAME` → application package name → `vext-app`.                                                                                                          |
| `endpoint` (early)            | No target by default. Supports `none`, a local directory, and a network address. See [Export and authentication](#export-and-authentication).                                            |
| `protocol` (early)            | `http` (default) or `grpc`. These are the two values accepted by the application configuration type.                                                                                     |
| `headers`, `insecure` (early) | Network authentication headers and gRPC TLS selection, resolved per target.                                                                                                              |
| `sampling.ratio` (early)      | `0` to `1`. Without custom settings, the SDK's default parent-based sampling applies.                                                                                                    |
| `metricIntervalMs` (early)    | Positive number, default `15000` milliseconds.                                                                                                                                           |
| `resourceAttributes` (early)  | String, number, and boolean attributes shared by all three signals. The plugin supplies default version and environment attributes, and `serviceName` determines the final service name. |
| `statusEndpoint`              | Defaults to `true`. Set `false` to disable only the plugin diagnostics route.                                                                                                            |
| `tracing`                     | `enabled` defaults to `true`, `ignorePaths` is empty, and `spanNameResolver`, `startAttributes`, and `endAttributes` are unset.                                                          |
| `metrics`                     | `enabled` defaults to `true`. `durationBuckets` uses the boundaries listed above, and there are no custom `labels` by default.                                                           |
| `capture`, `lifecycle`        | No request field capture or user callbacks by default.                                                                                                                                   |
| `logs`                        | `globalAttributes` is empty by default. `bridgeAppLogger` is on by default with an active exporter.                                                                                      |

<a id="recommended-order"></a>
<a id="what-happens-without-an-export-address"></a>
<a id="second-layer-runtime-plug-in-behavior-srcpluginsotelts"></a>

### Ordinary mode precedence and switches

- Disable conditions are checked first. `enabled: false` in plugin options, final application configuration, or `vext.otel`, or a process-wide disable switch, is sufficient to skip plugin setup.
- SDK targets and explicit scalar settings resolve from plugin options → final `app.config.otel` → `package.json vext.otel` → applicable environment variables or defaults. With no explicit target, fallback to `OTEL_EXPORTER_OTLP_ENDPOINT` requires `enabled: true` in one of those layers. Resource attributes merge per key in package → application → plugin order. The five observation objects `tracing`, `metrics`, `capture`, `lifecycle`, and `logs` merge one level deep, with plugin options winning on matching keys.
- The plugin takes explicit exporter `headers` and `insecure` only from the selected target's layer or a higher-priority layer. Environment authentication and TLS material also have to match the resolved target and protocol. Review authentication whenever the target changes.
- With no target and no explicit enable, ordinary setup can expose observation APIs without starting an SDK. Status is `noop` if there is no other SDK. An explicit `endpoint: "none"` or empty string blocks target fallback. Combine it with `enabled: true` to start the SDK without an export destination. Disabling the plugin skips its extension, middleware, bridge, and status route. To also disable startup in early mode, use a process-wide switch before launch.

<a id="understand-vextjs-configuration-and-initialization-order"></a>
<a id="first-layer-default-export-configuration-during-preloading-phase-packagejson-recommended"></a>
<a id="packagejson-vextotel"></a>

### Early mode precedence and conflicts

The VextJS CLI can discover the package preload through direct dependencies before the application loads. By default, preload registers the ESM loader hook, and the SDK starts later during plugin setup. Explicit early mode resolves SDK settings from `package.json vext.otel` → applicable process environment variables → defaults. It can fall back directly to the environment target. Application setup continues to configure request observation, logs, and diagnostics.

The first successful SDK start owns the process configuration. Later settings cannot replace a committed service identity, resource, sampler, interval, or export target. If explicit settings conflict, the plugin writes a sanitized diagnostic and skips application observation. If enabled, the status route can still display the existing SDK. An early SDK with no exporter and deferred attachment available can accept a compatible exporter at setup. The deferred path requires a resolved endpoint of `"none"`. An explicit empty string suppresses export without making the early SDK eligible for deferred attachment. Deferred attachment cannot replace an existing exporter or recover data from before attachment. Use separate processes for applications that require isolated SDK settings.

### Environment variables

| Variable                                                                                                      | Use                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OTEL_SDK_DISABLED=true`, `VEXT_OTEL_DISABLED`                                                                | Disable before startup. The latter accepts `1`, `true`, `yes`, and `on`.                                                                                                                                     |
| `VEXT_OTEL_PRELOAD=0`, `VEXT_OTEL_FORCE_SDK`                                                                  | The first skips package preload while allowing ordinary setup. The second accepts the same true values to force early SDK startup.                                                                           |
| `OTEL_NODE_ENABLED_INSTRUMENTATIONS`, `OTEL_NODE_DISABLED_INSTRUMENTATIONS`, `VEXT_OTEL_AUTO_INSTRUMENTATION` | A nonempty list filters SDK instrumentation and triggers early startup. Use comma-separated short names. A true value for `VEXT_OTEL_AUTO_INSTRUMENTATION` triggers startup without selecting the list.      |
| `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_NODE_RESOURCE_DETECTORS`                               | Service-name fallback, SDK resource attributes, and detector selection. The plugin's process detector omits the raw command line and arguments.                                                              |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL`                                                  | Generic target and protocol fallback. Environment and early package configuration accept `http/json` and `http/protobuf` as HTTP aliases, both with JSON encoding.                                           |
| `OTEL_EXPORTER_OTLP_HEADERS`, `_CERTIFICATE`, `_CLIENT_CERTIFICATE`, `_CLIENT_KEY` (same prefix)              | Target-bound headers and CA, client certificate, and private key files. See below for per-signal prefixes and matching.                                                                                      |
| `OTEL_EXPORTER_OTLP_INSECURE`, `OTEL_EXPORTER_OTLP_TIMEOUT`                                                   | The first can select plaintext for a bare early gRPC address matching the generic environment endpoint. The second controls export timeout in milliseconds and can be overridden by signal-specific timeout. |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`                                                              | Used when no valid explicit configuration ratio is set. A valid environment ratio below 1 selects the plugin's parent-based ratio sampler. Otherwise the SDK selects the sampler.                            |
| `OTEL_METRIC_EXPORT_INTERVAL`                                                                                 | SDK metric interval in milliseconds when `metricIntervalMs` is unset.                                                                                                                                        |

<a id="advanced-usage"></a>
<a id="underlying-api-custom-spankind-processor-and-other-advanced-scenarios"></a>

## Public API

| Entry point                           | Available APIs                                                                                                                                                                                                                                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@devcodex/opentelemetry/vextjs`      | `opentelemetryPlugin()`, `OpenTelemetryPluginOptions`, `OtelAppExtension`, and `OtelMetrics`. Also exports the lower-level `createTracingMiddleware()`, which the plugin installs in ordinary use.                                                             |
| `app.otel`, `req.withSpan`            | `tracer`, `meter`, the five built-in `metrics` instruments, `logger`, `withSpan`, `getTraceId()`, and `getStatus()`. Check that the app extension is installed. The middleware injects the request helper.                                                     |
| `@devcodex/opentelemetry`             | `withSpan`, `createWithSpan(tracerName)`, `getActiveSpan()`, `getActiveTraceId()`, `getActiveSpanId()`, `getOtelStatus()`, `getOtelLogger()`, and shared types. ID helpers return an empty string when no span is active.                                      |
| `@devcodex/opentelemetry/log`         | `createOtelLogBridge()` and optional `createStructuredLogFormatter()` for custom log integration. The formatter produces application JSON logs. Exporting LogRecords requires a bridge or SDK call.                                                            |
| Advanced APIs at the main entry point | `attachExporterToSdk()`, `getDeferredState()`, `DeferredSpanProcessor`, `DeferredMetricExporter`, and `DeferredLogProcessor` support custom adapters or SDK integration. Avoid attaching exporters or configuring delegates twice alongside the VextJS plugin. |

<a id="endpoint-and-protocol-quick-reference"></a>
<a id="option-2-local-jaeger-when-docker-is-available"></a>
<a id="connect-to-a-backend"></a>
<a id="local-development"></a>
<a id="cloud-vendors"></a>

## Export and authentication

| Destination | Configuration and behavior                                                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JSONL       | Use `"./otel-data"`, an absolute path, or `"file"` / `"local"` (`otel-data/` in the working directory). The legacy `file:` prefix is also accepted. Each signal has a PID-specific file.                                                                                     |
| OTLP/HTTP   | `{ endpoint: "http://127.0.0.1:4318", protocol: "http" }`. Supply the receiver's base address, optionally with a path prefix. The plugin appends `/v1/traces`, `/v1/metrics`, and `/v1/logs` and encodes all three as JSON. Leave the signal suffix out of the base address. |
| OTLP/gRPC   | `{ endpoint: "https://collector.example:4317", protocol: "grpc" }`. All three signals use the selected transport, TLS or h2c. Use a host and port without a custom path.                                                                                                     |
| No export   | Use `"none"` or an explicit empty string. No Collector or JSONL destination is used.                                                                                                                                                                                         |

A bare gRPC `host:port` defaults to h2c in ordinary setup and when attaching a deferred exporter during setup. An exporter created at early SDK startup instead defaults to TLS, subject to the matching environment insecure setting. For authenticated production gRPC, use an explicit HTTPS endpoint or `insecure: false`, including for deferred attachment. Use `http://` or `insecure: true` for plaintext, and `https://` or `insecure: false` for TLS. Conflicting scheme and switch settings invalidate the exporter. HTTP follows the URL scheme for TLS. Keep user information, query parameters, and fragments out of network target URLs.

Inject `headers` from deployment secrets for the same target. OTLP/HTTP uses request headers, and gRPC, including h2c, uses metadata. An explicit `headers` object replaces environment headers as a whole. Reserved transport headers are controlled by the exporter. Alternatively, pair `OTEL_EXPORTER_OTLP_HEADERS` with the generic environment endpoint for the same protocol. The value is a comma-separated list of `key=value` pairs with optional percent encoding.

Signal-specific environment prefixes are `OTEL_EXPORTER_OTLP_TRACES`, `OTEL_EXPORTER_OTLP_METRICS`, and `OTEL_EXPORTER_OTLP_LOGS`. Their `_ENDPOINT` and `_PROTOCOL` participate in authentication matching and leave the actual destination unchanged. If a signal endpoint is set, it must match the final signal URL (the same target for gRPC). A mismatch prevents environment authentication material from being inherited for that signal. An eligible signal prefix takes precedence over the generic prefix. TLS files follow the same target matching. Client certificates and private keys must be configured as a pair.

A Collector can route each signal to a different backend. Use Jaeger for traces and verify metrics and logs at their respective receivers. For managed services, confirm the region, protocol, receiving path, and credential headers. The plugin's metric export described here is OTLP push. For Prometheus scraping, configure the [OpenTelemetry Prometheus exporter](https://www.npmjs.com/package/@opentelemetry/exporter-prometheus) or configure the Collector to expose metrics. An ordinary JSON route does not provide Prometheus metrics.

<a id="auto-instrumentation"></a>
<a id="installation"></a>
<a id="supported-libraries"></a>
<a id="example-result"></a>
<a id="disable-selected-instrumentations"></a>
<a id="behavior-when-auto-instrumentation-is-unavailable"></a>

## Auto-instrumentation and explicit early mode

The plugin bundles instrumentation dependencies. Upstream instrumentation includes Node HTTP, Undici/fetch, Redis, MongoDB, PostgreSQL, MySQL, RabbitMQ, Kafka, and gRPC. Span coverage depends on SDK startup time, the library version, enabled instrumentations, and sampling. Ordinary mode has no coverage for operations performed before SDK initialization and may miss libraries loaded before setup. If the automatic instrumentation component is unavailable, verify manual spans and plugin metrics separately. See the [upstream instrumentation list](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node).

To start the SDK before loading application configuration or business libraries, keep the same plugin registration, merge this fragment into application `package.json`, and start with the VextJS CLI. Keep early SDK settings in pre-start sources and observation options in application configuration.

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

For example, `OTEL_NODE_DISABLED_INSTRUMENTATIONS=fs,dns` disables those instrumentations. A nonempty filter list triggers early SDK startup. The plugin already disables `fs` in its default combination. Check the load order of libraries imported by other preloads. Starting Node directly bypasses CLI injection. From the application root, run `node --import @devcodex/opentelemetry/instrumentation <entry-file>` with a usable pre-start target or an early-start trigger such as `vext.otel.preloadSdk: true`, `VEXT_OTEL_FORCE_SDK=1`, or a nonempty instrumentation filter. With neither, direct preload only registers the ESM loader hook. Manage the application's shutdown path.

### Custom instrumentation

VextJS can load both project `src/preload/` files and preload entries declared by direct dependencies. Project preloads run first. Use `src/preload/` for project code. A `vext.preload` field in the application's own `package.json` does not declare a project script entry point. If your application owns the SDK, use the [Preload guide](/guide/preload) to plan load order and manage providers, export, and shutdown without starting another SDK alongside it. Declare `@opentelemetry/api` or `@opentelemetry/auto-instrumentations-node` as direct application dependencies when your own code imports them.

<a id="cluster-processes"></a>

## Cluster, hot reload, and graceful shutdown

With Cluster, each serving worker has its SDK and exporters in its own process. JSONL output is split by worker PID. Preserve process identity and resource attributes when aggregating those files. Verify worker coverage individually.

During normal VextJS shutdown, requests drain before the framework awaits SDK shutdown. The package-owned early SDK follows the same order after handoff in setup, including when observation is skipped because application settings conflict. Explicit Node preload retains its own signal handling. The application still owns request draining and process exit. Allow enough termination grace time for draining and export. Batch flushing can fail, especially after forced termination or loss of connectivity.

Route hot reload can restore the diagnostic endpoint through `routes:ready`. A file-based GET/ANY route for the same path takes precedence. Older VextJS versions or reload after removing the last route file may omit the readiness event. Restart if the status route disappears. Restart the relevant process to change committed SDK resources, sampling, metric interval, or destination.

<a id="sampling-reduce-overhead"></a>
<a id="production-best-practices"></a>

## Production configuration and data safety

Use TLS for production receivers and manage authentication and certificates with the actual destination. Restrict access to the status route and JSONL files and set file retention. Review data classification, field selections, and downstream access before capturing headers, bodies, or business fields. Keep secrets and personal data out, use low-cardinality labels, and review URLs, queries, and database attributes collected by instrumentation.

`sampling: { ratio: 0.1 }` uses parent-based ratio sampling. Root spans without a parent use the ratio, and requests with a parent follow its sampling decision. This setting controls trace sampling. Apply separate filters to metrics and logs. Configure sampling before SDK startup, and restart to apply changes.

<a id="_otelstatus-status-check-interface"></a>
<a id="faq"></a>
<a id="q-_otelstatus-returns-sdk-noop"></a>
<a id="q-the-endpoint-shows-localhost-but-i-configured-another-address"></a>
<a id="q-logs-have-no-trace_id"></a>
<a id="q-the-backend-receives-no-data"></a>
<a id="q-otel--export-failed-grpcsend-timeout"></a>
<a id="q-i-start-with-node-distserverjs-why-is-the-sdk-inactive"></a>
<a id="q-how-do-i-disable-the-integration-in-tests"></a>

## Status and troubleshooting

By default, `GET /_otel/status` returns `sdk`, `serviceName`, `exportMode`, `exportTarget`, `protocol`, `autoInstrumentation`, and `samplingRatio` for the current process. `autoInstrumentation` indicates registration, with per-library coverage requiring verification. Status can expose internal destinations. In production, set `statusEndpoint: false` or restrict access at the ingress gateway. The plugin registers this route directly on the adapter, so ordinary business-route authentication cannot protect it.

| Symptom                                                       | What to check                                                                                                                                                                                                                                       |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sdk: "noop"`, SDK initialization failure, or a 404 on status | Check plugin loading, global or local disable switches, target or explicit enable, startup logs, file-route precedence, and hot reload. An existing third-party SDK can leave the package status at `noop`.                                         |
| The destination differs from the application setting          | Check configuration sources, target binding, and whether an early SDK already owns the process. On conflict, status shows the original SDK. Restart after changing startup configuration.                                                           |
| Missing trace ID, span, or child span                         | Check active context, the sampling decision, `ignorePaths`, load order, supported library version, and whether early startup is needed.                                                                                                             |
| No data at the receiver, timeout, or export failed            | Verify each signal. Check address, protocol, TLS, authentication, network, batching, and metric interval. Inspect receiver rejections, drops, and forwarding. Evaluate network latency and receiver bottlenecks against evidence from those layers. |
| The test process should have telemetry fully disabled         | Set `OTEL_SDK_DISABLED=true` before startup, or use `VEXT_OTEL_DISABLED=1` for this package's paths. `endpoint: "none"` controls export, and `statusEndpoint: false` controls the diagnostics route.                                                |

Verify SDK status, Collector receipt, and backend persistence separately. Check rejections and OTLP `partial_success` at the receiver and query each relevant signal at the storage layer. A successful response, local export, or receiver receipt alone is insufficient evidence of persistence for all signals.

## Migrate from v2.1.x to v2.2.0

Keep the `opentelemetryPlugin()` registration in ordinary mode. Consolidate duplicate startup and runtime settings in final application configuration. For example, remove this old fragment from `package.json` while preserving unrelated `vext` settings.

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

Set the same target in `src/config/default.ts`. Keep the quick-start type imports, change the default export to include this `otel` property, and retain the other properties your application uses.

```ts
const migratedOtel: OpenTelemetryPluginOptions = {
  serviceName: "orders-api",
  endpoint: "https://collector.example:4318",
  protocol: "http",
};

export default { otel: migratedOtel } satisfies Partial<VextConfig>;
```

| Earlier configuration or assumption                                 | v2.2.0 migration                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ordinary mode uses both `package.json vext.otel` and plugin options | Centralize settings in `app.config.otel`. Keep pre-start settings for explicit early mode and remove conflicting application settings.                                                                                                                             |
| Setting only the environment endpoint should start ordinary export  | Set the application endpoint or explicitly set `enabled: true` to allow fallback to the environment target.                                                                                                                                                        |
| Early logs always use HTTP, or h2c has no authentication            | Select one protocol for all signals and verify target-bound authentication. Bare gRPC addresses default to TLS when the exporter is created during early startup, and to h2c in ordinary setup or deferred attachment. Make the transport explicit when migrating. |
| Environment credentials carry over to a changed destination         | Migrate authentication and TLS credentials with the actual target and verify each signal.                                                                                                                                                                          |
| Dashboards use raw paths or depend on duplicate error counts        | Query by route template and use once-per-request settlement counts. Verify requests that pass through and bypass middleware.                                                                                                                                       |
| Healthy status means delivery succeeded                             | Use status for committed configuration and verify the Collector and storage separately.                                                                                                                                                                            |

<a id="access-to-other-frameworks"></a>

## Related documentation

- [Plugin 2.2.0 README and other framework integrations](https://github.com/devcodex-labs/opentelemetry/blob/v2.2.0/README.md)
- [Plugin 2.2.0 release notes](https://github.com/devcodex-labs/opentelemetry/releases/tag/v2.2.0)
- [VextJS Preload](/guide/preload), [Logger](/guide/logger), and [Cluster](/guide/cluster)
