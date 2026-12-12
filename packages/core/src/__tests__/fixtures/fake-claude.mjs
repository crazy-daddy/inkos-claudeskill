#!/usr/bin/env node
// Fake `claude` CLI for tests. Not a model and not product code.
// Grown from .planning/spikes/claude-p-mcp/fake-claude.mjs; it mimics what the
// spike observed of `claude -p --output-format stream-json --input-format
// stream-json --include-partial-messages` with a streamable-HTTP MCP server.
//
// env FAKE_CLAUDE_SCRIPT  JSON list of entries:
//   { when?: { tool?: string; mode?: "text" | "tools" },
//     responses: Array<{ text?: string; toolCalls?: Array<{ name, args }> }>,
//     apiError?: string, crash?: boolean,
//     apiErrorStatus?: number   printed as the result's api_error_status,
//     resultText?: string       printed as the result's `result` field,
//     hangMs?: number           silence after the first stdin line, before any response,
//     messageUsage?: object      usage on every assistant line (and message_start) instead of the default,
//     messageDeltaUsage?: object  usage of each message's message_delta (default output_tokens 50),
//     noMessageDelta?: boolean    no message_delta partial event at all,
//     noWait?: boolean          no MCP wait before a response: the next request starts right after a tool result, as in the real CLI,
//     stderr?: string }         written to stderr before the fake exits
// env FAKE_CLAUDE_LOG     JSON-lines log, one event per line, tagged `inv`; a `response`
//   event { n } marks each model request (after the MCP wait, before any output).
// env FAKE_CLAUDE_API_KEY_SOURCE  apiKeySource reported in system:init (default "none").
// env FAKE_CLAUDE_AUTH_METHOD  authMethod `claude auth status` reports (default "claude.ai",
//   or "apiKey" when FAKE_CLAUDE_API_KEY_SOURCE is set to anything but "none").
// Like the real CLI, system:init is printed only after the first stdin line.
import fs from "node:fs";
import readline from "node:readline";
import { randomUUID } from "node:crypto";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  process.stdout.write("0.0.0 (fake)\n");
  process.exit(0);
}
if (argv[0] === "auth" && argv[1] === "status") {
  const keySource = process.env.FAKE_CLAUDE_API_KEY_SOURCE ?? "none";
  const authMethod = process.env.FAKE_CLAUDE_AUTH_METHOD ?? (keySource === "none" ? "claude.ai" : "apiKey");
  process.stdout.write(`${JSON.stringify({ loggedIn: true, authMethod, apiProvider: "firstParty" }, null, 2)}\n`);
  process.exit(0);
}

const LOG_PATH = process.env.FAKE_CLAUDE_LOG;
const SCRIPT_PATH = process.env.FAKE_CLAUDE_SCRIPT;
const STATE_PATH = `${LOG_PATH ?? SCRIPT_PATH ?? "fake-claude"}.state.json`;
const MESSAGE_USAGE = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const RESULT_USAGE = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const PROTOCOL = "2026-07-28";

const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sessionId = randomUUID();
const out = (event) => process.stdout.write(`${JSON.stringify({ ...event, session_id: sessionId })}\n`);

// ---------- shared state across invocations (index, used entries) ----------
function withState(fn) {
  const lock = `${STATE_PATH}.lock`;
  const started = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch {
      // A lock older than 5 s belongs to a killed invocation; take it over.
      if (Date.now() - started > 5000) { try { fs.rmdirSync(lock); } catch { /* another waiter removed it */ } }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    const state = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) : { next: 0, used: [] };
    const result = fn(state);
    fs.writeFileSync(STATE_PATH, JSON.stringify(state));
    return result;
  } finally {
    fs.rmdirSync(lock);
  }
}

const inv = withState((state) => state.next++);
function log(event, data = {}) {
  if (LOG_PATH) fs.appendFileSync(LOG_PATH, `${JSON.stringify({ inv, event, ...data })}\n`);
}

// ---------- start ----------
const mcpConfigArg = opt("--mcp-config");
let mcpUrl = null;
if (mcpConfigArg) {
  const text = mcpConfigArg.trim().startsWith("{") ? mcpConfigArg : fs.readFileSync(mcpConfigArg, "utf8");
  mcpUrl = JSON.parse(text).mcpServers?.inkos?.url ?? null;
}
const mode = mcpUrl ? "tools" : "text";
const model = opt("--model");
// The system prompt comes from --system-prompt-file (read now: the file goes with the run's temp folder) or --system-prompt.
const systemPromptFile = opt("--system-prompt-file");
const systemPrompt = systemPromptFile !== undefined ? fs.readFileSync(systemPromptFile, "utf8") : opt("--system-prompt");
log("start", {
  argv,
  systemPrompt,
  cwd: process.cwd(),
  anthropicKeys: Object.keys(process.env).filter((key) => key.startsWith("ANTHROPIC_")).sort(),
  useKeys: Object.keys(process.env).filter((key) => key.startsWith("CLAUDE_CODE_USE_")).sort(),
  maxOutputTokens: process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS,
});

// ---------- MCP client ----------
let mcpSession = null;
let rpcId = 0;
let listChangedSinceList = false;
let sseAbort = null;
let tools = [];

async function rpc(method, params, { notify = false, allowError = false } = {}) {
  const body = { jsonrpc: "2.0", method, ...(params ? { params } : {}), ...(notify ? {} : { id: ++rpcId }) };
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL,
    ...(mcpSession ? { "mcp-session-id": mcpSession } : {}),
  };
  const res = await fetch(mcpUrl, { method: "POST", headers, body: JSON.stringify(body) });
  const sid = res.headers.get("mcp-session-id");
  if (sid) mcpSession = sid;
  if (notify) return null;
  const json = await res.json();
  if (json.error) {
    if (allowError) return null;
    throw new Error(`MCP ${method} failed: ${JSON.stringify(json.error)}`);
  }
  return json.result;
}

async function openSse() {
  sseAbort = new AbortController();
  const res = await fetch(mcpUrl, {
    headers: { accept: "text/event-stream", "mcp-session-id": mcpSession, "mcp-protocol-version": PROTOCOL },
    signal: sseAbort.signal,
  });
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("");
          if (data && JSON.parse(data).method === "notifications/tools/list_changed") {
            listChangedSinceList = true;
            log("listChanged");
          }
        }
      }
    } catch {
      // aborted
    }
  })();
}

async function listTools() {
  listChangedSinceList = false;
  tools = (await rpc("tools/list")).tools;
  log("tools", { list: tools.map((tool) => ({ name: tool.name, inputSchema: tool.inputSchema })) });
}

if (mcpUrl) {
  await rpc("server/discover", {}, { allowError: true });
  await rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "fake-claude", version: "0.0.0" } });
  await rpc("notifications/initialized", null, { notify: true });
  await openSse();
  await listTools();
}

// ---------- script entry ----------
const script = SCRIPT_PATH && fs.existsSync(SCRIPT_PATH) ? JSON.parse(fs.readFileSync(SCRIPT_PATH, "utf8")) : [];
const toolNames = new Set(tools.map((tool) => tool.name));
const entryIndex = withState((state) => {
  const index = script.findIndex((entry, i) => !state.used.includes(i)
    && (!entry.when?.tool || toolNames.has(entry.when.tool))
    && (!entry.when?.mode || entry.when.mode === mode));
  if (index >= 0) state.used.push(index);
  return index;
});
const entry = entryIndex >= 0 ? script[entryIndex] : null;
log("entry", { index: entryIndex, mode });

let initSent = false;
function sendInit() {
  if (initSent) return;
  initSent = true;
  out({
    type: "system", subtype: "init", cwd: process.cwd(), model, permissionMode: "default",
    tools: tools.map((tool) => `mcp__inkos__${tool.name}`),
    mcp_servers: mcpUrl ? [{ name: "inkos", status: "connected" }] : [],
    apiKeySource: process.env.FAKE_CLAUDE_API_KEY_SOURCE ?? "none",
  });
}

// ---------- responses ----------
let responseCount = 0;
let nextResponse = 0;
let hung = false;

function printResult(text, apiError) {
  const isError = Boolean(apiError);
  const status = isError && typeof entry?.apiErrorStatus === "number" ? { api_error_status: entry.apiErrorStatus } : {};
  out({
    type: "result", subtype: isError ? "error_during_execution" : "success", is_error: isError,
    ...(apiError ? { api_error: apiError } : {}), ...status,
    duration_ms: 1, num_turns: responseCount, result: typeof entry?.resultText === "string" ? entry.resultText : text, usage: RESULT_USAGE,
    modelUsage: { [model ?? "fake"]: { inputTokens: RESULT_USAGE.input_tokens, outputTokens: RESULT_USAGE.output_tokens } },
  });
  log("result", { isError, ...(apiError ? { apiError } : {}) });
}

async function runResponse(response) {
  if (mcpUrl) {
    if (!entry?.noWait) await sleep(30);
    if (listChangedSinceList) await listTools();
  }
  responseCount += 1;
  log("response", { n: responseCount });
  const id = `msg_fake_${inv}_${responseCount}`;
  // Like the real CLI with --include-partial-messages: message_start carries the
  // usage at that moment (the assistant lines repeat it); message_delta, the
  // final output count, comes after the last block, and for a tool call only
  // after the CLI already sent that call.
  out({ type: "stream_event", event: { type: "message_start", message: { id, type: "message", role: "assistant", model, content: [], usage: entry?.messageUsage ?? MESSAGE_USAGE } } });
  const messageDelta = () => {
    if (!entry?.noMessageDelta) out({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: response.toolCalls?.length ? "tool_use" : "end_turn" }, usage: entry?.messageDeltaUsage ?? { output_tokens: 50 } } });
  };
  const message = (block, stop) => ({ id, type: "message", role: "assistant", model, content: [block], stop_reason: stop, usage: entry?.messageUsage ?? MESSAGE_USAGE });
  let text = "";
  if (response.text) {
    out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: response.text } } });
    out({ type: "assistant", message: message({ type: "text", text: response.text }, response.toolCalls?.length ? null : "end_turn"), parent_tool_use_id: null });
    text = response.text;
  }
  if (!response.toolCalls?.length) messageDelta();
  for (const [index, call] of (response.toolCalls ?? []).entries()) {
    const toolUseId = `toolu_${randomUUID().slice(0, 8)}`;
    out({ type: "assistant", message: message({ type: "tool_use", id: toolUseId, name: `mcp__inkos__${call.name}`, input: call.args }, "tool_use"), parent_tool_use_id: null });
    // Logged before the call: a run ended right after an accepted submit never sees the reply.
    log("call-sent", { name: call.name, args: call.args, response: responseCount });
    const pending = rpc("tools/call", { name: call.name, arguments: call.args });
    if (index === response.toolCalls.length - 1) {
      await sleep(5);
      messageDelta();
    }
    const result = await pending;
    const resultText = (result.content ?? []).filter((block) => block.type === "text").map((block) => block.text).join("\n");
    log("call", { name: call.name, args: call.args, isError: Boolean(result.isError), text: resultText, content: result.content, response: responseCount });
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content: result.content, is_error: Boolean(result.isError) }] }, parent_tool_use_id: null });
  }
  return text;
}

function writeStderr() {
  if (entry?.stderr) fs.writeSync(2, entry.stderr);
}

async function shutdown(code) {
  writeStderr();
  sseAbort?.abort();
  if (mcpUrl && mcpSession) await fetch(mcpUrl, { method: "DELETE", headers: { "mcp-session-id": mcpSession } }).catch(() => {});
  process.exit(code);
}

// One user line is answered by responses up to and including the first
// response without tool calls (end of turn), or until the script runs out.
async function answerLine() {
  if (!entry) {
    log("exhausted", { tools: [...toolNames] });
    printResult("", "fake_script_exhausted");
    await shutdown(1);
  }
  if (entry.hangMs && !hung) {
    hung = true;
    await sleep(entry.hangMs);
  }
  let text = "";
  while (nextResponse < entry.responses.length) {
    const response = entry.responses[nextResponse++];
    text += await runResponse(response);
    if (entry.crash) {
      log("crash");
      writeStderr();
      process.exit(3);
    }
    if (!response.toolCalls?.length) break;
  }
  if (entry.apiError && nextResponse >= entry.responses.length) {
    printResult(text, entry.apiError);
    await shutdown(1);
  }
  printResult(text);
}

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue = Promise.resolve();
lines.on("line", (line) => {
  if (!line.trim()) return;
  queue = queue.then(async () => {
    log("stdin", { line: JSON.parse(line) });
    sendInit();
    if ((process.env.FAKE_CLAUDE_API_KEY_SOURCE ?? "none") !== "none") await sleep(5_000); // the host kills it here
    await answerLine();
  });
});
lines.on("close", () => {
  queue = queue.then(() => {
    if (initSent) return shutdown(0);
    fs.writeSync(2, "Error: Input must be provided either through stdin or as a prompt argument when using --print\n");
    return shutdown(1);
  });
});
