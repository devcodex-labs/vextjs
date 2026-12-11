import path from "node:path";
import { isPathInside, physicalPath } from "../../lib/path-boundary.js";
import { readProjectFile } from "../../lib/project/read-project-file.js";

const PRIVATE_ARTIFACT =
  /^\.env|^\.(?:git|gitconfig|vext|devcodex|codex|claude|ssh|aws|azure|gnupg|cursor|npmrc|netrc|pypirc|docker|kube|local|private|secrets?|credentials?)(?:\.|$)|\.(?:pem|key|pfx|p12)$/iu;
const PRIVATE_CONFIG_VARIANT =
  /(?:^|\.)(?:local|private|secrets?|credentials?)(?:\.|$)/iu;
const CONFIG_DIRECTORY = /^(?:config|configs|configuration)$/iu;
const CONFIG_MODULE = /^(?:config|configuration)[.-]/iu;
const STATIC_DATA = /\.(?:jsonc?|ya?ml|toml|ini|txt)$/iu;

/** Applies to paths relative to an already authorized MCP analysis root. */
export function isMcpPublicSource(relative: string): boolean {
  const segments = relative.split(/[\\/]/u);
  return !segments.some(
    (segment, index) =>
      PRIVATE_ARTIFACT.test(segment) ||
      (PRIVATE_CONFIG_VARIANT.test(segment) &&
        (segments.slice(0, index).some((part) => CONFIG_DIRECTORY.test(part)) ||
          CONFIG_MODULE.test(segment) ||
          STATIC_DATA.test(segment))),
  );
}

export function isMcpPublicPath(root: string, absolute: string): boolean {
  const real = physicalPath(absolute);
  return (
    isPathInside(root, real, true) &&
    isMcpPublicSource(path.relative(root, real))
  );
}

/** Managed records are reserved for their exact on-disk location under this root. */
export function readMcpManagedFile(
  root: string,
  relative: string,
  maxBytes: number,
) {
  const expected = path.resolve(root, relative);
  return readProjectFile(
    root,
    relative,
    maxBytes,
    (absolute) => path.relative(expected, absolute) === "",
  );
}
