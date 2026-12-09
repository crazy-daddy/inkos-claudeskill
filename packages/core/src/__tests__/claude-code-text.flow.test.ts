// Text steps through `claude -p` (plan Task 14): chatCompletion on a
// claude-code client against the fake `claude`.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { chatCompletion, createLLMClient, PartialResponseError, type LLMClient } from "../llm/provider.js";
import { claudeCodeIdleTimeoutMs } from "../llm/claude-code/client.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL } from "../llm/claude-code/constants.js";
import { withExecutionEvidence } from "../harness/execution-evidence.js";
import { argValue, installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY", "FAKE_CLAUDE_API_KEY_SOURCE"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const dirs: string[] = [];

afterEach(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function install(script: FakeScriptEntry[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-cc-text-"));
  dirs.push(dir);
  const fake = await installFakeClaude(dir, script);
  Object.assign(process.env, fake.env);
  return fake.logPath;
}

function claudeCodeClient(extra?: Record<string, unknown>): LLMClient {
  return createLLMClient({
    provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL,
    apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0, ...(extra ? { extra } : {}),
  });
}

const MESSAGES = [{ role: "system" as const, content: "S" }, { role: "user" as const, content: "写下一章" }];

function complete(options: Parameters<typeof chatCompletion>[3] = {}, extra?: Record<string, unknown>) {
  const events: string[] = [];
  const run = withExecutionEvidence((type) => { events.push(type); }, () => chatCompletion(claudeCodeClient(extra), "opus", MESSAGES, options));
  return { run, events };
}

const invocations = (logPath: string) => readFakeLog(logPath).length;

describe("chatCompletion on a claude-code client", () => {
  it("returns the text and usage of one run without MCP", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    const deltas: string[] = [];
    const { run, events } = complete({ onTextDelta: (delta) => deltas.push(delta) });
    await expect(run).resolves.toEqual({ content: "hi", usage: { promptTokens: 1000, completionTokens: 200, totalTokens: 1200 } });
    const [invocation] = readFakeLog(logPath);
    expect(invocations(logPath)).toBe(1);
    expect(invocation!.argv).not.toContain("--mcp-config");
    expect(invocation!.maxOutputTokens).toBe("64000");
    expect(argValue(invocation!.argv, "--system-prompt")).toBe("S");
    expect(deltas).toEqual(["hi"]);
    expect(events).toEqual(expect.arrayContaining(["model-call-started", "model-attempt-completed", "model-call-completed"]));
    expect(events).not.toContain("text-model-request-prepared");
  });

  it("retries overloaded and 5xx results once, and nothing else", async () => {
    let logPath = await install([0, 1, 2].map(() => ({ responses: [], apiError: "overloaded_error" })));
    await expect(complete().run).rejects.toMatchObject({ code: "CLAUDE_CODE_ERROR" });
    expect(invocations(logPath)).toBe(2);
    logPath = await install([{ responses: [], apiError: "overloaded_error" }, { responses: [{ text: "ok" }] }]);
    await expect(complete().run).resolves.toMatchObject({ content: "ok" });
    expect(invocations(logPath)).toBe(2);
    logPath = await install([{ responses: [], apiError: "api_error", apiErrorStatus: 500 }, { responses: [{ text: "ok" }] }]);
    await expect(complete().run).resolves.toMatchObject({ content: "ok" });
    expect(invocations(logPath)).toBe(2);
    logPath = await install([{ responses: [], apiError: "invalid_request_error" }, { responses: [{ text: "ok" }] }]);
    await expect(complete().run).rejects.toMatchObject({ code: "CLAUDE_CODE_ERROR" });
    expect(invocations(logPath)).toBe(1);
  }, 30_000);

  it("stops on a usage limit with the CLI's message and no retry", async () => {
    let logPath = await install([{ responses: [], apiError: "rate_limit_error", resultText: "You've hit your limit · resets 5pm" }, { responses: [{ text: "x" }] }]);
    const limited = complete().run;
    await expect(limited).rejects.toMatchObject({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    await expect(limited).rejects.toThrow(/resets 5pm/);
    expect(invocations(logPath)).toBe(1);
    logPath = await install([{ responses: [], apiError: "api_error", apiErrorStatus: 429 }, { responses: [{ text: "x" }] }]);
    await expect(complete().run).rejects.toMatchObject({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    expect(invocations(logPath)).toBe(1);
  });

  it("throws a non-replayable PartialResponseError on the output cap", async () => {
    for (const options of [{ onTextDelta: () => undefined }, {}]) {
      const logPath = await install([{ responses: [{ text: "PART" }], apiError: "max_output_tokens" }, { responses: [{ text: "x" }] }]);
      const error = await complete(options).run.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PartialResponseError);
      expect(error).toMatchObject({ reason: "output-limit", partialContent: "PART" });
      expect(invocations(logPath)).toBe(1);
    }
  });

  it("names the CLI's stderr when the child crashes", async () => {
    const logPath = await install([{ crash: true, stderr: "login expired", responses: [{ text: "x" }] }, { responses: [{ text: "x" }] }]);
    const crashed = complete().run;
    await expect(crashed).rejects.toMatchObject({ code: "CLAUDE_CODE_ERROR" });
    await expect(crashed).rejects.toThrow(/login expired/);
    expect(invocations(logPath)).toBe(1);
  });

  it("kills a run that stays silent past claudeCodeIdleTimeoutMs", async () => {
    await install([{ hangMs: 3000, responses: [{ text: "late" }] }]);
    const started = Date.now();
    await expect(complete({}, { claudeCodeIdleTimeoutMs: 200 }).run).rejects.toThrow("LLM stream produced no new event for 200ms");
    expect(Date.now() - started).toBeLessThan(2000);
    expect(claudeCodeIdleTimeoutMs(claudeCodeClient())).toBe(300_000);
  });

  it("stops before the prompt when the CLI is not on the subscription login", async () => {
    const logPath = await install([{ responses: [{ text: "x" }] }, { responses: [{ text: "x" }] }]);
    process.env.FAKE_CLAUDE_API_KEY_SOURCE = "ANTHROPIC_API_KEY";
    await expect(complete().run).rejects.toMatchObject({ code: "CLAUDE_CODE_NOT_SUBSCRIPTION" });
    // The login check (claude auth status) stops it before any claude -p run, and it is not retried.
    expect(readFakeLog(logPath)).toEqual([]);
  });
});
