import type {
  ResolvedVextFrontendConfig,
  VextFrontendUserConfig,
} from "../../frontend/contract/types.js";
import type {
  BuildFrontendClientResult,
  DevFrontendGeneration,
} from "../../frontend/tooling/client-build-compiler.js";
import { resolveFrontendConfig } from "../../frontend/tooling/config-resolver.js";

export async function buildDevFrontendClient(
  rootDir: string,
  input: VextFrontendUserConfig | undefined,
  assertActive: () => void,
  assertBeforeTransaction?: () => void,
  signal?: AbortSignal,
  requireExplicitStaticAuth = false,
): Promise<BuildFrontendClientResult> {
  const options = {
    rootDir,
    config: input,
    mode: "development" as const,
    ...(signal ? { signal } : {}),
    ...(requireExplicitStaticAuth ? { requireExplicitStaticAuth } : {}),
  };
  const config = resolveFrontendConfig(input, options);
  if (!config.enabled) return { skipped: true, config, warnings: [] };

  const { buildResolvedFrontendClient } =
    await import("../../frontend/tooling/client-build-compiler.js");
  // A shutdown can arrive while the compiler is loading.
  assertActive();
  return buildResolvedFrontendClient(options, config, assertBeforeTransaction);
}

export async function buildDevFrontendGeneration(
  config: ResolvedVextFrontendConfig,
  generation: DevFrontendGeneration,
  requireExplicitStaticAuth: boolean,
  signal?: AbortSignal,
  assertCurrent?: () => void,
): Promise<BuildFrontendClientResult> {
  const { buildResolvedFrontendClient } =
    await import("../../frontend/tooling/client-build-compiler.js");
  signal?.throwIfAborted();
  return buildResolvedFrontendClient(
    {
      rootDir: config.projectRoot,
      config: undefined,
      mode: "development",
      signal,
      requireExplicitStaticAuth,
    },
    config,
    assertCurrent,
    generation,
  );
}
