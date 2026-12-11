# MCP generation and dependency knowledge

Vext MCP provides project facts, generated candidates, and a validation workflow. The host applies files, runs commands, and verifies business behavior. `ready` means a candidate can enter host review; `scaffold: true` identifies a scaffold, not completed business functionality. Installing or exporting a Skill does not prove the host actually called MCP.

Start with an existing Vext project and connect the host to that project's MCP. See the [CLI MCP guide](./cli) for installation, stdio startup, and configuration checks. This page covers use after connection. The dependency knowledge here is packaged MCP retrieval content; it differs from [site documentation data](../resources/documentation-data-and-ai) and the future capability graph. The existence of one source does not prove that another is integrated.

## Development workflow

1. Express user conventions through `policyPatch`. Call `vext_project_inspect` with that patch for current identity, directories, configuration, and dependencies. Check analysis coverage.
2. Search relevant framework and dependency knowledge with `vext_knowledge_search`. Check exact versions, prerequisites, and limitations.
3. Call `vext_generate_changes` with real inputs, outputs, and use cases, the same `policyPatch`, and `expectedIdentity` from the inspection.
4. Review files, `scaffold`, `prerequisites`, and `requiredHostSteps`. Pass the same policy and identity to `vext_validate_changes`.
5. The host applies create-only files and incrementally integrates existing configuration and consumers. Inspect again when the project or effective policy changes. A mismatched revision returns `VEXT_CONTEXT_STALE`.
6. Run existing type checks, focused tests, formatting, builds, and runtime checks. Record commands, exit codes, and behavior evidence, then stop verification services and remove temporary artifacts.

Analysis JSON uses `schemaVersion: 2`; workspace/dev.mcp configuration remains version 1. Dependency ranges, content identity, loaded implementation identity, and runtime state describe separate facts.

### Minimal candidate example

To generate a shared function that adds two nonnegative finite amounts, first call `vext_project_inspect` with `section: "summary"` and `policyPatch: { "outputLanguage": "en", "commentLanguage": "en" }`. Take `projectId` and `contextRevision` from the returned `identity`. Add those two fields as `expectedIdentity` to the following input for `vext_generate_changes`:

```json
{
  "recipeId": "utility",
  "name": "add-amounts",
  "options": {
    "language": "ts",
    "description": "Add two nonnegative finite amounts; reject invalid input",
    "target": "shared",
    "parameters": "left: number, right: number",
    "returnType": "number",
    "body": "if (!Number.isFinite(left) || !Number.isFinite(right) || left < 0 || right < 0) throw new Error('Invalid amount'); return left + right;"
  },
  "policyPatch": { "outputLanguage": "en", "commentLanguage": "en" }
}
```

When generation returns `status: "ok"` and `data.verdict: "ready"`, pass `data.changeSet` as `changeSet` to `vext_validate_changes` with the same `expectedIdentity` and `policyPatch`. A successful static check returns `data.verdict: "valid"` with `data.runtimeVerified: false`. Check actual paths, exports, and SHA values before the host applies the candidate. The host tests the returned export with `2 + 3 = 5` and rejection of a negative value. When a create-only target already exists, the candidate is rejected and the host handles edits to existing code incrementally.

## Default roles and project overrides

Directories are selected by responsibility and created only when needed. `server` denotes a server-only boundary; `services` identifies service contracts within it. The default is `src/types/server/services/`, not a collection of unrelated types directly under `server/`.

| Role                                       | Default location                                       | Consumption                                                      |
| ------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------- |
| routes / services                          | `src/routes/` / `src/services/`                        | Runtime loaders and actual service keys                          |
| models                                     | `src/models/`                                          | Model loader; subdirectories select database/pool                |
| service-types                              | `src/types/server/services/`                           | Service input/output, TS import type or JS JSDoc imports         |
| server-model-types                         | `src/types/server/models/`                             | Domain documents; native query generics                          |
| shared-types / frontend-types              | `src/types/shared/` / `src/types/frontend/`            | Imports within the declared consumer boundary                    |
| schemas / validators                       | `src/schemas/` / `src/validators/`                     | Explicit imports and validation activation                       |
| server-utils / shared-utils                | `src/utils/server/` / `src/utils/shared/`              | Reusable stateless operations, no automatic app injection        |
| mock-data / mock-scenarios / mock-adapters | `mocks/data/` / `mocks/scenarios/` / `mocks/adapters/` | Separate data, scenarios, and explicit development/test adapters |
| fixtures / seeds                           | `test/fixtures/` / `scripts/seeds/`                    | Test inputs and explicit seed scripts, never implicit GET writes |
| frontend pages / components / layouts      | `src/frontend/pages/` / `components/` / `layouts/`     | Automatic page/layout entries versus imported components         |
| locales / frontend-locales                 | `src/locales/` / `src/frontend/locales/`               | `<module>/<submodule>/<locale>.json`                             |
| public                                     | `public/`                                              | Public static assets, not private source or data                 |
| generated-types / storage                  | `src/types/generated/` / `storage/`                    | Generated or runtime data, not normal business candidates        |

The effective roles returned by inspection are authoritative. Unambiguous existing layouts such as `src/mocks` and `tests` may be adopted. Explicit configuration and child-role overrides take precedence; parent overrides propagate to children without their own override.

A project may place service contracts in `src/types/service/` by setting the following policyPatch content (or workspace policyDefaults):

```json
{
  "outputLanguage": "en",
  "commentLanguage": "en",
  "roles": { "service-types": "src/types/service" }
}
```

This is a policy object, not a complete Tool request or workspace file. `server-service-types` is an alias of the same role; conflicting paths are rejected.

Moving implementation files does not change runtime loaders. Candidates include re-export entries in actual loader directories when required. Feature architecture may place implementation under `src/modules/<feature>/` while preserving those entries. Monorepo inspection reads the current service and declared, verified shared sources; it does not grant arbitrary writes outside the fixed root. Model paths `models/<database>/<file>` and `models/<pool>/<database>/<file>` identify database and pool placement, not ordinary business categories. Shared model packages share definitions, while each application owns its connections.

## Maintainable generated code

Routes own HTTP validation, authorization, responses, and use-case calls. Services own orchestration; models own persistence schema/hooks/indexes. Reused pure transformations belong in utils and domain validators in validators. Callbacks, short local expressions, and service private methods are valid. Do not use function counts as a quality rule or export cross-route helpers from loader-owned route files.

Do not treat function count as a quality rule. A callback, short one-use expression, private service method, or local function can stay local; do not force an obvious one-line expression into a helper. Simple internal results may be inferred, without a separate type file when no consumer reuses them. TS projects generate TS/TSX; JS projects generate JS/JSX with necessary JSDoc contracts. Mixed target directories require `options.language`. Naming and architecture policy cannot override actual loader boundaries.

Comments explain non-obvious contracts, authorization, transactions, idempotency, cache failures, and time units. Explicit commentLanguage wins; auto considers existing comments and outputLanguage. Static formatter JSON/.editorconfig settings affect generation. The host executes dynamic formatter configuration and final formatting.

Route and page Recipes accept JSON-safe `routeOptions` plus top-level `auth`, `middlewares`, `cache`, `docs`, `operationId`, `security`, and `access`. Explicit `false`, empty arrays, and `null` are preserved. Function auth, runtime stores/clients, and dynamic checks cannot be serialized into MCP options; wire them in host code or existing modules. Protected pages and admin APIs should declare authorization or middleware boundaries before reading protected data.

Backend locale files describe error keys with code, message, and HTTP status semantics. Frontend locale files describe user-facing copy, actions, and states. Mock data, scenarios, and adapters stay in mock-data/mock-scenarios/mock-adapters rather than service seed data.

## Recipe inputs and integration

All 17 Recipes have independent options schemas in `vext://catalog/recipes`. Unknown fields and conflicting options are rejected.

| Recipe                    | Main inputs                                                         | Output and integration                                                                                     |
| ------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| RCP-01 api-route          | method/path, RouteOptions, validate/responses, handler or service   | Route; custom results require responses                                                                    |
| RCP-02 api-module         | serviceMethod, input/output, body, RouteOptions, validate/responses | Route calls generated service; default input comes from `req.valid("body")`                                |
| RCP-03 page-route         | page/path, props, RouteOptions                                      | Render route and matching page; serialize only authorized data                                             |
| RCP-04 page-and-api       | page/path, props, apiPath, routeOptions/apiRouteOptions             | Real API request with loading/error/cancellation                                                           |
| RCP-05 service            | body, input/output or parameters/imports                            | Use case and necessary contracts; declared input requires a body                                           |
| RCP-06 model              | collection/key, schema/document, indexes/connection                 | Native model definition; application-owned database setup                                                  |
| RCP-07 middleware         | body, factory/options                                               | Handler or factory; explicitly register it                                                                 |
| RCP-08 plugin             | setup/onReady/onClose, dependencies                                 | Lifecycle; close only owned resources                                                                      |
| RCP-09 locale             | target, module/submodule, locale/messages                           | Module messages; verify loader use and missing locale keys                                                 |
| RCP-10 test               | target/exportName, kind, cases                                      | Unit/integration tests calling the real export, with at least two distinct expected outcomes or boundaries |
| RCP-11 type-contract      | target, fields                                                      | Consumer-owned fields, reuse complex existing contracts                                                    |
| RCP-12 utility            | description/body, parameters/returnType, target                     | Actual pure operation, no invented identity wrapper                                                        |
| RCP-13 frontend-component | title                                                               | Presentation scaffold; integrate real interaction, styles, and i18n                                        |
| RCP-14 frontend-layout    | page, reusable                                                      | Render children and connect reusable layouts to page entries                                               |
| RCP-15 reusable-schema    | fields, usage/consumer                                              | Valid DSL/schema fields; attach to the real validation boundary                                            |
| RCP-16 mock-scenario      | data, scenarios, target                                             | Separate data/scenarios and select an existing adapter                                                     |
| RCP-17 job-handler        | cron, interval, timezone, enabled, handler                          | Schedules after readiness; replicas explicitly share Redis; no queue, retries or catch-up                  |

api-module always calls its newly generated service; use api-route for an existing service or custom handler. Free-form parameters require serviceArgs. Explicit input requires validate.body unless serviceArgs selects another validated boundary. Standalone serviceArgs/serviceMethod require a target service.

These generators have explicit boundaries: RCP-10 does not invent browser E2E flows, RCP-13 does not invent business interactions, and RCP-16 does not install or guess third-party adapters. Missing inputs produce `incomplete`; unsupported combinations produce `unsupported`. Host integration and behavior validation remain required.

`vext_project_check` and `vext_validate_changes` accept `configTarget: "development" | "production" | "all"`. Specify it when Redis, rateLimit, session, Job, cache, or production startup may differ; `all` checks development and production static config. `vext_capability_check` returns catalog status, framework support, MCP coverage, and current project state separately. Do not promote `partial`, `planned`, `unknown`, or `unverified` surfaces to supported.

## Versioned dependency evidence

Knowledge is compiled into the framework package; project startup does not fetch the latest online documentation.

| Field or state                     | Meaning                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| dependency.declaredRange           | Declaration in the loaded framework manifest                                         |
| reviewedVersions / reviewedOn      | Exact reviewed versions and review date                                              |
| applicability.owners               | Separate service/framework declarations and resolved versions                        |
| reviewed-version                   | Documentation/type applicability, still requiring runtime checks                     |
| version-mismatch / unverified      | Different or unresolved installation; review the exact official API first            |
| evidence / examples / verification | Official references, package evidence, directly typechecked examples, and test index |

Coverage includes schema-dsl, monSQLize, response-cache-kit, cache-hub, flex-rate-limit, esbuild, croner, ioredis, React/ReactDOM, MCP SDK, and Oxc. Official main-branch documentation is not evidence for a different installed version. Advanced upstream features are not automatically verified Vext features.

Use native `app.db.model<Document>(key)` and `findPage({ query, ... })`. findPage returns items/pageInfo; findAndCount returns data/total. See [Database](./database). Response cache, database cache, rate limiting, Jobs, and session each own configuration and lifecycle; one Redis target does not enable or verify all consumers.

`domain` uses the same domains and aliases as project checks (for example database→models) and combines with kinds/ids. Unknown domains are input errors. `locale` selects the retrieval notice language; entries preserve packaged Chinese/English and API text. `localization.status: partial` explicitly reports that full per-entry translation is unavailable.

Every requirement, configuration, directory, dependency, or public API change must evaluate knowledge, Recipes, checks, documentation, and consumer tests. Record why an area is unaffected when no change is needed; changing a version string alone is insufficient.

## Verify host adoption

Run `vext mcp sync --root . --check --skill --json` from the service root. The adoption result separates configuration, launcher, and Skill files from host discovery, actual connection, and current-task usage. Codex retains user-level MCP configuration; its project Skill is `.agents/skills/vextjs/SKILL.md`, with YAML name/description. Custom content is preserved. To deliberately replace an old export after reviewing it, use `vext mcp skill write --output .agents/skills/vextjs/SKILL.md --force`.

Matching files do not prove host adoption. TOML evidence is managed-block text matching, not whole-file host parsing. Discovery, connection, and taskUsage remain unverified until actual host evidence exists. Call vext_project_inspect through the host and compare rootDir, projectId, and implementation.loadedDigest. Retain actual Tool results, candidate SHA values, host commands and outcomes. Missing task history cannot establish whether an earlier task used MCP.

The scaffolded `src/config/bootstrap.ts` defaults to `defineBootstrapConfig({ providers: [] })`, so the public `dev.mcp` declaration can be inspected. MCP reports public configuration declarations and leaves effective configuration unknown. It skips private configuration and environment files and does not execute providers. Project and workspace source facts, script names, and managed runtime status remain available. Full configuration objects, script bodies, and raw runtime messages stay on the host.

Managed builds publish `dist/.implementation.json` last. MCP captures its loaded digest; a changed manifest requires reconnecting, while missing/building/invalid evidence remains unverified and prevents apply-ready candidates. For framework development, npm run build emits ESM+CJS; build:esm and dev/watch emit ESM, and build:cjs requires current ESM inputs. Use build for complete local package behavior. Direct tsc execution does not publish a completed implementation manifest.

CLI sourceBuild checks source/build inputs only when framework sources exist. Changed inputs report build-required; installed production packages need no src directory. Normal MCP requests read only the small manifest. It records managed builds, rather than auditing manually modified dist files. Reconnect and compare the actual Tool's loaded digest; Vext does not terminate host processes.

## Framework knowledge and project evidence

Use `vext_knowledge_search` with stable IDs such as `fw.http.routes`, `api.http-context`, `struct.routes`, or `VEXT-ARCH-001`. Results state the knowledge version and cite framework source and official documentation. Official rule references retain the original level and both language sources.

`vext_project_inspect` supports `configTarget: "development"` or `"production"`. For structure, `placementPath` shows the suggested or project-selected location and `loaderPath` shows the statically known source directory the Loader uses. Route results show the Loader file, the resolved definition file and any statically identified render target. Frontend page IDs identify render inputs. Registered routes own the URLs.

`vext_capability_check` reports `frameworkSupport` at the knowledge version alongside `applicability`, `projectState`, `analysisCoverage` and `runtimeEvidence`. Applicability without evaluated Graph conditions remains unknown. Project facts distinguish the declared dependency range, the version resolved from a local import entry, and a missing or unverifiable installation. Public configuration can describe an explicit disablement for the selected target. Private layers, dynamic values and runtime overrides still need host evidence.

## Multiple runtime instances

Each owner (development process, web, cluster master) records schemaVersion=2 under `.vext/runtime/snapshots/<instanceId>.json`. A random startup UUID separates instances even when a PID is reused. Real service roots/projectId separate services. Development child restarts append events to their owner's history; each cluster master aggregates its own workers.

Use vext_runtime_inspect with section summary to page through instances, then select the returned instanceId for summary/workers/reloads/events. Aggregate detail items carry instanceId. Cursors bind project, section, instance selection and snapshot contents; restart at the first page after a stale cursor.

Inspection visits at most 200 directory entries, reads at most 1 MiB per file and 8 MiB total. Events/reloads/workers retain 200/100/200 items. Responses also have a byte budget; reducing limit cannot turn incomplete collection into complete evidence. Unsafe links, invalid schema/ownership, concurrent changes and limits produce invalid/partial evidence with reasons.

The tool reports record evidence in `runtimeEvidence`. Liveness and behavior verification remain unverified. Source freshness requires a supplied revision with the same input contract. Current startup owners leave sourceRevision null because it does not cover the MCP input set.

Updates for one owner are serialized and random temporary files are cleaned on success/failure. Graceful shutdown records stopped. Startup cleanup considers at most 200 records and removes only same-project snapshots stopped for at least 24 hours whose PID is absent; unknown ownership/liveness and abnormal exits are retained. At the inventory limit, the host must establish actual process state before manually removing specific records. Legacy snapshot.json is only a legacy/unverified notice. MCP does not start, restart, stop services or execute Jobs.

## Default request validation versus response schemas

The default `RouteOptions.validate.body/query/param` and `app.getValidator().compile()` consume DSL field maps, for example `{ "title!": { type: "string" }, featured: "boolean?" }`. Do not pass a whole `{ type: "object", properties: ..., required: [...] }` schema there: those keys become field names. `responses[status].schema` is a separate boundary that accepts full JSON Schema.

MCP asks for corrected inputs or explicit integration when it detects this root-object mix-up; project checks flag it for review. An explicitly replaced validator requires its own real request tests. Default validation allows coercion. Enforce strict JSON booleans, extra-field rules and business whitespace checks in request middleware and validators without changing application-wide query conversion.

## Additional boundaries verified by business consumers

- Scheduled Job Recipes generate an explicit Cron and one finite default Job per file. Handlers derive business input through Services; no interval, queue or payload schema is generated. Test plan rules with createTestJobScheduler, then verify real built-in Cluster or shared Redis coordination for the actual deployment.
- MCP Jobs inspection reports the public `declaredEnabled` flag and statically derived timezone and coordination facts. Effective scheduling stays `unknown` until the deployment is verified.
- Jobs waits for necessary onReady success; built-in Workers must also pass manifest checks and obtain Master activation before registering timers. Master reports overall readiness after activation acknowledgements, without a second simultaneous release. One built-in Cluster needs no Redis; independent applications explicitly share Jobs Redis when they need coordination. Per-task leaseTtl overrides the global value. Static evidence does not prove readiness/execution; handlers still need cooperative cancellation and business idempotency.
- Field-level `{ type: "boolean" }` and `{ enum: ["draft", "published"] }` must retain the runtime meaning, rather than becoming objects with type/enum subfields. Each request location still receives a DSL field map, not a whole-object JSON Schema.
- For generated login, editing, or image pages, the host must verify business behavior: logout or 401 clears token, legacy storage, data, and editing state; distinguish a committed save from a failed refresh. SSR images can fail before hydration, so check the mounted native image's `complete`/`naturalWidth` as well as `onError`. These are consumer acceptance responsibilities, not automatic Recipe behavior.
- Consume the actual generated API client after it exists; do not invent a source import into absent output. Consumer evidence covers TS/JS, HTTP, OpenAPI, client types and browsers independently of static candidate acceptance.
