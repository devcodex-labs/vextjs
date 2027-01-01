# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> 📂 **Detailed changelogs**: See the [`changelogs/`](./changelogs/) directory for full release notes per version.
> This file serves as a version overview index for quick browsing of release history.

---

## [Unreleased]

## [2.6.3] - 2027-01-01

- Hide auxiliary app-extension inference messages in ordinary `vext dev` by
  default. Set `dev.typegenHints: true` to show them. Type generation and
  TypeScript checks continue to report their existing diagnostics.

- See the [2.6.3 release notes](./changelogs/v2.6.3.md).

## [2.6.2] - 2026-12-31

- Improve Vext Docs example selection, request editing, and response reading on
  desktop and narrow screens. Keep the sent request and editable draft distinct.
- Make native scrollbars easier to find and drag in overflowing response bodies
  and code examples.
- See the [2.6.2 release notes](./changelogs/v2.6.2.md).

## [2.6.1] - 2026-12-31

- Preserve optional and readonly plugin extensions in generated `VextApp` types.
- Keep recognized getter placeholders compatible with module augmentation and
  show source locations for app extension warnings.
- See the [2.6.1 release notes](./changelogs/v2.6.1.md).

## [2.6.0] - 2026-12-31

- Read single operations and documented examples in Vext Docs. Set the
  interface language to English or Simplified Chinese.
- Define route request examples and verify them from the console with scoped
  authorization and inline confirmation for writes.
- Keep response examples on documented responses that have no schema.
- See the [2.6.0 release notes](./changelogs/v2.6.0.md).

## [2.5.1] - 2026-12-30

- Test multipart file uploads in Vext Docs with file pickers and form fields.
- Detect Service dependencies through resolvable same-module helpers, including
  dependency cycles. Report unresolved access once per command with its source
  location and reason.
- See the [2.5.1 release notes](./changelogs/v2.5.1.md).

## [2.5.0] - 2026-12-30

- Compile pages and layouts on demand in development with the generated entry
  and default build settings. API-only requests need no ordinary page build,
  and repeat visits reuse the prepared output.
- Update affected pages on save, catch up after reconnecting and account for
  shared assets in development page budgets. Production builds still emit
  complete frontend output.
- See the [2.5.0 release notes](./changelogs/v2.5.0.md).

## [2.4.0] - 2026-12-29

- Enable a native `app.redis` client from a single merged Redis target.
  Reuse ready application clients without taking ownership.
- Scope business keys by project, profile and runtime mode, with an optional
  namespace override. Check legacy providers and shared configuration before
  upgrading.
- See the [2.4.0 release notes](./changelogs/v2.4.0.md).

## [2.3.0] - 2026-12-28

- Add opt-in default authentication for registered API and SSR routes with
  method and path exceptions, explicit route overrides, and OpenAPI security.
- Isolate managed response caching by verified identity and preserve cache
  callback order. Public prerenders require an explicit source declaration.
- Before upgrading, move application-owned top-level `auth` configuration
  and its type augmentation to another application-owned key.
- See the [2.3.0 release notes](./changelogs/v2.3.0.md).

## [2.2.6] - 2026-12-28

- Use a private short IPC path on macOS when the configured temporary directory
  would exceed the socket path limit.
- Recover verified macOS owner sockets after a process is killed and retain
  live or unverified sockets.
- Reduce repeated compiler work in documentation and generated-client tests.
- See the [2.2.6 change notes](./changelogs/v2.2.6.md).

## [2.2.5] - 2026-12-27

- Point dev startup errors for plugins, services, routes, middleware, and
  scheduled jobs at their source files and preserve the original throw site.
- Keep startup messages readable when source maps or standard stack headings
  are unavailable, and flush diagnostics before the worker exits.
- See the [2.2.5 change notes](./changelogs/v2.2.5.md).

## [2.2.4] - 2026-12-27

- Release replaced server-rendering modules during development reloads.
- End development event streams promptly on shutdown while ordinary HTTP
  requests and application streams finish.
- Discover added or removed configuration profile files on each programmatic
  startup.
- See the [2.2.4 change notes](./changelogs/v2.2.4.md).

## [2.2.3] - 2026-12-27

- Load the frontend compiler only for enabled projects and handle shutdown
  during startup and hot reload.
- Check the latest saved TypeScript inputs, distinguish missing plugin types
  from static projection limits, and point backend errors at the source.
- See the [2.2.3 change notes](./changelogs/v2.2.3.md).

## [2.2.2] - 2026-12-23

- Fixes redundant Dev Worker restarts when the watch layout first includes
  existing files.
- Refreshes Models Docs after watched Prisma schema edits through the
  existing Dev soft-reload path.
- See the [release notes](./changelogs/v2.2.2.md).

---

## [2.2.0] - 2026-12-21

- Adds opt-in static Models Docs sources through `openapi.docs.code.models.parsers`.
  The built-in Prisma parser covers a static schema subset. Custom parsers
  implement `ModelDocsParser`, with a separate Sequelize JS/TS reference example.
- Keeps the default monSQLize Models Docs scan and the existing `app.db` API.
- Pins `monsqlize@4.0.1` for the MongoDB driver security update and
  `sharp@0.35.6` for its updated `semver` dependency range.
- See the [release notes](./changelogs/v2.2.0.md) and
  [migration guide](./MIGRATION.md#upgrading-to-220).

---

## [2.1.0] - 2026-10-23

- Adds scheduled Jobs: `defineJob` declarations under `src/jobs` with explicit
  cron, per-job or global timezones, automatic Local / Master IPC / optional
  Redis lease coordination, Docs/MCP metadata, and `createTestJobScheduler`.
- Adds the bundled `vext mcp` stdio server, shared MCP assistant contracts, and
  create-only ChangeSet drafts.
- Updates `monsqlize` to 3.3.3, `schema-dsl` to 3.0.5, `route-core` to 0.0.8,
  and `@modelcontextprotocol/server` to 2.3.1; replaces `fast-glob`/`micromatch`
  with `tinyglobby`/`picomatch` to drop the vulnerable `braces` package; narrows `engines.node` to
  `^20.19.0 || >=22.12.0`. Upgrade notes are in [MIGRATION.md](./MIGRATION.md)
  (2.0 → 2.1).
- Hardens frontend CSS Modules/assets/locales, build and dev artifact
  transactions, watch/restart coordination, and request cancellation.
- See the [detailed v2.1.0 release notes](./changelogs/v2.1.0.md).

---

## [2.0.0] - 2026-09-08

- Adds framework-level SEO and sitemaps, pure-HTML `hydration: "none"`, executable
  examples, explicit TypeScript ownership, and branded OpenAPI Docs.
- Includes the major-version contracts documented in [MIGRATION.md](./MIGRATION.md):
  raw `app.db` replaces `app.monsqlize`, Model lookup uses exact keys, global
  rate limiting is opt-in, and invalid path parameters return HTTP 400.
- Hardens route projection, filesystem/deploy containment, runtime deadlines,
  model/session lifecycle, public module identity, and CI/release qualification.
- Adds a path-aware config override contract and zero-side-effect active scaffold
  config files; clarifies service/type/constant/utils and external `.env` ownership;
  and aligns the bounded AI-first positioning without adding an AI inference runtime.

See the [detailed v2.0.0 release notes](./changelogs/v2.0.0.md) for the full
change list, migration checklist, reliability fixes, and release qualification.

## Version History

| Version      | Date       | Type        | Key Theme                                                                                                                                                                                               |
| ------------ | ---------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Unreleased] | —          | —           | —                                                                                                                                                                                                       |
| [2.0.0]      | 2026-09-08 | Major       | AI-first full-stack positioning, framework SEO/sitemaps, pure-HTML SSR, raw `app.db`, typed config/scaffold boundaries, and release hardening [view](./changelogs/v2.0.0.md)                            |
| [1.0.2]      | 2026-08-17 | Patch       | Runtime contract fixes, OpenAPI/upload lifecycle documentation, adapter-matrix benchmark documentation, dependency and release hardening [view](./changelogs/v1.0.2.md)                                 |
| [1.0.1]      | 2026-08-10 | Patch       | Docs/release validation: English product README, locale-specific AI indexes, `npx vextjs create` cold-start, identity/contract/compare URL fixes [view](./changelogs/v1.0.1.md)                         |
| [1.0.0]      | 2026-08-10 | Major       | 首个稳定 v1：schema-dsl v3 / monsqlize 3.1 固定 GA 依赖、完整 route-native 前端运行时、SSR starter、文档与发布安全门禁；包含 Hono Node 流式响应桥生命周期修复 [查看](./changelogs/v1.0.0.md)            |
| [0.3.8]      | 2026-05-31 | Patch       | 发布前收口：补齐 adapter/body-limit/cluster 验证闭环，移除 npm 包 sourcemap 产物，并同步 vext-test 外部消费者验证 [查看](./changelogs/v0.3.8.md)                                                        |
| [0.3.7]      | 2026-05-21 | Patch       | `vext dev` 补齐 preflight 诊断与 typegen 自动生成：阻断 TS 错误热重载、补全 reload 堆栈，并移除脚手架静态 services 类型声明 [查看](./changelogs/v0.3.7.md)                                              |
| [0.3.6]      | 2026-05-16 | Patch       | 项目级 `preload/` 目录正式落地：补齐 TS preload、`build` / built 模式联动、`fs.watch` 动态监听与消费者验收闭环 [查看](./changelogs/v0.3.6.md)                                                           |
| [0.3.5]      | 2026-05-15 | Patch       | README 与 OpenTelemetry 文档对齐当前 preload / exporter / capture 模型，并完成一轮发版前全链路验证 [查看](./changelogs/v0.3.5.md)                                                                       |
| [0.3.4]      | 2026-05-13 | Patch       | 插件类型边界收口：新增 `VextPluginContext`，修复 linked workspace 下的重复类型冲突，并补齐 typegen/文档/验证链路 [查看](./changelogs/v0.3.4.md)                                                         |
| [0.3.3]      | 2026-05-06 | Patch       | ts-morph 开发辅助能力二期收口：新增 `services.manifest.json`，并完成 `typegen + doctor routes + inspect/manifest` 双轨稳定消费层 [查看](./changelogs/v0.3.3.md)                                         |
| [0.3.2]      | 2026-04-28 | Patch       | 启动体验与远程配置优化：新增 bootstrap config provider、端口冲突策略、生命周期日志分层，并补齐 lint、测试与文档验证 [查看](./changelogs/v0.3.2.md)                                                      |
| [0.3.1]      | 2026-04-27 | Patch       | Plugin Loader ESM-only 兼容修复：支持 import-only 根包与 `pkg/subpath`，修复 `vextjs-nacos` 在 dev CJS 插件中的加载失败 [查看](./changelogs/v0.3.1.md)                                                  |
| [0.3.0]      | 2026-04-26 | Minor       | MonSQLize 链式访问 API：`app.db.pool(name)` / `app.db.use(db)` + Depth-2 目录路由 + 双键回落策略 + VextModelDefinition `key` 别名双注册 + **⚠️ Breaking: `db()` 已移除** [查看](./changelogs/v0.3.0.md) |
| [0.2.11]     | 2026-04-24 | Minor       | 内置 multipart/form-data 解析（zero-dep，Node.js `Request.formData()`）+ `req.files` + `_getRawBodyBuffer()` 正式类型 + OpenAPI multipart 生成 [查看](./changelogs/v0.2.11.md)                          |
| [0.2.10]     | 2026-04-21 | Patch       | dev 模式堆栈路径修复：移除 `sourceRoot` 配置，sourcemap 路径不再缺失项目目录段 [查看](./changelogs/v0.2.10.md)                                                                                          |
| [0.2.9]      | 2026-04-13 | Patch       | MonSQLize 依赖升级至 `^1.2.1`（msq.model() 实例缓存 + 索引去重）[查看](./changelogs/v0.2.9.md)                                                                                                          |
| [0.2.8]      | 2026-04-13 | Patch       | dev 模式子目录 i18n 未加载修复（dev-bootstrap Mode B 回退缺失）[查看](./changelogs/v0.2.8.md)                                                                                                           |
| [0.2.7]      | 2026-04-13 | Patch       | monsqlize 依赖升级至 `^1.2.0`，确保 `findPage` projection 在 vext 应用中正确生效 [查看](./changelogs/v0.2.7.md)                                                                                         |
| [0.2.6]      | 2026-04-13 | Patch       | GitHub Actions CI/CD + OpenTelemetry 文档全面重写 + setLogger API 文档 + 社区模板 [查看](./changelogs/v0.2.6.md)                                                                                        |
| [0.2.5]      | 2026-04-13 | Patch       | error-handler 日志注入 + dev-bootstrap 中间件条件注册对齐 + Dev Error Overlay + logErrors 配置文档 [查看](./changelogs/v0.2.5.md)                                                                       |
| [0.2.4]      | 2026-04-02 | Patch       | vext.preload 自动注入：CLI start/dev/cluster 自动透传插件 --import 参数，零配置启动 [查看](./changelogs/v0.2.4.md)                                                                                      |
| [0.2.3]      | 2026-03-31 | Patch       | 原生 OpenTelemetry 支持：req.route / logger.mixin / ALS trace fields（208 项 E2E 验证）[查看](./changelogs/v0.2.3.md)                                                                                   |
| [0.2.2]      | 2026-03-25 | Patch       | Scalar JS 本地资产自动安装与本地服务（OPENAPI-013）+ exports 双策略解析修复（BUG-FIX-001）                                                                                                              |
| [0.2.1]      | 2026-03-21 | Patch       | OpenAPI tagGroups 自动推断 + 多级目录路由支持 + Model softDelete/versioning                                                                                                                             |
| [0.2.0]      | 2026-03-20 | Minor       | MonSQLize 内置插件 + 路由级响应缓存 + Model CRUD API + 204 项 E2E 验证                                                                                                                                  |
| [0.1.9]      | 2026-03-19 | Patch       | Article Model + softDelete + versioning + 多轮审查修复                                                                                                                                                  |
| [0.1.8]      | 2026-03-19 | Patch       | 脚手架版本硬编码修复 (BUG-030) + 发版流程漏洞堵塞                                                                                                                                                       |
| [0.1.7]      | 2026-03-17 | Minor       | Model Hot Reload (DEV-001) + Route Cache Fix (BUG-029)                                                                                                                                                  |
| [0.1.6]      | 2026-03-12 | Patch       | MonSQLize 集成修复 (BUG-023~027)                                                                                                                                                                        |
| [0.1.5]      | 2026-03-09 | Minor       | Scalar API Reference + OpenAPI pipeline + multi-level routing docs + schema-dsl delegation + 12 bug fixes                                                                                               |
| [0.1.4]      | 2026-03-06 | Patch       | CLI entry fix + CJS bundle re-entry guard + detectAndStart catch fix + BuildCompiler dist/package.json + dependency pinning                                                                             |
| [0.1.3]      | 2026-03-05 | Patch       | BUG-004/005/003 critical bug fixes                                                                                                                                                                      |
| [0.1.2]      | 2026-03-05 | Patch       | BUG-001 dev mode fix + dual-package + type enhancements                                                                                                                                                 |
| [0.1.1]      | 2026-03-05 | Minor       | CLI scaffolding + security fixes + documentation site                                                                                                                                                   |
| [0.1.0]      | 2026-03-04 | Pre-release | Initial release (Phase 0~3, 1,926 tests)                                                                                                                                                                |

---

## Links

- [GitHub Repository](https://github.com/devcodex-labs/vextjs)
- [Issues](https://github.com/devcodex-labs/vextjs/issues)
- [Contributing Guide](./CONTRIBUTING.md)
- [Detailed Changelogs](./changelogs/)

[Unreleased]: https://github.com/devcodex-labs/vextjs/compare/v2.6.1...HEAD
[2.6.1]: https://github.com/devcodex-labs/vextjs/compare/v2.6.0...v2.6.1
[2.6.0]: https://github.com/devcodex-labs/vextjs/compare/v2.5.1...v2.6.0
[2.5.1]: https://github.com/devcodex-labs/vextjs/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/devcodex-labs/vextjs/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/devcodex-labs/vextjs/compare/v2.3.0...v2.4.0
[2.2.4]: https://github.com/devcodex-labs/vextjs/compare/v2.2.3...v2.2.4
[2.2.3]: https://github.com/devcodex-labs/vextjs/compare/v2.2.2...v2.2.3
[2.2.0]: https://github.com/devcodex-labs/vextjs/compare/v2.1.0...v2.2.0
[2.0.0]: https://github.com/devcodex-labs/vextjs/compare/v1.0.2...v2.0.0
[1.0.2]: https://github.com/devcodex-labs/vextjs/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/devcodex-labs/vextjs/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/devcodex-labs/vextjs/compare/v0.3.8...v1.0.0
[0.3.8]: https://github.com/devcodex-labs/vextjs/compare/v0.3.7...v0.3.8
[0.3.7]: https://github.com/devcodex-labs/vextjs/compare/v0.3.6...v0.3.7
[0.3.6]: https://github.com/devcodex-labs/vextjs/compare/v0.3.5...v0.3.6
[0.3.5]: https://github.com/devcodex-labs/vextjs/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/devcodex-labs/vextjs/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/devcodex-labs/vextjs/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/devcodex-labs/vextjs/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/devcodex-labs/vextjs/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/devcodex-labs/vextjs/compare/v0.2.11...v0.3.0
[0.2.11]: https://github.com/devcodex-labs/vextjs/compare/v0.2.10...v0.2.11
[0.2.10]: https://github.com/devcodex-labs/vextjs/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/devcodex-labs/vextjs/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/devcodex-labs/vextjs/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/devcodex-labs/vextjs/compare/v0.2.6...v0.2.7
[0.2.5]: https://github.com/devcodex-labs/vextjs/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/devcodex-labs/vextjs/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/devcodex-labs/vextjs/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/devcodex-labs/vextjs/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/devcodex-labs/vextjs/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/devcodex-labs/vextjs/compare/v0.1.9...v0.2.0
[0.1.9]: https://github.com/devcodex-labs/vextjs/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/devcodex-labs/vextjs/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/devcodex-labs/vextjs/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/devcodex-labs/vextjs/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/devcodex-labs/vextjs/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/devcodex-labs/vextjs/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/devcodex-labs/vextjs/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/devcodex-labs/vextjs/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/devcodex-labs/vextjs/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/devcodex-labs/vextjs/releases/tag/v0.1.0
