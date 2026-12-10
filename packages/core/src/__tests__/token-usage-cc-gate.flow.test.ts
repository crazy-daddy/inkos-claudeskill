// Token-usage goal gate, part 4 (`claude -p` settings), against the fake `claude`.
// Spec: .planning/specs/2026-12-09-token-usage-design.md, "Goal gate" part 4.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import { afterEach, describe, expect, vi } from "vitest";
import { createLLMClient, type LLMClient } from "../llm/provider.js";
import { runWorkerAgentTool } from "../agent/worker-agent.js";
import { childEnv } from "../llm/claude-code/spawn.js";
import { runInClaudeUsageScope, type ClaudeUsageSummary } from "../llm/claude-code/usage-ledger.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { installFakeClaude, type FakeScriptEntry } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const dirs: string[] = [];
const TTL_KEYS = ["CLAUDE_CODE_PROMPT_CACHE_TTL", "FORCE_PROMPT_CACHING_5M", "ENABLE_PROMPT_CACHING_1H"] as const;

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function parentEnv(values: Partial<Record<(typeof TTL_KEYS)[number], string>>): void {
  for (const key of TTL_KEYS) vi.stubEnv(key, values[key]);
}

// Spec: "The child env has CLAUDE_CODE_PROMPT_CACHE_TTL=5m, unless the parent env sets it. One case
// per override: with CLAUDE_CODE_PROMPT_CACHE_TTL=1h, FORCE_PROMPT_CACHING_5M=1 or
// ENABLE_PROMPT_CACHING_1H=1 in the parent, the child env doesn't get the 5m value from InkOS."
describe("part 4: child env cache tier", () => {
  gateTest("part4: child env gets the 5-minute cache tier", () => {
    parentEnv({});
    const ttl = childEnv(undefined).CLAUDE_CODE_PROMPT_CACHE_TTL;
    gateAssertions(() => { expect(ttl).toBe("5m"); });
  });
  gateTest("part4: parent CLAUDE_CODE_PROMPT_CACHE_TTL=1h is kept", () => {
    parentEnv({ CLAUDE_CODE_PROMPT_CACHE_TTL: "1h" });
    const ttl = childEnv(undefined).CLAUDE_CODE_PROMPT_CACHE_TTL;
    gateAssertions(() => { expect(ttl).toBe("1h"); });
  });
  gateTest("part4: parent FORCE_PROMPT_CACHING_5M=1 gets no TTL from InkOS", () => {
    parentEnv({ FORCE_PROMPT_CACHING_5M: "1" });
    const ttl = childEnv(undefined).CLAUDE_CODE_PROMPT_CACHE_TTL;
    gateAssertions(() => { expect(ttl).toBeUndefined(); });
  });
  gateTest("part4: parent ENABLE_PROMPT_CACHING_1H=1 gets no TTL from InkOS", () => {
    parentEnv({ ENABLE_PROMPT_CACHING_1H: "1" });
    const ttl = childEnv(undefined).CLAUDE_CODE_PROMPT_CACHE_TTL;
    gateAssertions(() => { expect(ttl).toBeUndefined(); });
  });
});

const TOOL = "submit_gate_result";
const VALID = { answer: "settled" };
const MESSAGE_USAGE = { input: 100, output: 50 }; // per message in fixtures/fake-claude.mjs: message_start input, message_delta (final) output

function client(): LLMClient {
  return createLLMClient({
    provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "https://claude-code.invalid/v1",
    apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0,
  });
}

/** One structured step whose script answers a second request after the accepted submit. */
async function submitStep() {
  const dir = await mkdtemp(join(tmpdir(), "inkos-token-cc-gate-"));
  dirs.push(dir);
  // noWait: like the real CLI, the fake asks for its next response right after it takes the submit's result.
  const script: FakeScriptEntry[] = [{ noWait: true, responses: [{ text: "Submitting.", toolCalls: [{ name: TOOL, args: VALID }] }, { text: "done" }] }];
  const fake = await installFakeClaude(dir, script);
  Object.assign(process.env, fake.env);
  const usages: Array<{ promptTokens: number; completionTokens: number }> = [];
  let ledger: ClaudeUsageSummary | undefined;
  const result = await runInClaudeUsageScope(() => runWorkerAgentTool(client(), "opus", [{ role: "user", content: "Settle." }], {
    name: TOOL, label: "Gate result", description: "Submit the gate result.",
    parameters: Type.Object({ answer: Type.String() }, { additionalProperties: false }),
  }, { onUsage: (usage) => usages.push(usage) }), (summary) => { ledger = summary; });
  const events = (await readFile(fake.logPath, "utf8")).split("\n").filter(Boolean)
    .map((line) => JSON.parse(line) as { inv: number; event: string });
  return { result, usages, ledger, responseEvents: events.filter((event) => event.inv === 0 && event.event === "response").length };
}

// Spec: "After an accepted final submit, the fake claude is ended before a second request, and the
// step is recorded as done. Its usage equals the per-message-id sum of the fake's assistant usage."
describe("part 4: end on submit", () => {
  gateTest("part4: no request after the accepted submit", async () => {
    const { responseEvents } = await submitStep();
    gateAssertions(() => { expect(responseEvents).toBe(1); });
  });
  gateTest("part4: the step is recorded as done", async () => {
    const { result, ledger } = await submitStep();
    gateAssertions(() => { expect({ result, steps: ledger?.steps, failedSteps: ledger?.failedSteps }).toEqual({ result: VALID, steps: 1, failedSteps: 0 }); });
  });
  gateTest("part4: usage is the per-message-id sum", async () => {
    const { usages, responseEvents } = await submitStep();
    const { promptTokens, completionTokens } = usages.at(-1) ?? { promptTokens: -1, completionTokens: -1 };
    const summed = { promptTokens: MESSAGE_USAGE.input * responseEvents, completionTokens: MESSAGE_USAGE.output * responseEvents };
    gateAssertions(() => { expect({ promptTokens, completionTokens }).toEqual(summed); });
  });
});
