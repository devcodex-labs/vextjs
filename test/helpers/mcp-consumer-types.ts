import type ts from "typescript";
import { compileMcpConsumerTypes } from "./mcp-consumer-program.mjs";

export function checkMcpConsumerTypes(
  files: Map<string, string>,
): ts.Diagnostic[] {
  return compileMcpConsumerTypes(files);
}
