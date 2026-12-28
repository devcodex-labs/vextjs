import type { VextFrontendUserConfig } from "../../frontend/contract/types.js";
import type { BuildFrontendClientResult } from "../../frontend/tooling/client-build-compiler.js";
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
