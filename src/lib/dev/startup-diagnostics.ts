export type DiagnosticSource = (file: string) => string | undefined;

export function diagnosticFile(
  file: string,
  resolveSource?: DiagnosticSource,
): string {
  try {
    const source = resolveSource?.(file);
    if (typeof source === "string" && source) return source;
  } catch {
    // A diagnostic lookup must not replace the failure or interrupt cleanup.
  }
  return file;
}

/** Marks startup wrappers whose cause frames should be shown by the dev worker. */
export class DevStartupError extends Error {}

function readErrorStack(error: Error): string | undefined {
  try {
    const stack = error.stack;
    if (typeof stack === "string" && stack) return stack;
  } catch {
    // Reading a user-defined stack must not hide the startup failure.
  }
}

export function formatErrorWithStack(error: Error): string {
  const { message } = error;
  const stack = readErrorStack(error);
  if (!stack) return message;
  if (!message) return stack;

  // A frame can mention the message without supplying an error heading.
  const firstFrame = stack.search(/^[ \t]+at /mu);
  const messageIndex = stack.indexOf(message);
  if (messageIndex < 0 || (firstFrame >= 0 && messageIndex >= firstFrame))
    return `${message}\n${stack}`;
  return stack;
}

function stackWithoutHeading(cause: unknown): string | undefined {
  // Node can put a source location and excerpt before the error heading.
  // Remove only the heading duplicated by the wrapper, keeping those lines.
  let stack: string | undefined;
  try {
    if (!(cause instanceof Error)) return;
    stack = readErrorStack(cause);
    if (!stack) return;
    const heading = Error.prototype.toString.call(cause);
    const { name, code } = cause as Error & { code?: unknown };
    const headings = [heading];
    if (typeof code === "string" && name && heading.startsWith(`${name}: `))
      headings.push(`${name} [${code}]${heading.slice(name.length)}`);

    for (const candidate of headings) {
      const start = stack.startsWith(candidate)
        ? 0
        : stack.indexOf(`\n${candidate}`) + 1;
      const end = start + candidate.length;
      if (
        candidate &&
        stack.startsWith(candidate, start) &&
        /^(?:\r?\n|$)/u.test(stack.slice(end))
      ) {
        return stack.slice(0, start) + stack.slice(end).replace(/^\r?\n/u, "");
      }
    }
  } catch {
    // Keep the original stack if an error does not expose a readable heading.
  }
  return stack;
}

export function formatStartupError(error: Error): string {
  const stack = stackWithoutHeading(error.cause);
  if (stack === undefined) return formatErrorWithStack(error);
  return stack ? `${error.message}\n${stack}` : error.message;
}
