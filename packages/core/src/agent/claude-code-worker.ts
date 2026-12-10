// Structured worker steps through `claude -p` (claude-code provider).
// runWorkerAgentTool dispatches here for claude-code clients. The Pi loop in
// worker-agent.ts is not changed (upstream mergeability); this file keeps its
// own copy of the worker-loop rules (spec decision 11, Q6a).
// Spec: .planning/specs/2026-12-08-claude-code-skills-design.md, "Structured path".
// Rules 1-3 and 5-9; supporting tools follow the Pi path's tool-list rules.
import { AsyncResource } from "node:async_hooks";
import { isDeepStrictEqual } from "node:util";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import type { ImageContent } from "@mariozechner/pi-ai";
import type { AgentTool, AgentToolResult } from "@mariozechner/pi-agent-core";
import { recordExecutionEvidence } from "../harness/execution-evidence.js";
import { beginAgentModelCall } from "../llm/agent-trajectory.js";
import {
  ESTIMATED_IMAGE_TOKENS,
  assertWithinContextWindow,
  createStreamActivityDeadline,
  createStreamMonitor,
  estimateTextTokens,
  type LLMClient,
  type LLMMessage,
} from "../llm/provider.js";
import { claudeCodeEffort, claudeCodeIdleTimeoutMs } from "../llm/claude-code/client.js";
import { CLAUDE_CODE_MAX_OUTPUT_TOKENS } from "../llm/claude-code/constants.js";
import { claudeCodeUsageLimitError, isClaudeCodeUsageLimit } from "../llm/claude-code/text-transport.js";
import { TextModelCall } from "../llm/text-call-evidence.js";
import { toClaudePrompt } from "../llm/claude-code/messages.js";
import { startToolServer, type McpCallResult, type McpContent, type McpTool } from "../llm/claude-code/mcp-server.js";
import { bareToolName, startClaude, type ClaudeRun, type ClaudeRunResult, type ClaudeUserBlock } from "../llm/claude-code/spawn.js";
import { decodeStructuredFields } from "./structured-arguments.js";
import { toolArgumentIssues } from "./tool-arguments.js";
import type { WorkerAgentOptions, WorkerResultTool } from "./worker-agent.js";

const RESULT_RECEIVED = "Structured result received by the host.";
const MATCH_WAIT_MS = 2_000;
const FIRST_EVENT_TIMEOUT_MS = 300_000;
// The Pi path's budget texts (worker-agent.ts:432-438).
const BUDGET_SENTENCE = "Complete the task within the response budget below. Batch independent supporting calls and leave a later response to read their results and submit the final tool. Do not claim incomplete work is complete.";
const COLLECT_INSTRUCTION = "Record the missing inputs using the supplied evidence. You may submit independent calls together. Do not invent evidence.";

type WorkerError = Error & { code?: string; issues?: ReturnType<typeof toolArgumentIssues> };
type PendingToolUse = { messageId: string; name: string; args: unknown };

/** What the Pi `streamFn` computes for one response (worker-agent.ts:421-430). */
export type TurnPlan = {
  readonly turn: number;
  readonly collect: boolean;
  readonly finalTurn: boolean;
  readonly pending?: { toolName: string; keys: readonly string[] };
};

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
  readonly turnPlans = new Map<number, TurnPlan & { allowed: readonly string[] }>();
  private lastList?: string;
  private callCount = 0;
  private readonly waiters = new Set<() => void>();
  /** Calls run one at a time, as the Pi path's sequential tool execution does. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly resultTool: WorkerResultTool<T>,
    readonly maxTurns: number,
    private readonly onExhausted: () => void,
    private readonly onListChanged: () => void = () => undefined,
  ) {}

  private get supportingTools(): ReadonlyArray<AgentTool> {
    return this.resultTool.supportingTools ?? [];
  }

  /** The Pi `streamFn` computation for response `turn` with the current pending inputs. */
  planFor(turn: number): TurnPlan {
    const pending = this.resultTool.pendingInputs?.();
    const remaining = this.maxTurns - turn;
    const collect = Boolean(turn > 1 && remaining > 0 && pending && pending.keys.length > 0 && remaining <= pending.keys.length + 1);
    const finalTurn = remaining === 0 || (!collect && this.resultTool.finalParameters !== undefined && turn > 1 && remaining === 1);
    return { turn, collect, finalTurn, ...(pending ? { pending } : {}) };
  }

  /** The tool list the Pi path would offer on response `turn`. */
  listFor(turn: number): McpTool[] {
    const { resultTool } = this;
    const result = (schema: TSchema): McpTool => ({ name: resultTool.name, description: resultTool.description, inputSchema: jsonSchema(schema) });
    const supporting = (tool: AgentTool): McpTool => ({ name: tool.name, description: tool.description, inputSchema: jsonSchema(tool.parameters) });
    if (!this.supportingTools.length) return [result(resultTool.parameters)];
    const plan = this.planFor(turn);
    if (plan.finalTurn) return [result(resultTool.finalParameters ? resultTool.finalParameters() : resultTool.parameters)];
    if (plan.collect) return this.supportingTools.filter((tool) => tool.name === plan.pending?.toolName).map(supporting);
    return [result(resultTool.parameters), ...this.supportingTools.map(supporting)];
  }

  /** Rule 4: the per-response budget parts for response `turn`, as Pi computes them. */
  budgetBlock(turn: number): string {
    const plan = this.planFor(turn);
    const { maxTurns, resultTool } = this;
    return [
      ...(plan.collect ? [JSON.stringify({ requiredInputs: plan.pending, instruction: COLLECT_INSTRUCTION })] : []),
      JSON.stringify({ workerBudget: { response: turn, maxResponses: maxTurns, remainingResponses: maxTurns - turn, finalTool: resultTool.name } }),
    ].join("\n\n");
  }

  get hasSupportingTools(): boolean {
    return this.supportingTools.length > 0;
  }

  /** Every tool the run may call; what is offered per response is listFor's. */
  permittedTools(): string[] {
    return [this.resultTool.name, ...this.supportingTools.map((tool) => tool.name)];
  }

  /** Re-pushes the list for response `turn` when it differs from the last one pushed or served. */
  checkListChanged(turn: number): void {
    const next = JSON.stringify(this.listFor(turn));
    if (next === this.lastList) return;
    this.lastList = next;
    this.onListChanged();
  }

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
    const plan = this.planFor(this.modelTurns);
    this.collect = plan.collect;
    this.finalTurn = plan.finalTurn;
    this.turnPlans.set(this.modelTurns, { ...plan, allowed: this.listFor(this.modelTurns).map((tool) => tool.name) });
  }

  /** Rule 2 (matching only): the response a `tools/call` belongs to. */
  async responseOf(name: string, args: unknown): Promise<number> {
    return (await this.matchCall(name, args)).turn;
  }

  private async matchCall(name: string, args: unknown): Promise<{ turn: number; messageId: string }> {
    const deadline = Date.now() + MATCH_WAIT_MS;
    for (;;) {
      const index = this.pendingToolUses.findIndex((use) => use.name === name && isDeepStrictEqual(use.args, args));
      if (index >= 0) {
        const [use] = this.pendingToolUses.splice(index, 1);
        return { turn: this.responseTurns.get(use!.messageId) ?? this.modelTurns, messageId: use!.messageId };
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
    return { turn: this.modelTurns, messageId: this.currentResponseId ?? "unmatched" };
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
    const match = this.matchCall(name, args);
    const next = this.queue.then(async () => {
      const { turn, messageId } = await match;
      const result = await this.answerCall(name, args, turn, messageId);
      this.checkListChanged(turn + 1);
      if (!this.hasSupportingTools) return result;
      return { ...result, content: [...result.content, { type: "text" as const, text: this.budgetBlock(turn + 1) }] };
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async answerCall(name: string, args: unknown, turn: number, messageId: string): Promise<McpCallResult> {
    if (this.exhausted && turn > this.maxTurns) return new Promise<McpCallResult>(() => undefined);
    if (this.hasSubmitted) {
      return textResult(errorText(coded("The final result is already recorded; later tool calls cannot change it.", "WORKER_RESULT_ALREADY_FINALIZED")), true);
    }
    const plan = this.turnPlans.get(turn);
    const supporting = this.supportingTools.find((tool) => tool.name === name);
    if (supporting && plan?.finalTurn) {
      this.lastValidationError = coded(`The last response must submit ${this.resultTool.name}.`, "WORKER_FINAL_SUBMISSION_REQUIRED");
      return textResult(errorText(this.lastValidationError), true);
    }
    const allowed = plan?.allowed ?? this.listFor(turn).map((tool) => tool.name);
    if (!allowed.includes(name)) {
      return textResult(JSON.stringify({ code: "WORKER_TOOL_UNAVAILABLE", tool: name, allowedTools: allowed }), true);
    }
    try {
      if (name === this.resultTool.name) return await this.submit(args, turn);
      return await this.runSupporting(supporting!, args, turn, messageId);
    } catch (error) {
      return textResult(errorText(error), true);
    }
  }

  private async runSupporting(tool: AgentTool, args: unknown, turn: number, messageId: string): Promise<McpCallResult> {
    const prepared = this.prepareArguments(tool.parameters, tool.name, args);
    this.callCount += 1;
    const result = await tool.execute(`${messageId}:${this.callCount}`, prepared as never);
    this.lastSupportingTurn = turn;
    return { content: toMcpContent(result) };
  }

  listTools(): McpTool[] {
    const list = this.listFor(this.modelTurns + 1);
    this.lastList = JSON.stringify(list);
    return list;
  }
}

/** pi-ai content blocks to MCP content: text to text, image to image. */
function toMcpContent(result: AgentToolResult<unknown>): McpContent[] {
  const content: McpContent[] = [];
  for (const block of result.content ?? []) {
    if (block.type === "text") content.push({ type: "text", text: block.text });
    else if (block.type === "image") content.push({ type: "image", data: block.data, mimeType: block.mimeType });
  }
  return content;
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
  session.checkListChanged(session.modelTurns + 1);
  current?.sendUser([
    { type: "text", text: repromptText(session.resultTool.name) },
    ...(session.hasSupportingTools ? [{ type: "text" as const, text: session.budgetBlock(session.modelTurns + 1) }] : []),
  ]);
}

function workerFailure<T extends TSchema>(session: WorkerToolSession<T>, result: ClaudeRunResult, modelId: string): Error {
  const { resultTool } = session;
  const lastError = session.lastValidationError;
  if (session.exhausted) {
    return Object.assign(new Error(lastError?.message ?? "The worker used its response budget without submitting the final result."), {
      code: lastError?.code ?? "WORKER_RESULT_MISSING", resultTool: resultTool.name, attempts: session.modelTurns,
      ...(lastError?.issues ? { issues: lastError.issues } : {}),
    });
  }
  const base = { resultTool: resultTool.name, attempts: session.modelTurns, requestedModel: modelId, exitCode: result.exitCode };
  // Deviation accepted by the operator (plan Rulings): a usage limit stops structured steps too.
  if (isClaudeCodeUsageLimit(result)) return claudeCodeUsageLimitError(result);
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

type WorkerOptions = WorkerAgentOptions & { readonly inputImages?: readonly ImageContent[] };

type WorkerRunSetup<T extends TSchema> = {
  readonly client: LLMClient;
  readonly session: WorkerToolSession<T>;
  readonly modelId: string;
  readonly messages: ReadonlyArray<LLMMessage>;
  readonly options: WorkerOptions;
  readonly onTextDelta: (delta: string) => void;
};

type RunHooks = { kill: () => void; notify: () => void; activity: () => void };
type WorkerPrompt = { readonly systemPrompt: string; readonly userContent: ClaudeUserBlock[] };

function workerPrompt<T extends TSchema>(session: WorkerToolSession<T>, messages: ReadonlyArray<LLMMessage>, options: WorkerOptions): WorkerPrompt {
  const systemPrompt = [
    ...messages.filter((message) => message.role === "system").map((message) => message.content),
    `Finish by calling ${session.resultTool.name} exactly once. Do not print the result as prose or JSON.`,
    ...(session.hasSupportingTools ? [BUDGET_SENTENCE, session.budgetBlock(1)] : []),
  ].join("\n\n");
  const prompt = toClaudePrompt(messages.filter((message) => message.role !== "system"), options.inputImages);
  return { systemPrompt, userContent: prompt.userContent };
}

/** Spec decision 11, Q5: the structured path checks the context window before spawning, as chatCompletion does. */
function assertPromptFits(client: LLMClient, modelId: string, prompt: WorkerPrompt, options: WorkerOptions): void {
  const textTokens = prompt.userContent.reduce((sum, block) => sum + (block.type === "text" ? estimateTextTokens(block.text) : 0), 0);
  const images = prompt.userContent.filter((block) => block.type === "image").length;
  assertWithinContextWindow({
    piModel: client._piModel!,
    model: modelId,
    estimatedInputTokens: estimateTextTokens(prompt.systemPrompt) + textTokens + ESTIMATED_IMAGE_TOKENS * images,
    reservedOutputTokens: options.maxTokens ?? client.defaults.maxTokens,
  });
}

/** The step's `--effort` (a role override's or `llm.effort`), when set. */
function effortOf(client: LLMClient): { effort?: string } {
  const effort = claudeCodeEffort(client.defaults.extra);
  return effort ? { effort } : {};
}

/** Runs the child against a fresh tool server and returns its final result. */
async function runChild<T extends TSchema>(
  setup: WorkerRunSetup<T>, prompt: WorkerPrompt, hooks: RunHooks, run: { maxOutputTokens?: number; signal: AbortSignal },
): Promise<ClaudeRunResult> {
  const { session } = setup;
  let child: ClaudeRun | undefined;
  const server = await startToolServer({
    listTools: AsyncResource.bind(() => session.listTools()),
    callTool: AsyncResource.bind((name: string, args: unknown) => {
      hooks.activity();
      return session.callTool(name, args).finally(() => hooks.activity());
    }),
    // Spec C2: once the final submit is accepted, end the child before its reply
    // is written, so it cannot make a closing request; the run is already done.
    afterCall: async () => { if (session.hasSubmitted) await child?.finish(); },
  });
  hooks.notify = () => server.notifyToolsChanged();
  try {
    child = startClaude({
      model: setup.modelId, systemPrompt: prompt.systemPrompt, userContent: prompt.userContent, mcpUrl: server.url,
      allowedTools: session.permittedTools(),
      ...(run.maxOutputTokens !== undefined ? { maxOutputTokens: run.maxOutputTokens } : {}),
      ...effortOf(setup.client),
      signal: run.signal,
    }, {
      onAssistantBlock: (messageId, block) => session.onAssistantBlock(messageId, block),
      onTextDelta: setup.onTextDelta,
      onResult: (result) => onRunResult(session, () => child, result),
      onLine: () => hooks.activity(),
    });
    hooks.kill = () => child?.kill();
    return await child.done;
  } finally {
    await server.close();
  }
}

/** One run with the idle kill (spec decision 11, Q5): silence past the claude-code idle limit kills the child. */
async function runAttempt<T extends TSchema>(setup: WorkerRunSetup<T>, hooks: RunHooks, maxOutputTokens: number | undefined): Promise<ClaudeRunResult> {
  const { client, session, options } = setup;
  const deadline = createStreamActivityDeadline(options.signal, { firstEventTimeoutMs: FIRST_EVENT_TIMEOUT_MS, idleTimeoutMs: claudeCodeIdleTimeoutMs(client) });
  hooks.activity = deadline.activity;
  const prompt = workerPrompt(session, setup.messages, options);
  let result: ClaudeRunResult;
  try {
    result = await runChild(setup, prompt, hooks, { ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}), signal: deadline.signal });
  } finally {
    deadline.stop();
  }
  const timeout = deadline.timeoutError();
  if (timeout) {
    throw Object.assign(new Error(timeout.message, { cause: timeout }), {
      code: "MODEL_STREAM_INACTIVITY", resultTool: session.resultTool.name, attempts: session.modelTurns,
    });
  }
  options.signal?.throwIfAborted();
  return result;
}

function sumUsage(runs: ReadonlyArray<ClaudeRunResult>) {
  return runs.map(toWorkerUsage).reduce((total, usage) => ({
    promptTokens: total.promptTokens + usage.promptTokens,
    completionTokens: total.completionTokens + usage.completionTokens,
    totalTokens: total.totalTokens + usage.totalTokens,
  }), { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
}

function failureFacts(error: unknown): { code: string } {
  const code = (error as { code?: unknown }).code;
  return { code: typeof code === "string" ? code : error instanceof Error ? error.name : "Error" };
}

/**
 * runWorkerAgentTool for claude-code clients: one `claude -p` child that calls
 * the result tool over a local MCP server; validate() runs unchanged. With
 * `recoverOutputLimit`, a capped run without a submission is run once more
 * with the output cap doubled (spec decision 11, Q4).
 */
export async function runClaudeCodeWorkerTool<T extends TSchema>(
  client: LLMClient,
  modelId: string,
  messages: ReadonlyArray<LLMMessage>,
  resultTool: WorkerResultTool<T>,
  options: WorkerOptions = {},
): Promise<Static<T>> {
  options.signal?.throwIfAborted();
  const call = new TextModelCall(beginAgentModelCall(), modelId, options.maxTokens ?? client.defaults.maxTokens);
  const monitor = createStreamMonitor((progress) => {
    options.onStreamProgress?.(progress);
    recordExecutionEvidence("model-stream-progress", { resultTool: resultTool.name, ...progress });
  });
  const runs: ClaudeRunResult[] = [];
  try {
    for (let pass = 0; ; pass += 1) {
      const hooks: RunHooks = { kill: () => undefined, notify: () => undefined, activity: () => undefined };
      const session = new WorkerToolSession(resultTool, resultTool.maxTurns ?? 3, () => hooks.kill(), () => hooks.notify());
      if (pass === 0) assertPromptFits(client, modelId, workerPrompt(session, messages, options), options);
      const attempt = call.start();
      const maxOutputTokens = pass === 0 ? options.maxTokens : Math.min(2 * (options.maxTokens ?? CLAUDE_CODE_MAX_OUTPUT_TOKENS), CLAUDE_CODE_MAX_OUTPUT_TOKENS);
      try {
        const result = await runAttempt({ client, session, modelId, messages, options, onTextDelta: (delta) => monitor.onChunk(delta) }, hooks, maxOutputTokens);
        attempt.observeUsage("anthropic", result.rawUsage);
        runs.push(result);
        if (session.hasSubmitted) {
          attempt.finish("done");
          call.finish("done");
          const usage = sumUsage(runs);
          if (usage.totalTokens > 0) options.onUsage?.(usage);
          return session.submitted as Static<T>;
        }
        const failure = workerFailure(session, result, modelId);
        if (pass > 0 || !options.recoverOutputLimit || result.apiError !== "max_output_tokens") throw failure;
        attempt.finish("error", failureFacts(failure));
      } catch (error) {
        attempt.finish("error", failureFacts(error));
        throw error;
      }
    }
  } catch (error) {
    call.finish("error", failureFacts(error));
    throw error;
  } finally {
    monitor.stop();
  }
}
