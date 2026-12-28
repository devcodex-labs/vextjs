import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  lstatSync,
  unlinkSync,
  type BigIntStats,
} from "node:fs";
import { createConnection } from "node:net";
import { userInfo } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { openDarwinOwnerLock } from "./darwin-owner-lock.js";
import { ProjectOwnerError } from "./owner-error.js";

function stat(file: string): BigIntStats | undefined {
  return lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

function sameFile(a: BigIntStats | undefined, b: BigIntStats | undefined) {
  return a && b ? a.dev === b.dev && a.ino === b.ino : a === b;
}

function occupied(): Error {
  return Object.assign(new Error("Owner socket path is occupied."), {
    code: "EADDRINUSE",
  });
}

function wouldBlock(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EAGAIN" || code === "EWOULDBLOCK";
}

function assertPrivateLock(info: BigIntStats, uid: bigint): void {
  if (
    !info.isFile() ||
    info.uid !== uid ||
    info.nlink !== 1n ||
    info.size !== 0n ||
    (info.mode & 0o777n) !== 0o600n
  )
    throw new ProjectOwnerError(
      "VEXT_OWNER_UNVERIFIED",
      "Darwin owner lock is not a private regular file.",
    );
}

function openLock(file: string, flags: number, uid: bigint): number {
  const existing = stat(file);
  if (existing) assertPrivateLock(existing, uid);
  const fd = openDarwinOwnerLock(file, flags);
  try {
    const info = fstatSync(fd, { bigint: true });
    assertPrivateLock(info, uid);
    if ((existing && !sameFile(info, existing)) || !sameFile(info, stat(file)))
      throw new ProjectOwnerError(
        "VEXT_OWNER_UNVERIFIED",
        "Darwin owner lock pathname changed.",
      );
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

async function withDirectoryLock<T>(
  directory: string,
  uid: bigint,
  operation: () => Promise<T> | T,
): Promise<T> {
  // All modern binders use this stable lock to serialize lease-file creation
  // and removal. No process waits on an endpoint lease while holding it.
  const file = path.join(directory, "socket-lifecycle-v1.lock");
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openLock(file, constants.O_CREAT, uid);
      break;
    } catch (error) {
      if (!wouldBlock(error)) throw error;
      if (Date.now() >= deadline)
        throw new ProjectOwnerError(
          "VEXT_OWNER_BUSY",
          "Darwin owner socket registration is busy.",
        );
      await delay(15);
    }
  }
  try {
    return await operation();
  } finally {
    closeSync(fd);
  }
}

function connectionRefused(file: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ path: file });
    const finish = (refused: boolean) => {
      socket.destroy();
      resolve(refused);
    };
    socket.once("connect", () => finish(false));
    socket.once("error", (error: NodeJS.ErrnoException) =>
      finish(error.code === "ECONNREFUSED"),
    );
    socket.setTimeout(250, () => finish(false));
  });
}

async function reclaim(
  endpoint: string,
  bound: string,
  uid: bigint,
  existingLease: boolean,
): Promise<void> {
  const listener = stat(bound);
  const published = stat(endpoint);
  if (!listener && !published) return;
  // The lifetime lock must have been acquired and the private bound name
  // must still pin the exact socket inode. Old versions never use this pair.
  if (
    !existingLease ||
    !listener?.isSocket() ||
    listener.uid !== uid ||
    (published && !sameFile(listener, published)) ||
    !(await connectionRefused(bound)) ||
    !sameFile(listener, stat(bound)) ||
    !sameFile(published, stat(endpoint))
  )
    throw occupied();

  if (published) unlinkSync(endpoint);
  unlinkSync(bound);
}

export async function listenDarwinOwnerSocket(
  endpoint: string,
  listen: (file: string) => Promise<void>,
  close: () => Promise<void>,
): Promise<() => Promise<void>> {
  const directory = path.dirname(endpoint);
  const uid = BigInt(userInfo().uid);
  // Same byte length as .sock. Bind first, then publish without replacing a
  // name that a legacy writer may have acquired in the meantime.
  const bound = endpoint.slice(0, -5) + ".hold";
  const leaseFile = endpoint.slice(0, -5) + ".lock";

  return withDirectoryLock(directory, uid, async () => {
    const existingLease = stat(leaseFile) !== undefined;
    if (!existingLease && (stat(bound) || stat(endpoint))) throw occupied();

    let lease: number;
    try {
      lease = openLock(
        leaseFile,
        existingLease ? 0 : constants.O_CREAT | constants.O_EXCL,
        uid,
      );
    } catch (error) {
      if (wouldBlock(error)) throw occupied();
      throw error;
    }

    // Remove only a lease file this operation created. A crash may leave an
    // empty file behind, but the kernel relinquishes its lock with the fd.
    function removeOwnLease() {
      if (
        !existingLease &&
        sameFile(fstatSync(lease, { bigint: true }), stat(leaseFile))
      )
        unlinkSync(leaseFile);
    }

    let listening = false;
    try {
      await reclaim(endpoint, bound, uid, existingLease);
      await listen(bound);
      listening = true;
      const listener = stat(bound);
      if (!listener?.isSocket() || listener.uid !== uid)
        throw new ProjectOwnerError(
          "VEXT_OWNER_UNVERIFIED",
          "Cannot verify the bound Darwin owner socket.",
        );
      try {
        linkSync(bound, endpoint);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST")
          throw occupied();
        throw error;
      }

      return async () => {
        try {
          // Unpublish while the private bound name and lifetime lock still
          // pin it. A kill during close cannot leave an unprovable .sock.
          try {
            const current = stat(endpoint);
            if (
              current &&
              sameFile(listener, current) &&
              sameFile(listener, stat(bound))
            )
              unlinkSync(endpoint);
          } finally {
            await close();
          }
          if (!existingLease)
            await withDirectoryLock(directory, uid, removeOwnLease);
        } finally {
          closeSync(lease);
        }
      };
    } catch (error) {
      try {
        if (listening) await close();
        removeOwnLease();
      } finally {
        closeSync(lease);
      }
      throw error;
    }
  });
}
