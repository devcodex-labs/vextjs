#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { classifyReleaseVersion } from "./release-channel.mjs";
import { isPackagePublicationJob } from "./release-entry.mjs";
import {
  actionsReader,
  verifyReleaseSourceAdmission,
} from "./release-source-evidence.mjs";
import {
  assertPublishable,
  resolveDocsRollout,
  resolveDocsVerification,
} from "../website/scripts/docs-rollout.mjs";
import {
  readFrozenFrameworkBuildId,
  verifyReleaseCandidateReceipt,
  verifyReleaseCandidateSourceInputs,
} from "./validation/freeze-release-candidate.mjs";
import { verifyExternalEvidenceFile } from "./validation/verify-external-evidence.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const actionsToken = process.env.GITHUB_TOKEN;
delete process.env.GITHUB_TOKEN;
const finalMode = process.argv.includes("--final");
const isGithubTag =
  process.env.GITHUB_ACTIONS === "true" &&
  process.env.GITHUB_REF_TYPE === "tag";
assertPublishable(resolveDocsRollout(), resolveDocsVerification());
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const failures = [];
const packageMajor = /^([1-9]\d*)\./u.exec(String(pkg.version))?.[1];
let releaseMetadata;

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function isExactStableVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
}

try {
  releaseMetadata = classifyReleaseVersion(pkg.version);
} catch (error) {
  failures.push(
    `package version cannot resolve a release channel: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
}

const schemaVersion = pkg.dependencies?.["schema-dsl"];
const monsqlizeVersion = pkg.dependencies?.monsqlize;
const files = new Set(pkg.files ?? []);
let externalArtifactSha256;
let frozenVextTarball;
let candidateReceiptPath;
let candidateReceiptVerification;

assert(
  pkg.version === "0.3.26" ||
    (packageMajor !== undefined && releaseMetadata !== undefined),
  "source must remain 0.3.26 or use a valid v1+ semantic version",
);
assert(
  typeof schemaVersion === "string" &&
    /^3\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(schemaVersion),
  "schema-dsl must be an exact v3 version",
);
assert(
  monsqlizeVersion === "4.0.1" ||
    (typeof monsqlizeVersion === "string" &&
      /^3\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(monsqlizeVersion)),
  "monsqlize must be an exact v3 version or 4.0.1",
);
assert(files.has("MIGRATION.md"), "package files must include MIGRATION.md");
assert(existsSync(path.join(root, "MIGRATION.md")), "MIGRATION.md is missing");
assert(
  readFileSync(path.join(root, "changelogs/unreleased.md"), "utf8").includes(
    "schema-dsl v3",
  ),
  "unreleased changelog must describe schema-dsl v3 adaptation",
);
assert(
  pkg.exports?.["."]?.import &&
    pkg.exports?.["."]?.require &&
    pkg.exports?.["."]?.types,
  "root ESM/CJS/types exports are incomplete",
);
assert(pkg.bin?.vext, "vext CLI bin is missing");

if (finalMode) {
  assert(
    packageMajor !== undefined && releaseMetadata !== undefined,
    "final publish requires a valid v1+ stable or prerelease package version",
  );
  assert(
    isExactStableVersion(schemaVersion),
    "final publish requires an exact stable schema-dsl version",
  );
  assert(
    isExactStableVersion(monsqlizeVersion),
    "final publish requires an exact stable monsqlize version",
  );

  const branch = spawnSync("git", ["branch", "--show-current"], {
    cwd: root,
    encoding: "utf8",
  });
  const status = spawnSync("git", ["status", "--porcelain"], {
    cwd: root,
    encoding: "utf8",
  });
  const head = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  const tree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], {
    cwd: root,
    encoding: "utf8",
  });
  if (isGithubTag) {
    assert(
      process.env.GITHUB_REF_NAME === `v${pkg.version}`,
      `GitHub tag ${process.env.GITHUB_REF_NAME ?? "unknown"} must equal v${pkg.version}`,
    );
    assert(
      process.env.VEXT_RELEASE_CHANNEL === releaseMetadata?.releaseChannel,
      `workflow release channel ${process.env.VEXT_RELEASE_CHANNEL ?? "missing"} must equal ${releaseMetadata?.releaseChannel ?? "invalid"}`,
    );
    assert(
      process.env.VEXT_NPM_DIST_TAG === releaseMetadata?.npmDistTag,
      `workflow npm dist-tag ${process.env.VEXT_NPM_DIST_TAG ?? "missing"} must equal ${releaseMetadata?.npmDistTag ?? "invalid"}`,
    );
    assert(
      process.env.VEXT_GITHUB_PRERELEASE ===
        String(releaseMetadata?.githubPrerelease),
      `workflow GitHub prerelease ${process.env.VEXT_GITHUB_PRERELEASE ?? "missing"} must equal ${String(releaseMetadata?.githubPrerelease)}`,
    );
  } else {
    assert(
      branch.status === 0 && branch.stdout.trim() === "main",
      "local final publish requires branch main",
    );
  }
  assert(
    status.status === 0 && status.stdout.trim() === "",
    "final publish requires a clean worktree",
  );
  assert(
    existsSync(path.join(root, "changelogs", `v${pkg.version}.md`)),
    `final changelog changelogs/v${pkg.version}.md is missing`,
  );

  const externalEvidenceFile = packageMajor
    ? `v${packageMajor}-external-validation.json`
    : "version-scoped-external-validation.json";
  const externalEvidencePath = path.resolve(
    root,
    process.env.VEXT_EXTERNAL_EVIDENCE_FILE ??
      path.join("release", externalEvidenceFile),
  );
  frozenVextTarball = process.env.VEXT_PREFLIGHT_VEXT_TARBALL
    ? path.resolve(root, process.env.VEXT_PREFLIGHT_VEXT_TARBALL)
    : undefined;
  candidateReceiptPath = process.env.VEXT_PREFLIGHT_CANDIDATE_RECEIPT
    ? path.resolve(root, process.env.VEXT_PREFLIGHT_CANDIDATE_RECEIPT)
    : undefined;
  assert(
    existsSync(externalEvidencePath),
    `external evidence is missing: ${externalEvidencePath}`,
  );
  assert(
    frozenVextTarball !== undefined && existsSync(frozenVextTarball),
    "final publish requires VEXT_PREFLIGHT_VEXT_TARBALL to reference the frozen physical tarball",
  );
  assert(
    candidateReceiptPath !== undefined && existsSync(candidateReceiptPath),
    "final publish requires VEXT_PREFLIGHT_CANDIDATE_RECEIPT to reference the frozen candidate receipt",
  );
  assert(
    head.status === 0 && /^[a-f0-9]{40}$/iu.test(head.stdout.trim()),
    "final publish requires a resolvable source commit",
  );
  assert(
    tree.status === 0 && /^[a-f0-9]{40}$/iu.test(tree.stdout.trim()),
    "final publish requires a resolvable source tree",
  );
  if (
    frozenVextTarball &&
    existsSync(frozenVextTarball) &&
    candidateReceiptPath &&
    existsSync(candidateReceiptPath) &&
    head.status === 0 &&
    tree.status === 0
  ) {
    try {
      candidateReceiptVerification = verifyReleaseCandidateReceipt({
        receiptPath: candidateReceiptPath,
        artifactPath: frozenVextTarball,
        expectedPackageName: pkg.name,
        expectedArtifactVersion: pkg.version,
        expectedSourceCommit: head.stdout.trim(),
        expectedSourceTree: tree.stdout.trim(),
      });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (
    existsSync(externalEvidencePath) &&
    frozenVextTarball &&
    existsSync(frozenVextTarball) &&
    candidateReceiptVerification &&
    head.status === 0
  ) {
    try {
      const evidence = verifyExternalEvidenceFile({
        evidencePath: externalEvidencePath,
        artifactPath: frozenVextTarball,
        candidateReceiptPath,
        expectedPackageName: pkg.name,
        expectedArtifactVersion: pkg.version,
        expectedSourceCommit: head.stdout.trim(),
        expectedSourceTree: tree.stdout.trim(),
        expectedNodeRange: pkg.engines?.node,
        requireMatrix: true,
      });
      externalArtifactSha256 = evidence.artifactSHA256;
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
}

if (failures.length > 0) {
  console.error(
    `${finalMode ? "Final" : "Source"} release preflight metadata check failed:`,
  );
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

function run(label, command, args, cwd = root, env = {}) {
  console.log(`\n[release:preflight] ${label}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// The final rebuild must be byte-identical to the frozen tarball, including the
// framework buildId recorded in dist/.implementation.json.
let frameworkBuildEnv = {};
if (finalMode) {
  try {
    frameworkBuildEnv = {
      VEXT_FRAMEWORK_BUILD_ID: readFrozenFrameworkBuildId(frozenVextTarball),
    };
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

// Only the tagged publication job with a verified candidate uses package-only
// checks. Standalone source and final preflight still validate the whole website.
const packagePublication =
  finalMode &&
  candidateReceiptVerification !== undefined &&
  externalArtifactSha256 !== undefined &&
  isPackagePublicationJob(process.env, pkg.version);
if (packagePublication) {
  try {
    const { id, attempt } = await verifyReleaseSourceAdmission({
      read: actionsReader(actionsToken),
      env: process.env,
      version: pkg.version,
      sha: candidateReceiptVerification.sourceCommit,
      taskId: candidateReceiptVerification.receipt.taskId,
    });
    console.log(
      `[release:preflight] Source admission verified in Release run ${id} attempt ${attempt}.`,
    );
  } catch (error) {
    console.error(`[release:preflight] ${error.message}`);
    process.exit(1);
  }
}
const npm = "npm";
const checks = [
  ...(finalMode
    ? [
        [
          "release version channel",
          process.execPath,
          ["scripts/check-version-sync.mjs", "--release"],
        ],
        [
          "release main ancestry",
          process.execPath,
          ["scripts/verify-release-ancestry.mjs"],
        ],
      ]
    : []),
  ...(!packagePublication
    ? [
        ["changed-file formatting", npm, ["run", "format:check"]],
        ["lint", npm, ["run", "lint"]],
        ["typecheck", npm, ["run", "typecheck"]],
        ["public type contract tests", npm, ["run", "test:types"]],
      ]
    : []),
  ["ESM/CJS build", npm, ["run", "build"], root, frameworkBuildEnv],
  ["compiled response serializer", npm, ["run", "verify:response-serializer"]],
  ...(!packagePublication
    ? [
        ["unit tests", npm, ["run", "test:unit"]],
        ["integration tests", npm, ["run", "test:int"]],
        ["E2E tests", npm, ["run", "test:e2e"]],
      ]
    : []),
  ["package composition", npm, ["run", "verify:package-composition"]],
  ["schema-dsl v3 boundary", npm, ["run", "verify:schema-v3"]],
  ...(!packagePublication
    ? [["exports and adapter startup", npm, ["run", "test:audit"]]]
    : []),
  ["CLI smoke", process.execPath, ["dist/cli/index.js", "--help"]],
  ...(!packagePublication
    ? [["documentation source contract", npm, ["run", "verify:docs-contract"]]]
    : []),
  [
    "production dependency audit",
    npm,
    ["audit", "--omit=dev", "--audit-level=high"],
  ],
];

for (const [label, command, args, cwd, env] of checks)
  run(label, command, args, cwd, env);

if (finalMode && candidateReceiptVerification) {
  try {
    verifyReleaseCandidateSourceInputs({
      rootDir: root,
      receipt: candidateReceiptVerification.receipt,
    });
    console.log(
      "\n[release:preflight] frozen candidate source and pack-input closure",
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (!packagePublication) {
  const websiteModules = path.join(root, "website", "node_modules");
  if (!existsSync(websiteModules)) {
    run(
      "website dependency install",
      npm,
      ["ci", "--ignore-scripts"],
      path.join(root, "website"),
    );
  }
  run(
    "website production dependency audit",
    npm,
    ["audit", "--omit=dev", "--audit-level=high"],
    path.join(root, "website"),
  );
  run(
    "website build",
    npm,
    ["run", "build:publish", "--", "--rollout=final"],
    path.join(root, "website"),
  );
  run("rendered documentation contract", npm, [
    "run",
    "verify:docs-contract",
    "--",
    "--rendered",
  ]);
}
if (!finalMode) {
  run("pack dry-run", npm, ["pack", "--dry-run", "--json", "--ignore-scripts"]);
}
run("isolated packed install", npm, ["run", "verify:pack-install"], root, {
  ...(externalArtifactSha256
    ? { VEXT_EXPECTED_ARTIFACT_SHA256: externalArtifactSha256 }
    : {}),
  ...(frozenVextTarball
    ? { VEXT_PREFLIGHT_VEXT_TARBALL: frozenVextTarball }
    : {}),
});

console.log(
  `\n${finalMode ? "Final" : "Source"} release preflight passed without publishing.`,
);
