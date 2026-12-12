// The claude-code LLMClient: a synthetic Pi model with no key and no endpoint.
// Its steps run through `claude -p` (spawn.ts), not through pi-ai.
import type { Api as PiApi, Model as PiModel } from "@mariozechner/pi-ai";
import { ClaudeCodeEffortSchema, type ClaudeCodeEffort, type LLMConfig } from "../../models/project.js";
import type { LLMClient } from "../provider.js";
import {
  CLAUDE_CODE_CONTEXT_WINDOW,
  CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS,
  CLAUDE_CODE_MAX_OUTPUT_TOKENS,
  CLAUDE_CODE_PLACEHOLDER_BASE_URL,
  CLAUDE_CODE_PROVIDER,
} from "./constants.js";

export function claudeCodePiModel(model: string): PiModel<PiApi> {
  return {
    id: model,
    name: model,
    api: "anthropic-messages",
    provider: CLAUDE_CODE_PROVIDER,
    baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL,
    reasoning: false,
    input: ["text", "image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: CLAUDE_CODE_CONTEXT_WINDOW,
    maxTokens: CLAUDE_CODE_MAX_OUTPUT_TOKENS,
  };
}

export function createClaudeCodeClient(config: LLMConfig): LLMClient {
  return {
    provider: CLAUDE_CODE_PROVIDER,
    service: config.service ?? "custom",
    configSource: config.configSource,
    apiFormat: "chat",
    stream: true,
    _piModel: claudeCodePiModel(config.model),
    _apiKey: "",
    defaults: { maxTokens: CLAUDE_CODE_MAX_OUTPUT_TOKENS, temperature: undefined, thinkingBudget: 0,
      extra: { ...(config.extra ?? {}), ...(config.effort ? { claudeCodeEffort: config.effort } : {}) } },
  };
}

/** withLLMModel for a claude-code client: only the model id and name change. */
export function withClaudeCodeModel(client: LLMClient, model: string): LLMClient {
  return { ...client, _piModel: claudeCodePiModel(model) };
}

/** A claude-code client whose steps run with `claude --effort <effort>` (a role override's effort). */
export function withClaudeCodeEffort(client: LLMClient, effort: ClaudeCodeEffort): LLMClient {
  return { ...client, defaults: { ...client.defaults, extra: { ...client.defaults.extra, claudeCodeEffort: effort } } };
}

/** The effort a claude-code step runs with (`extra.claudeCodeEffort`), when it is a known level. */
export function claudeCodeEffort(extra: Record<string, unknown>): ClaudeCodeEffort | undefined {
  const parsed = ClaudeCodeEffortSchema.safeParse(extra.claudeCodeEffort);
  return parsed.success ? parsed.data : undefined;
}

/** `llm.extra.claudeCodeIdleTimeoutMs` when a positive finite number, else 5 minutes (spec decision 11, Q5). */
export function claudeCodeIdleTimeoutMs(client: LLMClient): number {
  const value = client.defaults.extra.claudeCodeIdleTimeoutMs;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS;
}
