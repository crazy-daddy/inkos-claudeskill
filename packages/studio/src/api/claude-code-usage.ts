// Studio's write actions log their Claude Code usage (claude-code provider):
// one line in .inkos/claude-code-usage.jsonl per action, written when it settles.
import {
  appendClaudeUsageRecord,
  claudeUsageRecord,
  executeExplicitCapabilityTool,
  runInClaudeUsageScope,
  type ActionResult,
} from "@actalk/inkos-core";

export function executeWithClaudeUsage(
  input: Parameters<typeof executeExplicitCapabilityTool>[0],
): Promise<ActionResult> {
  return runInClaudeUsageScope(() => executeExplicitCapabilityTool(input), (usage) => {
    if (!usage) return;
    const command = `studio ${input.binding.capabilityId}.${input.binding.actionId}`;
    try {
      appendClaudeUsageRecord(input.projectRoot, claudeUsageRecord(usage, command, input.workId ? [input.workId] : []));
    } catch { /* a usage line must never fail the action */ }
  });
}
