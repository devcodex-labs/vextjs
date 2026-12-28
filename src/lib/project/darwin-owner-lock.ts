import { constants, openSync } from "node:fs";
import { type } from "node:os";
import { ProjectOwnerError } from "./owner-error.js";

export function openDarwinOwnerLock(file: string, flags: number): number {
  // Node forwards numeric flags to open(2). XNU sys/fcntl.h defines O_EXLOCK.
  // Check the actual kernel as well as the Node platform before using the bit.
  if (process.platform !== "darwin" || type() !== "Darwin")
    throw new ProjectOwnerError(
      "VEXT_OWNER_UNVERIFIED",
      "Darwin owner locking requires a Darwin kernel.",
    );
  const O_EXLOCK = 0x20;
  return openSync(
    file,
    flags |
      constants.O_RDWR |
      constants.O_NOFOLLOW |
      constants.O_NONBLOCK |
      O_EXLOCK,
    0o600,
  );
}
