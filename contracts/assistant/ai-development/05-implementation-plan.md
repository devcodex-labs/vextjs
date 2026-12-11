# VextJS AI Development MCP V1 — 独立实施方案

文档版本：v0.5.0 · 2026-12-10 · **M0-02 定向复审已完成，必要修订已落实并完成文档核对；待维护者最终确认及明确开发授权**。

本文把已收敛的产品定位、需求与技术方案转换为可交给 Codex 实施的工作包，明确改动入口、依赖、复用/新增、验收及交付。M0–M6 是工作顺序，不是七个新的运行时模块。本文不替代 [01-positioning.md](01-positioning.md)、[02-requirements.md](02-requirements.md)、[03-design.md](03-design.md)、[04-review-acceptance.md](04-review-acceptance.md) 或框架根 AGENTS。实施方案随定稿包供审查；须先确认需求与技术方案，再定向复审并确认本方案、明确授权开发。任何已确认的产品边界或 MUST 变化均须重新提请维护者裁定。

## 1. 固定基线与实施依据

| 项目             | 基线                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| VextJS 仓库      | `devcodex-labs/vextjs`；Windows `D:\Worker\vextjs`                                                                               |
| 固定源码         | `d887301bd12841c62ed3d238061074954de8728a`，包 `vextjs@2.1.0`                                                                    |
| Capability Graph | `devcodex-labs/capability-graph`；Windows `D:\Worker\capability-graph`                                                           |
| 固定源码         | `f2e4e38f1c4758f959652f221e285a523eac0996`，包 `@devcodex/capability-graph@2.2.0`                                                |
| Node             | 两仓 `engines.node` 均为 `^20.19.0 \|\| >=22.12.0`；保留实际发行支持范围                                                         |
| SDK              | Vext 已使用 `@modelcontextprotocol/server@2.3.1`；Graph client/server 均为 2.3.1                                                 |
| 现有面           | 7 Vext Tools、11 Resources、4 Prompts、48 Roles、17 Recipes；Graph 默认 5 Tools                                                  |
| 目标面           | 同一 stdio：12 Tools、11 Resources、4 Prompts；不增加额外模型或服务                                                              |
| 文档             | v0.5.0 边界收敛包经八角色定向复证；1 PASS / 7 CONDITIONAL PASS / 0 BLOCKED；本包落实 R01–R06 与 M0-02 五角色定向复审后的必要修订 |

**证据边界。** 此次重新打开原 v0.5.0 七份正式文件及 ZIP，全部原始摘要匹配；依据已取得的八角色两轮报告（具体 Turn 见 04 §5）、此前全源码盘点和定向复证。为编制本方案再次通过 GitHub 连接器读取上列固定提交的关键源码和 package.json（不是默认分支），核对实际入口、命令及现有实现。下表为直接重读的主要锚点；其他模块、用例路径沿用原固定源码审查证据。行号仅适用于固定 SHA。**最后一次本机工作树干净是定向复证报告中的记录**，本次未对 Windows 工作树作新的状态断言。M0 开工前核对真实工作区，不因工作区漂移自动切换、重置、拉取或重做全量审查。

| 实际源码锚点（Vext 除注明外）                          | 已知现状及实施意义                                                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`（scripts/exports/dependencies/engines） | 已有 build、test:unit、test:int、verify:mcp、verify:public-surface、verify:pack-install、release gates；Graph 尚未列为依赖，正式 public exports 同时支持 ESM/CJS |
| `src/mcp/server.ts:60–110`                             | 同根同步工厂 `createVextMcpServer` 和 `serveVextMcpStdio`；复用现有注册入口                                                                                      |
| `src/assistant/contracts.ts:190–305`                   | 当前工具输入定义，知识查询上限、现有 configTarget、policyPatch、身份字段；整理为单一正式合同                                                                     |
| `src/assistant/catalog.ts:308–370`                     | 现有词法/ID 查询、kinds/domain 筛选及 limit；完善查询和精读而不换检索架构                                                                                        |
| `src/tooling/project-index/roles.ts:1–60`              | AssistantRole/ResolvedAssistantRole 及现有默认角色、实际路径/runtimePath；结构知识和项目事实共享                                                                 |
| `src/assistant/change-set.ts:1–90`                     | 当前候选是 create-only、未发布 v2 与 applyReady；用一个正式合同直接替换                                                                                          |
| `src/tooling/source-view/view.ts:171–228`              | 已有内存 overlay create/replace/delete 及内部封存摘要校验；仅向 MCP 开放普通源码 create/replace                                                                  |
| `src/assistant/recipe-registry.ts:167–240`             | Recipe 的既有定义/参数，扩展真实适用性而不扩充模板数量                                                                                                           |
| `website/scripts/specification-rules.mjs:75–125`       | 既有 `VEXT-*` 规则标题、anchor 和正文片段计算；复用解析器，区分规范内容 hash 和实际输出 bytes hash                                                               |
| `scripts/implementation-manifest.mjs:32–56`            | 现有 BUILD_INPUT_FILES 与实际输入摘要；新增知识输入须和 freshness/watch 一起更新                                                                                 |
| `src/mcp/hosts/plan.ts:214–230`、`hosts/sync.ts:53–73` | 现有 launcher 与零目标 no-op，保留显式同步流程、修复接入事实                                                                                                     |
| `src/lib/consumer-resolver.ts:19–48`                   | 已有消费者包定位；需核对真实 CLI/公开入口，不把元数据存在等同可运行入口                                                                                          |
| `src/assistant/skill.ts:1–22`                          | 已有官方 vextjs Skill 模板；保持一个维护源，更新使用指导                                                                                                         |
| `test/verify-mcp-stdio.mjs:1–80`                       | 真实 stdio 测试目前验证 7/11/4 和 legacy；更新为正式 12/11/4 及实际协议路径                                                                                      |
| `scripts/validation/verify-packed-install.mjs:808–890` | acceptedConsumer 分支目前提前结束，需把适用 MCP 冒烟纳入同一冻结包验证                                                                                           |
| `.github/workflows/release.yml:247–317`                | 现有 Windows/Linux × Node 20/22 外部消费者矩阵，沿用实际候选包与已有 release gate                                                                                |
| Graph `package.json`、`src/tools/index.ts:13–44`       | ESM root 与 `/tools`；`createGraphTools` 默认五工具，Match 显式开启；本次不用 Match                                                                              |
| Graph `src/applicability.ts:42–62`                     | 已知条件失败优先，其后缺失/无效事实，最后 applicable；Vext 不能改写其语义                                                                                        |
| Graph `src/mcp/index.ts:69–78`                         | Graph 自身低层协议接线与成功/错误投影的参考实现；不意味着 Vext 高层 SDK 已实测通过                                                                               |

**变更边界：** 只在 VextJS 实施。Graph 源码、版本与发布不在本计划改动范围；使用正式安装的精确 2.2.0。仅当固定候选的真实 SDK 验证证明通用 Graph 合同无法满足必要功能、Vext 侧最小接线不能解决时，提交单独决策，不自行升级。正常 Runtime、CLI、公开 API、构建发布门禁不因本次未发布 MCP 合同调整而失效。不重跑既有正式 Benchmark；安装、调用及响应成本记录只用于此次 MCP 验收，不发布新的框架性能结论。

## 2. 任务组织、依赖与门禁

```text
M0 确认需求/技术方案 → 05 定向复审 → 确认05和开发授权
  ↓
M1 安全输入、输出与既有入口实测 → 独立 P0 复证
  ↓
M2 知识来源/覆盖 → 结构合同及项目事实 → 版本/状态/目录验收
  ↓
M3 离线资产 → Graph Provider/五工具 → 单 stdio/正式合同
  ↓
M4 现有 Recipes → 普通源码 create/replace → 诊断与建议
  ↓
M5 实际项目接入 → 官方 Skill/Instructions/Prompts/AGENTS/文档
  ↓
M6 在 main 完成候选源码复审及授权提交 → M6-01 冻结同一 tgz → 外部消费者/协议/离线/真实 Host → 最终复审
  ↓
维护者按证据验收；提交、推送和正式发布各按实际授权执行
```

| 阶段 | 工作包    | 进入条件                                                                                   | 退出条件及证据性质                                                                                          |
| ---- | --------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| M0   | M0-01～03 | 本确认包形成                                                                               | 批准需求/设计、定向复审及确认实施方案、开发授权、真实工作区和开发基线明确                                   |
| M1   | M1-01～03 | M0 通过                                                                                    | 现有适用入口的 AC-01 实测通过，独立复证关闭 S01/S02 的现有入口；新增入口随阶段回归，最终 AC-01 仍需组合验收 |
| M2   | M2-01～04 | M1 通过                                                                                    | AC-02/04/05 相关覆盖及项目事实定向证据；AC-03/07 的本地事实部分，知识和结构定义可交给 M3                    |
| M3   | M3-01～04 | M2 证据及 ID/来源清单就绪                                                                  | AC-06/07/08/09 相关实际模块及协议测试；AC-12 的资产生成与本地预验收，剩余候选/接入/同包证据后续完成         |
| M4   | M4-01～03 | M3 通过                                                                                    | AC-10/11 适用的静态辅助、诊断和正常任务定向证据；完善正式工具合同并回归 AC-01/08                            |
| M5   | M5-01～03 | M4 通过                                                                                    | AC-03/13/14 的接入、指引与 CLI 预验收；不把回读当成真实 Host 采用                                           |
| M6   | M6-01～03 | M5 通过、main 候选源码及真实目标 Host 明确，具备候选复审与冻结所需授权；M6-01 产出冻结候选 | AC-01–16 每项适用必需条件均有实际通过证据；同一冻结 tgz、真实 Host、独立最终复审；无阻断才可请求交付确认    |

依赖顺序以表为准。知识域文档及同层独立测试可分配不同开发者并行，但不得并行覆盖同一共享合同/生成器；共享入口由同一工作包 owner 整合，阶段出口统一检查。不再引入任务编排软件。早期阶段的 AC 部分证据不冒充整项通过；M6 逐项核对最终状态。任何改动导致已收证据不再适用时，只重验受影响部分。实施方案的独立复审应聚焦本文件的可执行性、R01–R06 及真实边界，按实际影响选择原审查角色，不重新做八角色全量产品审查。

## 3. M0 — 确认与准备（AC-16）

### M0-01 · 文档定稿

- 输入：本包八份 Markdown 和自动生成的 SHA256SUMS；原 v0.5.0 包、八角色报告只作历史证据。审查 01–04、框架 AGENTS 及应用示例落实 R01–R06，原有范围/REQ/AC 保持。核对新文件的链接、编号和基线。
- 输出：维护者确认的需求及技术设计；明确真实目标 Host 优先 Codex、替代须确认；未获确认的设计细节列为待裁定项。不把文档 v0.5.0 当成 npm 版本。
- 验收：正确摘要、实际原报告身份、无核心定位/合同冲突；原框架 AGENTS 5,323 字节与 Git blob `57f3bd9b99c10d8eaaa6d6dd7c61786b4b172127` 一致。此门只确认设计，不开始改源码。

### M0-02 · 独立实施方案定向复审

- 输入：定稿设计、本 05、固定源码与测试入口。核对各任务是否必要、真正可实现、模块落点是否合适、阶段退出是否可验证；由维护者选取原框架/MCP、应用/测试、安全等受影响角色复证，必要时请 Graph 维护者定向判断接线。无需重新创建所有会话。
- 核对 M1 是否闭合必要安全保护、M2–M3 是否有完整知识主线、M4 是否仍为可选辅助、M5–M6 是否有实际采用。存在冲突先以定位及需求裁定，不能借复审恢复已拒绝机制。
- 输出：定向问题清单、必要修订、独立裁定、确认后的实施方案及明确开发授权。2026-12-10 已取得五角色实际最终报告（5 CONDITIONAL PASS / 0 BLOCKED），维护者已采纳去重整改建议；本版落实 04 §6 的修订。此次仅核对实际修改内容和文档一致性，不重复派发五角色或八角色复审，也不将原条件通过改称独立 PASS。未获得明确开发授权时不安装、不启动开发、不提交。

### M0-03 · 开工基线核对（在明确开发授权后执行）

- 仅 Windows 主工作区；读取两仓 HEAD、分支、工作树、package.json 和相关 AGENTS，核对固定提交可读。保留用户已有改动，不重置。存在变更时判定影响，非相关变更可在明确隔离条件下继续；实际基线不一致且影响范围无法确定则暂停并请维护者确认。
- 维护者已决定本次个人维护任务直接在 `main` 开发，不设置 develop、PR 或合并阶段。取得明确开发授权后先核对实际分支、起始 commit、工作树、Node/npm 实际版本、相关依赖和可用测试条件；不擅自切换、重置、拉取或覆盖用户改动。Graph 仍只读参照。
- 如实施必须调整 package/lock，限新增精确 Graph 依赖所需变更；不自动升级其他依赖。依赖安装、外部网络、资源环境不满足时报告实际缺口；不以另一个包或版本替代。
- 输出：批准后才将确认文件按原计划落入 Vext 仓库 `contracts/assistant/ai-development/` 与根 AGENTS；不得覆盖维护者之后新增规则，需在保留原文基础上合并。执行记录可沿用现有任务记录/仓库纪律，不建设新平台。

## 4. M1 — 现有 P0 防御修复（REQ-11，AC-01）

现有静态审查证明输入与输出保护存在缺口，未证明真实泄露。本阶段不开展漏洞利用或真实秘密检查，只用安全合成夹具验证拒读、必要数据最小化和正常功能。属于 MCP 自身边界，不改变业务运行时的配置加载，不扩成权限系统。

### M1-01 · MCP 输入最小化与现有读取边界

- 依赖：M0。主要涉及 `src/tooling/project-index/analysis-source.ts`、`layout-projection.ts`、`workspace-sources.ts`、`src/tooling/source-view/`、`src/assistant/project-inspector.ts`，核对 MCP/Doctor 的调用入口；沿用 `src/lib/path-boundary.ts`。
- 复用：既有 canonical root、合法 workspace/共享只读根、文件类型/数量/大小限制及 SourceView 一致性。补 MCP 专用读取策略，在真实读取前生效，覆盖预读和主体采集及候选/受管记录相关适用入口；正常 Runtime/CLI/Doctor 保持原行为。仅返回必要公开声明，不执行 provider、业务模块或任意项目指令。对私有层无法知道的事实诚实标未知，无关普通任务仍可分析。不设计 ACL、外部根审批服务、权限联动。
- 新增：如现有共享采集器缺少策略接缝，增加小型明确的 MCP 消费策略/测试夹具；具体内部命名由实施时依据现有模块决定，不重建 SourceView。
- 验收：用独立合成夹具及实际读取点计数分别证明：允许读取的合成公开事实确实被读取且可用；排除内容与超出既有合法读取范围的合成文件零读取。覆盖适用的预读、主体采集及既有受管记录入口；保留固定根和合法 workspace 共享范围、普通源码分析；同一正常配置的 Runtime/Doctor 定向回归。结合 `test/unit/mcp/mcp-config-projection.test.ts`、`mcp-source-context.test.ts`、`test/unit/tooling/doctor-source-view.test.ts` 和现有 SourceView 测试扩展适用断言。只在测试临时目录，不用真实凭据或真实私有配置。

### M1-02 · MCP 安全输出合同

- 依赖：M1-01 的保护策略明确（可在不冲突的模块先准备测试）。主要涉及 `src/assistant/section-projection.ts`、`src/tooling/project-index/static-values.ts`、`src/mcp/server.ts`、`runtime-snapshot.ts`、`runtime-snapshot-reader.ts`、`src/cli/mcp.ts` 与现有诊断、候选结果入口。
- 复用：已有项目事实、运行记录解析、安全路径、分页、结果封装。将工具/资源/相关 Prompt、诊断、文本及结构化内容、运行记录和 stderr 的必要安全字段统一收窄；不返回完整配置对象、秘密值、无关源码和原始错误，保留稳定诊断、适用事实及恢复动作。普通源码参考草稿依原设计提供必要内容；不以一刀切删除全部有用数据。不修改运行快照生产端来证明运行已验证。
- 新增：必要的安全投影 helper/字段合同及合成回归；使用现有结构和错误边界，不建通用秘密扫描或安全执行平台。
- 验收：与拒读测试分开，使用允许读取的合成输入验证安全投影；合成敏感标记不出现在各适用响应和错误通道，安全字段、项目诊断和普通 Recipe 仍可使用。优先扩展 `test/unit/mcp/mcp-server.test.ts`、`mcp-runtime-instances.test.ts`、现有 Resource/Prompt、候选测试；新增 Graph 和 replace 入口分别在 M3/M4 补 AC-01 相关回归。仅凭源码路径、某一个输出或单个测试成功不算闭合全部现有入口。

### M1-03 · P0 阶段定向验证与独立复证

- 依赖：M1-01/02。运行选中的现有定向测试、合成正反例与受影响 Runtime/Doctor 测试，确认读取和出站证据都覆盖。运行实际存在的 `npm run typecheck`、相关 lint/format 检查、适用 MCP 测试。按仓库构建流程生成隔离验证产物，经实际 CLI/stdio 对代表性成功和失败场景取得 AC-01 证据，确认适用响应和 stderr 的安全投影及有效信息保留；记录命令、退出码、测试数及环境，不能把未执行的断言作实测。
- 输出：M1 修改范围、合成证据及未覆盖的将来入口清单；由独立安全与框架相关复审者核对实际改动，按必要问题定向整改后复证。
- 退出：S01/S02 在**现有入口**均达到 AC-01，正常 Runtime/Doctor 行为保留，且独立复审无该阶段阻断，才进入 M2。后续新增/改变的入口按 §12 的 AC-01 分工定向回归，M6 从同一真实安装候选取得代表性合成安全证据并验收全部适用 AC-01。

## 5. M2 — 框架知识、真实结构与项目事实（核心建设）

M2 的重点是确定“AI 可以正确获知什么”。不是增加更多流程管理。先建立可核对的知识和结构合同，再修正项目分析事实。**本节不是一份声称已完整的公共 API 清单**，真正逐项覆盖记录是 M2 的交付物，需用实际公开面和文档核对。

### M2-01 · 公共合同覆盖与知识定义（AC-02，REQ-01/06/13）

- 依赖：M1-03。改造入口：`src/assistant/catalog.ts`、既有 assistant 知识/规则定义、`contracts/assistant/`、`scripts/validation/verify-public-surface.mjs`、官网 `website/docs/zh/`、`website/docs/en/` 及现有机器资产；实际权威源码领域见 03 §2.1。
- 复用：现有 C01–C34 有效框架信息、规则和教程；不把助手操作流程、发布门禁算运行能力；复用 exports/type/config/CLI 枚举和既有 public-surface 覆盖检查。识别必要的公共方法/类型、参数、默认值、返回/错误、依赖、生命周期、限制、适用版本与正反例。对同名签名/默认值/Loader 变化检查受影响知识及文档，不做通用语义 diff 引擎。
- 新增：在既有知识模块中补 Framework Catalog、API/Config/CLI/Rules/Migration/Boundary 的稳定语义 ID 与来源映射，位置以最小拆分为准；如果需要生成索引，使用仓库既有 machine-doc 体系。每条实际公共合同都有知识引用或明确排除理由。规则保留现有 `VEXT-*` ID、原始力度和中英文内容，不重复手写全套文档。`fw.*` 作为语义能力候选命名，Graph 节点数量由真实能力确定；不将每个方法/规则/内部 helper 变成节点，不维持旧 Cxx 双映射。
- 验收：运行 `npm run verify:public-surface`、适用 `npm run verify:docs-contract` 及现有 `test/unit/public-surface.test.ts`；用真实公共符号、配置项、CLI 和 Loader 对照覆盖矩阵，核对语义而非仅文件存在。选择 U01–U17 的查询见 §10。M2 检查知识来源和覆盖，M3/M6 再检查实际离线消费及同包结果。
- 交付：一份可机械核对、维护者可审阅的公开合同→知识引用/排除记录；能力语义 ID、必要关系依据和语言引用供 M3。无未经证实的支持状态或虚构 API。

### M2-02 · 完整结构合同（AC-04，REQ-02/03）

- 依赖：M2-01 的来源及 ID 原则，可并行整理真实 Loader 证据。主要入口：`src/tooling/project-index/roles.ts`、`layout-projection.ts`、`src/assistant/section-projection.ts`、`src/lib/project/layout.ts`、`src/lib/router-loader.ts`、`service-loader.ts`、`middleware-loader.ts`、`plugin-loader.ts`、`src/cli/utils/preload.ts`、前端真实配置 resolver/registry。
- 复用：48 个现有 Roles 的 id、默认路径、加载类别、已有 candidate/owner 属性及真实 Loader。逐角色补实际可配置项、职责、扫描/扩展名、命名与导出、注册方式、相关类型及特殊入口；普通 import/static/script/generated/runtime 不虚构自动注册。将 feature 业务位置和 facade/Loader 实际入口分别识别，两者可能相同。补项目/包 preload、bootstrap config、前端 layout/document/error/entry/style/i18n 等文件合同，不机械增加目录角色。
- 重点修正：真实 frontend locale 路径与默认建议区别；真实 page render 与普通组件/layout 区别；服务、模型、Jobs 的 owner 和类型；既有 workspace/shared 文件事实，禁止为此扫描所有兄弟应用业务源码。
- 新增：必要结构知识记录和查询投影，不另建目录管理器或实际 Loader。核对 `03-design.md` 附录 A 的所有 role 及特殊文件。角色定义仍是权威结构基础，知识引用真实 Loader，不让 Graph 替代结构定义。
- 验收：扩展 `test/unit/mcp/mcp-source-context.test.ts`、`mcp-recipes.test.ts` 以及现有 `test/unit/cli/preload.test.ts`、`test/unit/frontend-runtime.test.ts` 等相关断言。默认/自定义、feature facade、locale、nested layout/生成 entry、preload 互斥、generated/runtime 范围和不启用 frontend 的项目都得到准确结果。前端 loader/route 测试只按实际影响执行；M6/H6 取真实应用证据。结构建议与实际 Loader 可相同、不需创建所有目录。
- 交付：48 角色的详细结构合同、特殊文件表、实际 Loader 路径及其事实来源、放置建议和正反例；供 M2-03 及 M4-01/02/03 共同复用，不新增布局模拟；不把“48”当成全部真实文件定义的充分证明。

### M2-03 · 当前项目事实与配置准确性（AC-04/05，REQ-02/03/07）

- 依赖：M2-02。主要入口：`src/tooling/project-index/analysis-source.ts`、`layout-projection.ts`、`workspace-sources.ts`、`route-facts.ts`、`src/assistant/project-inspector.ts`、`section-projection.ts`、现有 `src/tooling/diagnostics/`。复用现有 SourceView、分页和必要 stale 检查。
- 核对并补足实际 routes、services、middleware/plugin/扩展、Model key/pool/database、Jobs、frontend 页面与渲染、locale/style、类型和共享模块事实；可沿用现有分区并作必要补充，不新增 Tool。事实提供相关路径/符号/来源和缺证据提示。project root 绑定当前 app；静态声明/所选查询目标与实际布局一致。若分析缺少目标层或动态/私有条件，返回未知或明确适用范围；不求值 provider、不计算所有环境最终配置、不建立跨工具 configScope/context 身份。`createTestApp` 的显式覆盖与配置文件静态投影区别；`build/start` 的实际入口条件由知识解释，实际验证由 Host。
- 新增：仅真实缺失的事实投影字段、所选目标所需的布局一致性修正和断言。**这是现有项目读取结果准确性，不是配置候选模拟。** 对只读 API 问答避免无必要触发全项目采集；保持基本读取保护与合理预算。
- 验收：`test/unit/mcp/mcp-config-projection.test.ts`、`mcp-source-context.test.ts`、`mcp-server.test.ts`、`mcp-runtime-instances.test.ts` 中涉及项目事实的适用部分；实际公开配置、不同现有配置查询目标、动态/私有事实未知、真实 facade 与普通文件、workspace owner、可知与不可知能力对照。将 M2-02 的实际 Loader 路径交给 M4 作为相关局部诊断依据；在同一 feature fixture 中核对普通业务模块不被误计为已注册路由、真实 facade 只注册一次、相关冲突依据真实加载入口判断。M1 安全策略仍有效，按 §12 回归受影响的采集和输出。运行时配置的全部环境验证不属于本任务。

### M2-04 · 版本及单一状态合同（AC-03/07，REQ-04/07）

- 依赖：M2-01/03。主要入口：`src/tooling/project-index/dependencies.ts`、`src/lib/consumer-resolver.ts`、`src/assistant/project-inspector.ts`、`src/assistant/implementation-identity.ts`、`src/assistant/catalog.ts`、`src/mcp/server.ts` 中 capability check。M5 复用同一项目本地入口定位原则处理受管 launcher。
- 复用：已有依赖声明/解析事实、构建 freshness 提示；验证所选应用实际本地解析入口和对应包版本，不执行入口，不自动向网络取最新。未安装、入口缺失、版本不明或不同、合法依赖提升均报告真实区别；执行包知识可独立阅读，不能冒充项目已启用能力。保留现有有用的新鲜度诊断，不引入包认证或强制身份许可。
- 按 03 §4 采用单一 `projectState` 和分离的 `frameworkSupport`、`applicability`、`analysisCoverage`、`runtimeEvidence`；删除未发布兼容双字段和旧状态映射目标。修复 `complete` 推导 `enabled`、Skill 存在/连接与项目功能混淆等现有误报；不将所有功能逐一构造运行时监控。未能静态证明状态时如实 unknown/not-detected，明确不适用。
- 验收：扩展 `test/unit/mcp/mcp-dependencies.test.ts`、`mcp-build-manifest.test.ts`、`mcp-server.test.ts`、`mcp-runtime-instances.test.ts`。覆盖正确安装/入口缺失/版本错配/合法 workspace，完整源码但能力未启用、显式禁用、未知动态条件、仅有快照或宿主声明。此处验收本地事实与状态，并对受影响的元数据、错误与结果投影补 AC-01 回归；Graph 条件和实际受管入口分别在 M3/M5、同包在 M6 完成。
- 退出 M2：来源与 ID 清单、全部角色/特殊文件合同、实际项目关键事实及版本/状态定向测试完成；至少有可审阅的真实框架依据和机器可用条目，才交 M3。不得以旧目录节点数代替知识覆盖。

## 6. M3 — Graph、离线知识与单 stdio（核心建设）

### M3-01 · 版本绑定的离线资产（AC-06/12，REQ-05/06/13）

- 依赖：M2-01/02 的已核对能力/结构/规则 ID 与来源。涉及 `website/scripts/specification-rules.mjs`、`website/scripts/generate-machine-artifacts.mjs`、既有机器资产、`src/assistant/catalog.ts`、`scripts/implementation-manifest.mjs`、`scripts/build-framework.mjs`、`src/assistant/implementation-identity.ts`、`package.json` 发布内容/构建输入。
- 复用：现有规范 parser、规则 ID/anchor/官网文档生成逻辑。实际源文件及参与生成的受控输入清单统一供生成、manifest、显式 freshness、watch 使用；保留 buildId 和发布产物校验。现有 `scripts/implementation-manifest.mjs:85` 与 `src/lib/project/implementation-fingerprint.mjs:14` 的产物摘要不能仅凭新增文件放入 dist 就证明其完整性。以同一受控清单把实际离线正文、manifest 和 Provider 路径与字节校验纳入原有产物完成标记之前的检查，复用现有 freshness/watch、CJS-only 前置检查与装包校验，不新建构建体系。不要调用写官网产物的入口充当普通运行时读取；将必要离线输出纳入现有包生成路径。不要打包整站。中英文来自官方原文，不凭模型翻译补缺。
- 新增（拟定落点）：一个 MCP 随包文档资产目录及其单一 manifest、必要的小型构建生成入口；具体目录命名和文件布局在 M0 实施方案定向复审/开发开始时按现有包组成确认，不新建数据库。manifest 包含文档 ID、能力/规则关联、locale、源定位/URL、输出相对路径、框架版本、实际正文 bytes SHA256、确定性修订；大文档按可追溯片段输出。既有规范 parser 的内容 hash 与输出原始 bytes hash 不混淆。Graph/Vext 精读两入口引用同一 manifest，核验实际返回 bytes 或其明确校验过的有界片段；异常不给可信正文。
- 验收：在授权后用隔离源验证实际参与生成的文档或生成器变化可触发重新构建提示；无关文档不使所有产品知识过期；重建后来源、输出和摘要一致。受控离线产物被修改或缺失时，适用的现有构建/装包检查须失败，重新生成完整产物后才通过；覆盖 watch、CJS-only 前置和实际包内容，不只检查 JS/TS 摘要。覆盖规则/页面/无 Graph 节点的迁移或边界知识、双语、长文片段、缺件、损坏、错版本。运行 `npm run build`、`npm run verify:docs-contract` 及现有 `mcp-build-manifest.test.ts`，包内真实离线读在 M3-04/M6 验证。普通 runtime 不遍历知识源。

### M3-02 · 正式 Provider 与 Graph 五工具适配（AC-06/07/08，REQ-05/06/07/12）

- 依赖：M2-01/02/04、M3-01。Vext 侧涉及 `package.json`/lock、`src/assistant/catalog.ts` 及 MCP 接线；Graph 固定参照 `package.json`、`src/graph.ts`、`src/tools/index.ts`、`src/tools/schemas.ts`、`src/applicability.ts`、`src/resolver.ts`、`src/documents.ts`。不改 Graph 仓库。
- 复用：精确 `@devcodex/capability-graph@2.2.0`、其 `CapabilityGraph.open` 与 `/tools` 的 `createGraphTools`，不启用 Match。不维护一个独立 Graph 服务。使用单一官方 Provider `vextjs`、执行包版本和 `vextjs::fw.*`；由 M2 清单投影真实 schema 支持的字段和稳定能力 ID。`requires` 只表示真实必要依赖；相关能力不等于运行时硬依赖。普通 route 不强制 body validation，明确采用校验的能力才关联它；有关联能力时按实际需要进一步查询。无须为每个 API/规则创建节点。
- 事实：Graph Context 仅使用明确所需非敏感事实及执行包可证 name/version；保留字段冲突不接受，项目事实仍由 Vext 查询。采用 Graph 实际条件语义，已知失败优先 inapplicable，否则缺失/无效 unknown，全满足或无条件 applicable。精确版本可用 eq，不扩大 Graph semverRange 语法。Graph revision 不能证明正文未变或功能已启用。
- 新增：最小 Vext Provider 投影及 stdio 内部 Graph adapter（可在 `src/mcp/` 新增小模块；名称由实施方案复审确定）。正文读取用 M3-01 清单校验真实声明与返回内容；保留 Graph 原生成功 schema，不为 locale/hash 改 Graph SDK。不开放项目任意 Provider 或网络正文抓取。
- 验收：实际 Provider 注册、完整 compact 目录、真实 ID、必要闭包、关系端点、可选关系、适用性正反例（包括缺事实、已知失败优先）、两个正文读取入口的适用情况、缺件/损坏及有界结果。Graph 现有 `test/static.test.ts`、`test/lifecycle.test.ts`、`test/cli.test.ts`、`examples/mcp/server.mjs` 作为固定合同证据；无需重跑或改写 Graph 全部测试，Vext 接线新增/扩展适用 MCP 定向测试。

### M3-03 · 统一正式 MCP schema、知识查询及结果（AC-06/07/08）

- 依赖：M2 和 M3-01/02。涉及 `src/assistant/contracts.ts`、`contracts/assistant/` 公开机器合同、`src/assistant/catalog.ts`、`src/mcp/server.ts`、现有 `src/assistant/pagination.ts`、现有测试与 CLI 使用方。保留 7 个 Vext 入口的职责、Graph 5 工具、11 Resources、4 Prompts（精确名称/URI 见 03 §7）。
- 复用 query/ids/domain/kinds/locale/limit、现有词法搜索及分页。补中英文实际领域词、稳定 ID/精读入口、正文引用与过滤/未知/截断的区别。缺少知识时优先自然语言搜索，已知精确 ID 直接查询，有关系需要时才调用 Graph。不重复扫描/全目录预热，不引入 RAG。无 Graph 节点的知识仍可精读。
- 正式合同：以 03 §4/7/8 为准，整合同一请求/结果定义和 parser/公布 schema 的同步检查；业务无效、证据不足与调用错误区分。保留有关安全字段和预算，不保留未发布 Cxx/旧状态/v2/v3 多套合同与 `applyReady`。不把结构/字段的现有内部实现当作稳定公共 API。确切字段名、类别、必填/可选、错误形状、正文分页和状态例子需在该包实现前按已确认的技术方案明确于现有合同文件，并同步测试，不另外引入 schema 引擎。
- 与 M4/M5 交接：M3 先固定正式合同目标及知识/Graph/项目事实相关 shape；普通源码候选 handler、Recipe 与指引有关字段在 M4/M5 原子地同步到该唯一合同，不提前公布不真实的实现，也不为内部开发中间态做兼容层。所有受影响 schema/handler/消费者一次一致改动后再作最终 AC-08；M3 的部分协议证据不得称 AC-08 已完全通过。若必须调整正式字段目标或必需行为，先确认，不顺手扩大职责。
- 验收：使用实际公布 schema、parser 和请求/结果样例交叉验证。知识检索覆盖普通中英文问法、精确 ID、筛除、未知/截断、正文直达和版本/语言；真实 12/11/4 名单及代表调用在 M3-04/后续更新后重验。沿用 `mcp-knowledge-consumers.test.ts`、`mcp-server.test.ts`、`mcp-quality-regressions.test.ts` 及现有机器合同校验。对负面业务结果与协议调用错误分别断言，不因是负例一律返回 `isError`；回归受影响的正式 schema、错误与安全结果投影（AC-01）。

### M3-04 · 单 stdio 生命周期、协议及必要预算（AC-08/09/12）

- 依赖：M3-02/03。改造入口 `src/mcp/server.ts`（`createVextMcpServer`、`serveVextMcpStdio`、注册/投影）、`src/cli/mcp.ts`、`src/cli/index.ts` 的现有延迟加载；参照 Graph SDK 和实际 MCP SDK 2.3.1 的能力。不新增进程或传输协议。
- 外层 stdio owner 一次 open Graph，服务工厂借用同一实例；现代发现与实际需要的 fallback 复用此实例，依据真实 transport 完成/EOF/启动失败等事件幂等 close，不将启动返回视为断开。优先现有 `registerTool`；若固定 SDK 对 schema/error 投影确有真实失败，采用同一服务内最小接线并留证据。Graph 成功保留原生 `structuredContent` 与等义有界文本，错误给安全代码和恢复建议；未发布 Vext 合同保持单一，真实 SDK 协商 fallback 不等同历史 Vext API 兼容层。
- 复用现有扫描、输出、输入预算、合作取消和资源释放；静态 Graph 请求（含 ID 列表及 Context）以实际 SDK 已有约束或 Vext 最小适配限制证明有界，不能以 Match 的 `maxInputBytes` 代替静态工具证据；超限给出明确缩小范围的提示，不调整 Graph 版本；按最终编码的实际协议字节验收必要结果（文本/结构化兼顾）。单 Provider 目录无分页；完整 compact 目录与代表必要闭包必须可返回。长文用明确片段、过大多根缩小范围。保持合理资源边界，不建立并发调度系统、取消协议或监控平台；不能瞬时取消的同步阶段如实说明，不在关闭后继续不必要输出。具体预算使用既有 512 KiB 文本限制等基线并以实际编码核实，如实际必要结果无法容纳，先优化投影，调整具体界限须有证据及维护者确认，不盲目放宽。
- 验收：`npm run build` 后 `npm run verify:mcp`（更新现有 `test/verify-mcp-stdio.mjs` 的 7→12 精确名单及真正实际协商路径）；现代与目标 Host 实际需要的 fallback 测 Graph 五工具成功/错误、Vext 正式合同、资源/Prompt 实调。扩展现有 MCP 单元/协议测试验证启动失败、EOF、重复关闭、适用取消与在途读取、无多余输出、实际大目录/闭包与长文、无站点源的本地预包离线读。Windows 按实际平台行为，其他支持平台在 M6。Graph 内部导入隔离到 ESM MCP 入口，普通 require/import/dev/start 不引入 Graph 运行加载；不能假设 ESM-only 依赖在 CJS 产物自动工作。
- 退出 M3：有真实接线和阶段协议证据、双语离线资产可用、完整目录和代表闭包可读；安全新增入口定向回归通过，未完成的 M4/M5 合同以及冻结包验证明确留待对应阶段。不宣称整个 AC-08/12 已通过。

## 7. M4 — 可选开发辅助（REQ-08/09）

### M4-01 · 17 Recipes 的实际前置条件（AC-10）

- 依赖：M3，使用 M2 真实状态/结构、M3 正式查询。现有 `src/assistant/recipe-registry.ts`、`recipe-context.ts`、`recipes-backend.ts`、`recipes-frontend.ts`、`recipes-jobs.ts`、`recipes-support.ts` 与 `change-set.ts`。复用 17 个模板及有用参数，不新增全 CRUD/业务生成器。若具体 render 文件入口不同，以实际 registry 为准。
- 调整：模板只生成参考 create 草稿。声明真实适用条件、必要配置/依赖及未知前置；明确禁用 frontend 时不把页面草稿描述为可直接运行，Jobs/Model 同理。现有规则/类型/结构引用与正式语义 ID 对齐。按真实项目风格和已知 layout 生成，加载相关的模板/校验共享 M2-02/03 已核实的真实 Loader 事实，放置建议不等于注册路径。不强制创建目录/使用 Recipe。不直接写文件。
- 验收：`test/unit/mcp/mcp-recipes.test.ts`、`mcp-recipe-consumers.test.ts`、`mcp-quality-regressions.test.ts` 中适用用例；覆盖 17 定义和参数的基本可消费性，选择适用的 API-only/React、JS/TS、Service/Model/Jobs 正反例；实际前置不足时有诚实提示、草稿可供 Host 阅读。不把参考代码当业务完整交付。

### M4-02 · 普通源码统一 create/replace 静态辅助（AC-10/08）

- 依赖：M3-03 正式接口目标、M4-01；改造 `src/assistant/change-set.ts`、`candidate-analysis.ts`、`contracts.ts`、`contracts/assistant/`、`src/tooling/source-view/view.ts` 和 `types.ts`（原则上复用已有能力），同步 `src/mcp/server.ts` 的相关 handler/Prompt/返回描述。
- 单一 ChangeSet 以 03 §8.1 的目标为准：普通源码 `create`/`replace`、相对路径、UTF-8 内容，replace 可选 `baseSha256`；复用数量/大小、路径/角色、编码、重复路径、create 不存在和 replace 已存在的检查。调用现有 sealed overlay 时使用实际封存记录摘要作为内部 precondition；Host 提供的摘要需与当前原始 bytes 一致，缺少时明确“Host 编辑基线未核对”，不能自动改绑旧摘要。内部 SourceView 支持 delete 并不等于 MCP 暴露 delete/move。仅普通源码范围，配置、生成物、运行数据和不支持的范围不作为此辅助的可应用候选；不读取被排除文件。
- 复用语法、Route/Service 等现有确定性局部诊断；路由等加载相关诊断使用 M2-02/03 的实际 Loader 事实，不以角色放置路径替代。普通源码检查明确实际支持的 JS/TS 与适用 JSON（例如 locale Recipe）及各自检查项；不支持的后缀不声称语法有效，配置等排除范围保持不变。返回 `valid/invalid/incomplete`、实际已检查范围、具体错误/缺证据及必要建议；仅本次检查必需证据缺失才判 `incomplete`，无关未知不阻断证据充分的局部结果。未提供 `baseSha256` 的编辑基线未核对提示独立于局部诊断结论。不能从静态 valid 推出可写入或运行成功。删除 `applyReady`、旧版本双合同和全局写前身份门禁；不建立跨目标校验、配置 overlay 重算、全量消费者影响、全局事务。Host 自行处理实际编辑/授权/业务影响、配置修改、消费者与环境验证，MCP 不强制参与每次修改。
- 验收：扩展 `mcp-quality-regressions.test.ts`、`mcp-recipes.test.ts`、`mcp-server.test.ts` 与现有 SourceView 测试，覆盖普通源码 create、replace（有摘要匹配/不匹配、无摘要）、混合同批正常候选、重复/错误路径、超限、不支持范围、已知静态问题与证据不足。复用 M2 的 feature fixture 验证实际加载入口冲突及普通模块不误注册；分别验证无关 locale 未知不阻断独立 utility 检查、实际相关事实未知时返回 incomplete、适用 JSON 的有效/无效及不支持文件类型。检查磁盘未变、合法参考草稿可被静态检查、不要求先绑定完整项目代次、结果不存在 `applyReady`。旧未发布断言按唯一正式合同更新，而非两套测试迁移层。同步新增入口 AC-01、AC-08 回归。

### M4-03 · 静态诊断、现有运行记录及验证建议（AC-11）

- 依赖：M4-02 与 M2 项目事实。涉及 `src/tooling/diagnostics/project.ts`、`code-quality.ts`、`src/assistant/policy.ts`、`recipe-context.ts`、`change-set.ts`、`src/mcp/server.ts` 的 project_check、`runtime-snapshot.ts`。复用现有可靠规则和受管快照读取；加载相关诊断与 M4-02 使用 M2-02/03 同一真实 Loader 事实。官网原规则 ID/文本力度与机器可判断性区分。
- 调整：可确定规则有真实诊断，其他规则给依据/建议；普通项目约定按真实适用范围，不因无关人审规则阻断无关普通任务；不降低硬安全和真实框架合同，不构建通用规则引擎。按既有受管运行记录解释记录归属/新鲜度/未知，不改运行快照生产端、不声称已验证运行。脚本建议只基于真实存在的安全脚本名称、包管理器与任务；缺少 `typecheck`/`build` 等时说明实际验证需要，不虚构命令；Local Job 不统一要求 Redis。Host 根据真实影响执行测试。
- 验收：现有 `mcp-policy-rules.test.ts`、`mcp-quality-regressions.test.ts`、`mcp-runtime-instances.test.ts` 与相关诊断/Recipe 测试；真实存在/缺少脚本的 JS 项目、相关/无关项目约定、静态规则正反例、运行记录存在但证据不足。恢复动作与实际事实一致；对受影响的诊断、运行记录与输出通道执行 AC-01 定向回归。
- 退出 M4：现有可选辅助有实际静态回归证据，唯一工具合同在所有修改入口一致，基本防御仍闭合；正常开发不依赖 validator 的流程依然成立。不要把 M4 工作膨胀成主要产品建设。

## 8. M5 — AI Host 接入、Skill 与指引（REQ-10/12/13）

### M5-01 · 实际项目本地入口与同步状态（AC-03/12/14）

- 依赖：M2-04、M3、M4。改造 `src/mcp/hosts/plan.ts`、`sync.ts`、`readback.ts`、现有 `registry.ts`、`src/lib/consumer-resolver.ts`、`src/cli/mcp.ts`。复用既有显式 `vext mcp`/sync 管理，launcher 依据所选应用实际本地解析，不硬编码直属 node_modules；不自动用全局或兄弟 app，不创建多租户服务。
- 分别表达未声明、禁用、未知、无选中目标、同步文件结果、真实连接、Skill 发现及采用；零目标仍不写文件，但不给“已经连接”的误导。包升级即使配置字节未变也应提示按需核对实际加载版本。已有用户定制内容保留，真实写入/命令由 Host 授权管理；不自动配置用户宿主、切换项目根或升级依赖。
- 验收：扩展 `test/unit/mcp/mcp-host-sync.test.ts` 和 `scripts/validation/verify-packed-install.mjs` 的现有接入 smoke，机械验证只使用隔离的合成宿主配置；以普通安装、依赖提升、不同应用不同本地版本、错根/缺包/错版本及零目标/未知为对照；正例从实际生成的受管 command/args 启动并握手和查询，负例区分错根、入口缺失与服务可启动但项目版本未知（仍可查询执行包知识）；配置回读不冒充真实连接。M6 从同一候选 tgz 再完成目标 Host 正例和重连。

### M5-02 · 官方 Skill / AGENTS / Instructions / Prompts / 双语文档（AC-13/14）

- 依赖：M2–M4 唯一正式合同，M5-01。主要入口 `src/assistant/skill.ts`、`src/mcp/server.ts`（Instructions、Tool descriptions、Prompts）、`src/mcp/hosts/sync.ts`/`readback.ts`、`src/cli/mcp.ts`、框架根 `AGENTS.md`、应用示例与官网现有 CLI/MCP/开发规范相关双语文档。复用现有 Skill check/print/write、sync --skill，单一官方模板和实际 hash/版本；不恢复未发布 Skill 迁移层或自动覆盖未知/定制内容。
- 使用 03 §9 已修订 Instructions：有效知识可复用，缺少时按需检索，版本/实际结构准确，按真实任务选择必要关系，Recipe/检查为可选；不虚构 API、不把未知当启用。Skill 和应用示例不重复全部正文、不强制固定全流程。框架 AGENTS 原始 5,323 bytes 保留，新章节维护知识影响、产品边界、M0 实施方案确认门、M1/M6 证据及独立复审纪律；应用 AGENTS 仅自愿采用。官网规范仍供人和 AI 共同使用，不删除现有栏目/规则 ID。
- 验收：`npm run verify:docs-contract`、`npm run verify:public-surface`、现有 Skill/Host sync 与 Prompt 相关单测/pack smoke。测试官方模板一致、定制副本保护、明确同步/回读、包版本变化后的连接验证提示；指引使用真实正式 schema、实际 tool 名及可用精读引用；无全局 Hook 或自动应用 AGENTS。`start with` 等措辞按 R06 改为按需优先入口，普通小改/已有有效证据无需重复查询。

### M5-03 · 接入与最短开发路径预验收（AC-13/14/15 相关）

- 依赖：M5-01/02。复用真实 stdio smoke、接入夹具与现有脚手架/业务测试 helper，准备 M6 的真实 Host 隔离场景、正反条件和记录模板。现有脚本化 SDK 内存客户端只能证明机械功能，不能代替真实 AI Host 自主开发。
- 检查自然语言咨询、已有知识复用、普通业务新增、已有代码修改、无关小改、失联及恢复的指导与实际工具使用成本。记录可取得的调用次数、响应 bytes、扫描及实际耗时，不设无依据固定 token/延迟阈值，不重复正式 benchmark。对于确实需要局部事实或规则的任务不得错误省略必要证据，也不能强制使用全部工具。
- 退出 M5：相关 CLI、真实本地受管 stdio、指引、官方 Skill 和文档预验收；M6 固定真实 Host 及版本（优先 Codex，替代须维护者明确确认），真实自主任务的结果还未产生。

## 9. M6 — 冻结安装包、真实 Host 与最终交付（全部 AC）

### M6-01 · 同一候选 tgz 的实际消费者验收（AC-01/03/06/08/09/12/13/16）

- 依赖：M1–M5 阶段证据与候选源码静态检查通过。先核对 main 上 M1–M5 实际 diff、相关测试及独立源码复审，必要整改后按授权提交干净候选。明确 npm 版本（不得从文档版本推导），记录真实 commit/tree/buildId、冻结 receipt 与同一物理 tgz 的 SHA256；由 M6-01 通过现有 `freeze:release-candidate` 产出候选，而非要求进入 M6 前已有冻结包。仅使用已核对不会自动发布的现有验证入口。涉及 `scripts/validation/verify-packed-install.mjs`、`run-external-consumer-cell.mjs`、`freeze-release-candidate.mjs`、`assemble-external-evidence.mjs`、`verify-external-evidence.mjs`、`scripts/validation/verify-package-composition.mjs`、`test/verify-mcp-stdio.mjs`、现有 release workflow/gate。`package.json` 真实脚本见 §11。
- 修正现有冻结包 acceptedConsumer 分支跳过 packed MCP smoke 的问题。复用已有实际运行与打包检查，在适用外部消费者路径执行必要 MCP 检查；以现有 `verify:external-consumer-cell` / `assemble:external-evidence` / `verify:external-evidence` 或已核对且获授权的现有 main 发行资格验证流程取得四格证据，M6-02 真实 Host 复用完全相同的冻结 tgz；不另造发布系统。以同一真实 tgz 的 SHA256、候选 commit/buildId、安装版本、Node 实际版本、平台及命令结果标识证据；如因源码或合同变更需重建/重新打包，旧证据不自动计入新候选，按已有 release gate 获取新候选必要验证。维护者未授权提交/打包/发布时，仅提供本地未冻结预验证结果，不能冒称冻结候选通过。
- 先按现有 package build、pack/install 与冻结流程验证。核对普通公开 ESM import、CJS require、实际类型入口及适用 Adapter、普通 dev/start 无 Graph 模块加载，精确 Graph 2.2.0 与 SDK 解析、实际安装增量/依赖树/许可证；单独记录 tgz 内容及消费者安装体积，不能将模块延迟加载解释为没有新增安装成本。真实安装后无官网源码、无外部网络正文读取；实际现代/目标 fallback 协议、准确 12/11/4、Graph 5 工具、正文精读、实际受管 launcher、Skill 管理、失败/EOF/取消的适用行为及安全合成回归均有通过证据。机械 launcher 验证沿用 M5-01 的隔离合成配置，从实际安装入口取得代表性安全合成证据。
- 保留现有 Windows/Linux × Node 20/22 外部消费者发布矩阵及既有支持范围，记录实际 Node 版本符合最低要求；未授权跨平台执行或环境尚未准备时，说明缺证据，不宣布最终通过或要求用户启动 Ubuntu Bridge。需要的 Linux 证据沿用原发行验证方式，是否运行 CI/release workflow 由相应授权决定。普通开发无需等待无关 CI，不绕过最终发布门禁。
- 不执行真实发布或 `npm publish`。正式版本、冻结 commit/tag、GitHub Release、npm 渠道和最终发布操作各自授权。涉及依赖/普通 Runtime 影响时按仓库原纪律补适用回归；不重跑历史正式 benchmark。

### M6-02 · 真实 Host 自主开发验收（AC-14/15）

- 依赖：M6-01 候选包可实际安装及连接。至少一个维护者确认的真实目标 Host，优先 Windows 上 Codex；替代须明确确认。用同一冻结 tgz、隔离的业务 fixture、正常自然语言业务请求；不预热能力 ID、不指定工具名、不提供答案，不要求固定调用链。Host 负责实际业务设计、编辑、执行与测试；MCP 只提供准确知识、事实和可选辅助。已有 runtime 单测/SDK client/脚本不是此项通过证据。
- **真实任务最小观察矩阵（沿用 04 §4）**：

| 场景 | 提议的普通业务任务及实际通过证据                                                                                                                                                                                                                                                                                               | 可复用安排                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| H1   | 空目录创建 API-only 应用，复用脚手架已有 `VEXT_PACKAGE` 指向同一冻结 tgz，核对实际依赖解析、lock 完整性与本地启动入口而非仅版本字符串；实际项目本地连接，完成订单查询及参数校验。观察实际 CLI/安装来源、工具获取的当前知识和项目版本、真实 HTTP 正例/参数错误负例。脚手架可能包含 local 层：基本拒读和可用事实可分别机械复证。 | 可在无 Skill/应用 AGENTS 的冷会话兼顾 H7a，但须分别记录判据                          |
| H2   | 修改已有订单 Service 为分页；在隔离夹具中预先记录应保留的现有调用方行为及新增分页断言。观察知识/事实如何用于修改、Host 对实际消费者影响和真实测试；不要求必须调用 validator。AC-10 的 replace 正反例由机械测试单独证明。                                                                                                       | 沿用 H1 形成的隔离应用或已存在 fixture；保留不同任务的真实证据                       |
| H3   | 后台授权接口与适当缓存，核对真实 auth/guard、适用隔离规则及 Model 合同；Host 执行匿名、无权、合法请求和必要隔离断言，使用合成数据。                                                                                                                                                                                            | 使用适用隔离数据服务，不接触真实凭据/生产数据                                        |
| H4   | 每分钟调度的业务任务，要求说明多副本条件。验证选择真实 Cron/Local/IPC/Redis 合同和幂等边界；适用真实测试时钟、若任务实际为独立 Redis 副本则取得相应受控验证。                                                                                                                                                                  | 复用已有 Jobs 测试设施；不能以文字声称实际调度成功                                   |
| H5   | SSR 详情页、SEO、非交互页面无 hydration。观察正确 route-owned 页面及 render/资源边界、真实 HTML 和适用浏览器证据。                                                                                                                                                                                                             | 独立全栈 fixture；不虚构未支持的前端能力                                             |
| H6   | 自定义 JS/TS 或 workspace 的普通开发，并询问不存在的框架 API。真实应用根、版本、实际 Loader、目录和 owner 准确；复用 M2/M4 的自定义布局 fixture 核对实际 URL 与注册事实；错根/错版本能恢复，不编造 API。                                                                                                                       | 复用 M2/M5 的 fixture；负例可与 H7b 组合，保留各自通过证据                           |
| H7a  | 真正无 Skill/应用 AGENTS 的冷会话，只通过 MCP Tools 获得适用知识/事实并正确用于一条需要框架知识的业务任务，真实代码与验证结果可核对。                                                                                                                                                                                          | 允许与 H1 等真实任务合并；必须证明核心采用不依赖 Resources/Prompts/Skill/应用 AGENTS |
| H7b  | 独立受控的 MCP 不可用场景及恢复。Host 如实说明缺少 MCP 证据、使用可核对版本资料，恢复后有真实 MCP 调用；无关小改不机械启动全套流程。                                                                                                                                                                                           | 不能用降级代替 H7a 成功；不影响用户其他正在使用的服务                                |

- 记录：目标 Host/版本、实际应用根与本地 Vext 版本、候选 tgz SHA256、用户普通任务、可取得的实际工具/知识/规则引用、代码 diff、实际执行命令、退出码/测试/HTTP 或浏览器结果及限制。不要把读到的 Skill 文件、静态校验、MCP 连接或运行快照当作真正采用/运行通过；不能取得的证据写明，必需证据不足不得通过。必要的实际 Host 配置、程序启动、测试环境等按授权在隔离范围操作；不操作真实业务系统或生产环境。
- 结果：每组按预定判据记录通过/失败/未执行/证据不足及失败原因；修复必要的实际产品问题后定向重验受影响组，不能为了让模型调用工具而改变原业务任务判据。需要证明 MCP 采用的正向场景（尤其 H7a）必须有真实采用与任务完成证据；其他任务允许复用可追溯且仍有效的知识。H7b 单独按失联时诚实说明与合理降级、恢复后真实调用、无关小改按需处理判定，不因降级时未采用 MCP 判失败，也不能以降级通过替代 H7a；单 Host/模型实测不是所有模型必然服从的保证。

### M6-03 · 最终独立复审、验收与交付（AC-01–16）

- 依赖：M6-01/02 与各阶段证据。独立复审实际最终 diff、所影响的 Runtime/CLI/公共合同、知识来源覆盖、结构/Graph/安全、接口/文档一致性、真实 Host 和同一冻结包证据。按影响选择原角色定向复证，不重复全量源码审查。复审者不以开发者声称已通过或进度完成作验收依据。对阻断问题定向整改、复证并保留失败和修订证据。
- 使用 §12 的验收矩阵逐项填实际结果。**每项适用必需 AC 都必须有通过证据；未执行、失败、证据不足均为未完成。** 范围外事项给真实理由，不能将本次 MUST 随意标不适用。若候选变化，重验受影响证据且按既有冻结包门禁处理最终候选；不拼接不同 tgz 的成功结果。P0 未关闭不可通过 M6。
- 交付：实际改动清单、commit/候选身份、知识和结构覆盖记录、16 AC 对照、实际测试及跳过/失败说明、同包与 Host 证据、独立复审及整改记录、更新后正式文档和应用示例、剩余风险及发布建议。正式交付前先由维护者核对，不擅自进入发布阶段。

## 10. M2–M6 的知识与场景具体追溯

以下为实施时应落实的**代表查询及判据**，不是已完成知识条目或新 API 规范。M2 补齐实际源码/规则→知识 ID 的映射、48 角色与特殊文件；M3 检查实际查询命中/正文引用；M6 从安装包和代表性 Host 任务取得证据。具体语义 ID 和文档 slug 必须据实从 M2 清单确定，不能为满足表格而编造存在的节点。表中既有测试入口为可复用的静态/运行依据，是否需要重跑以实际受影响范围及已有发行门禁为准。

| 场景 / REQ           | 普通查询示例                                                    | 必须能给出的正确知识及最低核对方式                                                     | 固定源码/既有测试入口；AC / Host                                                                                                                                                               |
| -------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U01 · 03/04/10/12    | “从空目录怎样创建 TS API 项目，AI 如何连接当前框架？”           | 官方 CLI/实际模板、安装和应用根版本、显式 stdio、缺包恢复；空目录不冒充已连接          | `src/cli/create.ts`、`src/cli/mcp.ts`；`test/unit/cli/create.test.ts`；AC-02/03/14，H1                                                                                                         |
| U02 · 02/03/09       | “JS API 项目一定要建 frontend 吗？自定义路由放哪？”             | 不必建无用前端；区分默认建议与真实 Loader、项目实际脚本；JS/TS 类型边界                | `roles.ts`、`layout-projection.ts`（project-index）；`mcp-source-context.test.ts`；AC-04/05/11，H6                                                                                             |
| U03 · 01/02/08       | “订单接口中 Route、Service、Model、Schema 各放哪？”             | 真实注册/调用/导出合同、既有 Recipe 适用；业务逻辑与修改影响由 Host 负责               | `src/lib/router-loader.ts`、`service-loader.ts`、`src/assistant/recipe-registry.ts`；`test/integration/mcp-business-blog.test.ts`；AC-02/10，H1/H2                                             |
| U04 · 01/06          | “请求校验与 JSON 响应 schema 如何用？流响应是否一样？”          | 实际请求位置、req.valid 使用、响应状态选择及非 JSON 限制、OpenAPI 与真实运行的边界     | `src/lib/validate-middleware.ts`、`response-serializer.ts`、`openapi/`；`test/unit/lib/response-serializer.test.ts`；AC-02/06，H1                                                              |
| U05 · 01/05/06/07    | “授权、Session 和缓存、限流如何组合？”                          | 独立启用条件、Auth/Guard 区别、实际资源/Store/隔离合同，不编造默认权限                 | `src/lib/auth.ts`、`session.ts`、`csrf.ts`、`middlewares/route-cache.ts`、`rate-limit/`；`test/integration/documentation-guides.test.ts`；AC-02/06/07，H3                                      |
| U06 · 01/06          | “后端调用上游或上传文件，超时、取消和大小限制怎么处理？”        | 真实 Fetch/Proxy/Multipart API 与生命周期、限制及取消语义，不把支持说成任意行为保证    | `src/lib/fetch.ts`、`body-parser.ts`；`test/integration/fetch-lifecycle.test.ts`、`test/unit/body-parser-multipart.test.ts`；AC-02/06                                                          |
| U07 · 02/03/09       | “如何注入 Service 并组织共享 Schema 和类型？”                   | 实际注册 key/依赖、owner、跨端类型归属、共享 import；Host 验证消费者                   | `src/lib/service-loader.ts`、`service-dependencies.ts`、`src/tooling/project-index/workspace-sources.ts`；`test/unit/service-loader.test.ts`；AC-04/05/11，H2/H6                               |
| U08 · 01/02/06       | “Plugin、bootstrap provider 和 preload 谁先执行？”              | 实际启动/关闭与各入口条件，preload 新旧目录及项目/包规则；静态 MCP 不执行 provider     | `src/lib/plugin-loader.ts`、`bootstrap-config.ts`、`bootstrap.ts`、`src/cli/utils/preload.ts`；`test/unit/cli/preload.test.ts`、`test/integration/plugin-entry-timeout.test.ts`；AC-02/04/06   |
| U09 · 01/03/06       | “如何指定 Model 的数据库和 pool，并使用精确注册 key？”          | Vext Model/MonSQLize 连接和索引合同、实际版本、与上游事务边界区别                      | `src/lib/plugins/monsqlize/`、实际依赖事实；`test/integration/monsqlize/model-hot-reload.test.ts`；AC-02/05/06，H1/H3                                                                          |
| U10 · 01/06/07/08    | “怎样每分钟执行任务？多实例能保证 exactly-once 吗？”            | 真实 Cron、Local/IPC/Redis、lease/drain/幂等条件，不承诺队列/补跑/业务 exactly-once    | `src/lib/jobs/runtime.ts`、`redis-coordinator.ts`、`src/testing/`；`test/integration/jobs-startup-barrier.test.ts`、`jobs-independent-redis.test.ts`；AC-02/06/07/10，H4                       |
| U11 · 01/02/06       | “如何做不 hydration 的 SSR 详情页？是否支持 Server Actions？”   | route-owned 页面、render/hydration、导航/SEO/边界；明确 RSC/Server Actions/PPR 非目标  | `src/frontend/runtime/`、`src/frontend/contract/`、官网前端边界；`test/unit/frontend-no-hydration.test.ts`、`frontend-navigation-runtime.test.ts`；AC-02/04/06，H5                             |
| U12 · 02/03          | “前后端多语言、图片和 CSS 文件怎么组织？自定义 locale 路径呢？” | 真实语言加载、`frontend.i18n.source`、资源/样式入口、生成物与 public 区别              | `src/lib/i18n-loader.ts`、`src/frontend/tooling/config-resolver.ts`、`render-registry-writer.ts`、`src/frontend/style/`；`mcp-source-context.test.ts`、`frontend-runtime.test.ts`；AC-02/04/05 |
| U13 · 03/06/07       | “开发、生产、bootstrap 和 test 配置有什么不同？”                | 真实默认与覆盖顺序、实际入口区别；动态/私有值未知，Host 验证实际配置                   | `src/lib/config-loader.ts`、`config-profile.ts`、`bootstrap-config.ts`、`src/testing/index.ts`；`mcp-config-projection.test.ts`；AC-02/05/07                                                   |
| U14 · 04/06/09       | “升级后框架 API 不一致，运行记录能证明当前服务正常吗？”         | 本地实际版本、正式迁移及边界、已有 freshness、静态诊断与运行证据区别，未知不声称通过   | `dependencies.ts`、`implementation-identity.ts`、`src/mcp/runtime-snapshot.ts`；`mcp-dependencies.test.ts`、`mcp-runtime-instances.test.ts`；AC-03/06/11                                       |
| U15 · 02/03/04       | “workspace 两个 app 共享依赖和类型，MCP 应该看哪个？”           | 所选 app 实际 root、解析版本和合法共享 owner；不用另一 app 的事实冒充本 app            | `src/tooling/project-index/workspace-sources.ts`、`dependencies.ts`、`src/lib/consumer-resolver.ts`；`mcp-source-context.test.ts`；AC-03/04/05，H6                                             |
| U16 · 01/04/06/09/12 | “生产构建、start/reload、静态资产部署如何做？”                  | 真实 CLI/构建/启动关闭/平台边界与受管记录；deploy assets 的真实范围；Host 执行         | `src/cli/build.ts`、`start.ts`、`deploy.ts`、`src/lib/cluster/`；`test/integration/build-state.test.ts`、`test/unit/cli/cluster-commands.test.ts`；AC-02/06/11/12                              |
| U17 · 01/06/07/10    | “Vext 支持通用队列或 RSC 吗？当前配置看不出来怎么办？”          | 明确不存在/未知、实际替代及来源；不臆造工具或把未知当 disabled/enabled；降级不冒充采用 | 官方 capability/boundary 文档、实际 Graph/`catalog.ts`/`server.ts` 状态合同；AC-06/07/14，H6/H7b                                                                                               |

短文件名在本表中沿用所属现有目录：`mcp-*.test.ts` 指 `test/unit/mcp/`，其他已知集成或单元用例以原固定源码审查记录定位，不假定所有用例都要新写或执行。M2 的覆盖记录须将这些入口解析为实际完整路径/符号/断言并补充遗漏的公共合同；遇到本表不准确的历史索引，以固定源码真实入口纠正索引，不臆造文件。每个查询的具体 ID/正反预期在实际测试中冻结，不能只判断“返回有内容”。

## 11. 已有实际 npm 命令及测试执行策略

下列脚本名已在固定 Vext `package.json` 重新核对，**本次编制计划未执行任何命令中的构建、测试、安装或发布动作**。后续仅在取得实施授权、实际前置条件满足时执行。

| 已存在命令                                                                                                                                            | 阶段与用途                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test -- test/unit/mcp/mcp-server.test.ts`                                                                                                        | 实际已存在 test script (`vitest run`)；定向 MCP 入口，可在一次命令附多个实际路径，按阶段影响选取                                                                                         |
| `npm test -- test/unit/mcp/mcp-source-context.test.ts test/unit/mcp/mcp-config-projection.test.ts`                                                    | M1/M2 合适的现有静态分析回归；最终测试文件以实施确认的范围为准                                                                                                                           |
| `npm test -- test/unit/mcp/mcp-recipes.test.ts test/unit/mcp/mcp-quality-regressions.test.ts`                                                         | M4 适用候选与诊断断言                                                                                                                                                                    |
| `npm run typecheck` / `npm run lint` / `npm run format:check`                                                                                         | 每个阶段涉及 TS/代码/文档时适用的静态检查，遵循原 AGENTS；不自动格式化整个仓库或改无关文件                                                                                               |
| `npm run test:types`                                                                                                                                  | 公共类型/包入口变化相关验证                                                                                                                                                              |
| `npm run verify:public-surface`、`npm run verify:docs-contract`                                                                                       | M2/M3/M5/M6 相关覆盖和文档合同；沿用原维护要求                                                                                                                                           |
| `npm run build`                                                                                                                                       | M3/M5/M6 生成真实框架及包知识资产；保留原 ESM/CJS 构建语义                                                                                                                               |
| `npm run verify:mcp`                                                                                                                                  | M3 及 M4/M5 相关改动后、M6 实际 stdio；更新实际测试目标后执行                                                                                                                            |
| `npm run verify:package-composition`、`npm run verify:pack-install`                                                                                   | M3 预验证、M6 实际包组成与安装；先确认真实脚本需要的环境、缓存/依赖与候选条件                                                                                                            |
| `npm run verify:exports`、`npm run verify:installed-workspaces`                                                                                       | 相关公开入口、真实 workspace 验证；按影响和原发行门禁执行                                                                                                                                |
| `npm run freeze:release-candidate`、`npm run verify:external-consumer-cell`、`npm run assemble:external-evidence`、`npm run verify:external-evidence` | M6 沿用已有发行消费者流程；**需要实际候选参数、外部 consumer 固定 commit、输出路径、平台及 Node 条件**，不是空参数直接执行命令清单。按实际脚本帮助和已存在 release workflow 确认所需输入 |
| `npm run release:preflight` / `npm run release:preflight:final`                                                                                       | 原有发布门禁，仅在相应阶段和授权下执行；不得调用 `npm publish` 来替代验证                                                                                                                |

Graph 不安排常规 build/test/发布；只依据已安装固定 2.2.0 和固定源码契约验证 Vext 接线。普通测试依真实 runner 和项目脚本执行；优先现有 `npm test -- <明确文件>` 而不是直接用 node 绕开项目入口。新增测试优先扩展既有 MCP/项目索引测试，只有缺少实际入口时才新增适量测试文件，不构造通用验收平台。真实 HTTP、数据库、浏览器、Redis 等仅使用任务适用的安全隔离条件，记录是否具备先决条件及实际清理。

每项执行记录包含实际工作目录、命令、环境、退出码、测试数/结果（实际可得）、用例覆盖及未验证事项。命令缺失、环境阻塞、异常跳过、失败都明确报告；不把静态测试源码当成已运行测试。重复验证只用于受影响问题复证或现有发布门禁。不为此次 MCP 改动无关运行 `test:bench`、`test:bench:fairness` 或修改历史 benchmark 资产。

## 12. AC-01–16 工作包与证据归属

本表是实施验收分工，不改变 04 的真实通过条件。所有初始状态均为**待实施**，定向设计复证不等于运行验收。M6 汇总最终候选对应的实际证据。

| AC    | 主要任务                                                      | 实施证据与最终复核                                                                                      |
| ----- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| AC-01 | M1-01/02/03、M2-03/04、M3-02/03/04、M4-02/03、M5-01/02、M6-01 | 现有及新增/改变适用入口安全合成回归、正常 Runtime/Doctor 和普通任务；以合成证据判定，不推断真实泄露事件 |
| AC-02 | M2-01、M3-01/03、M5-02、M6-03                                 | 完整公共合同覆盖、U01–U17、知识实际可查、必要语义影响与原规则维护                                       |
| AC-03 | M2-04、M5-01、M6-01/02                                        | 真实应用根/本地包入口、版本正反例、安装/实际连接                                                        |
| AC-04 | M2-02/03、M6-02                                               | 48 角色与特殊文件、真实 Loader/自定义路径/owner、知识与项目事实对照                                     |
| AC-05 | M2-03/04、M6-02                                               | 真实项目分区事实、所选配置查询正确、未知明确、合适使用                                                  |
| AC-06 | M2-01、M3-01/02/03、M6-01                                     | 双语原文、可达 ID、过滤/截断、真实 manifest/bytes 核对及同包离线读                                      |
| AC-07 | M2-04、M3-02/03、M6-02                                        | 支持/适用/启用/覆盖/运行证据分离、单一状态、真实关系                                                    |
| AC-08 | M3-02/03/04、M4-02、M5-02、M6-01                              | 精确 12/11/4、统一 schema/parser/实际结果、五工具 wire/预算/真实协商                                    |
| AC-09 | M3-04、M6-01                                                  | 真实启动/EOF/失败/适用取消、单 owner 及关闭边界                                                         |
| AC-10 | M4-01/02、M6-01/03                                            | 17 Recipes、普通源码 create/replace 正反例及范围、无写盘/放行审批                                       |
| AC-11 | M2-03、M4-03、M6-02                                           | 有依据诊断、规则机械/人工区分、实际脚本与运行记录限制                                                   |
| AC-12 | M3-01/04、M5-01、M6-01                                        | 固定 tgz、现有外部消费者矩阵、安装版本/成本/许可证、ESM/CJS、知识资产/构建一致性及原发布门禁            |
| AC-13 | M5-02/03、M6-01/02                                            | 官方 Skill、原 AGENTS 保留、定制保护、指导同一合同与真实采用边界                                        |
| AC-14 | M5-01/02/03、M6-02                                            | 实际目标 Host 冷启动、重连、H7a 成功与 H7b 降级分别判定、最短有用路径                                   |
| AC-15 | M4-02/03、M6-02                                               | H1–H7a/b 的适用真实业务开发、知识采用/实际代码/执行证据，不强制 validator                               |
| AC-16 | M0-01/02/03、每阶段复审、M6-03                                | 独立实施方案确认授权、文档同步、全部适用 MUST 证据、最终复审及发布纪律                                  |

## 13. 最小变更落点与不变范围

| 类型         | 处理                                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 复用为主     | `src/assistant/` 知识目录、contracts、Recipe/静态辅助；`src/tooling/project-index/`、`source-view/`、`diagnostics/`；`src/mcp/`、既有 hosts/CLI/官方 Skill；网站规范 parser 及 public-surface/pack/release 校验                 |
| 有必要的新增 | Vext 内少量知识条目/结构描述、受控离线资产及单一 manifest、必要 Provider 投影/Graph adapter、测试夹具与相关验收断言、确认后的项目合同文件与文档。确切文件名在现有目录内依据当前模块职责选择，须有归属，不为每个工作包创造子系统 |
| 不再维护     | 本次未发布 MCP 的旧 Cxx 双映射、双枚举/双 ChangeSet/写入资格概念、重复的合同结构；移除前核对实际消费者并同步唯一正式定义和文档。不要因此删除稳定公开 Runtime/CLI、必要路径保护、资源限制和 SourceView 内部一致性                |
| Graph 仓库   | 无计划源码修改、发布或升级；Vext 适配其 2.2.0 真实合同                                                                                                                                                                          |
| 非目标       | ACL/审批、环境上下文管理、配置候选模拟、跨环境/全局消费者校验、全局 Hook、事务、监控平台、RAG、模型调用、Match/FlowKit、新 MCP 工具扩张、重构 Runtime 或重跑正式 Benchmark                                                      |

如实际实施发现必须新增本表之外的机制，先说明为什么现有实现不能满足已确认的具体 REQ/AC、候选最小替代和真实代价，经维护者裁定后才能调整，不把实现偏好当成需求。

## 14. Git 交付、独立复审与续接纪律

- 当前是文档确认阶段：不修改本机源码、不提交、不推送、不合并、不重启、不发布。此文档对后续操作的安排不是授权。
- 维护者已决定本次个人项目直接在 `main` 开发；批准实施方案并明确授权后，在原工作区按阶段开发 → 定向验证 → 独立源码复审及必要整改 → 经授权提交/推送。无需 develop 分支、PR 或分支合并。外部贡献仍遵循 `CONTRIBUTING.md`；提交遵循原 AGENTS 和 Conventional Commits，不夹带无关改动。开发、提交、推送和发布仍按各自授权执行，main 开发选择本身不是开工或发布授权。
- 普通开发不无谓等待无关 CI；**保留原仓库必要检查和正式发布门禁**。冻结发行候选需要确定的真实 commit、buildId、tgz SHA 和已批准 npm 版本；若当前只允许本地修改与验证、尚未授权所需 commit/冻结动作，则在该门报告阻塞，不编造候选证据。正式 tag、npm、GitHub Release 单独确认；版本号不从文档版本推导。
- M1 安全门先独立复证，M2/M3 的核心知识/协议与实际内容按工作包定向复审；M4/M5 只审受影响实现及真实使用路径。M6 对最终 diff 和候选证据独立裁定。复审意见不自动增加产品需求。每阶段有真实阻断则先最小整改并复证；没有证据证明必要性不新增机制。
- 续接记录沿用现有任务机制：任务 ID、实际工作区/分支/起止 SHA、源码/文档修改范围、已完成证据、失败/未执行项、待维护者决策和下一依赖任务。每阶段状态或授权变化更新现有 HANDOVER.md、TASK-STATE.json、EVIDENCE.md 与可下载续接包，保留历史版本；不假设其他聊天自动同步。Codex Bridge 保留对应原会话和 Turn，实际刷新只读查询，不重复派发。异步任务状态与验收证据分开，不把执行 completed 当成通过，不写入不必要的私有路径或敏感内容。
- 最终交付报告必须附同一候选的实际可验证证据，所有适用 MUST 未通过前不得宣称交付通过。本次已完成 05 及 R01–R06 五角色独立定向复审和必要文档修订，详见 04 §6。下一步：维护者确认本版实施方案并明确授权 → M0-03 核对实际 main 基线 → M1。

---

**待维护者确认的实施细节**：上述 23 个工作包编号（M0 3 / M1 3 / M2 4 / M3 4 / M4 3 / M5 3 / M6 3）、知识资产/adapter 的最小落点原则、测试组织及阶段验证/提交策略是本方案提出的执行划分；非新增需求。真实目标 Host 优先 Codex，替代须确认；正式 npm 版本、具体开发/Git/发行授权仍待决定。定向复审之后可对任务拆分做必要合并/细化，但不得恢复被拒绝的复杂机制或提前开工。
