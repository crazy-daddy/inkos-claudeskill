// Front ends that are disabled for claude-code projects (in-app chat, remote
// Studio) or for every project (the daemon): unattended or in-app model calls
// would run on the operator's Claude subscription without them starting them.
// Spec: .planning/specs/2026-12-08-claude-code-skills-design.md.

export const CHAT_DISABLED_TEXT = "InkOS chat (inkos agent, inkos interact, inkos tui and Studio chat) is disabled for claude-code projects. "
  + "Open Claude Code in this project and use the inkos skill instead, for example: write the next chapter of <book>.";

export const DAEMON_DISABLED_TEXT = "The InkOS daemon (inkos up and Studio's daemon start) is disabled: unattended runs are not allowed. "
  + "Run inkos write next or inkos auto yourself, or ask Claude Code through the inkos skill.";

export const REMOTE_STUDIO_DISABLED_TEXT = "Studio on a claude-code project listens only on this computer (127.0.0.1, localhost or ::1), "
  + "so only you can start runs on your Claude subscription. Unset INKOS_STUDIO_HOST or set it to 127.0.0.1.";

export type ClaudeCodeDisabledCode = "CLAUDE_CODE_CHAT_DISABLED" | "DAEMON_DISABLED" | "CLAUDE_CODE_REMOTE_STUDIO_DISABLED";

export class ClaudeCodeDisabledError extends Error {
  constructor(readonly code: ClaudeCodeDisabledCode, message: string) {
    super(message);
    this.name = "ClaudeCodeDisabledError";
  }
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function usesClaudeCode(llm: unknown): boolean {
  return typeof llm === "object" && llm !== null && (llm as { provider?: unknown }).provider === "claude-code";
}

export function refuseChatUnderClaudeCode(llm: unknown): void {
  if (usesClaudeCode(llm)) throw new ClaudeCodeDisabledError("CLAUDE_CODE_CHAT_DISABLED", CHAT_DISABLED_TEXT);
}

/** The daemon is refused for every provider. */
export function refuseDaemon(): void {
  throw new ClaudeCodeDisabledError("DAEMON_DISABLED", DAEMON_DISABLED_TEXT);
}

export function refuseRemoteStudioUnderClaudeCode(llm: unknown, hostname: string | undefined): void {
  const host = hostname?.trim().toLowerCase();
  if (!usesClaudeCode(llm) || !host || LOCAL_HOSTS.has(host)) return;
  throw new ClaudeCodeDisabledError("CLAUDE_CODE_REMOTE_STUDIO_DISABLED", REMOTE_STUDIO_DISABLED_TEXT);
}

/** The guard's refusal, or `undefined` when it passes; any other error is rethrown. */
export function refusalOf(guard: () => void): ClaudeCodeDisabledError | undefined {
  try {
    guard();
    return undefined;
  } catch (error) {
    if (error instanceof ClaudeCodeDisabledError) return error;
    throw error;
  }
}
