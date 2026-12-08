// Build step 1: the chapter-length classifier (submit_chapter_length_bounds)
// through runClaudeCodeWorkerTool against the fake `claude`.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import { afterEach, describe, expect, it } from "vitest";
import { createLLMClient, type LLMClient } from "../llm/provider.js";
import { resolveChapterLengthRequest } from "../agents/chapter-length-request.js";
import { runWorkerAgentTool, type WorkerResultTool } from "../agent/worker-agent.js";
import { withExecutionEvidence } from "../harness/execution-evidence.js";
import { buildLengthSpec } from "../utils/length-metrics.js";
import { argValue, installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY"] as const;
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
  const dir = await mkdtemp(join(tmpdir(), "inkos-cc-worker-"));
  dirs.push(dir);
  const fake = await installFakeClaude(dir, script);
  Object.assign(process.env, fake.env);
  return fake.logPath;
}

const AUTHOR_REQUEST = "Preserve chapter one. Write chapter two in 8 to 12 words.";
const VALID = { target: 0, minimum: 8, maximum: 12, sourceQuote: "Write chapter two in 8 to 12 words." };
const INVALID = { ...VALID, sourceQuote: "invented" };
const TOOL = "submit_chapter_length_bounds";
const submit = (args: unknown) => ({ toolCalls: [{ name: TOOL, args }] });

function client(): LLMClient {
  return createLLMClient({
    provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "https://claude-code.invalid/v1",
    apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0,
  });
}

async function resolveLength(signal?: AbortSignal) {
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const ctx = { client: client(), model: "opus", projectRoot: tmpdir(), ...(signal ? { signal } : {}) };
  const run = withExecutionEvidence((type, payload) => { events.push({ type, payload }); }, () => resolveChapterLengthRequest(ctx, {
    authorRequest: AUTHOR_REQUEST, workTitle: "After Closing", chapterNumber: 2, fallback: buildLengthSpec(20, "en"),
  }));
  return { run, events };
}

describe("runClaudeCodeWorkerTool: chapter-length classifier", () => {
  it("submits through the MCP result tool on the happy path", async () => {
    const logPath = await install([{ responses: [submit(VALID)] }]);
    const { run, events } = await resolveLength();
    await expect(run).resolves.toMatchObject({ target: 12, minChapterLength: 8, maxChapterLength: 12 });
    const log = readFakeLog(logPath);
    expect(log).toHaveLength(1);
    const [invocation] = log;
    expect(argValue(invocation!.argv, "--model")).toBe("opus");
    expect(argValue(invocation!.argv, "--allowedTools")).toBe(`mcp__inkos__${TOOL}`);
    expect(argValue(invocation!.argv, "--system-prompt")).toContain(`Finish by calling ${TOOL} exactly once.`);
    expect(invocation!.anthropicKeys).toEqual([]);
    expect(invocation!.toolLists).toHaveLength(1);
    expect(invocation!.toolLists[0]!.map((tool) => tool.name)).toEqual([TOOL]);
    expect(invocation!.toolLists[0]![0]!.inputSchema).toMatchObject({
      type: "object", additionalProperties: false, required: ["target", "minimum", "maximum", "sourceQuote"],
    });
    expect(invocation!.calls.map(({ isError, text }) => ({ isError, text }))).toEqual([{ isError: false, text: "Structured result received by the host." }]);
    const types = events.map((event) => event.type);
    expect(types).toEqual(expect.arrayContaining(["model-call-started", "model-attempt-completed", "model-call-completed"]));
  });

  it("reports usage through onUsage", async () => {
    await install([{ responses: [submit(VALID)] }]);
    const usages: unknown[] = [];
    await runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], {
      name: TOOL, label: "Length", description: "Length.",
      parameters: Type.Object({ target: Type.Integer(), minimum: Type.Integer(), maximum: Type.Integer(), sourceQuote: Type.String() }),
    }, { onUsage: (usage) => usages.push(usage) });
    expect(usages).toEqual([{ promptTokens: 1000, completionTokens: 200, totalTokens: 1200 }]);
  });

  it("refuses an invalid submission with the validate() code and accepts the correction", async () => {
    const logPath = await install([{ responses: [submit(INVALID), submit(VALID)] }]);
    const { run, events } = await resolveLength();
    await expect(run).resolves.toMatchObject({ target: 12, minChapterLength: 8, maxChapterLength: 12 });
    const [first, second] = readFakeLog(logPath)[0]!.calls;
    expect(first).toMatchObject({ isError: true });
    expect(first!.text).toContain("CHAPTER_LENGTH_REQUEST_SOURCE_INVALID");
    expect(first!.text).toContain("Length values require an exact affirmative author instruction");
    expect(second).toMatchObject({ isError: false });
    expect(events).toContainEqual(expect.objectContaining({ type: "worker-result-invalid" }));
  });

  it("re-prompts once when the response ends without a submission", async () => {
    const logPath = await install([{ responses: [{ text: "Thinking about it." }, submit(VALID)] }]);
    const { run } = await resolveLength();
    await expect(run).resolves.toMatchObject({ target: 12 });
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.stdinLines).toHaveLength(2);
    expect(invocation!.stdinLines[1]).toEqual({ type: "user", message: { role: "user", content: [{ type: "text",
      text: `You did not call ${TOOL}. Call it now with the complete result.` }] } });
  });

  it("fails with WORKER_RESULT_MISSING when nothing is submitted after the re-prompt", async () => {
    await install([{ responses: [{ text: "One." }, { text: "Two." }] }]);
    await expect((await resolveLength()).run).rejects.toMatchObject({ code: "WORKER_RESULT_MISSING" });
  });

  it("maps api errors without a re-prompt", async () => {
    const logPath = await install([
      { apiError: "overloaded_error", responses: [{ text: "x" }] },
      { apiError: "max_output_tokens", responses: [{ text: "y" }] },
    ]);
    await expect((await resolveLength()).run).rejects.toMatchObject({ code: "WORKER_MODEL_ERROR" });
    await expect((await resolveLength()).run).rejects.toMatchObject({ code: "MODEL_OUTPUT_LIMIT" });
    expect(readFakeLog(logPath).map((invocation) => invocation.stdinLines.length)).toEqual([1, 1]);
  });

  it("stops when the response budget is exhausted and kills the child", async () => {
    const logPath = await install([{ responses: [submit(INVALID), submit(INVALID), submit(INVALID), submit(INVALID)] }]);
    await expect((await resolveLength()).run).rejects.toMatchObject({ code: "CHAPTER_LENGTH_REQUEST_SOURCE_INVALID", attempts: 3 });
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.calls.map((call) => call.response)).toEqual([1, 2, 3]);
    expect(invocation!.results).toEqual([]);
  });

  it("keeps the first valid result and refuses a later submission", async () => {
    const logPath = await install([{ responses: [submit(VALID), submit({ ...VALID, maximum: 11 })] }]);
    await expect((await resolveLength()).run).resolves.toMatchObject({ maxChapterLength: 12 });
    const [, second] = readFakeLog(logPath)[0]!.calls;
    expect(second).toMatchObject({ isError: true });
    expect(second!.text).toContain("WORKER_RESULT_ALREADY_FINALIZED");
  });

  it("fails with WORKER_MODEL_ERROR when the child crashes", async () => {
    await install([{ crash: true, responses: [{ text: "x" }] }]);
    await expect((await resolveLength()).run).rejects.toMatchObject({ code: "WORKER_MODEL_ERROR" });
  });

  it("aborts mid-run and closes the tool server", async () => {
    const logPath = await install([{ responses: [{ text: "x" }, submit(VALID)] }]);
    const controller = new AbortController();
    const { run } = await resolveLength(controller.signal);
    const started = Date.now();
    while ((readFakeLog(logPath)[0]?.stdinLines.length ?? 0) < 1 && Date.now() - started < 10_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    controller.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    const url = JSON.parse(argValue(readFakeLog(logPath)[0]!.argv, "--mcp-config")!).mcpServers.inkos.url as string;
    await expect(fetch(url, { method: "POST", body: "{}" })).rejects.toThrow();
  });

  it("passes the output cap and input images to the CLI", async () => {
    const logPath = await install([{ responses: [submit(VALID)] }]);
    const tool: WorkerResultTool<ReturnType<typeof lengthSchema>> = { name: TOOL, label: "Length", description: "Length.", parameters: lengthSchema() };
    await runWorkerAgentTool(client(), "opus", [{ role: "user", content: "look" }], tool, {
      maxTokens: 500, inputImages: [{ type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" }],
    });
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.maxOutputTokens).toBe("500");
    expect(invocation!.stdinLines[0]).toMatchObject({ message: { content: [
      { type: "text", text: "look" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
    ] } });
  });

  it("passes a JSON validate() message to Claude verbatim", async () => {
    const logPath = await install([{ responses: [submit(VALID), submit(VALID)] }]);
    let calls = 0;
    const message = JSON.stringify({ code: "X_INVALID", instruction: "Fix it." });
    const tool: WorkerResultTool<ReturnType<typeof lengthSchema>> = {
      name: TOOL, label: "Length", description: "Length.", parameters: lengthSchema(),
      validate: (value) => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error(message), { code: "X_INVALID" });
        return value;
      },
    };
    await runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], tool);
    expect(readFakeLog(logPath)[0]!.calls[0]).toMatchObject({ isError: true, text: message });
  });
});

function lengthSchema() {
  return Type.Object({ target: Type.Integer(), minimum: Type.Integer(), maximum: Type.Integer(), sourceQuote: Type.String() });
}
