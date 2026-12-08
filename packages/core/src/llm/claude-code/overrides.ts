// Doctor warnings for per-agent HTTP overrides beside a claude-code project.
// Such an override gets its key only from `apiKeyEnv` (the project apiKey is
// always empty under claude-code), and one to the Anthropic API is billed to
// an API account, not the subscription.
import type { AgentLLMOverride } from "../../models/project.js";

const ANTHROPIC_API_HOSTS = new Set(["api.anthropic.com"]);

function hostOf(baseUrl: string): string | undefined {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return undefined; // an unparsable baseUrl has no host to warn about; the run reports it
  }
}

export function claudeCodeOverrideWarnings(modelOverrides: Record<string, string | AgentLLMOverride> | undefined): string[] {
  const warnings: string[] = [];
  for (const [agent, override] of Object.entries(modelOverrides ?? {})) {
    if (typeof override === "string" || !override.baseUrl) continue;
    if (!override.apiKeyEnv) warnings.push(`${agent}: HTTP override without apiKeyEnv sends no key`);
    const host = hostOf(override.baseUrl);
    if (host && ANTHROPIC_API_HOSTS.has(host)) warnings.push(`${agent}: HTTP override to the Anthropic API is billed to an API account`);
  }
  return warnings;
}

/** Claude Code's model aliases, as `claude --model` takes them. */
const CLAUDE_CODE_MODEL_ALIASES = new Set(["opus", "sonnet", "haiku"]);

/**
 * True for a string override that names a Claude Code alias while the project
 * runs on an HTTP provider: new projects get `{ composer: "sonnet" }`, and after
 * a switch to an HTTP provider that id would be sent to the HTTP API. Such an
 * override is skipped so the step keeps the project's model.
 */
export function isStaleClaudeCodeAlias(override: unknown, clientProvider: string): boolean {
  return clientProvider !== "claude-code" && typeof override === "string" && CLAUDE_CODE_MODEL_ALIASES.has(override);
}
