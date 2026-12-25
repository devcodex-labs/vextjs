#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { classifyReleaseVersion } from "./release-channel.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultProjectRoot = path.resolve(scriptDir, "..");
const capabilitiesPath = "website/docs/public/capabilities.json";

function addCheck(checks, ok, description, detail) {
  checks.push({ ok, description, ...(detail ? { detail } : {}) });
}

function classifyOrUndefined(value) {
  try {
    return classifyReleaseVersion(value);
  } catch {
    return undefined;
  }
}

export function validateVersionContract(input) {
  const checks = [];
  const { packageVersion, lockVersion, lockRootVersion, channels, files } =
    input;
  const stable = channels?.stable;
  const next = channels?.next;
  const channel = channels?.channel;
  const packageRelease = classifyOrUndefined(packageVersion);
  const stableRelease = classifyOrUndefined(stable);
  const nextRelease = classifyOrUndefined(next);

  addCheck(
    checks,
    packageRelease !== undefined,
    "package.json exposes a valid semantic version",
    packageVersion,
  );
  addCheck(
    checks,
    lockVersion === packageVersion && lockRootVersion === packageVersion,
    "package-lock.json matches package.json",
    `top=${lockVersion ?? "missing"}, root=${lockRootVersion ?? "missing"}`,
  );
  addCheck(
    checks,
    packageRelease !== undefined &&
      input.capabilitiesVersion === packageVersion,
    `${capabilitiesPath} version matches package.json`,
  );
  addCheck(
    checks,
    stableRelease?.releaseChannel === "stable",
    "website stable channel is a valid stable semantic version",
    String(stable ?? "missing"),
  );
  addCheck(
    checks,
    nextRelease !== undefined,
    "website next channel is a valid semantic version",
    String(next ?? "missing"),
  );
  addCheck(
    checks,
    next === packageVersion,
    "website next channel matches the source candidate",
    `next=${next ?? "missing"}, package=${packageVersion}`,
  );

  const expectedChannel = input.release
    ? packageRelease?.releaseChannel
    : stable === next
      ? "stable"
      : "next";
  addCheck(
    checks,
    expectedChannel !== undefined && channel === expectedChannel,
    "website channel label matches stable/next state",
    `channel=${channel ?? "missing"}, expected=${expectedChannel ?? "invalid package version"}`,
  );

  if (input.release && packageRelease?.releaseChannel === "stable") {
    addCheck(
      checks,
      stable === packageVersion,
      "release requires the public stable version to match package.json",
      `stable=${stable ?? "missing"}, package=${packageVersion}`,
    );
    addCheck(
      checks,
      channel === "stable",
      "release requires website channel=stable",
      `channel=${channel ?? "missing"}`,
    );
  } else if (input.release && packageRelease?.releaseChannel === "next") {
    addCheck(
      checks,
      channel === "next",
      "prerelease requires website channel=next",
      `channel=${channel ?? "missing"}`,
    );
  }

  const rspress = files?.rspress;
  addCheck(
    checks,
    typeof rspress === "string" &&
      rspress.includes('from "./version-channels.json"') &&
      rspress.includes("docsVersions.next") &&
      rspress.includes("docsVersions.stable") &&
      rspress.includes("docsVersions.channel"),
    "Rspress navigation consumes the version channel declaration",
  );

  for (const locale of ["en", "zh"]) {
    const cli = files?.cli?.[locale];
    addCheck(
      checks,
      typeof cli === "string" && cli.includes(`vextjs v${stable}`),
      `${locale} CLI page identifies the published stable command output`,
    );

    const quickStart = files?.quickStart?.[locale];
    addCheck(
      checks,
      typeof quickStart === "string" &&
        /\bnpm\s+install\s+vextjs\b/u.test(quickStart) &&
        !/\b(?:npx\s+vextjs|npm\s+(?:install|i)\s+vextjs)@[^\s`"'<>]+/u.test(
          quickStart,
        ),
      `${locale} Quick Start keeps general install commands version-agnostic`,
    );
  }

  const readme = files?.readme;
  addCheck(
    checks,
    typeof readme === "string" &&
      !/"vextjs"\s*:\s*"\^\d+\.\d+\.\d+"/u.test(readme),
    "README keeps a version-agnostic package entry",
  );

  return {
    checks,
    errors: checks.filter((check) => !check.ok),
  };
}

function readJson(projectRoot, relativePath) {
  return JSON.parse(readFileSync(path.join(projectRoot, relativePath), "utf8"));
}

function readText(projectRoot, relativePath) {
  return readFileSync(path.join(projectRoot, relativePath), "utf8");
}

export function readVersionContract(
  projectRoot = defaultProjectRoot,
  release = false,
) {
  const packageJson = readJson(projectRoot, "package.json");
  const packageLock = readJson(projectRoot, "package-lock.json");
  return {
    packageVersion: packageJson.version,
    capabilitiesVersion: parseCapabilities(
      readText(projectRoot, capabilitiesPath),
    )?.version,
    lockVersion: packageLock.version,
    lockRootVersion: packageLock.packages?.[""]?.version,
    channels: readJson(projectRoot, "website/version-channels.json"),
    release,
    files: {
      rspress: readText(projectRoot, "website/rspress.config.ts"),
      readme: readText(projectRoot, "README.md"),
      cli: Object.fromEntries(
        ["en", "zh"].map((locale) => [
          locale,
          readText(projectRoot, `website/docs/${locale}/guide/cli.md`),
        ]),
      ),
      quickStart: Object.fromEntries(
        ["en", "zh"].map((locale) => [
          locale,
          readText(projectRoot, `website/docs/${locale}/guide/quick-start.md`),
        ]),
      ),
    },
  };
}

function parseCapabilities(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${capabilitiesPath} must be valid JSON`);
  }
}

export function syncCapabilitiesVersion(
  projectRoot = defaultProjectRoot,
  release = false,
) {
  const input = readVersionContract(projectRoot, release);
  if (!classifyOrUndefined(input.capabilitiesVersion)) {
    throw new Error(
      `${capabilitiesPath} must have a valid framework version to synchronize`,
    );
  }

  const result = validateVersionContract({
    ...input,
    capabilitiesVersion: input.packageVersion,
  });
  if (result.errors.length > 0) {
    throw new Error(
      result.errors.map(({ description }) => description).join("\n"),
    );
  }
  if (input.capabilitiesVersion === input.packageVersion) return false;

  // Update the canonical top-level member without reformatting authored content.
  const text = readText(projectRoot, capabilitiesPath);
  const field = /^(  "version":[ \t]*)"[^"\r\n]*"(?=[ \t]*,?[ \t]*\r?$)/gmu;
  const updated = text.replace(
    field,
    (_, key) => key + JSON.stringify(input.packageVersion),
  );
  if (
    [...text.matchAll(field)].length !== 1 ||
    parseCapabilities(text)?.version !== input.capabilitiesVersion ||
    parseCapabilities(updated)?.version !== input.packageVersion
  ) {
    throw new Error(`Cannot isolate the version field in ${capabilitiesPath}`);
  }
  writeFileSync(path.join(projectRoot, capabilitiesPath), updated);
  return true;
}

export function runVersionCheck(args = process.argv.slice(2)) {
  const unknown = args.filter(
    (arg) => !["--release", "--sync-capabilities"].includes(arg),
  );
  if (unknown.length > 0) {
    console.error(`ERROR: unknown argument(s): ${unknown.join(", ")}`);
    return 1;
  }

  const release = args.includes("--release");
  let input;
  try {
    if (args.includes("--sync-capabilities")) {
      const updated = syncCapabilitiesVersion(defaultProjectRoot, release);
      console.log(
        `${capabilitiesPath}: ${updated ? "updated" : "already synchronized"}`,
      );
      return 0;
    }
    input = readVersionContract(defaultProjectRoot, release);
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    return 1;
  }
  const result = validateVersionContract(input);
  console.log(
    `Version contract mode: ${input.release ? "release" : "development"}`,
  );
  console.log(`Source candidate: v${input.packageVersion}`);
  console.log(`Published stable: v${input.channels.stable}`);
  console.log(`Docs next:       v${input.channels.next}`);
  console.log(
    `Release channel: ${classifyOrUndefined(input.packageVersion)?.releaseChannel ?? "invalid"}`,
  );
  console.log("──────────────────────────────────────────");
  for (const check of result.checks) {
    console.log(`${check.ok ? "OK  " : "FAIL"} ${check.description}`);
    if (!check.ok && check.detail) console.log(`     ${check.detail}`);
  }
  console.log("──────────────────────────────────────────");

  if (result.errors.length > 0) {
    console.error(`ERROR: ${result.errors.length} version contract error(s).`);
    return 1;
  }

  console.log(
    `OK: version channels are consistent (stable v${input.channels.stable}, next v${input.channels.next}).`,
  );
  return 0;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : undefined;
if (invokedPath === import.meta.url) process.exitCode = runVersionCheck();
