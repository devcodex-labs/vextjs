const { spawnSync } = require("node:child_process");
const { closeSync, constants, openSync } = require("node:fs");

// flock acts on the inherited open file description. Linux keeps the lock
// on the parent's fd after the helper exits.
exports.openDarwinOwnerLock = (file, flags) => {
  const fd = openSync(
    file,
    flags | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    0o600,
  );
  const result = spawnSync("flock", ["-n", "-E", "75", "3"], {
    stdio: ["ignore", "ignore", "pipe", fd],
  });
  if (result.status === 0) return fd;
  closeSync(fd);
  if (result.status === 75)
    throw Object.assign(new Error("Lock held"), { code: "EAGAIN" });
  throw result.error ?? new Error(String(result.stderr) || "flock failed");
};
