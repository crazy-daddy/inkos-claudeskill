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
import type { ChangedRange } from "../agents/settler-correction.js";

export interface SettlementRetryParams {
  readonly writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState">;
  readonly validator: Pick<StateValidatorAgent, "validate">;
  readonly book: BookConfig;
  readonly bookDir: string;
  readonly chapterNumber: number;
  /** The rejected projection's delta; the correction pass starts from it. */
  readonly failedDelta: RuntimeStateDelta;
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
}

export type SettlementRetryResult =
  | {
    readonly kind: "reconciled";
    readonly output: WriteChapterOutput;
    readonly validation: ValidationResult;
  }
  | {
    readonly kind: "unresolved";
    readonly output: WriteChapterOutput;
    readonly validation: ValidationResult;
    readonly observations: ReadonlyArray<Observation>;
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
  const corrected = await correctionAttempt(params, feedback);
  if (corrected) {
    const check = await validateRetry(params, corrected);
    if (check.result.kind === "reconciled" || check.validatorFailed) return check.result;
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
  };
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

async function validateRetry(
  params: SettlementRetryParams,
  retryOutput: WriteChapterOutput,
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
      withStateProjectionContext(params.authorityContext,params.previousProjection,retryOutput.runtimeStateSnapshot),
    );
  } catch (error) {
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
  readonly writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState">;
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

/** Settle a revised chapter's state: one full settle, validate, and the single reconciliation retry. */
export async function settleRevisedChapter(params: RevisionSettleParams): Promise<RevisionSettleResult> {
  return fullRevisionSettle(params);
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
  const validation = await validateRevision(params, output);
  if (validation.consistent && !validation.reconciliationRequired) return { output, validation };
  const recovery = await reconcileChapterStateAfterReview({
    writer: params.writer,
    validator: params.validator,
    book: params.book,
    bookDir: params.bookDir,
    chapterNumber: params.chapterNumber,
    baselineChapter,
    failedDelta: output.runtimeStateDelta,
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

function validateRevision(params: RevisionSettleParams, output: WriteChapterOutput): Promise<ValidationResult> {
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
