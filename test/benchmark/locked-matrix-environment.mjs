import assert from "node:assert/strict";

export const nodeFlags = ["--expose-gc", "--max-old-space-size=512"];
export const executionPolicy = "explicit-child-env-v1";
export const benchmarkHost = "127.0.0.1";
export const firstPort = 19500;

// The runner rejects overrides that could affect its Node runtime, networking or
// the fixture. Children receive an explicit environment regardless of parent input.
const override =
  /^(?:(?:VEXT|BENCH|NODE|UV|AUTOCANNON|UNDICI|OPENSSL|DYLD|LD|VITEST)_|(?:PORT|HOST|NODE_ENV|TZ|VITEST|SSLKEYLOGFILE|(?:HTTP|HTTPS|ALL|NO)_PROXY)$)/iu;

// libuv injects these Windows process-start entries even with an explicit env.
// Node needs its OS startup context. Remove the entries at JS entry before
// loading the framework and retain only the names in evidence.
const windowsStartupKeys = new Set([
  "HOMEDRIVE",
  "HOMEPATH",
  "LOGONSERVER",
  "PATH",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "USERDOMAIN",
  "USERNAME",
  "USERPROFILE",
  "WINDIR",
]);

export function removeWindowsStartupKeys(env, platform) {
  if (platform !== "win32") return [];
  const found = Object.keys(env).filter((name) =>
    windowsStartupKeys.has(name.toUpperCase()),
  );
  for (const name of found) delete env[name];
  return found.map((name) => name.toUpperCase()).sort();
}

export function assertWindowsStartupKeys(names, platform) {
  assert.ok(Array.isArray(names), "Missing locked child startup keys");
  const expected =
    platform === "win32"
      ? [...new Set(names)]
          .filter((name) => windowsStartupKeys.has(name))
          .sort()
      : [];
  assert.deepEqual(names, expected, "Invalid locked child startup keys");
}

export function assertLockedParent(env, flags) {
  const names = Object.keys(env)
    .filter((name) => override.test(name))
    .sort();
  assert.equal(
    names.length,
    0,
    `Unset locked Benchmark overrides: ${names.join(", ")}`,
  );
  assert.deepEqual(flags, nodeFlags, "Use the locked Benchmark Node flags");
}

export function lockedChildEnv(adapter, port, handlerMode) {
  return {
    PORT: String(port),
    BENCH_ADAPTER: adapter,
    VEXT_BENCH_MODE: "normal",
    VEXT_BENCH_HANDLER_MODE: handlerMode,
  };
}

export function assertLockedChild(actual, adapter, port, handlerMode) {
  const expected = lockedChildEnv(adapter, port, handlerMode);
  const names = Object.keys(actual).filter(
    (name) => !Object.hasOwn(expected, name),
  );
  assert.equal(
    names.length,
    0,
    `Unexpected locked child environment keys: ${names.sort().join(", ")}`,
  );
  assert.deepEqual(
    { ...actual },
    expected,
    "Locked child environment mismatch",
  );
}
