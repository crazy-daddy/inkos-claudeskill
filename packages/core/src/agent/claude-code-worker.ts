// Structured worker steps through `claude -p` (claude-code provider).
// runWorkerAgentTool dispatches here for claude-code clients. The Pi loop in
// worker-agent.ts is not changed (upstream mergeability); this file keeps its
// own copy of the worker-loop rules (spec decision 11, Q6a).
// Spec: .planning/specs/2026-12-08-claude-code-skills-design.md, "Structured path".
// Wave 1 covers rules 1 and 5-9 for result tools without supporting tools.
import { AsyncResource } from "node:async_hooks";
import { isDeepStrictEqual } from "node:util";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import type { ImageContent } from "@mariozechner/pi-ai";
import { recordExecutionEvidence } from "../harness/execution-evidence.js";
import { beginAgentModelCall } from "../llm/agent-trajectory.js";
import { createStreamMonitor, type LLMClient, type LLMMessage } from "../llm/provider.js";
import { TextModelCall } from "../llm/text-call-evidence.js";
import { toClaudePrompt } from "../llm/claude-code/messages.js";
import { startToolServer, type McpCallResult, type McpTool } from "../llm/claude-code/mcp-server.js";
import { bareToolName, startClaude, type ClaudeRun, type ClaudeRunResult } from "../llm/claude-code/spawn.js";
import { decodeStructuredFields } from "./structured-arguments.js";
import { toolArgumentIssues } from "./tool-arguments.js";
import type { WorkerAgentOptions, WorkerResultTool } from "./worker-agent.js";

const RESULT_RECEIVED = "Structured result received by the host.";
const MATCH_WAIT_MS = 2_000;

type WorkerError = Error & { code?: string; issues?: ReturnType<typeof toolArgumentIssues> };
type PendingToolUse = { messageId: string; name: string; args: unknown };

const textResult = (text: string, isError = false): McpCallResult => ({
  content: [{ type: "text", text }],
  ...(isError ? { isError: true } : {}),
});

/**
 * The text Claude sees for a refused call: a JSON message verbatim (what the
 * existing tools throw); otherwise the message with its code, as JSON.
 */
function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  try {
    if (JSON.parse(message) && typeof JSON.parse(message) === "object") return message;
  } catch { /* not JSON */ }
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? JSON.stringify({ code, message }) : message;
}

function coded(message: string, code: string): WorkerError {
  return Object.assign(new Error(message), { code });
}

/**
 * State of one structured step run through `claude -p`: response boundaries
 * (by assistant `message.id`), tool calls matched to responses, the result.
 */
export class WorkerToolSession<T extends TSchema> {
  submitted?: Static<T>;
  hasSubmitted = false;
  modelTurns = 0;
  lastSupportingTurn = -1;
  finalTurn = false;
  collect = false;
  lastValidationError?: WorkerError;
  currentResponseId?: string;
  readonly pendingToolUses: PendingToolUse[] = [];
  readonly responseTurns = new Map<string, number>();
  exhausted = false;
  results = 0;
  reprompted = false;
  private readonly waiters = new Set<() => void>();
  /** Calls run one at a time, as the Pi path's sequential tool execution does. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly resultTool: WorkerResultTool<T>,
    readonly maxTurns: number,
    private readonly onExhausted: () => void,
  ) {}

  /** Rule 1: a `message.id` not seen before starts a new model response. */
  onAssistantBlock(messageId: string, block: unknown): void {
    if (!this.responseTurns.has(messageId)) this.startResponse(messageId);
    const typed = block as { type?: string; name?: string; input?: unknown };
    if (typed.type === "tool_use" && typeof typed.name === "string") {
      this.pendingToolUses.push({ messageId, name: bareToolName(typed.name), args: typed.input ?? {} });
      for (const wake of [...this.waiters]) wake();
    }
  }

  private startResponse(messageId: string): void {
    if (this.hasSubmitted) {
      this.responseTurns.set(messageId, this.modelTurns);
      return;
    }
    if (this.modelTurns >= this.maxTurns) {
      // The response that would exceed the budget is not counted, as on the Pi path.
      this.responseTurns.set(messageId, this.modelTurns + 1);
      this.exhausted = true;
      this.onExhausted();
      return;
    }
    this.modelTurns += 1;
    this.responseTurns.set(messageId, this.modelTurns);
    this.currentResponseId = messageId;
    const pending = this.resultTool.pendingInputs?.();
    const remaining = this.maxTurns - this.modelTurns;
    this.collect = Boolean(this.modelTurns > 1 && remaining > 0 && pending && pending.keys.length > 0 && remaining <= pending.keys.length + 1);
    this.finalTurn = remaining === 0 || (!this.collect && this.resultTool.finalParameters !== undefined && this.modelTurns > 1 && remaining === 1);
  }

  /** Rule 2 (matching only): the response a `tools/call` belongs to. */
  async responseOf(name: string, args: unknown): Promise<number> {
    const deadline = Date.now() + MATCH_WAIT_MS;
    for (;;) {
      const index = this.pendingToolUses.findIndex((use) => use.name === name && isDeepStrictEqual(use.args, args));
      if (index >= 0) {
        const [use] = this.pendingToolUses.splice(index, 1);
        return this.responseTurns.get(use!.messageId) ?? this.modelTurns;
      }
      const wait = deadline - Date.now();
      if (wait <= 0) break;
      await new Promise<void>((resolve) => {
        const wake = () => { clearTimeout(timer); this.waiters.delete(wake); resolve(); };
        const timer = setTimeout(wake, wait);
        this.waiters.add(wake);
      });
    }
    recordExecutionEvidence("worker-tool-call-unmatched", { resultTool: this.resultTool.name, tool: name, response: this.modelTurns });
    return this.modelTurns;
  }

  private prepareArguments(schema: TSchema, toolName: string, params: unknown): unknown {
    const decodedPaths: string[] = [];
    params = decodeStructuredFields(schema, params, decodedPaths);
    if (decodedPaths.length) recordExecutionEvidence("worker-arguments-decoded", { resultTool: toolName, paths: decodedPaths });
    const issues = toolArgumentIssues(schema, params);
    if (issues.length) {
      const failure = { code: "WORKER_SCHEMA_INVALID", resultTool: toolName, issues };
      recordExecutionEvidence("worker-result-invalid", failure);
      this.lastValidationError = Object.assign(new Error(JSON.stringify(failure)), failure);
      throw this.lastValidationError;
    }
    return params;
  }

  private async submit(params: unknown, turn: number): Promise<McpCallResult> {
    const prepared = this.prepareArguments(this.resultTool.parameters, this.resultTool.name, params);
    const parsed = Value.Parse(this.resultTool.parameters, prepared) as Static<T>;
    try {
      if (this.lastSupportingTurn === turn) throw coded(JSON.stringify({
        code: "WORKER_RESULT_READBACK_REQUIRED",
        instruction: "Read the supporting tool results before finalizing in a later response. Correct or omit unsupported findings, then submit the final result.",
      }), "WORKER_RESULT_READBACK_REQUIRED");
      this.submitted = this.resultTool.validate ? await this.resultTool.validate(parsed) : parsed;
      this.hasSubmitted = true;
    } catch (error) {
      this.lastValidationError = error instanceof Error ? error : new Error(String(error));
      recordExecutionEvidence("worker-result-invalid", {
        code: this.lastValidationError.code ?? "WORKER_DOMAIN_INVALID",
        resultTool: this.resultTool.name,
        message: this.lastValidationError.message,
      });
      throw error;
    }
    return textResult(RESULT_RECEIVED);
  }

  /** Rule 5: results. Calls of a response past the budget are never answered. */
  callTool(name: string, args: unknown): Promise<McpCallResult> {
    const turn = this.responseOf(name, args);
    const next = this.queue.then(async () => this.answerCall(name, args, await turn));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async answerCall(name: string, args: unknown, turn: number): Promise<McpCallResult> {
    if (this.exhausted && turn > this.maxTurns) return new Promise<McpCallResult>(() => undefined);
    if (this.hasSubmitted) {
      return textResult(errorText(coded("The final result is already recorded; later tool calls cannot change it.", "WORKER_RESULT_ALREADY_FINALIZED")), true);
    }
    if (name !== this.resultTool.name) {
      return textResult(JSON.stringify({ code: "WORKER_TOOL_UNAVAILABLE", tool: name, allowedTools: [this.resultTool.name] }), true);
    }
    try {
      return await this.submit(args, turn);
    } catch (error) {
      return textResult(errorText(error), true);
    }
  }

  listTools(): McpTool[] {
    return [{ name: this.resultTool.name, description: this.resultTool.description, inputSchema: jsonSchema(this.resultTool.parameters) }];
  }
}

function jsonSchema(schema: TSchema): unknown {
  return JSON.parse(JSON.stringify(schema)) as unknown;
}

function repromptText(toolName: string): string {
  return `You did not call ${toolName}. Call it now with the complete result.`;
}

/** Rule 7: decide on each `result` event whether the run goes on. */
function onRunResult<T extends TSchema>(session: WorkerToolSession<T>, run: () => ClaudeRun | undefined, result: ClaudeRunResult): void {
  session.results += 1;
  const current = run();
  if (session.hasSubmitted || session.exhausted || result.apiError || session.reprompted) {
    current?.end();
    return;
  }
  session.reprompted = true;
  current?.sendUser([{ type: "text", text: repromptText(session.resultTool.name) }]);
}

function workerFailure<T extends TSchema>(session: WorkerToolSession<T>, result: ClaudeRunResult, modelId: string): WorkerError {
  const { resultTool } = session;
  const lastError = session.lastValidationError;
  if (session.exhausted) {
    return Object.assign(new Error(lastError?.message ?? "The worker used its response budget without submitting the final result."), {
      code: lastError?.code ?? "WORKER_RESULT_MISSING", resultTool: resultTool.name, attempts: session.modelTurns,
      ...(lastError?.issues ? { issues: lastError.issues } : {}),
    });
  }
  const base = { resultTool: resultTool.name, attempts: session.modelTurns, requestedModel: modelId, exitCode: result.exitCode };
  if (result.apiError === "max_output_tokens") {
    return Object.assign(new Error("Worker output reached the configured model output limit"), { ...base, code: "MODEL_OUTPUT_LIMIT", apiError: result.apiError });
  }
  if (result.apiError || session.results === 0) {
    const exited = `claude exited with code ${String(result.exitCode)} before a result`;
    const reason = result.apiError ?? (result.stderrTail ? `${exited}: ${result.stderrTail}` : exited);
    return Object.assign(new Error(`Worker model request failed: ${reason}`), { ...base, code: "WORKER_MODEL_ERROR", ...(result.apiError ? { apiError: result.apiError } : {}) });
  }
  return Object.assign(new Error(lastError?.message ?? `Worker Agent completed without calling ${resultTool.name}`), {
    ...base, code: lastError?.code ?? "WORKER_RESULT_MISSING", ...(lastError?.issues ? { issues: lastError.issues } : {}),
  });
}

function toWorkerUsage(result: ClaudeRunResult) {
  const promptTokens = result.usage.input + result.usage.cacheCreation + result.usage.cacheRead;
  return { promptTokens, completionTokens: result.usage.output, totalTokens: promptTokens + result.usage.output };
}

type WorkerRunSetup<T extends TSchema> = {
  readonly session: WorkerToolSession<T>;
  readonly modelId: string;
  readonly messages: ReadonlyArray<LLMMessage>;
  readonly options: WorkerAgentOptions & { readonly inputImages?: readonly ImageContent[] };
  readonly onTextDelta: (delta: string) => void;
};

/** Runs the child against a fresh tool server and returns its final result. */
async function runChild<T extends TSchema>(setup: WorkerRunSetup<T>, setKill: (kill: () => void) => void): Promise<ClaudeRunResult> {
  const { session, options } = setup;
  const server = await startToolServer({
    listTools: AsyncResource.bind(() => session.listTools()),
    callTool: AsyncResource.bind((name: string, args: unknown) => session.callTool(name, args)),
  });
  try {
    const system = [
      ...setup.messages.filter((message) => message.role === "system").map((message) => message.content),
      `Finish by calling ${session.resultTool.name} exactly once. Do not print the result as prose or JSON.`,
    ].join("\n\n");
    const prompt = toClaudePrompt(setup.messages.filter((message) => message.role !== "system"), options.inputImages);
    let run: ClaudeRun | undefined;
    run = startClaude({
      model: setup.modelId, systemPrompt: system, userContent: prompt.userContent, mcpUrl: server.url,
      allowedTools: session.listTools().map((tool) => tool.name),
      ...(options.maxTokens !== undefined ? { maxOutputTokens: options.maxTokens } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    }, {
      onAssistantBlock: (messageId, block) => session.onAssistantBlock(messageId, block),
      onTextDelta: setup.onTextDelta,
      onResult: (result) => onRunResult(session, () => run, result),
    });
    setKill(() => run?.kill());
    return await run.done;
  } finally {
    await server.close();
  }
}

/**
 * runWorkerAgentTool for claude-code clients: one `claude -p` child that calls
 * the result tool over a local MCP server; validate() runs unchanged.
 */
export async function runClaudeCodeWorkerTool<T extends TSchema>(
  client: LLMClient,
  modelId: string,
  messages: ReadonlyArray<LLMMessage>,
  resultTool: WorkerResultTool<T>,
  options: WorkerAgentOptions & { readonly inputImages?: readonly ImageContent[] } = {},
): Promise<Static<T>> {
  options.signal?.throwIfAborted();
  if (resultTool.supportingTools?.length) {
    throw coded(`Supporting tools are not yet available on the claude-code provider (${resultTool.name}).`, "CLAUDE_CODE_SUPPORTING_TOOLS_UNSUPPORTED");
  }
  let kill: () => void = () => undefined;
  const session = new WorkerToolSession(resultTool, resultTool.maxTurns ?? 3, () => kill());
  const call = new TextModelCall(beginAgentModelCall(), modelId, options.maxTokens ?? client.defaults.maxTokens);
  const attempt = call.start();
  const monitor = createStreamMonitor((progress) => {
    options.onStreamProgress?.(progress);
    recordExecutionEvidence("model-stream-progress", { resultTool: resultTool.name, ...progress });
  });
  try {
    const result = await runChild({ session, modelId, messages, options, onTextDelta: (delta) => monitor.onChunk(delta) }, (next) => { kill = next; });
    attempt.observeUsage("anthropic", result.rawUsage);
    options.signal?.throwIfAborted();
    if (!session.hasSubmitted) throw workerFailure(session, result, modelId);
    attempt.finish("done");
    call.finish("done");
    const usage = toWorkerUsage(result);
    if (usage.totalTokens > 0) options.onUsage?.(usage);
    return session.submitted as Static<T>;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    const failure = { code: typeof code === "string" ? code : error instanceof Error ? error.name : "Error" };
    attempt.finish("error", failure);
    call.finish("error", failure);
    throw error;
  } finally {
    monitor.stop();
  }
}
