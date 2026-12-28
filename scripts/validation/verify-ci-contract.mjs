#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const workflow = readFileSync(
  path.join(root, ".github", "workflows", "ci.yml"),
  "utf8",
);
const releaseWorkflow = readFileSync(
  path.join(root, ".github", "workflows", "release.yml"),
  "utf8",
);
const coverageWorkflow = readFileSync(
  path.join(root, ".github", "workflows", "coverage.yml"),
  "utf8",
);
const schemaCompatWorkflow = readFileSync(
  path.join(root, ".github", "workflows", "schema-dsl-compat.yml"),
  "utf8",
);
const bashLocalCi = readFileSync(
  path.join(root, "scripts", "ci-local.sh"),
  "utf8",
);
const powershellLocalCi = readFileSync(
  path.join(root, "scripts", "ci-local.ps1"),
  "utf8",
);
const sourcePreflight = readFileSync(
  path.join(root, "scripts", "release-preflight.mjs"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(path.join(root, "package.json"), "utf8"),
);

function fail(message) {
  console.error(`CI contract verification failed: ${message}`);
  process.exit(1);
}

function extractJobBlock(source, jobName) {
  const lines = source.split(/\r?\n/u);
  const start = lines.findIndex((line) => line === `  ${jobName}:`);
  if (start === -1) fail(`missing job ${jobName}`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [a-z0-9][a-z0-9-]*:\s*$/u.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

function jobBlock(jobName) {
  return extractJobBlock(workflow, jobName);
}

function releaseJobBlock(jobName) {
  return extractJobBlock(releaseWorkflow, jobName);
}

function indentedBlock(source, header, indent) {
  const lines = source.split(/\r?\n/u);
  const start = lines.findIndex(
    (line) => line === `${" ".repeat(indent)}${header}`,
  );
  if (start === -1) fail(`release ci missing ${header}`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (
      line.trim() &&
      !line.trimStart().startsWith("#") &&
      line.search(/\S/u) <= indent
    ) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

function requireTokens(label, content, tokens) {
  for (const token of tokens) {
    if (!content.includes(token)) fail(`${label} is missing ${token}`);
  }
}

function requireOrderedTokens(label, content, tokens) {
  let previous = -1;
  for (const token of tokens) {
    const current = content.indexOf(token, previous + 1);
    if (current === -1) fail(`${label} is missing ${token}`);
    if (current <= previous) fail(`${label} has ${token} out of order`);
    previous = current;
  }
}

if (
  packageJson.scripts?.["test:types"] !==
  "tsc -p test/types/tsconfig.json --pretty false"
) {
  fail("package.json must expose the isolated test:types contract");
}

requireTokens("lint-typecheck", jobBlock("lint-typecheck"), [
  "fetch-depth: 0",
  "npm run lint",
  "npm run format:check",
  "FORMAT_CHECK_BASE:",
  "github.event.pull_request.base.sha || github.event.before",
  "npm run typecheck",
  "npm run test:types",
  "npm run build",
]);
requireOrderedTokens("lint-typecheck", jobBlock("lint-typecheck"), [
  "npm run typecheck",
  "npm run test:types",
  "npm run build",
]);

requireOrderedTokens("Bash local CI", bashLocalCi, [
  "npm run typecheck",
  "npm run test:types",
  "npm run build",
  "npm run verify:public-surface",
  "npm run verify:ci-contract",
  "test/integration/redis-scheduled-jobs.test.ts",
  "test/unit/mcp/mcp-server.test.ts",
  "npm run verify:mcp",
  "npm run format:check",
  "npm run verify:docs-contract",
]);
requireOrderedTokens("PowerShell local CI", powershellLocalCi, [
  "npm run typecheck",
  "npm run test:types",
  "npm run build",
  "npm run verify:public-surface",
  "npm run verify:ci-contract",
  "test/integration/redis-scheduled-jobs.test.ts",
  "test/unit/mcp/mcp-server.test.ts",
  "npm run verify:mcp",
  "npm run format:check",
  "npm run verify:docs-contract",
]);
requireOrderedTokens("source preflight", sourcePreflight, [
  '"typecheck", npm, ["run", "typecheck"]',
  '"public type contract tests", npm, ["run", "test:types"]',
  '"ESM/CJS build", npm, ["run", "build"]',
]);

requireTokens("docs-build", jobBlock("docs-build"), [
  "package-lock.json",
  "website/package-lock.json",
  "Install package dependencies",
  "Build package for executable CLI contract",
  "verify-documentation-contract.mjs",
  "npm run build",
  "verify-documentation-contract.mjs --rendered",
]);
requireOrderedTokens("docs-build", jobBlock("docs-build"), [
  "Install package dependencies",
  "Build package for executable CLI contract",
  "Verify documentation source contract",
  "Build docs (rspress build)",
  "Verify rendered documentation contract",
]);

requireTokens("package-contracts", jobBlock("package-contracts"), [
  "npm run verify:exports",
  "npm run verify:package-composition",
  "npm run verify:public-surface",
  "npm run verify:docs-contract -- --package-source",
  "npm run verify:adapters",
]);

requireTokens("mcp-contracts", jobBlock("mcp-contracts"), [
  "node-version: 22",
  "npm run build",
  "test/unit/mcp/mcp-server.test.ts",
  "test/unit/mcp/mcp-contracts.test.ts",
  "test/unit/mcp/mcp-skill.test.ts",
  "test/unit/mcp/mcp-host-sync.test.ts",
  "npm run verify:mcp",
]);

requireTokens("redis-integration", jobBlock("redis-integration"), [
  "redis:7-alpine",
  "redis-cli ping",
  "VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379",
  "test/integration/redis-scheduled-jobs.test.ts",
]);

requireTokens("coverage triggers", coverageWorkflow, [
  "push:\n    branches: [main]",
  "pull_request:\n    branches: [main]",
]);
requireTokens("coverage", extractJobBlock(coverageWorkflow, "coverage"), [
  "node-version: 22",
  "npm run test:cov -- --maxWorkers=2 --coverage.reportOnFailure",
  "steps.coverage.outcome == 'failure'",
  "coverage/lcov.info",
]);
if (
  /^  coverage:/mu.test(workflow) ||
  /\bcoverage\b/u.test(jobBlock("package-admission")) ||
  /\bcoverage\b/u.test(jobBlock("ci-ok")) ||
  /test:cov\b/u.test(releaseWorkflow + sourcePreflight) ||
  /continue-on-error:/u.test(coverageWorkflow)
) {
  fail(
    "test coverage must report independently of CI admission and release preflight",
  );
}

requireTokens("windows-node22", jobBlock("windows-node22"), [
  "runs-on: windows-latest",
  "node-version: 22",
  "test/unit/path-boundary.test.ts",
  "test/unit/artifact-draft.test.ts",
  "test/unit/cli/build-command.test.ts",
  "test/unit/frontend-deploy-validation.test.ts",
  "test/unit/frontend-repairs.test.ts",
  "npm run verify:exports",
]);

requireTokens(
  "schema-dsl integration services",
  extractJobBlock(schemaCompatWorkflow, "compat-test"),
  [
    "image: mongo:7",
    "mongosh --eval",
    "image: redis:7-alpine",
    "redis-cli ping",
    "run: npx vitest run test/integration --reporter=verbose",
    "VEXT_TEST_MONGODB_URI: mongodb://127.0.0.1:27017/vextjs_schema_dsl_compat",
    "VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379",
  ],
);

requireTokens("Node 24 scheduled Jobs", jobBlock("jobs-node24"), [
  "node-version: 24",
  "npm ci",
  "npm run build",
  "vitest run --no-cache test/unit/jobs/job-loader.test.ts",
]);

requireTokens("CI aggregate", jobBlock("ci-ok"), [
  "name: CI ✅",
  "jobs-node24,",
  "needs.jobs-node24.result",
  "redis-integration,",
  "package-contracts,",
  "mcp-contracts,",
  "windows-node22,",
  "needs.redis-integration.result",
  "needs.package-contracts.result",
  "needs.mcp-contracts.result",
  "needs.windows-node22.result",
]);

requireTokens("package admission", jobBlock("package-admission"), [
  "name: Package Admission",
  "length == 11",
  'all(.[]; .result == "success")',
]);
requireTokens("website admission", jobBlock("website-admission"), [
  "name: Website Admission",
  "needs: docs-build",
  'test "$DOCS_RESULT" = success',
]);
requireTokens("release package source", releaseJobBlock("ci"), [
  "needs: source-evidence",
  "if: needs.source-evidence.outputs.mode == 'fallback'",
  "node-version: [20, 22]",
  "npm run lint",
  "npm run format:check",
  "npm run typecheck",
  "npm run test:types",
  "npm run verify:docs-contract -- --package-source",
  "npm run verify:exports",
  "npm run verify:public-surface",
  "npm run verify:adapters",
]);
requireTokens(
  "release evidence selection",
  releaseJobBlock("source-evidence"),
  [
    "needs: version-check",
    "timeout-minutes: 17",
    "actions: read",
    "contents: read",
    "persist-credentials: false",
    "node scripts/release-source-evidence.mjs",
  ],
);
requireTokens("release source admission", releaseJobBlock("source-admission"), [
  "needs: [source-evidence, ci]",
  "if: ${{ !cancelled() }}",
  'test "$EVIDENCE_RESULT" = success',
  "reuse:skipped|fallback:success)",
]);

requireTokens("release freeze-candidate", releaseJobBlock("freeze-candidate"), [
  "needs: source-admission",
  "!cancelled() && needs.source-admission.result == 'success'",
  "npm run freeze:release-candidate",
  "repository: devcodex-labs/vextjs-test",
  "consumer-commit: ${{ steps.consumer-checkout.outputs.commit }}",
  "VEXTJS_TEST_TOKEN: ${{ secrets.VEXTJS_TEST_TOKEN || secrets.VEXTJS_GH_PAGES_TOKEN }}",
  "persist-credentials: false",
  "actions/upload-artifact@v7",
  "vextjs-release-candidate-${{ github.run_id }}-${{ github.run_attempt }}",
]);
requireOrderedTokens(
  "release clean candidate freeze",
  releaseJobBlock("freeze-candidate"),
  [
    "npm run freeze:release-candidate",
    "Checkout external consumer main for commit resolution",
  ],
);
requireTokens("release manual trigger", releaseWorkflow, [
  "  workflow_dispatch:",
]);
requireTokens("release entry", releaseJobBlock("version-check"), [
  "run: node scripts/release-entry.mjs",
  "if: github.event_name == 'workflow_dispatch'\n        run: bash scripts/check-version-sync.sh\n",
  "if: github.event_name == 'push'\n        run: bash scripts/check-version-sync.sh --release",
]);
for (const job of ["source-evidence", "docs-build"]) {
  requireTokens(`release ${job} entry gate`, releaseJobBlock(job), [
    "needs: version-check",
  ]);
}
requireTokens("release publication guard", releaseJobBlock("publish"), [
  "github.event_name == 'push' && github.ref_type == 'tag' && !cancelled()",
  "needs: [aggregate-evidence, external-consumer, source-evidence]",
  "needs.aggregate-evidence.result == 'success'",
  "needs.external-consumer.result == 'success'",
  "needs.source-evidence.result == 'success'",
]);
const releasePublish = releaseJobBlock("publish");
requireTokens(
  "release publish source proof",
  indentedBlock(
    indentedBlock(
      releasePublish,
      "- name: Run final non-publishing preflight",
      6,
    ),
    "env:",
    8,
  ),
  [
    "GITHUB_TOKEN: ${{ github.token }}",
    "VEXT_RELEASE_SOURCE_CI: ${{ needs.source-evidence.outputs.ci }}",
  ],
);
requireOrderedTokens(
  "verified source before package-only checks",
  sourcePreflight,
  [
    "delete process.env.GITHUB_TOKEN",
    "await verifyReleaseSourceAdmission(",
    "const checks = [",
    '["ESM/CJS build"',
    '["compiled response serializer"',
    '["schema-dsl v3 boundary"',
    '["CLI smoke"',
  ],
);
const releaseCi = releaseJobBlock("ci");
const releaseRedis = indentedBlock(
  indentedBlock(releaseCi, "services:", 4),
  "redis:",
  6,
);
requireTokens("release ci Redis service", releaseRedis, [
  "image: redis:7-alpine",
  "6379:6379",
  '--health-cmd "redis-cli ping"',
  "--health-interval 10s",
  "--health-timeout 5s",
  "--health-retries 5",
]);
const releaseIntegration = indentedBlock(
  releaseCi,
  "- name: Integration tests",
  6,
);
requireTokens("release ci integration", releaseIntegration, [
  "run: npx vitest run test/integration --reporter=verbose",
]);
requireTokens(
  "release ci integration Redis target",
  indentedBlock(releaseIntegration, "env:", 8),
  ["VEXT_TEST_REDIS_URL: redis://127.0.0.1:6379"],
);
requireTokens(
  "release external-consumer",
  releaseJobBlock("external-consumer"),
  [
    "os: [ubuntu-latest, windows-latest]",
    "node-version: [20, 22]",
    "ref: ${{ needs.freeze-candidate.outputs.consumer-commit }}",
    "token: ${{ secrets.VEXTJS_TEST_TOKEN || secrets.VEXTJS_GH_PAGES_TOKEN }}",
    "persist-credentials: false",
    "working-directory: vext-source\n        run: npm ci --ignore-scripts --no-audit --no-fund",
    "actions/download-artifact@v8",
    "run-external-consumer-cell.mjs",
    "vextjs-external-cell-${{ matrix.os }}-node${{ matrix.node-version }}",
  ],
);
requireTokens(
  "release aggregate-evidence",
  releaseJobBlock("aggregate-evidence"),
  [
    "needs: [freeze-candidate, external-consumer]",
    "pattern: vextjs-external-cell-*",
    "merge-multiple: true",
    "assemble-external-evidence.mjs",
    "vextjs-qualified-release-${{ github.run_id }}-${{ github.run_attempt }}",
  ],
);
requireOrderedTokens("release publish", releaseJobBlock("publish"), [
  "id-token: write",
  "npm install --global npm@11.19.1",
  "actions/download-artifact@v8",
  "VEXT_PREFLIGHT_VEXT_TARBALL=",
  "VEXT_PREFLIGHT_CANDIDATE_RECEIPT=",
  "VEXT_EXTERNAL_EVIDENCE_FILE=",
  "npm run release:preflight:final",
  'npm publish "${VEXT_PREFLIGHT_VEXT_TARBALL}"',
]);
if (releaseJobBlock("publish").includes("NPM_TOKEN")) {
  throw new Error(
    "release publish must use npm Trusted Publishing instead of NPM_TOKEN",
  );
}

requireOrderedTokens("frontend-browser", jobBlock("frontend-browser"), [
  "node-version: 22",
  "run: npm ci",
  "run: npm run build",
  "run: npx playwright-core install --with-deps chromium",
  "run: npm run test:browser",
  "if: always()",
  "path: output/frontend-browser",
]);
requireTokens("browser summary", jobBlock("ci-ok"), [
  "frontend-browser,",
  "needs.frontend-browser.result",
]);
console.log("CI workflow contract verified.");
