import { describe, expect, it } from "vitest";
import { AgentLLMOverrideSchema, LLMConfigSchema } from "../models/project.js";
import { createLLMClient, withLLMModel } from "../llm/provider.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL } from "../llm/claude-code/constants.js";

const CONFIG = {
  provider: "claude-code" as const, service: "custom", configSource: "env" as const, model: "opus",
  baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL, apiKey: "sk-x", apiFormat: "chat" as const, stream: true, thinkingBudget: 0,
};

describe("claude-code client", () => {
  it("is a provider of the project config, not of an agent override", () => {
    expect(LLMConfigSchema.parse({ provider: "claude-code", model: "opus", baseUrl: "https://claude-code.invalid/v1" }).provider).toBe("claude-code");
    expect(AgentLLMOverrideSchema.safeParse({ model: "x", provider: "claude-code" }).success).toBe(false);
  });

  it("builds a synthetic client that holds no key", () => {
    const client = createLLMClient(CONFIG);
    expect(client).toMatchObject({
      provider: "claude-code", service: "custom", configSource: "env", apiFormat: "chat", stream: true, _apiKey: "",
      defaults: { maxTokens: 64_000, temperature: undefined, thinkingBudget: 0, extra: {} },
    });
    expect(client._piModel).toMatchObject({
      id: "opus", name: "opus", api: "anthropic-messages", provider: "claude-code", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL,
      reasoning: false, input: ["text", "image"], contextWindow: 200_000, maxTokens: 64_000,
    });
  });

  it("keeps its synthetic limits when the model changes", () => {
    const client = withLLMModel(createLLMClient(CONFIG), "sonnet");
    expect(client._piModel).toMatchObject({ id: "sonnet", name: "sonnet", contextWindow: 200_000, maxTokens: 64_000 });
    expect(client.defaults.maxTokens).toBe(64_000);
  });
});
