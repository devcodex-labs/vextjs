import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConsumerPackage } from "../../lib/consumer-resolver.js";

export interface LocalTscOptions {
  pretty?: boolean;
  factoryFiles?: string[];
  stdio?: "pipe" | "inherit";
}

export interface LocalTscResult {
  exitCode: number | null;
  output: string;
  missingTypes?: [specifier: string, file: string][];
}

export function runLocalTsc(
  rootDir: string,
  options: LocalTscOptions = {},
): Promise<LocalTscResult> {
  let localTscEntry: string;
  try {
    localTscEntry = join(
      resolveConsumerPackage(rootDir, "typescript").rootDir,
      "bin",
      "tsc",
    );
  } catch (error) {
    return Promise.resolve({
      exitCode: 1,
      output: `[vextjs] Local TypeScript compiler not found for ${rootDir}. ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  if (!existsSync(localTscEntry)) {
    return Promise.resolve({
      exitCode: 1,
      output:
        `[vextjs] Local TypeScript compiler not found at ${localTscEntry}. ` +
        "Install project dependencies before running TypeScript diagnostics.",
    });
  }

  const captureOutput = options.stdio !== "inherit";
  const args = [
    "--noEmit",
    "--pretty",
    options.pretty === false ? "false" : "true",
  ];

  return new Promise((resolve) => {
    const command = [localTscEntry, ...args];
    const files = captureOutput ? options.factoryFiles : undefined;
    if (files?.length)
      command.unshift(fileURLToPath(new URL("./dev-tsc.js", import.meta.url)));
    const child = spawn(process.execPath, command, {
      cwd: rootDir,
      stdio: files?.length
        ? ["ignore", "pipe", "pipe", "ipc"]
        : captureOutput
          ? ["ignore", "pipe", "pipe"]
          : "inherit",
      windowsHide: true,
    });
    let missingTypes: LocalTscResult["missingTypes"];
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (result: LocalTscResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    if (captureOutput) {
      child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk));
    }
    child.once("error", (error) => {
      finish({ exitCode: 1, output: error.message });
    });
    if (files?.length) {
      child.once("message", (entries: unknown) => {
        // A project compiler can fall back to its own CLI. Ignore unrelated IPC.
        if (
          Array.isArray(entries) &&
          entries.every(
            (entry) =>
              Array.isArray(entry) &&
              entry.length === 2 &&
              typeof entry[0] === "string" &&
              files.includes(entry[1]),
          )
        )
          missingTypes = entries;
      });
      child.once("spawn", () => child.send(files));
    }
    child.once("close", (exitCode) => {
      finish({
        exitCode,
        ...(exitCode === 0 && missingTypes ? { missingTypes } : {}),
        output: Buffer.concat(chunks).toString("utf-8"),
      });
    });
  });
}
