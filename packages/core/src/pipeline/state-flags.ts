// State flags: when the state validator still disputes a chapter's records
// after the lean correction and the full retry, the last projection is
// applied and each disputed record is saved with the chapter as a flag, so
// later chapters are not blocked. Flags are execution observations with no
// targetHash, so no later prompt reads them.
import type { ValidationResult } from "../agents/state-validator.js";
import type { WriteChapterOutput } from "../agents/writer.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import type { LengthLanguage } from "../utils/length-metrics.js";
import { unresolvedStateObservation } from "./chapter-state-recovery.js";
import { correctionIdentity, identityLabel } from "./record-identity.js";

export const STATE_RECORD_DISPUTED = "STATE_RECORD_DISPUTED";
const STATE_VALIDATION_UNAVAILABLE = "state-validation-unavailable";
const CORRECTION_PREFIX = "state-reconciliation:";

/** A note-level state correction, saved with the chapter (spec wave 2, severity). */
export const STATE_NOTE_CODE = "state-projection-review";

/** The validator's notes: scoped `state-projection-review` observations. */
export function stateNotes(observations: ReadonlyArray<Observation>): Observation[] {
  return observations.filter((o) => o.code === STATE_NOTE_CODE && o.scope !== undefined);
}

/**
 * The final validation with the first validation's notes added, for a result
 * of the scoped re-check after a repair: that re-check shows only what the repair touched, so a note on an
 * untouched record cannot come back. Notes on records the first validation
 * corrected, and records the final validation already notes, are left out.
 */
export function withFirstValidationNotes(first: ValidationResult, final: ValidationResult): ValidationResult {
  const corrected = new Set(first.observations.filter((o) => o.code.startsWith(CORRECTION_PREFIX)).map(recordScope));
  const noted = new Set(stateNotes(final.observations).map((o) => o.scope));
  const carried = stateNotes(first.observations).filter((o) => !corrected.has(o.scope!) && !noted.has(o.scope));
  return carried.length === 0 ? final : { ...final, observations: [...final.observations, ...carried] };
}

/** Codes of the observations that flag a chapter's state records. */
export const STATE_FLAG_CODES: ReadonlySet<string> = new Set([STATE_RECORD_DISPUTED, STATE_VALIDATION_UNAVAILABLE]);

function isUnresolved(validation: ValidationResult): boolean {
  return !validation.consistent || validation.reconciliationRequired;
}

/** The record a correction names, from the target it quotes (its identity), or "chapter". */
function recordScope(observation: Observation): string {
  const identity = correctionIdentity(observation);
  return identity === undefined || typeof identity === "string" ? "chapter" : identityLabel(identity);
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
        scope: recordScope(observation),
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

/**
 * The chapter with its old state flags replaced by `flags`, and, when `notes`
 * is given, its old state notes replaced by `notes`; other observations keep
 * their order.
 */
export function mergeStateFlags(meta: ChapterMeta, flags: ReadonlyArray<Observation>, notes?: ReadonlyArray<Observation>): ChapterMeta {
  const oldNote = (o: Observation) => notes !== undefined && stateNotes([o]).length > 0;
  return { ...meta, observations: [...meta.observations.filter((o) => !STATE_FLAG_CODES.has(o.code) && !oldNote(o)), ...flags, ...(notes ?? [])] };
}

/** A review's new observations, with the chapter's earlier state flags and notes kept (a review does not clear them). */
export function keepStateFlags(previous: ReadonlyArray<Observation>, next: ReadonlyArray<Observation>): Observation[] {
  const isState = (o: Observation) => STATE_FLAG_CODES.has(o.code) || stateNotes([o]).length > 0;
  return [...next.filter((o) => !isState(o)), ...previous.filter(isState)];
}

/** The previous chapter's notes as a settler block: known loose ends; "" without notes. */
export function looseEndsBlock(entry: ChapterMeta | undefined, language: "zh" | "en"): string {
  const notes = stateNotes(entry?.observations ?? []);
  if (!entry || notes.length === 0) return "";
  const heading = language === "en" ? `## Known loose ends from chapter ${entry.number}` : `## 第${entry.number}章遗留的小出入`;
  return [heading, ...notes.map((note) => `- ${note.scope}: ${note.summary}`)].join("\n");
}

/** The STATE_PROJECTION_GAP message: the chapter and the exact command that clears it. */
export function stateGapMessage(bookId: string, chapter: number): string {
  return `Chapter ${chapter} was saved without its story records. Run: inkos write sync ${bookId} ${chapter}`;
}
