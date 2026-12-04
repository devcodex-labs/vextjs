# AGENTS.md

## Scope and sources

VextJS is an AI-first Node.js application framework for APIs and server-rendered React pages. Preserve both API-only and full-stack use cases, convention over configuration, and coherent public behavior. Assistant-facing capabilities provide technical inputs and workflows for development. Keep business logic and model runtimes outside the framework scope unless maintainers explicitly change that scope.

Start with the task, `README.md`, `CONTRIBUTING.md`, `package.json`, the lockfile, and the affected source, tests, and documentation. See `CHANGELOG.md` and `MIGRATION.md` for compatibility. The manifest and current workflows in `.github/workflows/` define executable commands, package entry points, runtime requirements, and CI and release checks. Verify public claims against their applicable source, actual behavior, and published package. Report conflicting contracts before changing them.

## Architecture and changes

- Analysis, design, and review requests require explicit authorization before implementation.
- Check the worktree and task authorization before editing. Preserve existing changes. Keep the change focused, verify reported defects, and prefer the smallest correction that maintains the public contract. Obtain a maintainer decision for intentional breaking changes or fundamental boundary changes.
- Follow the code and test conventions in `CONTRIBUTING.md`. Use strict TypeScript and the repository's ESM source and import conventions. Explain non-obvious ownership, units, invariants, concurrency, and failures.
- Keep route identity, options, and applicable derivations consistent across runtime registration, validation, OpenAPI, frontend contracts, and tools. Use feature tests for dynamic or statically uncertain behavior. Respect the distinct trust boundaries of APIs, page responses, navigation data, and static assets.
- Preserve request isolation, cancellation, error propagation, and cleanup. Keep transport-specific behavior at the adapter boundary and document intentional differences. Justify runtime dependencies and integrations, including their installation and operational cost for API-only users.
- Treat the public assistant schemas in `contracts/assistant/` and their executable MCP tests as relevant authorities for assistant contract changes. Keep project, policy, and implementation identity aligned when comparing machine results. Distinguish static analysis, generated candidates, and host-run verification.

## Verification and documentation

- Follow setup, test coverage, and public-surface requirements in `CONTRIBUTING.md`, the manifest, and applicable CI workflows. Build before checks that consume `dist/`. Add targeted tests for new behavior and regressions, including relevant failure paths.
- Run the full supported adapter test matrix for changes affecting adapter behavior, including shared runtime paths. Use relevant real HTTP and startup checks for runtime changes. Include build, browser, and SSR isolation checks for affected frontend behavior.
- Check affected `import`, `require`, type and CLI entry points with installed packed consumers for package and module changes where applicable. Control fixture package and TypeScript resolution and keep production data outside tests. Compare equivalent workloads with the repository benchmark protocol when making performance claims.
- Assess affected APIs, types, configuration, CLI, directory conventions, templates, examples, OpenAPI, docs, tests, and assistant contracts for every requirement, dependency upgrade, behavior change, or bug fix. Run `npm run verify:public-surface` and applicable docs or MCP checks. Update affected surfaces and record specific no-impact reasons where applicable. Preserve documentation language requirements and runnable examples.
- Record actual commands, results, prerequisites, skips, and cleanup. Use real HTTP, browser, database, package, or host evidence when required. Retain failures and explain when a retry changes the test environment. Preserve assertions, checks, benchmark semantics, and mappings. Treat release qualification as its own workflow.

## Security, Git, and review

- Keep secrets, private settings, machine paths, sensitive fixtures, and unneeded generated output out of the repository. Preserve security controls and report sensitive findings through appropriate maintainer channels.
- Follow the contribution workflow in `CONTRIBUTING.md`. External contributions use the documented fork, branch, and PR path. Direct-to-main maintenance requires explicit maintainer authorization and the applicable checks. Use Conventional Commits and connect the task when one exists.
- Treat editing, committing, pushing, PR operations, tagging, channel changes, and publishing as distinct actions. Obtain authorization for the applicable action. Preserve the user's branch and worktree, and avoid destructive Git and unrelated cleanup.
- In review, report reproducible findings with source and conditions, observed behavior and impact. Identify risks and unsupported assumptions separately. At delivery, report actual checks, changed files, exceptions, unresolved decisions, and remaining evidence. Keep scoped instructions for genuine subtree differences and refer to the existing authorities for operational details.
