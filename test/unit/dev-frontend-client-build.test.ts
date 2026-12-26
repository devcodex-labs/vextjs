import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildDevFrontendClient } from "../../src/lib/dev/frontend-client-build.js";
import { resolveFrontendConfig } from "../../src/frontend/tooling/config-resolver.js";

const mocks = vi.hoisted(() => ({ loads: vi.fn(), build: vi.fn() }));
vi.mock("../../src/frontend/tooling/client-build-compiler.js", () => {
  mocks.loads();
  return { buildResolvedFrontendClient: mocks.build };
});

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "vext-dev-frontend-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("validates disabled frontend config without loading the compiler", async () => {
  const assertActive = vi.fn();
  for (const config of [undefined, false, { enabled: false }] as const) {
    await expect(
      buildDevFrontendClient(root, config, assertActive),
    ).resolves.toEqual({
      skipped: true,
      config: resolveFrontendConfig(config, {
        rootDir: root,
        mode: "development",
      }),
      warnings: [],
    });
  }

  await expect(
    buildDevFrontendClient(
      root,
      { enabled: false, build: { client: { assetsDir: "../outside" } } },
      assertActive,
    ),
  ).rejects.toThrow(/assetsDir/);
  expect(mocks.loads).not.toHaveBeenCalled();
  expect(assertActive).not.toHaveBeenCalled();
});

it("rejects SEO and locale errors even when the frontend is disabled", async () => {
  const assertActive = vi.fn();
  const i18n = { source: "../../../../outside" };
  await expect(
    buildDevFrontendClient(
      root,
      { enabled: false, seo: { titleTemplate: "Missing placeholder" }, i18n },
      assertActive,
    ),
  ).rejects.toThrow(/seo\.titleTemplate/u);
  await expect(
    buildDevFrontendClient(root, { enabled: false, i18n }, assertActive),
  ).rejects.toThrow(/i18n\.source/u);
  expect(mocks.loads).not.toHaveBeenCalled();
  expect(assertActive).not.toHaveBeenCalled();
});

it("checks cancellation after loading and before entering the compiler", async () => {
  const canceled = new Error("operation canceled");
  await expect(
    buildDevFrontendClient(root, true, () => {
      expect(mocks.loads).toHaveBeenCalledOnce();
      throw canceled;
    }),
  ).rejects.toBe(canceled);
  expect(mocks.build).not.toHaveBeenCalled();
});

it("awaits the existing compiler with the resolved development config", async () => {
  const config = resolveFrontendConfig(true, {
    rootDir: root,
    mode: "development",
  });
  const result = { skipped: false, config, warnings: [] };
  mocks.build.mockResolvedValueOnce(result);
  const assertActive = vi.fn();

  await expect(buildDevFrontendClient(root, true, assertActive)).resolves.toBe(
    result,
  );
  expect(assertActive).toHaveBeenCalledOnce();
  expect(mocks.build).toHaveBeenCalledWith(
    { rootDir: root, config: true, mode: "development" },
    config,
    undefined,
  );
});

it("passes the HMR operation signal to the compiler", async () => {
  const operation = new AbortController();
  const config = resolveFrontendConfig(true, {
    rootDir: root,
    mode: "development",
  });
  const result = { skipped: false, config, warnings: [] };
  mocks.build.mockResolvedValueOnce(result);

  await expect(
    buildDevFrontendClient(
      root,
      true,
      () => operation.signal.throwIfAborted(),
      undefined,
      operation.signal,
    ),
  ).resolves.toBe(result);
  expect(mocks.build).toHaveBeenCalledWith(
    {
      rootDir: root,
      config: true,
      mode: "development",
      signal: operation.signal,
    },
    config,
    undefined,
  );
});

it("hands the startup guard to the compiler for its transaction boundary", async () => {
  const canceled = new Error("startup canceled while reserving owner outputs");
  const assertActive = vi.fn();
  const assertBeforeTransaction = vi.fn(() => {
    throw canceled;
  });
  mocks.build.mockImplementationOnce(async (_options, _config, guard) => {
    expect(assertActive).toHaveBeenCalledOnce();
    expect(guard).toBe(assertBeforeTransaction);
    guard();
  });

  await expect(
    buildDevFrontendClient(root, true, assertActive, assertBeforeTransaction),
  ).rejects.toBe(canceled);
  expect(assertBeforeTransaction).toHaveBeenCalledOnce();
});
