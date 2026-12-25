import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";
import { checkVirtualTypeProbe } from "../helpers/source-type-check.mjs";

const { run } = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock("node:child_process", () => ({
  execFile: Object.assign(vi.fn(), { [promisify.custom]: run }),
}));

const root = process.cwd();
const file = "test/unit/virtual-cancellation-probe.ts";

it("rejects a pre-aborted compiler probe without launching its child", async () => {
  const reason = new Error("cancelled before compilation");
  await expect(
    checkVirtualTypeProbe(root, file, "", AbortSignal.abort(reason)),
  ).rejects.toBe(reason);
  expect(run).not.toHaveBeenCalled();
});

it.each(["explicit cancellation", "deadline"])(
  "waits for the compiler child to close on %s",
  async (trigger) => {
    const { execFile } =
      await vi.importActual<typeof import("node:child_process")>(
        "node:child_process",
      );
    const nativeRun = promisify(execFile);
    const runChild = (options: Parameters<typeof nativeRun>[2]) =>
      nativeRun(
        process.execPath,
        ["-e", 'console.log("ready"); setInterval(() => {}, 1000);'],
        options,
      );
    run.mockImplementationOnce((_executable, _args, options) =>
      runChild(options),
    );
    const controller = new AbortController();
    const result = checkVirtualTypeProbe(root, file, "", controller.signal);
    const { child } = run.mock.results.at(-1)!.value as { child: ChildProcess };
    const closed = vi.fn();
    child.once("close", closed);
    try {
      const [ready] = await once(child.stdout!, "data");
      expect(String(ready).trim()).toBe("ready");
      const rejected = expect(result).rejects.toMatchObject({
        code: "ABORT_ERR",
      });
      if (trigger === "deadline") {
        const deadline = AbortSignal.timeout(20);
        deadline.addEventListener(
          "abort",
          () => controller.abort(deadline.reason),
          {
            once: true,
          },
        );
      } else {
        controller.abort();
      }
      await rejected;
      expect(closed).toHaveBeenCalledOnce();
      expect(child.signalCode).toBe("SIGKILL");
    } finally {
      if (!closed.mock.calls.length) {
        const closing = once(child, "close");
        child.kill("SIGKILL");
        await closing;
      }
    }
  },
);
