// Constants of the claude-code provider. The base URL is a placeholder that
// keeps LLMConfig.baseUrl a required string; it is never contacted.
export const CLAUDE_CODE_PROVIDER = "claude-code" as const;
export const CLAUDE_CODE_PLACEHOLDER_BASE_URL = "https://claude-code.invalid/v1";
export const CLAUDE_CODE_CONTEXT_WINDOW = 200_000;
export const CLAUDE_CODE_MAX_OUTPUT_TOKENS = 64_000;
export const CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS = 300_000;
