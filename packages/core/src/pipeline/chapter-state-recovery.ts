import type { Observation } from "../models/observation.js";
import type {
  ValidationResult,
} from "../agents/state-validator.js";
import type { StateValidatorAgent } from "../agents/state-validator.js";
import {withStateProjectionContext} from '../agents/state-validator.js';
import type {RuntimeStateSnapshot} from '../state/state-reducer.js';
import type { StateValidationAuthorityContext } from "../agents/state-validator.js";
import type { WriteChapterOutput } from "../agents/writer.js";
import type { WriterAgent } from "../agents/writer.js";
import type { Logger } from "../utils/logger.js";
import type { BookConfig } from "../models/book.js";
import type { ContextPackage } from "../models/input-governance.js";
import type { LengthLanguage } from "../utils/length-metrics.js";
import type { RuntimeStateDelta } from "../models/runtime-state.js";
import type { ReviseMode } from "../agents/reviser.js";
import { renderChangedPassages, type ChangedRange } from "../agents/settler-correction.js";
import { isDeepStrictEqual } from "node:util";
import { loadRuntimeStateSnapshotAtChapter } from "../state/runtime-state-store.js";
import { isActiveFact } from "../state/state-projections.js";
import { changedSourceRegion } from "../utils/source-text.js";
import { isStateValidationStopError } from "./state-validation-stop.js";
import { amendRepairDelta } from "./projection-amend.js";
import { correctionIdentity, type CorrectionTarget } from "./record-identity.js";

export interface SettlementRetryParams {
  readonly writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState" | "projectDelta">;
  readonly validator: Pick<StateValidatorAgent, "validate">;
  readonly book: BookConfig;
  readonly bookDir: string;
  readonly chapterNumber: number;
  /** The rejected projection's delta; the correction pass starts from it. */
  readonly failedDelta: RuntimeStateDelta;
  /** The rejected projection's snapshot (the re-check after a repair compares with it). */
  readonly failedSnapshot?: RuntimeStateSnapshot;
  readonly baselineChapter?: number;
  readonly allowNewHooks?: boolean;
  readonly title: string;
  readonly content: string;
  readonly reducedControlInput: {
    chapterIntent: string;
    contextPackage: ContextPackage;
  };
  readonly oldState: string;
  readonly oldHooks: string;
  readonly originalValidation: ValidationResult;
  readonly authorityContext?: StateValidationAuthorityContext;
  readonly previousProjection?: RuntimeStateSnapshot;
  readonly language: LengthLanguage;
  readonly logWarn?: (message: { zh: string; en: string }) => void;
  readonly logger?: Pick<Logger, "warn">;
  /** The operator's note for this chapter (`write sync --brief`); the full retry's settle reads it. */
  readonly operatorGuidance?: string;
}

export type SettlementRetryResult =
  | {
    readonly kind: "reconciled";
    readonly output: WriteChapterOutput;
    readonly validation: ValidationResult;
    /** The validation is the scoped re-check after the lean repair (it shows only what the repair touched). */
    readonly repairRecheck?: boolean;
  }
  | {
    readonly kind: "unresolved";
    readonly output: WriteChapterOutput;
    readonly validation: ValidationResult;
    readonly observations: ReadonlyArray<Observation>;
    readonly repairRecheck?: boolean;
  };

/**
 * Structured-output failures of a correction call. Only these fall back to
 * a full settle; usage limits, aborts and every other error surface.
 */
export const CORRECTION_FALLBACK_CODES: ReadonlySet<string> = new Set([
  "WORKER_SCHEMA_INVALID", "WORKER_DOMAIN_INVALID", "WORKER_RESULT_READBACK_REQUIRED",
  "WORKER_FINAL_SUBMISSION_REQUIRED", "WORKER_RESULT_MISSING", "MODEL_OUTPUT_LIMIT",
  "STATE_CHANGE_RECEIPT_UNKNOWN", "STATE_FACT_ID_UNKNOWN", "STATE_HOOK_ID_UNKNOWN",
]);

export function isCorrectionFallbackError(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" && CORRECTION_FALLBACK_CODES.has(code);
}

/**
 * One reconciliation: a lean correction pass from the failed delta, then,
 * when it does not validate or fails with a structured-output error, one
 * full settle with the feedback. At most three settles with the first
 * projection; a validator error on the correction is unresolved, as today.
 */
export async function reconcileChapterStateAfterReview(
  params: SettlementRetryParams,
): Promise<SettlementRetryResult> {
  params.logWarn?.({
    zh: `状态投影需要对账，正在仅重算第${params.chapterNumber}章结算层`,
    en: `State projection needs reconciliation; recalculating settlement for chapter ${params.chapterNumber}`,
  });
  const feedback = buildStateReconciliationFeedback(params.originalValidation.observations, params.language);
  const lean = await correctionAttempt(params, feedback);
  const corrected = lean && await amendedRepair(params, lean);
  if (corrected) {
    const repair = repairRecheck(params);
    const check = await validateRetry(params, corrected, repair);
    if (check.result.kind === "reconciled" || check.validatorFailed) return { ...check.result, repairRecheck: repair !== undefined };
  }
  params.logWarn?.({
    zh: `第${params.chapterNumber}章的精简修正未通过，改为完整结算`,
    en: `The lean correction for chapter ${params.chapterNumber} did not hold; running a full settlement`,
  });
  const retryOutput = await params.writer.settleChapterState({ ...retrySettleInput(params), validationFeedback: feedback });
  return (await validateRetry(params, retryOutput)).result;
}

function retrySettleInput(params: SettlementRetryParams) {
  return {
    book: params.book,
    bookDir: params.bookDir,
    chapterNumber: params.chapterNumber,
    title: params.title,
    content: params.content,
    allowReapply: true,
    baselineChapter: params.baselineChapter,
    baselineSnapshot: params.previousProjection,
    allowNewHooks: params.allowNewHooks,
    chapterIntent: params.reducedControlInput.chapterIntent,
    contextPackage: params.reducedControlInput.contextPackage,
    operatorGuidance: params.operatorGuidance,
  };
}

/**
 * The records the original validation corrected (its blocking corrections),
 * or undefined when one of them names no readable record: then the repair
 * cannot be scoped.
 */
function correctedTargets(validation: ValidationResult): CorrectionTarget[] | undefined {
  const targets: CorrectionTarget[] = [];
  for (const observation of validation.observations) {
    if (!observation.code.startsWith("state-reconciliation:")) continue;
    const target = correctionIdentity(observation);
    if (target === undefined) return undefined;
    targets.push(target);
  }
  return targets;
}

/**
 * The lean correction's output amended by record identity: only corrected
 * records take the repair's version (spec wave 2, Q13). The applied output
 * carries no settlement text or usage of its own (the call's usage is metered).
 * Every pipeline caller passes the baseline and the validator quotes each
 * target; without either, nothing tells an uncorrected record from an
 * addition, so the lean output applies as it is (today's behaviour).
 */
async function amendedRepair(params: SettlementRetryParams, lean: WriteChapterOutput): Promise<WriteChapterOutput> {
  const baseline = params.previousProjection;
  const corrected = correctedTargets(params.originalValidation);
  if (!baseline || !corrected) return lean;
  const delta = amendRepairDelta({ failed: params.failedDelta, repaired: lean.runtimeStateDelta, corrected, baseline });
  return params.writer.projectDelta(retrySettleInput(params), delta);
}

async function correctionAttempt(params: SettlementRetryParams, feedback: string): Promise<WriteChapterOutput | undefined> {
  try {
    return await params.writer.settleCorrectionState({
      ...retrySettleInput(params),
      previous: params.failedDelta,
      trigger: { kind: "validation", feedback },
    });
  } catch (error) {
    // Handles only CORRECTION_FALLBACK_CODES (WORKER_SCHEMA_INVALID, WORKER_DOMAIN_INVALID,
    // WORKER_RESULT_READBACK_REQUIRED, WORKER_FINAL_SUBMISSION_REQUIRED, WORKER_RESULT_MISSING,
    // MODEL_OUTPUT_LIMIT, STATE_CHANGE_RECEIPT_UNKNOWN, STATE_FACT_ID_UNKNOWN, STATE_HOOK_ID_UNKNOWN):
    // the caller runs one full settle instead. Every other error surfaces.
    if (!isCorrectionFallbackError(error)) throw error;
    params.logger?.warn(`Lean correction failed for chapter ${params.chapterNumber}: ${String(error)}`);
    return undefined;
  }
}

/**
 * The re-check context for the lean correction's output: the rejected
 * projection and the corrections the repair answered (spec wave 2, Q13).
 * The full retry is validated in full.
 */
function repairRecheck(params: SettlementRetryParams): NonNullable<StateValidationAuthorityContext["projection"]>["repair"] {
  if (!params.failedSnapshot) return undefined;
  return {
    rejected: params.failedSnapshot,
    corrections: params.originalValidation.observations.filter((o) => o.code.startsWith("state-reconciliation:")),
  };
}

async function validateRetry(
  params: SettlementRetryParams,
  retryOutput: WriteChapterOutput,
  repair?: NonNullable<StateValidationAuthorityContext["projection"]>["repair"],
): Promise<{ readonly result: SettlementRetryResult; readonly validatorFailed: boolean }> {
  let retryValidation: ValidationResult;
  try {
    retryValidation = await params.validator.validate(
      params.content,
      params.chapterNumber,
      params.oldState,
      retryOutput.updatedState,
      params.oldHooks,
      retryOutput.updatedHooks,
      params.language,
      withStateProjectionContext(params.authorityContext,params.previousProjection,retryOutput.runtimeStateSnapshot,repair),
    );
  } catch (error) {
    if (isStateValidationStopError(error)) throw error;
    const validation = unavailableStateValidation(error);
    return { validatorFailed: true, result: { kind: "unresolved", output: retryOutput, validation, observations: validation.observations } };
  }
  logRetryObservations(params, retryValidation);
  if (retryValidation.consistent && !retryValidation.reconciliationRequired) {
    return { validatorFailed: false, result: { kind: "reconciled", output: retryOutput, validation: retryValidation } };
  }
  return { validatorFailed: false, result: {
    kind: "unresolved",
    output: retryOutput,
    validation: retryValidation,
    observations: retryValidation.observations.length > 0
      ? retryValidation.observations
      : [unresolvedStateObservation(params.language)],
  } };
}

function logRetryObservations(params: SettlementRetryParams, retryValidation: ValidationResult): void {
  if (retryValidation.observations.length === 0) return;
  params.logWarn?.({
    zh: `状态校验重试后，第${params.chapterNumber}章仍有 ${retryValidation.observations.length} 条观察`,
    en: `State validation retry still reports ${retryValidation.observations.length} observation(s) for chapter ${params.chapterNumber}`,
  });
  for (const observation of retryValidation.observations) {
    params.logger?.warn(`  [${observation.code}] ${observation.summary}`);
  }
}

export function buildStateReconciliationFeedback(
  observations: ReadonlyArray<Observation>,
  language: LengthLanguage,
): string {
  const corrections=observations.filter(observation=>observation.assessment===undefined||observation.assessment==='issue');
  if (corrections.length === 0) {
    return language === "en"
      ? "The previous settlement contradicted the chapter text. Reconcile truth files strictly to the body."
      : "上一次状态结算与正文矛盾。请严格以正文为准修正 truth files。";
  }

  if (language === "en") {
    return [
      "The previous settlement needs reconciliation. Align these differences with the chapter body:",
      ...corrections.map((observation) => `- [${observation.code}] ${observation.summary}${observation.sourceRefs?.length?`\n${JSON.stringify({sourceRefs:observation.sourceRefs})}`:''}`),
    ].join("\n");
  }

  return [
    "上一次状态结算需要对账。请对照正文修正以下差异：",
    ...corrections.map((observation) => `- [${observation.code}] ${observation.summary}${observation.sourceRefs?.length?`\n${JSON.stringify({sourceRefs:observation.sourceRefs})}`:''}`),
  ].join("\n");
}

export function unavailableStateValidation(error: unknown): ValidationResult {
  const failureCode = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "STATE_VALIDATION_UNAVAILABLE";
  return {consistent:false,reconciliationRequired:true,failureCode,observations:[{
    code:"state-validation-unavailable",category:"execution",assessment:"unavailable",scope:"state-projection",
    summary:`State validation was unavailable: ${String(error)}`,evidence:[],
  }]};
}

export function unresolvedStateObservation(
  language: LengthLanguage,
): Observation {
  return {
    code: "state-validation",
    summary: language === "en"
      ? "State reconciliation remains unresolved after recalculation."
      : "状态结算重算后仍有未解决差异。",
    evidence: [],
  };
}

export interface RevisionSettleParams {
  readonly writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState" | "projectDelta">;
  readonly validator: Pick<StateValidatorAgent, "validate">;
  readonly book: BookConfig;
  readonly bookDir: string;
  readonly chapterNumber: number;
  readonly title: string;
  readonly storedContent: string;
  readonly revisedContent: string;
  readonly mode: ReviseMode;
  readonly changedRanges?: ReadonlyArray<ChangedRange>;
  readonly controlInput: { chapterIntent: string; contextPackage: ContextPackage };
  readonly baselineSnapshot: RuntimeStateSnapshot;
  readonly oldState: string;
  readonly oldHooks: string;
  readonly authorityContext?: StateValidationAuthorityContext;
  readonly language: LengthLanguage;
  readonly logger?: Pick<Logger, "warn">;
}

export interface RevisionSettleResult {
  readonly output: WriteChapterOutput;
  readonly validation: ValidationResult;
  readonly recovery?: SettlementRetryResult["kind"];
}

/**
 * This chapter's earlier projection, rebuilt from the stored snapshot at the
 * chapter and the baseline before it: new facts as upserts, facts the
 * chapter closed with no replacement as expires, changed or new hooks as
 * upserts. A hook withdrawn in this chapter carries only the withdrawal note,
 * so re-applying it does not repeat the baseline notes.
 */
export function previousDeltaFromSnapshots(baseline: RuntimeStateSnapshot, stored: RuntimeStateSnapshot, chapter: number): RuntimeStateDelta {
  const selector = (fact: { subject: string; predicate: string; object: string }) => ({ subject: fact.subject, predicate: fact.predicate, object: fact.object });
  const upsert = stored.currentState.facts.filter((fact) => fact.validFromChapter === chapter).map(selector);
  const replaced = new Set(upsert.map((fact) => `${fact.subject}\u0000${fact.predicate}`));
  const expire = stored.currentState.facts.filter((fact) => fact.validUntilChapter === chapter - 1
    && !replaced.has(`${fact.subject}\u0000${fact.predicate}`)
    && baseline.currentState.facts.some((twin) => twin.subject === fact.subject && twin.predicate === fact.predicate
      && twin.validFromChapter === fact.validFromChapter && isActiveFact(twin, chapter - 1))).map(selector);
  const hooks = stored.hooks.hooks.flatMap((hook) => {
    const before = baseline.hooks.hooks.find((candidate) => candidate.hookId === hook.hookId);
    if (before && isDeepStrictEqual(before, hook)) return [];
    if (before && before.status !== "superseded" && hook.status === "superseded") {
      const added = hook.notes.startsWith(before.notes) ? hook.notes.slice(before.notes.length).trim() : hook.notes;
      return [{ ...hook, notes: added }];
    }
    return [hook];
  });
  const summary = stored.chapterSummaries.rows.find((row) => row.chapter === chapter);
  return {
    chapter,
    factOps: { upsert, expire },
    hookOps: { upsert: hooks, mention: [], resolve: [], defer: [] },
    newHookCandidates: [],
    ...(summary ? { chapterSummary: summary } : {}),
  };
}

/**
 * The changed ranges of a small revise, or undefined when the revise must
 * re-project in full: rewrite and rework, no change, or changes covering more
 * than 30% of the stored chapter.
 */
export function leanRevisionRanges(params: {
  readonly mode: ReviseMode;
  readonly stored: string;
  readonly revised: string;
  readonly changedRanges?: ReadonlyArray<ChangedRange>;
}): ReadonlyArray<ChangedRange> | undefined {
  if (params.mode === "rewrite" || params.mode === "rework" || params.stored === params.revised) return undefined;
  const region = () => {
    const change = changedSourceRegion(params.stored, params.revised, Infinity);
    return [{ before: change.before.content, after: change.after.content }];
  };
  const ranges = params.changedRanges ?? region();
  const changed = ranges.reduce((total, range) => total + Math.max(range.before.length, range.after.length), 0);
  return changed > 0.3 * params.stored.length ? undefined : ranges;
}

/**
 * Settle a revised chapter's state. A small revise first runs the lean
 * correction pass from the stored chapter projection; when that is not
 * possible, fails with a structured-output error, or does not validate,
 * today's path runs: one full settle, validate, and the single
 * reconciliation retry.
 */
export async function settleRevisedChapter(params: RevisionSettleParams): Promise<RevisionSettleResult> {
  return await leanRevisionSettle(params) ?? fullRevisionSettle(params);
}

async function leanRevisionSettle(params: RevisionSettleParams): Promise<RevisionSettleResult | undefined> {
  const ranges = leanRevisionRanges({ mode: params.mode, stored: params.storedContent, revised: params.revisedContent, changedRanges: params.changedRanges });
  if (!ranges) return undefined;
  let stored: RuntimeStateSnapshot;
  try {
    stored = await loadRuntimeStateSnapshotAtChapter({ bookDir: params.bookDir, chapterNumber: params.chapterNumber, language: params.language });
  } catch (error) {
    // Spec Q14: a missing or incomplete stored snapshot of this chapter means today's full settle.
    params.logger?.warn(`No stored projection for chapter ${params.chapterNumber}; settling in full: ${String(error)}`);
    return undefined;
  }
  let output: WriteChapterOutput;
  try {
    output = await params.writer.settleCorrectionState({
      book: params.book,
      bookDir: params.bookDir,
      chapterNumber: params.chapterNumber,
      baselineChapter: params.chapterNumber - 1,
      title: params.title,
      content: params.revisedContent,
      chapterIntent: params.controlInput.chapterIntent,
      contextPackage: params.controlInput.contextPackage,
      previous: previousDeltaFromSnapshots(params.baselineSnapshot, stored, params.chapterNumber),
      trigger: { kind: "revision", changedPassages: renderChangedPassages(ranges, params.language) },
    });
  } catch (error) {
    // Handles only CORRECTION_FALLBACK_CODES (see correctionAttempt): today's full settle runs instead.
    if (!isCorrectionFallbackError(error)) throw error;
    params.logger?.warn(`Lean correction failed for chapter ${params.chapterNumber}: ${String(error)}`);
    return undefined;
  }
  const { validation, validatorFailed } = await validateRevision(params, output);
  // A validator error on the lean output applies it flagged, with no full settle (no extra calls).
  if (validatorFailed) return { output, validation, recovery: "unresolved" };
  return validation.consistent && !validation.reconciliationRequired ? { output, validation } : undefined;
}

async function fullRevisionSettle(params: RevisionSettleParams): Promise<RevisionSettleResult> {
  const baselineChapter = params.chapterNumber - 1;
  const output = await params.writer.settleChapterState({
    book: params.book,
    bookDir: params.bookDir,
    chapterNumber: params.chapterNumber,
    baselineChapter,
    title: params.title,
    content: params.revisedContent,
    chapterIntent: params.controlInput.chapterIntent,
    contextPackage: params.controlInput.contextPackage,
  });
  const { validation, validatorFailed } = await validateRevision(params, output);
  if (validatorFailed) return { output, validation, recovery: "unresolved" };
  if (validation.consistent && !validation.reconciliationRequired) return { output, validation };
  const recovery = await reconcileChapterStateAfterReview({
    writer: params.writer,
    validator: params.validator,
    book: params.book,
    bookDir: params.bookDir,
    chapterNumber: params.chapterNumber,
    baselineChapter,
    failedDelta: output.runtimeStateDelta,
    failedSnapshot: output.runtimeStateSnapshot,
    title: params.title,
    content: params.revisedContent,
    reducedControlInput: params.controlInput,
    oldState: params.oldState,
    oldHooks: params.oldHooks,
    originalValidation: validation,
    authorityContext: params.authorityContext,
    previousProjection: params.baselineSnapshot,
    language: params.language,
    logger: params.logger,
  });
  return { output: recovery.output, validation: recovery.validation, recovery: recovery.kind };
}

/** A stop error rethrows; any other validator error is an unavailable validation. */
async function validateRevision(
  params: RevisionSettleParams,
  output: WriteChapterOutput,
): Promise<{ readonly validation: ValidationResult; readonly validatorFailed: boolean }> {
  try {
    return { validation: await validateRevisionOnce(params, output), validatorFailed: false };
  } catch (error) {
    if (isStateValidationStopError(error)) throw error;
    params.logger?.warn(`State validation error for revised chapter ${params.chapterNumber}: ${String(error)}`);
    return { validation: unavailableStateValidation(error), validatorFailed: true };
  }
}

function validateRevisionOnce(params: RevisionSettleParams, output: WriteChapterOutput): Promise<ValidationResult> {
  return params.validator.validate(
    params.revisedContent,
    params.chapterNumber,
    params.oldState,
    output.updatedState,
    params.oldHooks,
    output.updatedHooks,
    params.language,
    withStateProjectionContext(params.authorityContext, params.baselineSnapshot, output.runtimeStateSnapshot),
  );
}
