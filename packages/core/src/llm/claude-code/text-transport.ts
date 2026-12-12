// Text steps through `claude -p` (claude-code provider): one run with no MCP.
// chatCompletion (provider.ts) dispatches here inside its retry callback, so
// its evidence, context-window check and stream deadline still apply.
// Spec: .planning/specs/2026-12-08-claude-code-skills-design.md, "Text path".
import {
  LLMProviderRequestError,
  PartialResponseError,
  createStreamMonitor,
  type LLMClient,
  type LLMMessage,
  type LLMResponse,
  type OnStreamProgress,
} from "../provider.js";
import type { TextModelAttempt } from "../text-call-evidence.js";
import { toClaudePrompt } from "./messages.js";
import { runClaude, type ClaudeRunResult } from "./spawn.js";
import { claudeCodeEffort } from "./client.js";

export type ClaudeCodeRequestError = LLMProviderRequestError & { readonly apiError?: string; readonly replayable: boolean };

/** An LLMProviderRequestError of the claude-code provider (code `CLAUDE_CODE_*`). */
export function isClaudeCodeRequestError(error: unknown): error is ClaudeCodeRequestError {
  return error instanceof LLMProviderRequestError && error.code.startsWith("CLAUDE_CODE_");
}

/** Retried once by chatCompletion: overloaded or a 5xx status (spec decision 11, Q3). */
export function isReplayableClaudeCodeError(error: unknown): boolean {
  return isClaudeCodeRequestError(error) && error.replayable === true;
}

function requestError(code: string, message: string, apiError: string | undefined, replayable: boolean): ClaudeCodeRequestError {
  return Object.assign(new LLMProviderRequestError(code, message, undefined), { ...(apiError ? { apiError } : {}), replayable });
}

/** A usage or rate limit of the subscription: stops the command, never retried. */
export function isClaudeCodeUsageLimit(result: ClaudeRunResult): boolean {
  return result.apiError === "rate_limit_error" || result.apiErrorStatus === 429;
}

export function claudeCodeUsageLimitError(result: ClaudeRunResult): ClaudeCodeRequestError {
  return requestError("CLAUDE_CODE_USAGE_LIMIT", `Claude Code usage limit reached: ${result.resultText ?? result.apiError ?? "limit"}`, result.apiError, false);
}

function runFailure(result: ClaudeRunResult): Error {
  if (result.apiError === "max_output_tokens") return new PartialResponseError(result.text, new Error("max_output_tokens"), "output-limit");
  if (isClaudeCodeUsageLimit(result)) return claudeCodeUsageLimitError(result);
  const status = result.apiErrorStatus;
  const replayable = result.apiError === "overloaded_error" || (status !== undefined && status >= 500 && status < 600);
  const details = [
    `apiError ${result.apiError ?? "none"}`,
    ...(status !== undefined ? [`status ${status}`] : []),
    `exit code ${String(result.exitCode)}`,
    ...(result.stderrTail ? [`stderr: ${result.stderrTail}`] : []),
  ].join(", ");
  return requestError("CLAUDE_CODE_ERROR", `claude -p failed (${details})`, result.apiError, replayable);
}

export async function chatCompletionViaClaudeCode(
  _client: LLMClient,
  model: string,
  messages: ReadonlyArray<LLMMessage>,
  resolved: { readonly temperature?: number; readonly maxTokens: number; readonly extra: Record<string, unknown> },
  evidence: TextModelAttempt,
  onStreamProgress?: OnStreamProgress,
  onTextDelta?: (text: string) => void,
  signal?: AbortSignal,
  _traceHeaders: Record<string, string> = {},
  onStreamActivity?: () => void,
): Promise<LLMResponse> {
  const prompt = toClaudePrompt(messages);
  const monitor = createStreamMonitor(onStreamProgress);
  try {
    const result = await runClaude({
      model, systemPrompt: prompt.systemPrompt, userContent: prompt.userContent, maxOutputTokens: resolved.maxTokens,
      ...(claudeCodeEffort(resolved.extra) ? { effort: claudeCodeEffort(resolved.extra) } : {}),
      ...(signal ? { signal } : {}),
    }, {
      onTextDelta: (delta) => { monitor.onChunk(delta); onTextDelta?.(delta); },
      onLine: () => onStreamActivity?.(),
    });
    signal?.throwIfAborted();
    evidence.observeUsage("anthropic", result.rawUsage);
    if (result.isError) throw runFailure(result);
    const promptTokens = result.usage.input + result.usage.cacheCreation + result.usage.cacheRead;
    return { content: result.text, usage: { promptTokens, completionTokens: result.usage.output, totalTokens: promptTokens + result.usage.output } };
  } finally {
    monitor.stop();
  }
}
