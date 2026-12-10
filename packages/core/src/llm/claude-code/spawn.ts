// Spawning `claude -p` as InkOS's model (claude-code provider).
// Ported from .planning/spikes/claude-p-mcp/spike.mjs (resolveBin/runChild),
// which ran against the real CLI. Spec: .planning/specs/
// 2026-12-08-claude-code-skills-design.md, "spawn.ts".
import { spawn, execFile, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { LLMProviderRequestError } from "../provider.js";
import { claudeSessionHome } from "./session-home.js";
import { bindClaudeRunRecorder, type ClaudeRunLedgerEntry } from "./usage-ledger.js";

export const CLAUDE_MCP_SERVER_NAME = "inkos";
const TOOL_PREFIX = `mcp__${CLAUDE_MCP_SERVER_NAME}__`;
const STRIPPED_ENV = [
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
] as const;

export type ClaudeUserBlock =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly source: { readonly type: "base64"; readonly media_type: string; readonly data: string } };

export interface ClaudeRunInput {
  readonly model: string;
  readonly systemPrompt: string;
  readonly userContent: ReadonlyArray<ClaudeUserBlock>;
  readonly mcpUrl?: string;
  readonly allowedTools?: ReadonlyArray<string>;
  readonly maxOutputTokens?: number;
  /** `claude --effort` level; absent: the CLI's default. */
  readonly effort?: string;
  readonly signal?: AbortSignal;
}

export interface ClaudeRunEvents {
  onAssistantBlock?(messageId: string, block: unknown, usage?: unknown): void;
  onTextDelta?(delta: string): void;
  onResult?(result: ClaudeRunResult): void;
  onLine?(): void;
}

export interface ClaudeUsage {
  readonly input: number;
  readonly cacheCreation: number;
  readonly cacheRead: number;
  readonly output: number;
}

export interface ClaudeRunResult {
  readonly text: string;
  readonly usage: ClaudeUsage;
  readonly rawUsage?: Record<string, unknown>;
  readonly isError: boolean;
  readonly apiError?: string;
  /** The last result event's `api_error_status`, when a number. */
  readonly apiErrorStatus?: number;
  /** The last result event's `result` field, when a string (e.g. a usage-limit message). */
  readonly resultText?: string;
  readonly exitCode: number | null;
  readonly sessionId?: string;
  /** Last few KB of the child's stderr, when the run failed. */
  readonly stderrTail?: string;
}

export interface ClaudeRun {
  sendUser(blocks: ReadonlyArray<ClaudeUserBlock>): void;
  end(): void;
  kill(): void;
  /**
   * Ends the child after an accepted final submit: the run counts as done, not
   * killed. Resolves once the child is ended (after the open message's final
   * usage arrived, or FINISH_USAGE_WAIT_MS passed).
   */
  finish(): Promise<void>;
  readonly done: Promise<ClaudeRunResult>;
}

export interface ClaudeBin {
  readonly command: string;
  readonly prefixArgs: string[];
  /** Windows only: the bin is a shim that must run through the shell. */
  readonly shell?: boolean;
}

/** Strips the MCP server prefix the CLI prints on tool_use blocks. */
export function bareToolName(name: string): string {
  return name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;
}

/** The .js/.mjs path an npm `%~dp0\…` .cmd shim points at. */
export function parseCmdShim(text: string, shimDir: string): string | undefined {
  const match = /%~?dp0%?\\([^"\s]*?\.m?js)\b/i.exec(text);
  if (!match) return undefined;
  return process.platform === "win32" ? win32.join(shimDir, match[1]!) : posix.join(shimDir, match[1]!);
}

/** Looks `claude` up on PATH. No env override: production has no test-binary switch. */
export function resolveClaudeBin(): ClaudeBin {
  if (process.platform !== "win32") return { command: "claude", prefixArgs: [] };
  let hits: string[];
  try {
    hits = execFileSync("where", ["claude"], { encoding: "utf8", windowsHide: true }).split(/\r?\n/).filter(Boolean);
  } catch {
    return { command: "claude", prefixArgs: [], shell: true };
  }
  const exe = hits.find((hit) => /\.exe$/i.test(hit));
  if (exe) return { command: exe, prefixArgs: [] };
  const shim = hits.find((hit) => /\.cmd$/i.test(hit));
  if (!shim) return { command: hits[0] ?? "claude", prefixArgs: [], shell: true };
  const script = parseCmdShim(readFileSync(shim, "utf8"), win32.dirname(shim));
  if (script && existsSync(script)) return { command: process.execPath, prefixArgs: [script] };
  return { command: shim, prefixArgs: [], shell: true };
}

function claudeArgs(input: ClaudeRunInput, mcpConfigArg: string | undefined, persist: boolean, systemPromptFile: string): string[] {
  const args = [
    "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--input-format", "stream-json", "--model", input.model, "--system-prompt-file", systemPromptFile,
    "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
    ...(persist ? [] : ["--no-session-persistence"]),
    ...(input.effort ? ["--effort", input.effort] : []),
  ];
  if (mcpConfigArg !== undefined) {
    args.push("--mcp-config", mcpConfigArg);
    args.push("--allowedTools", (input.allowedTools ?? []).map((name) => `${TOOL_PREFIX}${name}`).join(","));
  }
  return args;
}

const CACHE_TIER_ENV = ["CLAUDE_CODE_PROMPT_CACHE_TTL", "FORCE_PROMPT_CACHING_5M", "ENABLE_PROMPT_CACHING_1H"] as const;

export function childEnv(maxOutputTokens: number | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of STRIPPED_ENV) delete env[key];
  if (maxOutputTokens !== undefined) env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(maxOutputTokens);
  // Spec C1: cache writes on the five-minute tier (Claude Code >= 2.1.242 reads this
  // variable), unless the user chose a tier through any of the three settings.
  if (!CACHE_TIER_ENV.some((key) => process.env[key])) env.CLAUDE_CODE_PROMPT_CACHE_TTL = "5m";
  return env;
}

/**
 * A `.cmd` shim run through the shell would cut an argument at its first
 * newline, so a multi-line prompt would be sent truncated. Refuse instead.
 */
export function assertShellSafeArgs(args: ReadonlyArray<string>): void {
  if (!args.some((arg) => /[\r\n]/.test(arg))) return;
  throw new LLMProviderRequestError(
    "CLAUDE_CODE_ERROR",
    "`claude` resolved to a .cmd shim that InkOS cannot run without a shell, and a shell would cut the multi-line prompt "
      + "at its first line. Install Claude Code's native build (claude.exe) or put the npm package's cli.js shim on PATH.",
    undefined,
  );
}

const winQuote = (arg: string): string => (arg === ""
  ? '""'
  : /[\s"&|<>^()%!]/.test(arg) ? `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"` : arg);

function spawnChild(bin: ClaudeBin, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const full = [...bin.prefixArgs, ...args];
  if (bin.shell) {
    return spawn([winQuote(bin.command), ...full.map(winQuote)].join(" "), { cwd, env, shell: true, windowsHide: true });
  }
  return spawn(bin.command, full, { cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
}

function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid !== undefined) {
    try { execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }); return; } catch { /* fall through */ }
  }
  child.kill("SIGKILL");
}

const ZERO_USAGE: ClaudeUsage = { input: 0, cacheCreation: 0, cacheRead: 0, output: 0 };

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function usageFrom(raw: unknown): ClaudeUsage {
  const usage = (raw ?? {}) as Record<string, unknown>;
  return {
    input: num(usage.input_tokens),
    cacheCreation: num(usage.cache_creation_input_tokens),
    cacheRead: num(usage.cache_read_input_tokens),
    output: num(usage.output_tokens),
  };
}

function addUsage(a: ClaudeUsage, b: ClaudeUsage): ClaudeUsage {
  return { input: a.input + b.input, cacheCreation: a.cacheCreation + b.cacheCreation, cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output };
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Adds numbers key by key, nested objects too (the `cache_creation` tier breakdown); other values take the latest. */
function addRawUsage(sum: Record<string, unknown> | undefined, raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return sum;
  if (!sum) return { ...raw };
  const next = { ...sum };
  for (const [key, value] of Object.entries(raw)) {
    const prior = next[key];
    if (typeof value === "number" && typeof prior === "number") next[key] = prior + value;
    else if (isRecord(value) && isRecord(prior)) next[key] = addRawUsage(prior, value);
    else next[key] = value;
  }
  return next;
}

/** How long finish() waits for the open message's message_delta (its final output count) before it ends the child anyway. */
export const FINISH_USAGE_WAIT_MS = 1500;

/** Stream-json state of one `claude -p` child: text, usage and results. */
class ClaudeStreamState {
  text = "";
  sessionId?: string;
  results = 0;
  resultUsage: ClaudeUsage = ZERO_USAGE;
  rawUsage?: Record<string, unknown>;
  last?: { isError: boolean; apiError?: string; apiErrorStatus?: number; resultText?: string };
  readonly messageUsage = new Map<string, ClaudeUsage>();
  readonly messageRawUsage = new Map<string, Record<string, unknown>>();
  /** The message the API is streaming now (from its message_start partial event). */
  openMessage?: string;
  /** Messages whose message_delta arrived: their usage is final. */
  readonly finalUsage = new Set<string>();
  /** Called when the open message's usage becomes final. */
  onFinalUsage?: () => void;

  /**
   * Partial events: an assistant line carries the usage of its message_start
   * (output counted at that moment, a few tokens); the message's message_delta
   * carries its final usage. A run that ends with a result line takes its usage
   * from that line; one ended after its final submit has no result, so it needs these.
   */
  streamEvent(inner: Record<string, unknown>): void {
    if (inner.type === "message_start") {
      const message = (inner.message ?? {}) as { id?: string; usage?: unknown };
      if (typeof message.id !== "string") return;
      this.openMessage = message.id;
      if (isRecord(message.usage) && !this.messageUsage.has(message.id)) {
        this.messageUsage.set(message.id, usageFrom(message.usage));
        this.messageRawUsage.set(message.id, message.usage);
      }
      return;
    }
    if (inner.type !== "message_delta" || this.openMessage === undefined || !isRecord(inner.usage)) return;
    const id = this.openMessage;
    // message_delta usage counts are cumulative for the message: they replace, not add.
    const raw = { ...(this.messageRawUsage.get(id) ?? {}), ...inner.usage };
    this.messageRawUsage.set(id, raw);
    this.messageUsage.set(id, usageFrom(raw));
    this.finalUsage.add(id);
    this.onFinalUsage?.();
  }

  /** True when a message is open and its final usage has not arrived yet. */
  awaitingFinalUsage(): boolean {
    return this.openMessage !== undefined && !this.finalUsage.has(this.openMessage);
  }

  assistant(event: Record<string, unknown>, events: ClaudeRunEvents): void {
    const message = (event.message ?? {}) as { id?: string; content?: unknown[]; usage?: unknown };
    const id = message.id ?? "";
    if (message.usage && !this.finalUsage.has(id)) {
      this.messageUsage.set(id, usageFrom(message.usage));
      if (typeof message.usage === "object") this.messageRawUsage.set(id, message.usage as Record<string, unknown>);
    }
    for (const block of message.content ?? []) {
      const typed = block as { type?: string; text?: string };
      if (typed.type === "text" && typeof typed.text === "string") this.text += typed.text;
      events.onAssistantBlock?.(id, block, message.usage);
    }
  }

  result(event: Record<string, unknown>, exitCode: number | null): ClaudeRunResult {
    this.results += 1;
    this.resultUsage = addUsage(this.resultUsage, usageFrom(event.usage));
    this.rawUsage = addRawUsage(this.rawUsage, event.usage);
    const apiError = typeof event.api_error === "string" ? event.api_error : undefined;
    this.last = {
      isError: event.is_error === true,
      ...(apiError ? { apiError } : {}),
      ...(typeof event.api_error_status === "number" ? { apiErrorStatus: event.api_error_status } : {}),
      ...(typeof event.result === "string" ? { resultText: event.result } : {}),
    };
    return this.snapshot(exitCode);
  }

  /**
   * A run without a result line (ended after its final submit, or cut off)
   * reports the per-message-id sum of the assistant usage; a finished one
   * also sums each message's raw usage, cache tiers included.
   */
  snapshot(exitCode: number | null, failed = false, finished = false): ClaudeRunResult {
    const usage = this.results > 0
      ? this.resultUsage
      : [...this.messageUsage.values()].reduce(addUsage, ZERO_USAGE);
    const rawUsage = this.results > 0 ? this.rawUsage
      : finished ? [...this.messageRawUsage.values()].reduce<Record<string, unknown> | undefined>(addRawUsage, undefined) : undefined;
    const finishedClean = finished && this.results === 0;
    return {
      text: this.text,
      usage,
      ...(rawUsage ? { rawUsage } : {}),
      isError: failed || (!finishedClean && (!this.last || this.last.isError)),
      ...(this.last?.apiError ? { apiError: this.last.apiError } : {}),
      ...(this.last?.apiErrorStatus !== undefined ? { apiErrorStatus: this.last.apiErrorStatus } : {}),
      ...(this.last?.resultText !== undefined ? { resultText: this.last.resultText } : {}),
      exitCode,
      ...(this.sessionId ? { sessionId: this.sessionId } : {}),
    };
  }
}

function userLine(blocks: ReadonlyArray<ClaudeUserBlock>): string {
  return `${JSON.stringify({ type: "user", message: { role: "user", content: blocks } })}\n`;
}

function notSubscription(source: unknown): LLMProviderRequestError {
  return new LLMProviderRequestError(
    "CLAUDE_CODE_NOT_SUBSCRIPTION",
    `CLAUDE_CODE_NOT_SUBSCRIPTION: claude reported apiKeySource "${String(source)}", not the Claude subscription login ("none"). `
      + `InkOS stopped the run before its reply. Remove ${String(source)} `
      + "from the environment Claude Code reads, or log in with `claude` using your subscription.",
    undefined,
  );
}

/**
 * `claude auth status` (no model call) must report the claude.ai subscription
 * login before any prompt is sent. The CLI prints `system:init` only after it
 * reads the first prompt, so the init check alone would come too late.
 */
export function checkSubscriptionLogin(): Promise<void> {
  const bin = resolveClaudeBin();
  return new Promise((resolve, reject) => {
    execFile(bin.command, [...bin.prefixArgs, "auth", "status"], {
      env: childEnv(undefined), shell: bin.shell, timeout: 30_000, windowsHide: true,
    }, (error, stdout) => {
      if (error && !String(stdout).trim()) {
        reject(new LLMProviderRequestError("CLAUDE_CODE_ERROR", `Could not run claude auth status: ${error.message}`, error));
        return;
      }
      let status: { loggedIn?: unknown; authMethod?: unknown; apiProvider?: unknown } = {};
      try {
        status = JSON.parse(String(stdout)) as typeof status;
      } catch {
        // not JSON: treated as an unknown login below, so nothing is sent
      }
      if (status.loggedIn === true && status.authMethod === "claude.ai" && status.apiProvider === "firstParty") resolve();
      else reject(notSubscriptionLogin(status.authMethod, status.apiProvider));
    });
  });
}

function notSubscriptionLogin(method: unknown, provider: unknown): LLMProviderRequestError {
  return new LLMProviderRequestError(
    "CLAUDE_CODE_NOT_SUBSCRIPTION",
    `CLAUDE_CODE_NOT_SUBSCRIPTION: claude auth status reports authMethod "${String(method)}" (apiProvider "${String(provider)}"), `
      + "not the Claude subscription login (\"claude.ai\"). InkOS stopped before sending a prompt so nothing is billed "
      + "to an API account. Log in with `claude` using your subscription.",
    undefined,
  );
}

type RunControl = {
  readonly child: ChildProcess;
  readonly state: ClaudeStreamState;
  readonly events: ClaudeRunEvents;
  readonly input: ClaudeRunInput;
  guardError?: Error;
  killed: boolean;
  /** Ended by finish() after an accepted final submit. */
  finished: boolean;
  readonly record: (entry: ClaudeRunLedgerEntry) => void;
  lastLineAt: number;
  longestSilenceMs: number;
};

/** Updates the longest gap between stdout lines (from spawn to the first line, and to the close). */
function markActivity(control: RunControl): void {
  const now = Date.now();
  control.longestSilenceMs = Math.max(control.longestSilenceMs, now - control.lastLineAt);
  control.lastLineAt = now;
}

function recordRun(control: RunControl, usage: ClaudeRunResult["usage"], ok: boolean, apiError: string | undefined): void {
  markActivity(control);
  const step = control.input.allowedTools?.[0];
  control.record({
    step: step === undefined ? "text" : bareToolName(step),
    model: control.input.model,
    usage,
    ok,
    ...(apiError ? { apiError } : {}),
    longestSilenceMs: control.longestSilenceMs,
  });
}

/**
 * Spec C2: after an accepted final submit, end the child before the tool
 * result is written (the tool server awaits this first), so it cannot make
 * another request: the real CLI starts its next request right after it takes
 * a result. The run counts as done, not killed.
 *
 * The submit's message is usually still open then: the CLI runs a tool as
 * soon as its block is complete, before the API's message_delta with the
 * message's final output count. The child cannot act while its tool call is
 * unanswered, so wait for that count (at most FINISH_USAGE_WAIT_MS) first.
 */
function requestFinish(control: RunControl): Promise<void> {
  const { state } = control;
  if (control.finished || !state.awaitingFinalUsage()) {
    endFinished(control);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      state.onFinalUsage = undefined;
      control.child.off("close", end);
      endFinished(control);
      resolve();
    };
    const timer = setTimeout(end, FINISH_USAGE_WAIT_MS);
    state.onFinalUsage = () => { if (!state.awaitingFinalUsage()) end(); };
    control.child.once("close", end);
  });
}

function endFinished(control: RunControl): void {
  if (control.finished) return;
  control.finished = true;
  killTree(control.child);
}

function handleEvent(control: RunControl, event: Record<string, unknown>): void {
  const { state, events } = control;
  if (typeof event.session_id === "string") state.sessionId = event.session_id;
  if (event.type === "system" && event.subtype === "init") {
    // Second check, after the login check: stop the run if this child uses a key anyway.
    if (event.apiKeySource !== "none") {
      control.guardError = notSubscription(event.apiKeySource);
      control.killed = true;
      killTree(control.child);
    }
    return;
  }
  if (event.type === "stream_event") {
    if (isRecord(event.event)) state.streamEvent(event.event);
    const delta = (event.event as { delta?: { type?: string; text?: string } } | undefined)?.delta;
    if (delta?.type === "text_delta" && typeof delta.text === "string") events.onTextDelta?.(delta.text);
    return;
  }
  if (event.type === "assistant") return state.assistant(event, events);
  if (event.type === "result") events.onResult?.(state.result(event, null));
}

function attachStdout(control: RunControl): void {
  let buffer = "";
  const flush = (line: string) => {
    // A finished run's outcome is fixed: lines the child wrote before the kill landed are ignored.
    if (!line.trim() || control.finished) return;
    markActivity(control);
    control.events.onLine?.();
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      // Not a stream-json event (e.g. a CLI warning line): it still counted as
      // activity above; the run's outcome comes from the result event or exit.
      return;
    }
    if (event && typeof event === "object" && !control.guardError) handleEvent(control, event as Record<string, unknown>);
  };
  control.child.stdout?.setEncoding("utf8");
  control.child.stdout?.on("data", (chunk: string) => {
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      flush(line);
    }
  });
  control.child.stdout?.on("end", () => { flush(buffer); buffer = ""; });
}

function settle(control: RunControl, scratch: string, signal: AbortSignal | undefined, onAbort: () => void): Promise<ClaudeRunResult> {
  return new Promise((resolve, reject) => {
    let stderr = "";
    control.child.stderr?.setEncoding("utf8");
    control.child.stderr?.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4096); });
    control.child.on("error", (error) => {
      control.guardError ??= new LLMProviderRequestError("CLAUDE_CODE_ERROR", `Could not start claude: ${error.message}`, error);
    });
    control.child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      rmSync(scratch, { recursive: true, force: true });
      const failed = Boolean(control.guardError) || ((control.killed || code !== 0) && !control.finished);
      const result = control.state.snapshot(code, failed, control.finished);
      recordRun(control, result.usage, !result.isError, result.apiError);
      if (control.guardError) return reject(control.guardError);
      resolve(result.isError && stderr.trim() ? { ...result, stderrTail: stderr.trim() } : result);
    });
  });
}

function refusedRun(error: unknown): ClaudeRun {
  const done = Promise.reject(error);
  done.catch(() => undefined); // the caller awaits `done`; avoid an unhandled rejection before it does
  return { sendUser: () => undefined, end: () => undefined, kill: () => undefined, finish: () => Promise.resolve(), done };
}

const ZERO_RUN: ClaudeRunResult = { text: "", usage: ZERO_USAGE, isError: true, exitCode: null };

/**
 * Starts one `claude -p` run once `checkSubscriptionLogin` passes. The user
 * line goes out at spawn; system:init's apiKeySource is checked again then.
 */
export function startClaude(input: ClaudeRunInput, events: ClaudeRunEvents): ClaudeRun {
  const record = bindClaudeRunRecorder();
  const step = input.allowedTools?.[0] === undefined ? "text" : bareToolName(input.allowedTools[0]);
  const queued: Array<(run: ClaudeRun) => unknown> = [];
  let live: ClaudeRun | undefined;
  let killed = false;
  const later = (action: (run: ClaudeRun) => unknown) => { if (live) action(live); else queued.push(action); };
  const done = checkSubscriptionLogin().then(() => {
    if (killed || input.signal?.aborted) {
      record({ step, model: input.model, usage: ZERO_USAGE, ok: false, longestSilenceMs: 0 });
      return ZERO_RUN;
    }
    live = spawnRun(input, events, record);
    for (const action of queued.splice(0)) action(live);
    return live.done;
  }, (error: unknown) => {
    const code = error instanceof LLMProviderRequestError ? error.code : undefined;
    record({ step, model: input.model, usage: ZERO_USAGE, ok: false, ...(code ? { apiError: code } : {}), longestSilenceMs: 0 });
    throw error;
  });
  done.catch(() => undefined); // the caller awaits `done`; avoid an unhandled rejection before it does
  return {
    sendUser: (blocks) => later((run) => run.sendUser(blocks)),
    end: () => later((run) => run.end()),
    kill: () => { killed = true; live?.kill(); },
    finish: () => live ? live.finish() : new Promise<void>((resolve) => later((run) => run.finish().then(resolve))),
    done,
  };
}

function spawnRun(input: ClaudeRunInput, events: ClaudeRunEvents, record: (entry: ClaudeRunLedgerEntry) => void): ClaudeRun {
  const bin = resolveClaudeBin();
  // The temp folder holds this run's MCP config and system prompt files and is removed at close;
  // with persistence on, the run starts in its book's fixed folder instead.
  const scratch = mkdtempSync(join(tmpdir(), "inkos-claude-"));
  const sessionHome = claudeSessionHome();
  const cwd = sessionHome ?? scratch;
  let mcpConfigArg: string | undefined;
  if (input.mcpUrl !== undefined) {
    const config = JSON.stringify({ mcpServers: { [CLAUDE_MCP_SERVER_NAME]: { type: "http", url: input.mcpUrl } } });
    if (bin.shell) {
      mcpConfigArg = join(scratch, "inkos-mcp.json");
      writeFileSync(mcpConfigArg, config);
    } else mcpConfigArg = config;
  }
  // The system prompt goes in a file: the cache spike's hits came from a system-prompt file.
  const systemPromptFile = join(scratch, "system-prompt.txt");
  writeFileSync(systemPromptFile, input.systemPrompt);
  const args = claudeArgs(input, mcpConfigArg, sessionHome !== undefined, systemPromptFile);
  if (bin.shell) {
    try {
      assertShellSafeArgs([...bin.prefixArgs, ...args]);
    } catch (error) {
      rmSync(scratch, { recursive: true, force: true });
      return refusedRun(error);
    }
  }
  const child = spawnChild(bin, args, cwd, childEnv(input.maxOutputTokens));
  child.stdin?.on("error", () => { /* child gone; close reports it */ });
  const control: RunControl = {
    child, state: new ClaudeStreamState(), events, input, killed: false, finished: false,
    record, lastLineAt: Date.now(), longestSilenceMs: 0,
  };
  const kill = () => { control.killed = true; killTree(child); };
  attachStdout(control);
  child.stdin?.write(userLine(input.userContent));
  const done = settle(control, scratch, input.signal, kill);
  if (input.signal?.aborted) kill();
  else input.signal?.addEventListener("abort", kill, { once: true });
  return {
    sendUser: (blocks) => { if (child.stdin?.writable) child.stdin.write(userLine(blocks)); },
    end: () => { child.stdin?.end(); },
    kill,
    finish: () => requestFinish(control),
    done,
  };
}

/** One-shot run: ends stdin on the first result and returns the run's result. */
export function runClaude(input: ClaudeRunInput, events: ClaudeRunEvents = {}): Promise<ClaudeRunResult> {
  let run: ClaudeRun | undefined;
  let ended = false;
  run = startClaude(input, {
    ...events,
    onResult: (result) => {
      events.onResult?.(result);
      ended = true;
      run?.end();
    },
  });
  if (ended) run.end();
  return run.done;
}
