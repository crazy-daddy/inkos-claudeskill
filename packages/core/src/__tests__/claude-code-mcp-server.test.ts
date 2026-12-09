import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startToolServer, type McpCallResult, type McpTool, type ToolServer } from "../llm/claude-code/mcp-server.js";
import { startClaude } from "../llm/claude-code/spawn.js";
import { installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const dirs: string[] = [];
const servers: ToolServer[] = [];

afterEach(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function install(script: FakeScriptEntry[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-mcp-"));
  dirs.push(dir);
  const fake = await installFakeClaude(dir, script);
  Object.assign(process.env, fake.env);
  return fake.logPath;
}

const ECHO: McpTool = { name: "echo", description: "Echo.", inputSchema: { type: "object", properties: { v: { type: "number" } } } };
const OTHER: McpTool = { name: "other", description: "Other.", inputSchema: { type: "object", properties: {} } };

async function serve(listTools: () => McpTool[], callTool: (name: string, args: unknown) => Promise<McpCallResult>): Promise<ToolServer> {
  const server = await startToolServer({ listTools, callTool });
  servers.push(server);
  return server;
}

async function runAgainst(server: ToolServer, tools: string[]): Promise<void> {
  const run = startClaude({ model: "opus", systemPrompt: "S", userContent: [{ type: "text", text: "go" }], mcpUrl: server.url, allowedTools: tools }, {
    onResult: () => run.end(),
  });
  await run.done;
}

const rpc = (url: string, body: unknown, headers: Record<string, string> = {}) => fetch(url, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
  body: JSON.stringify(body),
});

describe("startToolServer", () => {
  it("listens on 127.0.0.1 under a random path and 404s other paths", async () => {
    const server = await serve(() => [ECHO], async () => ({ content: [] }));
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_-]{16,}$/);
    const other = new URL(server.url);
    other.pathname = "/elsewhere";
    expect((await rpc(other.toString(), { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(404);
  });

  it("serves tools/list and tools/call to the CLI, errors included", async () => {
    const logPath = await install([{ responses: [{ toolCalls: [{ name: "echo", args: { v: 1 } }, { name: "echo", args: { v: 2 } }] }] }]);
    const calls: Array<[string, unknown]> = [];
    const server = await serve(() => [ECHO], async (name, args) => {
      calls.push([name, args]);
      return (args as { v: number }).v === 1
        ? { content: [{ type: "text", text: "one" }] }
        : { isError: true, content: [{ type: "text", text: '{"code":"X"}' }] };
    });
    await runAgainst(server, ["echo"]);
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.toolLists[0]).toEqual([{ name: "echo", inputSchema: ECHO.inputSchema }]);
    expect(calls).toEqual([["echo", { v: 1 }], ["echo", { v: 2 }]]);
    expect(invocation!.calls.map(({ isError, text }) => ({ isError, text }))).toEqual([
      { isError: false, text: "one" },
      { isError: true, text: '{"code":"X"}' },
    ]);
  });

  it("passes image blocks through unchanged", async () => {
    const logPath = await install([{ responses: [{ toolCalls: [{ name: "echo", args: {} }] }] }]);
    const image = { type: "image" as const, data: "iVBORw0KGgo=", mimeType: "image/png" };
    const server = await serve(() => [ECHO], async () => ({ content: [image] }));
    await runAgainst(server, ["echo"]);
    expect(readFakeLog(logPath)[0]!.calls[0]!.content).toEqual([image]);
  });

  it("pushes list_changed so the CLI re-lists before its next response", async () => {
    const logPath = await install([{ responses: [{ toolCalls: [{ name: "echo", args: {} }] }, { toolCalls: [{ name: "other", args: {} }] }] }]);
    let tools = [ECHO];
    let server: ToolServer | undefined;
    server = await serve(() => tools, async (name) => {
      if (name === "echo") {
        tools = [OTHER];
        server!.notifyToolsChanged();
      }
      return { content: [{ type: "text", text: "ok" }] };
    });
    await runAgainst(server, ["echo", "other"]);
    const [invocation] = readFakeLog(logPath);
    expect(invocation!.listChangedPushes).toBe(1);
    expect(invocation!.toolLists).toEqual([
      [{ name: "echo", inputSchema: ECHO.inputSchema }],
      [{ name: "other", inputSchema: OTHER.inputSchema }],
    ]);
    expect(invocation!.calls.map((call) => [call.name, call.response])).toEqual([["echo", 1], ["other", 2]]);
  });

  it("answers server/discover and the 2026-07-28 protocol header, and refuses connections after close", async () => {
    const server = await startToolServer({ listTools: () => [ECHO], callTool: async () => ({ content: [] }) });
    const headers = { "mcp-protocol-version": "2026-07-28" };
    const discover = await rpc(server.url, { jsonrpc: "2.0", id: 1, method: "server/discover", params: {} }, headers);
    expect(discover.status).toBe(200);
    expect(await discover.json()).toMatchObject({ jsonrpc: "2.0", id: 1 });
    const init = await rpc(server.url, { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2026-07-28" } }, headers);
    expect(init.status).toBe(200);
    expect(init.headers.get("mcp-session-id")).toBeTruthy();
    expect(await init.json()).toMatchObject({ id: 2, result: { protocolVersion: "2026-07-28", capabilities: { tools: { listChanged: true } } } });
    await server.close();
    await expect(rpc(server.url, { jsonrpc: "2.0", id: 3, method: "ping" })).rejects.toThrow();
  });

  it("afterCall runs once a tools/call is answered, before the reply is written", async () => {
    let calls = 0;
    let replied = false;
    const server = await startToolServer({
      listTools: () => [ECHO],
      callTool: async () => { replied = true; return { content: [{ type: "text", text: "ok" }] }; },
      afterCall: () => { calls += 1; expect(replied).toBe(true); },
    });
    servers.push(server);
    const listed = await rpc(server.url, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    await listed.json();
    expect(calls).toBe(0);
    const called = await rpc(server.url, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: {} } });
    // Called before the reply goes out: it has run by the time the response arrives.
    expect(calls).toBe(1);
    expect(await called.json()).toMatchObject({ id: 2, result: { content: [{ type: "text", text: "ok" }] } });
  });
});
