// State flags: when the state validator still disputes a chapter's records
// after the lean correction and the full retry, the last projection is
// applied and each disputed record is saved with the chapter as a flag, so
// later chapters are not blocked. Flags are execution observations with no
// targetHash, so no later prompt reads them.
import type { ValidationResult } from "../agents/state-validator.js";
import { projectionTargets } from "../agents/state-validator.js";
import type { WriteChapterOutput } from "../agents/writer.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import type { LengthLanguage } from "../utils/length-metrics.js";
import { unresolvedStateObservation } from "./chapter-state-recovery.js";

export const STATE_RECORD_DISPUTED = "STATE_RECORD_DISPUTED";
const STATE_VALIDATION_UNAVAILABLE = "state-validation-unavailable";
const CORRECTION_PREFIX = "state-reconciliation:";

/** Codes of the observations that flag a chapter's state records. */
export const STATE_FLAG_CODES: ReadonlySet<string> = new Set([STATE_RECORD_DISPUTED, STATE_VALIDATION_UNAVAILABLE]);

function isUnresolved(validation: ValidationResult): boolean {
  return !validation.consistent || validation.reconciliationRequired;
}

/** The record a correction names, from the same target list the validator saw. */
function recordScope(targetId: string, proposed: RuntimeStateSnapshot): string {
  const target = projectionTargets(proposed, proposed).find((item) => item.id === targetId);
  if (!target) return "chapter";
  if (target.kind === "hook") return (target.after as { hookId: string }).hookId;
  const fact = target.after as { subject: string; predicate: string; validFromChapter: number };
  return `${fact.subject} / ${fact.predicate} / from chapter ${fact.validFromChapter}`;
}

/**
 * One flag per validator correction, scoped to the record it names; a
 * validator error keeps its own observation as the chapter's flag. An
 * unresolved validation that yields no flag gets one chapter-level flag.
 */
export function stateFlagsFrom(
  validation: ValidationResult,
  proposed: RuntimeStateSnapshot,
  language: LengthLanguage = proposed.manifest.language,
): Observation[] {
  if (!isUnresolved(validation)) return [];
  const flags: Observation[] = [];
  for (const observation of validation.observations) {
    if (observation.code === STATE_VALIDATION_UNAVAILABLE) {
      flags.push(observation);
    } else if (observation.code.startsWith(CORRECTION_PREFIX)) {
      flags.push({
        code: STATE_RECORD_DISPUTED, category: "execution", assessment: "issue",
        scope: recordScope(observation.code.slice(CORRECTION_PREFIX.length), proposed),
        summary: observation.summary, evidence: [],
        ...(observation.sourceRefs ? { sourceRefs: observation.sourceRefs } : {}),
      });
    }
  }
  if (flags.length > 0) return flags;
  return [{
    code: STATE_RECORD_DISPUTED, category: "execution", assessment: "issue", scope: "chapter",
    summary: unresolvedStateObservation(language).summary, evidence: [],
  }];
}

/** Apply the output as it is (its projection is already built) and flag its validation's disputes. */
export function applyFlaggedProjection(
  output: WriteChapterOutput,
  validation: ValidationResult,
  language: LengthLanguage,
): { readonly output: WriteChapterOutput; readonly stateFlags: Observation[] } {
  return { output, stateFlags: stateFlagsFrom(validation, output.runtimeStateSnapshot, language) };
}

/**
 * The state observations a save appends to the chapter: with flags, the
 * validation's other observations followed by the flags; without, today's list.
 */
export function savedStateObservations(
  validation: ValidationResult,
  stateFlags: ReadonlyArray<Observation>,
  language: LengthLanguage,
): Observation[] {
  if (stateFlags.length === 0) {
    return validation.observations.length > 0 ? [...validation.observations] : [unresolvedStateObservation(language)];
  }
  return [
    ...validation.observations.filter((o) => !o.code.startsWith(CORRECTION_PREFIX)
      && o.code !== "state-validation" && o.code !== STATE_VALIDATION_UNAVAILABLE),
    ...stateFlags,
  ];
}

/** The chapter with its old state flags replaced by `flags`; other observations keep their order. */
export function mergeStateFlags(meta: ChapterMeta, flags: ReadonlyArray<Observation>): ChapterMeta {
  return { ...meta, observations: [...meta.observations.filter((o) => !STATE_FLAG_CODES.has(o.code)), ...flags] };
}

/** A review's new observations, with the chapter's earlier state flags kept (a review does not clear them). */
export function keepStateFlags(previous: ReadonlyArray<Observation>, next: ReadonlyArray<Observation>): Observation[] {
  return [...next.filter((o) => !STATE_FLAG_CODES.has(o.code)), ...previous.filter((o) => STATE_FLAG_CODES.has(o.code))];
}

/** The STATE_PROJECTION_GAP message: the chapter and the exact command that clears it. */
export function stateGapMessage(bookId: string, chapter: number): string {
  return `Chapter ${chapter} was saved without its story records. Run: inkos write sync ${bookId} ${chapter}`;
}
