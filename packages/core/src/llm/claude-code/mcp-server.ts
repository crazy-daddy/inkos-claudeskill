// Local MCP tool server for `claude -p` steps (claude-code provider).
// A hand-written Streamable HTTP server, ported from the spike's startMcp
// (.planning/spikes/claude-p-mcp/spike.mjs), which the real CLI talked to.
// No @modelcontextprotocol/sdk dependency.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";

export type McpTool = { name: string; description: string; inputSchema: unknown };
export type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export type McpCallResult = { content: McpContent[]; isError?: boolean };

export interface ToolServerHandlers {
  listTools(): McpTool[];
  callTool(name: string, args: unknown): Promise<McpCallResult>;
  /**
   * Runs once a POST holding a tools/call request is answered, before the reply
   * is written (awaited): a caller that ends the client here leaves it no time to act on it.
   */
  afterCall?(): void | Promise<void>;
}

export interface ToolServer {
  readonly url: string;
  notifyToolsChanged(): void;
  close(): Promise<void>;
}

type JsonRpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type JsonRpcReply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const SERVER_INFO = { name: "inkos", version: "1.0.0" };
const DEFAULT_PROTOCOL = "2025-06-18";

type ServerState = { sessionId?: string; readonly streams: Set<ServerResponse>; readonly handlers: ToolServerHandlers };

async function answer(state: ServerState, message: JsonRpcMessage): Promise<unknown> {
  switch (message.method) {
    case "initialize":
      state.sessionId ??= randomUUID();
      return {
        protocolVersion: typeof message.params?.protocolVersion === "string" ? message.params.protocolVersion : DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: true } },
        serverInfo: SERVER_INFO,
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: state.handlers.listTools() };
    case "tools/call":
      return state.handlers.callTool(String(message.params?.name ?? ""), message.params?.arguments ?? {});
    default:
      // `server/discover` lands here too: the spike answered it with
      // method-not-found and the real CLI went on to `initialize`.
      throw Object.assign(new Error(`Method not found: ${String(message.method)}`), { rpcCode: -32601 });
  }
}

async function reply(state: ServerState, message: JsonRpcMessage): Promise<JsonRpcReply | undefined> {
  if (message.id === undefined || message.method === undefined) return undefined; // notification or client response
  try {
    return { jsonrpc: "2.0", id: message.id, result: await answer(state, message) };
  } catch (error) {
    const code = (error as { rpcCode?: number }).rpcCode ?? -32603;
    return { jsonrpc: "2.0", id: message.id, error: { code, message: error instanceof Error ? error.message : String(error) } };
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => { body += chunk; });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function sessionHeaders(state: ServerState): Record<string, string> {
  return state.sessionId ? { "mcp-session-id": state.sessionId } : {};
}

async function handlePost(state: ServerState, request: IncomingMessage, response: ServerResponse): Promise<void> {
  let parsed: JsonRpcMessage | JsonRpcMessage[];
  try {
    parsed = JSON.parse(await readBody(request)) as JsonRpcMessage | JsonRpcMessage[];
  } catch {
    response.writeHead(400).end();
    return;
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  const replies: JsonRpcReply[] = [];
  for (const message of messages) {
    const answered = await reply(state, message);
    if (answered) replies.push(answered);
  }
  if (messages.some((message) => message.method === "tools/call")) await state.handlers.afterCall?.();
  const headers = { "content-type": "application/json", ...sessionHeaders(state) };
  if (replies.length === 0) response.writeHead(202, headers).end();
  else response.writeHead(200, headers).end(JSON.stringify(Array.isArray(parsed) ? replies : replies[0]));
}

function handleGet(state: ServerState, request: IncomingMessage, response: ServerResponse): void {
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", ...sessionHeaders(state) });
  response.write(": open\n\n");
  state.streams.add(response);
  request.on("close", () => state.streams.delete(response));
}

function route(state: ServerState, path: string) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    if (new URL(request.url ?? "/", "http://127.0.0.1").pathname !== path) {
      response.writeHead(404).end();
      return;
    }
    if (request.method === "GET") return handleGet(state, request, response);
    if (request.method === "DELETE") {
      response.writeHead(200).end();
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    handlePost(state, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  };
}

/** Starts the tool server on 127.0.0.1 with a random path token. */
export async function startToolServer(handlers: ToolServerHandlers): Promise<ToolServer> {
  const path = `/${randomBytes(16).toString("hex")}`;
  const state: ServerState = { streams: new Set(), handlers };
  const server = createServer(route(state, path));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}${path}`,
    notifyToolsChanged: () => {
      const payload = JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
      for (const stream of state.streams) stream.write(`event: message\ndata: ${payload}\n\n`);
    },
    close: () => new Promise<void>((resolve) => {
      for (const stream of state.streams) stream.end();
      state.streams.clear();
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
