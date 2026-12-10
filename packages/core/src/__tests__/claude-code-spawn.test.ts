import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { assertShellSafeArgs, bareToolName, FINISH_USAGE_WAIT_MS, parseCmdShim, runClaude, startClaude, type ClaudeRunResult } from "../llm/claude-code/spawn.js";
import { startToolServer, type ToolServer } from "../llm/claude-code/mcp-server.js";
import { persistClaudeSessions, setClaudeSessionBook } from "../llm/claude-code/session-home.js";
import { argValue, installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "FAKE_CLAUDE_API_KEY_SOURCE", "FAKE_CLAUDE_AUTH_METHOD"] as const;
const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
const dirs: string[] = [];

beforeAll(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
});
afterEach(async () => {
  persistClaudeSessions(undefined);
  setClaudeSessionBook(undefined);
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
afterAll(() => undefined);

async function install(script: FakeScriptEntry[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-spawn-"));
  dirs.push(dir);
  const fake = await installFakeClaude(dir, script);
  Object.assign(process.env, fake.env);
  return fake.logPath;
}

const TEXT_INPUT = { model: "opus", systemPrompt: "S", userContent: [{ type: "text" as const, text: "写下一章" }] };

describe("startClaude / runClaude", () => {
  it("spawns claude -p with the spec's argv and no MCP flags", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    await runClaude(TEXT_INPUT);
    const [invocation] = readFakeLog(logPath);
    const promptFile = argValue(invocation!.argv, "--system-prompt-file");
    expect(invocation!.argv).toEqual([
      "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--input-format", "stream-json",
      "--model", "opus", "--system-prompt-file", promptFile, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
      "--disable-slash-commands", "--no-session-persistence",
    ]);
    expect(invocation!.argv).not.toContain("--bare");
    expect(invocation!.argv).not.toContain("--mcp-config");
  });

  it("passes --effort when the run has one", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }, { responses: [{ text: "hi" }] }]);
    await runClaude({ ...TEXT_INPUT, effort: "low" });
    await runClaude(TEXT_INPUT);
    const [withEffort, without] = readFakeLog(logPath);
    expect(argValue(withEffort!.argv, "--effort")).toBe("low");
    expect(without!.argv).not.toContain("--effort");
  });

  it("spawn: the system prompt goes in a file", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    const systemPrompt = "Line one.\nLine two: 写下一章.";
    await runClaude({ ...TEXT_INPUT, systemPrompt });
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.argv).not.toContain("--system-prompt");
    expect(invocation!.argv.some((arg) => arg.includes("\n"))).toBe(false);
    const promptFile = argValue(invocation!.argv, "--system-prompt-file")!;
    expect(basename(promptFile)).toBe("system-prompt.txt");
    expect(invocation!.systemPrompt).toBe(systemPrompt);
    expect(existsSync(promptFile)).toBe(false);
  });

  it("adds the MCP config and allowed tools when given an MCP url", async () => {
    const logPath = await install([{ when: { mode: "text" }, responses: [{ text: "hi" }] }]);
    // The fake cannot reach the dummy url, so only the argv is checked.
    const run = startClaude({ ...TEXT_INPUT, mcpUrl: "http://127.0.0.1:1/x", allowedTools: ["a", "b"] }, {});
    await run.done.catch(() => undefined);
    const [invocation] = readFakeLog(logPath);
    const argv = invocation!.argv;
    expect(argv.slice(argv.indexOf("--mcp-config"), argv.indexOf("--mcp-config") + 4)).toEqual([
      "--mcp-config", '{"mcpServers":{"inkos":{"type":"http","url":"http://127.0.0.1:1/x"}}}',
      "--allowedTools", "mcp__inkos__a,mcp__inkos__b",
    ]);
  });

  it("strips API keys and provider switches, sets the output cap and runs in a fresh temp cwd", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    Object.assign(process.env, { ANTHROPIC_AUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "http://x", CLAUDE_CODE_USE_BEDROCK: "1" });
    await runClaude({ ...TEXT_INPUT, maxOutputTokens: 500 });
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.anthropicKeys).toEqual([]);
    expect(invocation!.useKeys).toEqual([]);
    expect(invocation!.maxOutputTokens).toBe("500");
    expect(invocation!.cwd).toMatch(/inkos-claude-/);
    expect(existsSync(invocation!.cwd!)).toBe(false);
  });

  it("with sessions persisted, runs in the book's folder, keeps it and drops --no-session-persistence", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }, { responses: [{ text: "hi" }] }]);
    const sessions = await mkdtemp(join(tmpdir(), "inkos-sessions-"));
    dirs.push(sessions);
    persistClaudeSessions(sessions);
    await runClaude(TEXT_INPUT);
    setClaudeSessionBook("my-book");
    await runClaude(TEXT_INPUT);
    const [noBook, withBook] = readFakeLog(logPath);
    expect(noBook!.cwd).toBe(join(sessions, "_project"));
    expect(withBook!.cwd).toBe(join(sessions, "my-book"));
    expect(existsSync(withBook!.cwd!)).toBe(true);
    expect(withBook!.argv).not.toContain("--no-session-persistence");
  });

  it("writes the user line byte for byte", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    await runClaude(TEXT_INPUT);
    const [invocation] = readFakeLog(logPath);
    expect(JSON.stringify(invocation!.stdinLines[0])).toBe(
      '{"type":"user","message":{"role":"user","content":[{"type":"text","text":"写下一章"}]}}',
    );
  });

  it("maps the result and forwards deltas and lines", async () => {
    await install([{ responses: [{ text: "hi" }] }]);
    const deltas: string[] = [];
    let lines = 0;
    const result = await runClaude(TEXT_INPUT, { onTextDelta: (delta) => deltas.push(delta), onLine: () => { lines += 1; } });
    expect(result).toMatchObject({ text: "hi", usage: { input: 1000, cacheCreation: 0, cacheRead: 0, output: 200 }, isError: false, exitCode: 0 });
    expect(result.rawUsage).toEqual({ input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
    expect(deltas).toEqual(["hi"]);
    expect(lines).toBe(6); // system:init, message_start, text delta, assistant, message_delta, result
  });

  it("keeps the run open for a second user line until end()", async () => {
    const logPath = await install([{ responses: [{ text: "one" }, { text: "two" }] }]);
    let results = 0;
    const run = startClaude(TEXT_INPUT, {
      onResult: () => {
        results += 1;
        if (results === 1) run.sendUser([{ type: "text", text: "again" }]);
        else run.end();
      },
    });
    const result = await run.done;
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.stdinLines).toHaveLength(2);
    expect(invocation!.results).toHaveLength(2);
    expect(result).toMatchObject({ text: "onetwo", isError: false, exitCode: 0 });
  });

  it("stops before the prompt when claude auth status is not the subscription login", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    process.env.FAKE_CLAUDE_API_KEY_SOURCE = "ANTHROPIC_API_KEY";
    const error = await runClaude(TEXT_INPUT).then(() => undefined, (caught: unknown) => caught);
    expect(error).toMatchObject({ code: "CLAUDE_CODE_NOT_SUBSCRIPTION" });
    expect((error as Error).message.startsWith('CLAUDE_CODE_NOT_SUBSCRIPTION: claude auth status reports authMethod "apiKey"')).toBe(true);
    expect(readFakeLog(logPath)).toEqual([]);
  });

  it("still kills the run when system:init reports a key after the login check passed", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    process.env.FAKE_CLAUDE_API_KEY_SOURCE = "ANTHROPIC_API_KEY";
    process.env.FAKE_CLAUDE_AUTH_METHOD = "claude.ai";
    const error = await runClaude(TEXT_INPUT).then(() => undefined, (caught: unknown) => caught);
    expect(error).toMatchObject({ code: "CLAUDE_CODE_NOT_SUBSCRIPTION" });
    expect((error as Error).message.startsWith('CLAUDE_CODE_NOT_SUBSCRIPTION: claude reported apiKeySource "ANTHROPIC_API_KEY"')).toBe(true);
    expect(readFakeLog(logPath)[0]!.results).toEqual([]);
  });

  it("sends the prompt without waiting for system:init (the CLI prints init only after it)", async () => {
    const logPath = await install([{ responses: [{ text: "hi" }] }]);
    const result = await runClaude(TEXT_INPUT);
    expect(result).toMatchObject({ text: "hi", isError: false });
    expect(readFakeLog(logPath)[0]!.stdinLines).toHaveLength(1);
  });

  it("resolves a crashed run as an error with the summed message usage", async () => {
    await install([{ crash: true, responses: [{ text: "x" }] }]);
    const result = await runClaude(TEXT_INPUT);
    expect(result).toMatchObject({ isError: true, exitCode: 3, usage: { input: 100, output: 50, cacheCreation: 0, cacheRead: 0 } });
  });

  it("reports api_error_status, the result text and the stderr tail of a failed run", async () => {
    await install([{ responses: [], apiError: "api_error", apiErrorStatus: 529, resultText: "Overloaded", stderr: "boom" }]);
    await expect(runClaude(TEXT_INPUT)).resolves.toMatchObject({
      isError: true, apiError: "api_error", apiErrorStatus: 529, resultText: "Overloaded", stderrTail: "boom",
    });
  });

  it("kills the child on abort and removes its cwd", async () => {
    const logPath = await install([{ responses: [{ text: "one" }] }]);
    const controller = new AbortController();
    const run = startClaude({ ...TEXT_INPUT, signal: controller.signal }, {
      onTextDelta: () => controller.abort(),
    });
    // Never call end(): only the kill can settle `done` (the fake waits for stdin EOF).
    const result: ClaudeRunResult = await run.done;
    expect(result.isError).toBe(true);
    expect(result.exitCode).toBeNull();
    const [invocation] = readFakeLog(logPath);
    expect(existsSync(invocation!.cwd!)).toBe(false);
  });
});

describe("spawn helpers", () => {
  it("parses an npm .cmd shim", () => {
    const script = parseCmdShim('@node "%~dp0\\fake-claude.mjs" %*', "C:\\b")!;
    expect(basename(script.replace(/\\/g, "/"))).toBe("fake-claude.mjs");
    expect(dirname(script.replace(/\\/g, "/"))).toBe("C:/b");
  });

  it("refuses a multi-line argument for a shell-run shim", () => {
    let error: unknown;
    try { assertShellSafeArgs(["-p", "a\nb"]); } catch (caught) { error = caught; }
    expect(error).toMatchObject({ code: "CLAUDE_CODE_ERROR" });
    expect((error as Error).message).toContain("claude.exe");
    expect(() => assertShellSafeArgs(["-p", "a\rb"])).toThrow();
    expect(() => assertShellSafeArgs(["-p", "a b"])).not.toThrow();
  });

  it("strips the inkos MCP prefix", () => {
    expect(bareToolName("mcp__inkos__submit_x")).toBe("submit_x");
  });
});

describe("finished runs (C2)", () => {
  const servers: ToolServer[] = [];
  afterEach(async () => { await Promise.all(servers.splice(0).map((server) => server.close())); });

  /** Two responses with a tool call each; the second carries text too (two assistant lines of one id). Finished after the second call. */
  async function finishedRun(messageUsage?: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<ClaudeRunResult> {
    await install([{ ...(messageUsage ? { messageUsage } : {}), ...extra, responses: [{ toolCalls: [{ name: "echo", args: {} }] }, { text: "Submitting.", toolCalls: [{ name: "echo", args: {} }] }, { text: "never" }] }]);
    let calls = 0;
    let run: ReturnType<typeof startClaude> | undefined;
    const server = await startToolServer({
      listTools: () => [{ name: "echo", description: "Echo.", inputSchema: { type: "object", properties: {} } }],
      callTool: async () => { calls += 1; return { content: [{ type: "text", text: "ok" }] }; },
      afterCall: async () => { if (calls === 2) await run?.finish(); },
    });
    servers.push(server);
    run = startClaude({ ...TEXT_INPUT, mcpUrl: server.url, allowedTools: ["echo"] }, { onResult: () => run?.end() });
    return run.done;
  }

  it("spawn: a finished run without a result line is not an error and sums the final usage per message id", async () => {
    const result = await finishedRun();
    // output: each message's message_delta (50), not the message_start count on its assistant lines (20);
    // the second message's delta comes after its submit was sent.
    expect({ isError: result.isError, usage: result.usage }).toEqual({ isError: false, usage: { input: 200, cacheCreation: 0, cacheRead: 0, output: 100 } });
  });

  it("spawn: a finished run reports summed raw usage", async () => {
    const result = await finishedRun();
    expect(result.rawUsage).toEqual({ input_tokens: 200, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
  });

  it("spawn: finish ends the child after FINISH_USAGE_WAIT_MS when no message_delta comes, with the message_start counts", async () => {
    const started = Date.now();
    const result = await finishedRun(undefined, { noMessageDelta: true });
    expect(Date.now() - started).toBeGreaterThanOrEqual(FINISH_USAGE_WAIT_MS);
    expect({ isError: result.isError, usage: result.usage }).toEqual({ isError: false, usage: { input: 200, cacheCreation: 0, cacheRead: 0, output: 40 } });
  });

  it("spawn: a finished run sums the cache tier breakdown per message id", async () => {
    const result = await finishedRun({
      input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 30, cache_read_input_tokens: 4,
      cache_creation: { ephemeral_5m_input_tokens: 20, ephemeral_1h_input_tokens: 10 },
    });
    expect(result.rawUsage).toEqual({
      input_tokens: 2, output_tokens: 100, cache_creation_input_tokens: 60, cache_read_input_tokens: 8,
      cache_creation: { ephemeral_5m_input_tokens: 40, ephemeral_1h_input_tokens: 20 },
    });
  });
});
