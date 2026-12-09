// Studio's model page on a claude-code project (server side).
import { usesClaudeCode } from "@actalk/inkos-core";

/** The Claude Code model of a claude-code project, `null` for any other provider. */
export function claudeCodeModelOf(llm: Record<string, unknown>): { model: string } | null {
  return usesClaudeCode(llm) ? { model: typeof llm.model === "string" ? llm.model : "" } : null;
}
