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
import { runInClaudeUsageScope, type ClaudeUsageSummary } from "../llm/claude-code/usage-ledger.js";
import { WorkerToolSession } from "../agent/claude-code-worker.js";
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

function client(extra?: Record<string, unknown>): LLMClient {
  return createLLMClient({
    provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "https://claude-code.invalid/v1",
    apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0, ...(extra ? { extra } : {}),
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
    expect(invocation!.systemPrompt).toContain(`Finish by calling ${TOOL} exactly once.`);
    expect(invocation!.anthropicKeys).toEqual([]);
    expect(invocation!.toolLists).toHaveLength(1);
    expect(invocation!.toolLists[0]!.map((tool) => tool.name)).toEqual([TOOL]);
    expect(invocation!.toolLists[0]![0]!.inputSchema).toMatchObject({
      type: "object", additionalProperties: false, required: ["target", "minimum", "maximum", "sourceQuote"],
    });
    // Ended before the submit reply is written (C2): the fake sent the call; the resolved result shows the host accepted it.
    expect(invocation!.sentCalls.map((call) => ({ name: call.name, args: call.args }))).toEqual([{ name: TOOL, args: VALID }]);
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
    // Ended after the accepted submit: no result line, so usage is the messages' sum, output from each message_delta.
    expect(usages).toEqual([{ promptTokens: 100, completionTokens: 50, totalTokens: 150 }]);
  });

  it("refuses an invalid submission with the validate() code and accepts the correction", async () => {
    const logPath = await install([{ responses: [submit(INVALID), submit(VALID)] }]);
    const { run, events } = await resolveLength();
    await expect(run).resolves.toMatchObject({ target: 12, minChapterLength: 8, maxChapterLength: 12 });
    const [invocation] = readFakeLog(logPath);
    const [first] = invocation!.calls;
    expect(first).toMatchObject({ isError: true });
    expect(first!.text).toContain("CHAPTER_LENGTH_REQUEST_SOURCE_INVALID");
    expect(first!.text).toContain("Length values require an exact affirmative author instruction");
    expect(invocation!.sentCalls.map((call) => call.args)).toEqual([INVALID, VALID]);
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
    // The child is ended after the accepted submit, so the later submission is never sent;
    // the WORKER_RESULT_ALREADY_FINALIZED branch stays as a guard.
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.sentCalls.map((call) => call.args)).toEqual([VALID]);
    expect(invocation!.results).toEqual([]);
  });

  it("refuses a tool call after the result is recorded, without throwing", async () => {
    // Review focus 4: a call that got out before the kill is answered with an error result.
    const session = new WorkerToolSession({ name: TOOL, label: "Length", description: "Length.", parameters: lengthSchema() }, 3, () => undefined);
    session.hasSubmitted = true;
    type Answer = (name: string, args: unknown, turn: number, messageId: string) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>;
    const answer = (session as unknown as { answerCall: Answer }).answerCall.bind(session);
    const late = await answer(TOOL, { ...VALID, maximum: 11 }, 1, "msg_late");
    expect(late.isError).toBe(true);
    expect(late.content[0]?.text).toContain("WORKER_RESULT_ALREADY_FINALIZED");
  });

  it("worker: a kill after submit is recorded as done", async () => {
    const logPath = await install([{ responses: [{ toolCalls: [{ name: TOOL, args: VALID }, { name: TOOL, args: { ...VALID, maximum: 11 } }] }, { text: "done" }] }]);
    let ledger: ClaudeUsageSummary | undefined;
    const result = await runInClaudeUsageScope(async () => (await resolveLength()).run, (summary) => { ledger = summary; });
    expect(result).toMatchObject({ maxChapterLength: 12 });
    expect({ steps: ledger?.steps, failedSteps: ledger?.failedSteps }).toEqual({ steps: 1, failedSteps: 0 });
    const [invocation] = readFakeLog(logPath);
    // The kill may land before the second call is sent; when it is answered, it is refused, not thrown.
    for (const late of invocation!.calls.slice(1)) expect(late.text).toContain("WORKER_RESULT_ALREADY_FINALIZED");
    expect(invocation!.results).toEqual([]);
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

type ProbeOptions = {
  maxTurns?: number;
  pending?: boolean;
  final?: boolean;
  lookup?: (params: { q: string }) => Promise<{ content: Array<Record<string, unknown>>; details: unknown }>;
};

function probeTool(options: ProbeOptions = {}) {
  const recorded = new Set<string>();
  const parameters = Type.Object({ key: Type.String() });
  const tool: WorkerResultTool<typeof parameters> = {
    name: "submit_probe", label: "Probe", description: "Submit the probe result.", parameters,
    validate: (value) => {
      if (!recorded.has(value.key)) throw Object.assign(new Error("unrecorded"), { code: "PROBE_UNRECORDED" });
      return value;
    },
    supportingTools: [
      {
        name: "lookup", label: "Lookup", description: "Look up evidence.", parameters: Type.Object({ q: Type.String() }),
        execute: async (_id: string, params: unknown) => (options.lookup
          ? options.lookup(params as { q: string })
          : { content: [{ type: "text", text: "evidence for Q1" }], details: {} }) as never,
      },
      {
        name: "record_input", label: "Record", description: "Record an input.", parameters: Type.Object({ key: Type.String() }),
        execute: async (_id: string, params: unknown) => {
          recorded.add((params as { key: string }).key);
          return { content: [{ type: "text", text: "recorded" }], details: {} };
        },
      },
    ],
    ...(options.pending === false ? {} : { pendingInputs: () => ({ toolName: "record_input", keys: recorded.has("Q1") ? [] : ["Q1"] }) }),
    ...(options.final === false ? {} : { finalParameters: () => Type.Object({ key: Type.String({ enum: [...recorded] }) }) }),
    maxTurns: options.maxTurns ?? 4,
  };
  return { tool, recorded };
}

const call = (name: string, args: unknown) => ({ name, args });
const PROBE_MESSAGES = [{ role: "system" as const, content: "S" }, { role: "user" as const, content: "Probe." }];

describe("runClaudeCodeWorkerTool: supporting tools", () => {
  it("offers the result tool and every supporting tool, and accepts a later submission", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("record_input", { key: "Q1" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    const { tool } = probeTool({ maxTurns: 6, pending: false, final: false });
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool)).resolves.toEqual({ key: "Q1" });
    const [invocation] = readFakeLog(logPath);
    expect(argValue(invocation!.argv, "--allowedTools")).toBe("mcp__inkos__submit_probe,mcp__inkos__lookup,mcp__inkos__record_input");
    expect(invocation!.toolLists[0]!.map((t) => t.name)).toEqual(["submit_probe", "lookup", "record_input"]);
    expect(invocation!.toolLists[0]![1]!.inputSchema).toMatchObject({ type: "object", properties: { q: { type: "string" } }, required: ["q"] });
    expect(invocation!.calls[0]).toMatchObject({ name: "record_input", isError: false });
    expect(invocation!.sentCalls.map((c) => c.name)).toEqual(["record_input", "submit_probe"]);
  });

  it("maps a supporting result's text and image blocks to MCP content", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("lookup", { q: "Q1" })] },
      { text: "done" },
    ] }]);
    const { tool } = probeTool({ maxTurns: 6, pending: false, final: false, lookup: async () => ({
      content: [{ type: "text", text: "T" }, { type: "image", data: "AAA", mimeType: "image/png" }], details: {},
    }) });
    await runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool).catch(() => undefined);
    const [first] = readFakeLog(logPath)[0]!.calls;
    expect(first!.content!.slice(0, 2)).toEqual([{ type: "text", text: "T" }, { type: "image", data: "AAA", mimeType: "image/png" }]);
  });

  it("returns a thrown supporting error and schema-invalid arguments as error results", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("lookup", { q: "Q1" })] },
      { toolCalls: [call("lookup", { q: 7 })] },
      { text: "done" },
    ] }]);
    const { tool } = probeTool({ maxTurns: 6, pending: false, final: false, lookup: async () => {
      throw new Error(JSON.stringify({ code: "LOOKUP_EMPTY" }));
    } });
    await runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool).catch(() => undefined);
    const [first, second] = readFakeLog(logPath)[0]!.calls;
    expect(first).toMatchObject({ isError: true });
    expect(first!.text).toContain("LOOKUP_EMPTY");
    expect(second).toMatchObject({ isError: true });
    expect(second!.text).toContain("WORKER_SCHEMA_INVALID");
  });

  it("gates a call by its own response's list, not by the list pushed after an earlier call", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("lookup", { q: "Q1" })] },
      { toolCalls: [call("record_input", { key: "Q1" }), call("submit_probe", { key: "Q1" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    const { tool } = probeTool({ maxTurns: 4 });
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool)).resolves.toEqual({ key: "Q1" });
    const [invocation] = readFakeLog(logPath);
    const [, record, early] = invocation!.calls;
    const last = invocation!.sentCalls.at(-1);
    expect(record).toMatchObject({ name: "record_input", isError: false, response: 2 });
    expect(early).toMatchObject({ name: "submit_probe", isError: true, response: 2 });
    expect(JSON.parse(early!.text.split("\n")[0]!)).toMatchObject({ code: "WORKER_TOOL_UNAVAILABLE", tool: "submit_probe", allowedTools: ["record_input"] });
    expect(invocation!.toolLists.at(-1)!.map((t) => t.name)).toEqual(["submit_probe"]);
    expect(last).toMatchObject({ name: "submit_probe", response: 3 });
  });

  it("refuses a supporting call on a final-turn response", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("record_input", { key: "Q1" })] },
      { toolCalls: [call("lookup", { q: "Q1" })] },
    ] }]);
    const { tool } = probeTool({ maxTurns: 2, pending: false, final: false });
    await runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool).catch(() => undefined);
    const [, second] = readFakeLog(logPath)[0]!.calls;
    expect(second).toMatchObject({ name: "lookup", isError: true });
    expect(second!.text).toContain("WORKER_FINAL_SUBMISSION_REQUIRED");
  });

  it("pushes no list change when the list does not change", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("record_input", { key: "Q1" })] },
      { toolCalls: [call("lookup", { q: "Q1" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    const { tool } = probeTool({ maxTurns: 6, pending: false, final: false });
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool)).resolves.toEqual({ key: "Q1" });
    expect(readFakeLog(logPath)[0]!.listChangedPushes).toBe(0);
  });
});

const BUDGET = "Complete the task within the response budget below. Batch independent supporting calls and leave a later response to read their results and submit the final tool. Do not claim incomplete work is complete.";
const budget = (response: number, max: number) => JSON.stringify({ workerBudget: { response, maxResponses: max, remainingResponses: max - response, finalTool: "submit_probe" } });
const lastText = (content: unknown[] | undefined) => (content?.at(-1) as { text?: string } | undefined)?.text;

describe("runClaudeCodeWorkerTool: budget text and readback", () => {
  it("carries the budget in the system prompt and at the end of every tool result", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("lookup", { q: "Q1" })] },
      { toolCalls: [call("record_input", { key: "Q1" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, probeTool().tool)).resolves.toEqual({ key: "Q1" });
    const [invocation] = readFakeLog(logPath);
    const system = invocation!.systemPrompt!;
    expect(system).toContain(BUDGET);
    expect(system.endsWith(budget(1, 4))).toBe(true);
    const [lookup, record] = invocation!.calls;
    expect(lastText(lookup!.content)).toBe(`${JSON.stringify({ requiredInputs: { toolName: "record_input", keys: ["Q1"] },
      instruction: "Record the missing inputs using the supplied evidence. You may submit independent calls together. Do not invent evidence." })}\n\n${budget(2, 4)}`);
    expect(lastText(record!.content)).toBe(budget(3, 4));
  });

  it("refuses a submission in the same response as a supporting call", async () => {
    const logPath = await install([{ responses: [
      { toolCalls: [call("record_input", { key: "Q1" })] },
      { toolCalls: [call("lookup", { q: "Q1" }), call("submit_probe", { key: "Q1" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, probeTool({ maxTurns: 6 }).tool)).resolves.toEqual({ key: "Q1" });
    const [invocation] = readFakeLog(logPath);
    const [, , early] = invocation!.calls;
    expect(early).toMatchObject({ name: "submit_probe", isError: true });
    expect(early!.text).toContain("WORKER_RESULT_READBACK_REQUIRED");
    expect(invocation!.sentCalls.at(-1)).toMatchObject({ name: "submit_probe", response: 3 });
  });

  it("re-prompts with the budget block when supporting tools exist", async () => {
    const logPath = await install([{ responses: [{ text: "Thinking." }, { toolCalls: [call("submit_probe", { key: "Q1" })] }] }]);
    const { tool, recorded } = probeTool({ maxTurns: 6, pending: false, final: false });
    recorded.add("Q1");
    await expect(runWorkerAgentTool(client(), "opus", PROBE_MESSAGES, tool)).resolves.toEqual({ key: "Q1" });
    expect(readFakeLog(logPath)[0]!.stdinLines[1]).toEqual({ type: "user", message: { role: "user", content: [
      { type: "text", text: "You did not call submit_probe. Call it now with the complete result." },
      { type: "text", text: budget(2, 6) },
    ] } });
  });

  it("adds no budget text without supporting tools", async () => {
    const logPath = await install([{ responses: [submit(VALID)] }]);
    await (await resolveLength()).run;
    expect(readFakeLog(logPath)[0]!.systemPrompt).not.toContain("workerBudget");
  });

  it("accepts the first of two submissions in one response while validate() is still running", async () => {
    const logPath = await install([{ responses: [{ toolCalls: [
      { name: TOOL, args: VALID }, { name: TOOL, args: { ...VALID, maximum: 11 } },
    ] }] }]);
    const tool: WorkerResultTool<ReturnType<typeof lengthSchema>> = {
      name: TOOL, label: "Length", description: "Length.", parameters: lengthSchema(),
      validate: async (value) => { await new Promise((resolve) => setTimeout(resolve, 50)); return value; },
    };
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], tool)).resolves.toMatchObject({ maximum: 12 });
    // The child is ended before the accepted submit's reply is written; the second submission is refused if it got out first.
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.sentCalls[0]).toMatchObject({ name: TOOL, args: VALID });
    for (const late of invocation!.calls.slice(1)) expect(late.text).toContain("WORKER_RESULT_ALREADY_FINALIZED");
    expect(invocation!.results).toEqual([]);
  });

  it("names the CLI's stderr when the child crashes", async () => {
    await install([{ crash: true, stderr: "login expired", responses: [{ text: "x" }] }]);
    const failure = (await resolveLength()).run;
    await expect(failure).rejects.toMatchObject({ code: "WORKER_MODEL_ERROR" });
    await expect(failure).rejects.toThrow(/login expired/);
  });
});

describe("runClaudeCodeWorkerTool: limits", () => {
  const lengthTool = (): WorkerResultTool<ReturnType<typeof lengthSchema>> => ({ name: TOOL, label: "Length", description: "Length.", parameters: lengthSchema() });

  it("refuses a prompt past the context window before spawning", async () => {
    const logPath = await install([{ responses: [submit(VALID)] }]);
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: "汉".repeat(140_000) }], lengthTool()))
      .rejects.toMatchObject({ name: "ContextWindowExceededError" });
    expect(readFakeLog(logPath)).toHaveLength(0);
  });

  it("worker: the context check counts every text block", async () => {
    const logPath = await install([{ responses: [submit(VALID)] }]);
    const messages = [
      { role: "user" as const, content: "go" },
      { role: "assistant" as const, content: "ok" },
      { role: "user" as const, content: "汉".repeat(140_000) },
    ];
    await expect(runWorkerAgentTool(client(), "opus", messages, lengthTool()))
      .rejects.toMatchObject({ name: "ContextWindowExceededError" });
    expect(readFakeLog(logPath)).toHaveLength(0);
  });

  it("kills a step whose stdout stays silent past claudeCodeIdleTimeoutMs", async () => {
    await install([{ hangMs: 3000, responses: [submit(VALID)] }]);
    const started = Date.now();
    await expect(runWorkerAgentTool(client({ claudeCodeIdleTimeoutMs: 200 }), "opus", [{ role: "user", content: "go" }], lengthTool()))
      .rejects.toMatchObject({ code: "MODEL_STREAM_INACTIVITY" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("counts tool calls as activity", async () => {
    await install([{ responses: [
      { toolCalls: [call("lookup", { q: "a" })] },
      { toolCalls: [call("lookup", { q: "b" })] },
      { toolCalls: [call("lookup", { q: "c" })] },
      { toolCalls: [call("submit_probe", { key: "Q1" })] },
    ] }]);
    const { tool, recorded } = probeTool({ maxTurns: 6, pending: false, final: false, lookup: async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { content: [{ type: "text", text: "slow" }], details: {} };
    } });
    recorded.add("Q1");
    await expect(runWorkerAgentTool(client({ claudeCodeIdleTimeoutMs: 200 }), "opus", PROBE_MESSAGES, tool)).resolves.toEqual({ key: "Q1" });
  });

  it("re-runs once with a doubled output cap when recoverOutputLimit is set", async () => {
    let logPath = await install([{ responses: [{ text: "x" }], apiError: "max_output_tokens" }, { responses: [submit(VALID)] }]);
    const usages: unknown[] = [];
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: AUTHOR_REQUEST }], lengthTool(),
      { recoverOutputLimit: true, maxTokens: 500, onUsage: (usage) => usages.push(usage) })).resolves.toMatchObject({ maximum: 12 });
    expect(readFakeLog(logPath).map((invocation) => invocation.maxOutputTokens)).toEqual(["500", "1000"]);
    // First run: its result line (1000/200); second run ended after the submit: its message (100 in, 50 out from message_delta).
    expect(usages).toEqual([{ promptTokens: 1100, completionTokens: 250, totalTokens: 1350 }]);

    logPath = await install([{ responses: [{ text: "x" }], apiError: "max_output_tokens" }, { responses: [submit(VALID)] }]);
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], lengthTool(), { maxTokens: 500 }))
      .rejects.toMatchObject({ code: "MODEL_OUTPUT_LIMIT" });
    expect(readFakeLog(logPath)).toHaveLength(1);

    logPath = await install([0, 1, 2].map(() => ({ responses: [{ text: "x" }], apiError: "max_output_tokens" })));
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], lengthTool(), { recoverOutputLimit: true, maxTokens: 500 }))
      .rejects.toMatchObject({ code: "MODEL_OUTPUT_LIMIT" });
    expect(readFakeLog(logPath)).toHaveLength(2);
  });

  it("stops on a usage limit without a re-prompt", async () => {
    const logPath = await install([{ responses: [], apiError: "rate_limit_error", resultText: "limit" }]);
    await expect(runWorkerAgentTool(client(), "opus", [{ role: "user", content: "go" }], lengthTool()))
      .rejects.toMatchObject({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    expect(readFakeLog(logPath)[0]!.stdinLines).toHaveLength(1);
  });
});
