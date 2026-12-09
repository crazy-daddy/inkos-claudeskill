// Per-command usage of `claude -p` runs (claude-code provider). Every run
// records one entry into the current scope: a Studio action's scope
// (runInClaudeUsageScope) or, outside one, the process scope that the CLI
// reports when it exits. Spec: .planning/specs/2026-12-08-claude-code-skills-design.md.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ClaudeUsage } from "./spawn.js";

export interface ClaudeRunLedgerEntry {
  readonly step: string;
  readonly model: string;
  readonly usage: ClaudeUsage;
  readonly ok: boolean;
  readonly apiError?: string;
  readonly longestSilenceMs: number;
}

export interface ClaudeModelUsage {
  steps: number;
  input: number;
  cacheCreation: number;
  cacheRead: number;
  output: number;
}

export interface ClaudeUsageSummary {
  steps: number;
  failedSteps: number;
  input: number;
  cacheCreation: number;
  cacheRead: number;
  output: number;
  byModel: Record<string, ClaudeModelUsage>;
  byStep: Record<string, { runs: number; longestSilenceMs: number }>;
}

export type ClaudeUsageRecord = { at: string; command: string; args: string[] } & ClaudeUsageSummary;

export const CLAUDE_CODE_USAGE_LOG = join(".inkos", "claude-code-usage.jsonl");

type Scope = { readonly runs: ClaudeRunLedgerEntry[]; open: boolean };

const storage = new AsyncLocalStorage<Scope>();
let processRuns: ClaudeRunLedgerEntry[] = [];

/** Adds a run to the current scope, or to the process scope when there is none (or it has closed). */
export function recordClaudeRun(entry: ClaudeRunLedgerEntry): void {
  const scope = storage.getStore();
  if (scope?.open) scope.runs.push(entry);
  else processRuns.push(entry);
}

/** `recordClaudeRun` bound to the current async context, for callbacks that run outside it. */
export function bindClaudeRunRecorder(): (entry: ClaudeRunLedgerEntry) => void {
  return AsyncLocalStorage.bind(recordClaudeRun);
}

function summarize(runs: ReadonlyArray<ClaudeRunLedgerEntry>): ClaudeUsageSummary | undefined {
  if (runs.length === 0) return undefined;
  const summary: ClaudeUsageSummary = {
    steps: 0, failedSteps: 0, input: 0, cacheCreation: 0, cacheRead: 0, output: 0, byModel: {}, byStep: {},
  };
  for (const run of runs) {
    summary.steps += 1;
    if (!run.ok) summary.failedSteps += 1;
    const model = summary.byModel[run.model] ??= { steps: 0, input: 0, cacheCreation: 0, cacheRead: 0, output: 0 };
    model.steps += 1;
    for (const key of ["input", "cacheCreation", "cacheRead", "output"] as const) {
      summary[key] += run.usage[key];
      model[key] += run.usage[key];
    }
    const step = summary.byStep[run.step] ??= { runs: 0, longestSilenceMs: 0 };
    step.runs += 1;
    step.longestSilenceMs = Math.max(step.longestSilenceMs, run.longestSilenceMs);
  }
  return summary;
}

/** The process scope's summary, emptying it; `undefined` when it holds no run. */
export function takeProcessClaudeUsage(): ClaudeUsageSummary | undefined {
  const runs = processRuns;
  processRuns = [];
  return summarize(runs);
}

/** Runs `fn` in a new scope and calls `onDone` once when it settles. */
export async function runInClaudeUsageScope<T>(
  fn: () => Promise<T>,
  onDone: (usage: ClaudeUsageSummary | undefined) => void,
): Promise<T> {
  const scope: Scope = { runs: [], open: true };
  try {
    return await storage.run(scope, fn);
  } finally {
    scope.open = false;
    onDone(summarize(scope.runs));
  }
}

export function claudeUsageRecord(
  summary: ClaudeUsageSummary,
  command: string,
  args: readonly string[],
  at: Date = new Date(),
): ClaudeUsageRecord {
  return { at: at.toISOString(), command, args: [...args], ...summary };
}

export function claudeUsageLine(summary: ClaudeUsageSummary): string {
  return `Claude Code usage: ${summary.steps} steps, input ${summary.input} tokens `
    + `(cache: ${summary.cacheCreation} written, ${summary.cacheRead} read), `
    + `output ${summary.output} tokens, ${summary.failedSteps} failed steps`;
}

/** Appends one JSON line to `<projectRoot>/.inkos/claude-code-usage.jsonl` (synchronous). */
export function appendClaudeUsageRecord(projectRoot: string, record: ClaudeUsageRecord): void {
  const path = join(projectRoot, CLAUDE_CODE_USAGE_LOG);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(record)}\n`);
}
