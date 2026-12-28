# AGENTS.md

<!-- Optional example for a VextJS application. Adopt or merge only with the maintainer's approval. This is not the VextJS framework repository AGENTS.md. -->

## Project scope

This is a VextJS application. Respect its existing business boundaries, directory structure, conventions and authorized scope. Verify the locally resolved VextJS version and application root; do not assume the newest documentation applies or silently upgrade packages.

## Using VextJS correctly

- For framework questions and development, use the local official VextJS MCP and Skill when available. Reuse relevant current-version evidence when it is still applicable. If more framework knowledge is needed, prefer `vext_knowledge_search` for APIs, configuration, rules and structure; inspect relevant project facts and resolve capability relationships as needed. Do not invent tools, APIs or unsupported features. When MCP is unavailable, state the limitation and use verified version-matched official sources instead.
- Prefer suitable existing framework and project capabilities. Avoid unused folders, unnecessary layers or dependencies. Distinguish real loader entrypoints, configured middleware, ordinary imports, server/frontend/shared types, generated outputs and runtime data. Respect the actual project layout rather than imposing recommended defaults.
- Distinguish framework support, applicability, project declarations and enabled state from actual tested runtime behavior. Unknown evidence is not success. Follow applicable official rules and project conventions; a local convention cannot override a true runtime or safety constraint.
- Use only relevant knowledge and checks. Simple or unrelated changes do not require a complete MCP workflow. Official recipes and static validation are optional aids, not an editing approval process.

## Changes and verification

- The host owns design, actual source reading and editing, affected consumers, configuration changes, appropriate environment verification and real execution. Review actual changes and follow the project's authorization rules. For ordinary source candidates, use MCP static checks when useful, noting their scope and limitations. Never report a static result as a successful application run.
- Use real project scripts and appropriate tests; record actual results, failures, skips and unknowns. Do not manually edit generated outputs instead of their source. Do not expose private config, credentials or secret values; use safe synthetic data for validation. Do not execute project providers merely to collect static facts.
- Do not automatically replace this file or install global hooks. MCP and Skill guidance do not replace host permissions. Do not claim a tool, Skill or rule was used when there is no evidence.

## Project-specific conventions

- Application root / workspace service: `<maintainer-defined>`
- Architecture / custom directories: `<maintainer-defined>`
- Language / formatting / tests: `<maintainer-defined>`
- Business / security / deployment boundaries: `<maintainer-defined>`

When top-level `auth` is enabled, check each route's registered method, full
template, matching selection and exclusion, and explicit route declaration.
Reuse the configured identity on protected routes. Check wide GET exclusions
and the independent explicit HEAD method. A public prerender requires explicit
source `auth: false`. Use synthetic identities to verify HTTP and OpenAPI.
