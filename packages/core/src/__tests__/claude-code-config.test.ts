// Loading a claude-code project (plan Task 16, spec decision 11 Q1) and the
// doctor's warnings for HTTP overrides beside it.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveEffectiveLLMConfig, type LLMConsumer } from "../utils/effective-llm-config.js";
import { isApiKeyOptionalForEndpoint } from "../utils/llm-endpoint-auth.js";
import { claudeCodeOverrideWarnings } from "../llm/claude-code/overrides.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(llm: Record<string, unknown>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-cc-config-"));
  roots.push(root);
  await writeFile(join(root, "inkos.json"), JSON.stringify({ name: "p", version: "0.1.0", language: "en", llm }));
  return root;
}

const CLAUDE_LLM = { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat",
  stream: true, extra: { claudeCodeIdleTimeoutMs: 600000 } };
const ENV_LAYERS = {
  global: { INKOS_LLM_PROVIDER: "anthropic", INKOS_LLM_BASE_URL: "http://127.0.0.1:9/v1", INKOS_LLM_API_KEY: "sk-x", INKOS_LLM_MODEL: "gpt-x", INKOS_LLM_SERVICE: "openai" },
  project: {},
  process: { INKOS_LLM_PROVIDER: "openai" },
};
const EXPECTED = { provider: "claude-code", model: "opus", baseUrl: "https://claude-code.invalid/v1", apiKey: "", extra: { claudeCodeIdleTimeoutMs: 600000 } };

describe("loading a claude-code project", () => {
  const modes: Array<[string, Record<string, unknown>, LLMConsumer]> = [
    ["cli, configSource env", CLAUDE_LLM, "cli"],
    ["cli, configSource studio with a service entry", { ...CLAUDE_LLM, configSource: "studio", services: [{ service: "openai" }] }, "cli"],
    ["studio consumer", CLAUDE_LLM, "studio"],
  ];
  for (const [label, llm, consumer] of modes) {
    it(`ignores leftover API settings (${label})`, async () => {
      const root = await project(llm);
      const result = await resolveEffectiveLLMConfig({ consumer, projectRoot: root, envLayers: ENV_LAYERS });
      expect(result.llm).toMatchObject(EXPECTED);
    });
  }

  it("takes --model from the command line and ignores the other LLM flags with a warning", async () => {
    const root = await project(CLAUDE_LLM);
    const withModel = await resolveEffectiveLLMConfig({ consumer: "cli", projectRoot: root, envLayers: ENV_LAYERS, cli: { model: "sonnet" } });
    expect(withModel.llm.model).toBe("sonnet");
    expect(withModel.diagnostics.modelSource).toBe("cli");
    const flags = await resolveEffectiveLLMConfig({ consumer: "cli", projectRoot: root, envLayers: ENV_LAYERS,
      cli: { service: "openai", baseUrl: "http://x/v1", apiKeyEnv: "K" } });
    expect(flags.llm).toMatchObject(EXPECTED);
    expect(flags.diagnostics.warnings).toContain("claude-code project: --service, --llm-base-url and --api-key-env are ignored.");
  });

  it("leaves an HTTP project as it is", async () => {
    const root = await project({ provider: "openai", service: "custom", configSource: "env", model: "m", baseUrl: "http://127.0.0.1:9/v1", apiFormat: "chat", stream: true });
    const result = await resolveEffectiveLLMConfig({ consumer: "cli", projectRoot: root, envLayers: ENV_LAYERS });
    expect(result.llm).toMatchObject({ provider: "openai", apiKey: "sk-x" });
  });

  it("needs no API key for claude-code", () => {
    expect(isApiKeyOptionalForEndpoint({ provider: "claude-code" })).toBe(true);
  });
});

describe("claudeCodeOverrideWarnings", () => {
  it("warns for an override without apiKeyEnv and for one to the Anthropic API", () => {
    const warnings = claudeCodeOverrideWarnings({
      auditor: { model: "m", baseUrl: "https://api.anthropic.com/v1" },
      writer: "sonnet",
      planner: { model: "g", baseUrl: "http://127.0.0.1:1/v1", apiKeyEnv: "G" },
    } as never);
    expect(warnings).toEqual([
      "auditor: HTTP override without apiKeyEnv sends no key",
      "auditor: HTTP override to the Anthropic API is billed to an API account",
    ]);
  });
});

describe("a Claude Code model alias override on an HTTP project", () => {
  it("is ignored, so the step keeps the project's HTTP model", async () => {
    const { PipelineRunner } = await import("../pipeline/runner.js");
    const { createLLMClient } = await import("../llm/provider.js");
    const root = await project(CLAUDE_LLM);
    const client = createLLMClient({ provider: "openai", service: "custom", configSource: "env", model: "gpt-x", baseUrl: "http://127.0.0.1:9/v1",
      apiKey: "k", apiFormat: "chat", stream: true, thinkingBudget: 0 } as never);
    const runner = new PipelineRunner({ projectRoot: root, client, model: "gpt-x", modelOverrides: { composer: "sonnet", writer: "gpt-y" } });
    expect(runner.createAgentContext("composer").model).toBe("gpt-x");
    expect(runner.createAgentContext("writer").model).toBe("gpt-y");
    const claude = new PipelineRunner({ projectRoot: root, client: createLLMClient({ ...CLAUDE_LLM, apiKey: "", thinkingBudget: 0 } as never),
      model: "opus", modelOverrides: { composer: "sonnet" } });
    expect(claude.createAgentContext("composer").model).toBe("sonnet");
  });
});
