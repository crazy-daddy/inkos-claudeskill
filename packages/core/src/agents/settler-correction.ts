import type { Static } from "@sinclair/typebox";
import type { LLMMessage } from "../llm/provider.js";
import type { WorkerResultTool } from "../agent/worker-agent.js";
import type { BookConfig } from "../models/book.js";
import type { BookRules } from "../models/book-rules.js";
import type { RuntimeStateDelta } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { buildSettlementBaseline, buildSettlerSystemPrompt } from "./settler-prompts.js";
import {
  createSettlementTools,
  settlementDelta,
  SettlementSelectionSchema,
  type PreissuedReceipt,
  type SettlementChanges,
} from "./settler-tool.js";

/** Why a chapter's projection is corrected: a small revise, or a rejected validation. */
export type CorrectionTrigger =
  | { readonly kind: "revision"; readonly changedPassages: string }
  | { readonly kind: "validation"; readonly feedback: string };

export interface ChangedRange { readonly before: string; readonly after: string }

type SettlementResult = Static<typeof SettlementSelectionSchema>;
type Usage = { readonly promptTokens: number; readonly completionTokens: number; readonly totalTokens: number };

/** `BaseAgent.submitStructured`, bound to the agent, for the settlement result tool. */
export type StructuredSubmit = (
  messages: ReadonlyArray<LLMMessage>,
  resultTool: WorkerResultTool<typeof SettlementSelectionSchema>,
  options?: { readonly maxTokens?: number; readonly professionalGuidance?: boolean },
) => Promise<{ readonly result: SettlementResult; readonly usage: Usage }>;

export function renderChangedPassages(ranges: ReadonlyArray<ChangedRange>, language: "zh" | "en"): string {
  return ranges.map((range, index) => language === "en"
    ? `### Passage ${index + 1}\nBefore:\n${range.before}\nAfter:\n${range.after}`
    : `### 段落 ${index + 1}\n修改前：\n${range.before}\n修改后：\n${range.after}`).join("\n\n");
}

/**
 * The earlier projection as operations the settlement tools can pre-issue.
 * Hooks the earlier projection created are not in the baseline, so they
 * become new-hook candidates (or are dropped when new hooks are not allowed),
 * and transitions naming them are dropped.
 */
export function preissuedChanges(previous: RuntimeStateDelta, baseline: RuntimeStateSnapshot, allowNewHooks: boolean): SettlementChanges {
  const known = new Set(baseline.hooks.hooks.map((hook) => hook.hookId));
  const created = previous.hookOps.upsert.filter((hook) => !known.has(hook.hookId));
  // A candidate needs a payoff; a created hook always came from a candidate that had one.
  const createdCandidates = created
    .filter((hook) => hook.type.trim() && hook.expectedPayoff.trim())
    .map((hook) => ({ type: hook.type, expectedPayoff: hook.expectedPayoff, notes: hook.notes }));
  const knownIds = (ids: ReadonlyArray<string>) => ids.filter((id) => known.has(id));
  return {
    factOps: { upsert: [...previous.factOps.upsert], expire: [...previous.factOps.expire] },
    hookOps: {
      upsert: previous.hookOps.upsert.filter((hook) => known.has(hook.hookId)),
      mention: knownIds(previous.hookOps.mention),
      resolve: knownIds(previous.hookOps.resolve),
      defer: knownIds(previous.hookOps.defer),
    },
    newHookCandidates: allowNewHooks ? [...createdCandidates, ...previous.newHookCandidates] : [],
  };
}

export function buildCorrectionUserPrompt(params: {
  readonly chapterNumber: number;
  readonly title: string;
  readonly content: string;
  readonly baselineBlock: string;
  readonly receipts: ReadonlyArray<PreissuedReceipt>;
  readonly trigger: CorrectionTrigger;
  readonly language: "zh" | "en";
}): string {
  const en = params.language === "en";
  const trigger = params.trigger.kind === "revision"
    ? `## ${en ? "Changed passages" : "修改的段落"}\n${params.trigger.changedPassages}`
    : `## ${en ? "Reconciliation observations" : "状态对账观察"}\n${params.trigger.feedback}`;
  return [
    en ? `Correct the projection of Chapter ${params.chapterNumber} "${params.title}".` : `修正第${params.chapterNumber}章「${params.title}」的运行时 truth 投影。`,
    `\n## ${en ? "Chapter body" : "本章正文"}\n${params.content}`,
    params.baselineBlock,
    `\n\n## ${en ? "Previous projection of this chapter" : "本章此前的投影"}\nThese receipts are already recorded for this chapter. Keep each one that still holds; omit each one that is now wrong.`,
    ...params.receipts.map((receipt) => `\n${JSON.stringify(receipt)}`),
    `\n\n${trigger}`,
  ].join("");
}

/** The closing instruction; with no earlier changes there are no receipts to keep. */
function receiptInstruction(count: number): string {
  const keep = count === 0
    ? "This chapter's earlier projection recorded no changes. Record only new or corrected changes."
    : `Receipts 1–${count} are this chapter's earlier projection. Keep every receipt that still holds by listing its number in changeIds, leave out each one that is wrong, and record only new or corrected changes.`;
  return `${keep} Then submit the summary and the numbers of all changes to keep.`;
}

/**
 * Lean correction pass: the earlier projection is pre-issued as receipts
 * 1..n; the model keeps the ones that still hold and records only new or
 * corrected changes. No Selected Context and no chapter control block.
 */
export async function settleCorrection(params: {
  readonly submit: StructuredSubmit;
  readonly maxTokens: number;
  readonly book: BookConfig;
  readonly bookRules: BookRules | null;
  readonly language: "zh" | "en";
  readonly chapterNumber: number;
  readonly title: string;
  readonly content: string;
  readonly baselineSnapshot: RuntimeStateSnapshot;
  readonly allowNewHooks?: boolean;
  readonly previous: RuntimeStateDelta;
  readonly trigger: CorrectionTrigger;
}): Promise<{ settlement: { postSettlement: string; runtimeStateDelta: RuntimeStateDelta }; usage: Usage }> {
  const allowNewHooks = params.allowNewHooks ?? true;
  const baseline = buildSettlementBaseline(params.baselineSnapshot, params.chapterNumber, allowNewHooks);
  const knownHookIds = new Set(params.baselineSnapshot.hooks.hooks.map((hook) => hook.hookId));
  const settlement = createSettlementTools(knownHookIds, allowNewHooks, baseline.baselineFacts,
    preissuedChanges(params.previous, params.baselineSnapshot, allowNewHooks));
  const receipts = settlement.preissuedReceipts;
  let changes!: SettlementChanges;
  const { result, usage } = await params.submit(
    [
      { role: "system", content: buildSettlerSystemPrompt(params.book, params.bookRules, params.language) },
      { role: "user", content: buildCorrectionUserPrompt({ ...params, baselineBlock: baseline.text, receipts }) },
      { role: "system", content: receiptInstruction(receipts.length) },
    ],
    {
      name: "submit_runtime_state_delta",
      label: params.language === "en" ? "Submit runtime state delta" : "提交运行时状态变更",
      description: params.language === "en"
        ? "Submit only chapter-grounded incremental state changes. The host owns the chapter number."
        : "只提交正文有证据的增量状态变更；章节号由宿主持有。",
      parameters: SettlementSelectionSchema,
      maxTurns: 24,
      supportingTools: settlement.tools,
      validate: (value) => {
        changes = settlement.selectedChanges(value.changeIds);
        return value;
      },
    },
    { maxTokens: Math.min(16384, params.maxTokens), professionalGuidance: false },
  );
  return {
    settlement: { postSettlement: result.postSettlement, runtimeStateDelta: settlementDelta(params.chapterNumber, changes, result) },
    usage,
  };
}
