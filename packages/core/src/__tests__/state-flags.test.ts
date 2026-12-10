import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { ValidationResult } from "../agents/state-validator.js";
import type { WriteChapterOutput } from "../agents/writer.js";
import type { CurrentStateFact, HookRecord } from "../models/runtime-state.js";
import type { Observation } from "../models/observation.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { keepStateFlags, looseEndsBlock, mergeStateFlags, savedStateObservations, stateFlagsFrom, stateGapMessage } from "../pipeline/state-flags.js";
import type { ChapterMeta } from "../models/chapter.js";
import { validateChapterTruthPersistence } from "../pipeline/chapter-truth-validation.js";
import { isStateValidationStopError } from "../pipeline/state-validation-stop.js";
import { settleRevisedChapter, type RevisionSettleParams } from "../pipeline/chapter-state-recovery.js";
import { loadRuntimeStateSnapshotAtChapter } from "../state/runtime-state-store.js";
import { seedBookAtChapter3 } from "./helpers/state-flag-book.js";

const fact = (subject: string, predicate: string, validFromChapter: number): CurrentStateFact =>
  ({ subject, predicate, object: "set", validFromChapter, validUntilChapter: null, sourceChapter: validFromChapter });
const hook = (hookId: string): HookRecord =>
  ({ hookId, startChapter: 1, type: "mystery", status: "open", lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes: "" });
const A = fact("lamp", "state", 2);
const B = fact("door", "lock", 4);
const H = hook("harbour-bell");

function snapshot(facts: CurrentStateFact[], hooks: HookRecord[]): RuntimeStateSnapshot {
  return {
    manifest: { schemaVersion: 2, language: "en", lastAppliedChapter: 4, projectionVersion: 1 },
    currentState: { chapter: 4, facts },
    hooks: { hooks },
    chapterSummaries: { rows: [] },
  } as unknown as RuntimeStateSnapshot;
}

/** As validateProjection records a correction: the first source quotes the exact target it saw. */
const correction = (targetId: string, reason: string, target?: object): Observation => ({
  code: `state-reconciliation:${targetId}`, category: "execution", assessment: "issue", summary: reason, evidence: [],
  sourceRefs: [{ sourceId: `projection:${targetId}`, quote: JSON.stringify(target ?? { id: targetId }) }, { sourceId: "chapter", quote: `Line for ${targetId}.` }],
});
const review: Observation = { code: "state-projection-review", category: "execution", assessment: "observation", summary: "An uncertain detail.", evidence: [] };
const unresolved = (observations: Observation[]): ValidationResult => ({ consistent: false, reconciliationRequired: true, observations });

describe("stateFlagsFrom", () => {
  it("flags a fact correction by subject, predicate and chapter, and a hook correction by hookId", () => {
    const fact1 = correction("fact-1", "The door is open.", { id: "fact-1", kind: "state", active: true, after: B });
    const hook0 = correction("hook-0", "The bell is not mentioned.", { id: "hook-0", kind: "hook", after: H });
    const flags = stateFlagsFrom(unresolved([fact1, hook0]), snapshot([A, B], [H]));
    expect(flags.map((f) => [f.code, f.scope])).toEqual([
      ["STATE_RECORD_DISPUTED", `${B.subject} / ${B.predicate} / from chapter ${B.validFromChapter}`],
      ["STATE_RECORD_DISPUTED", H.hookId],
    ]);
    expect(flags.map((f) => f.sourceRefs)).toEqual([fact1.sourceRefs, hook0.sourceRefs]);
    expect(flags.map((f) => ({ category: f.category, assessment: f.assessment, summary: f.summary, targetHash: f.targetHash })))
      .toEqual([
        { category: "execution", assessment: "issue", summary: "The door is open.", targetHash: undefined },
        { category: "execution", assessment: "issue", summary: "The bell is not mentioned.", targetHash: undefined },
      ]);
  });

  it("names a corrected record the applied snapshot no longer holds, from the correction's own quote", () => {
    const fact1 = correction("fact-1", "The door is open.", { id: "fact-1", kind: "state", active: true, after: B });
    expect(stateFlagsFrom(unresolved([fact1]), snapshot([A], [])).map((f) => f.scope))
      .toEqual([`${B.subject} / ${B.predicate} / from chapter ${B.validFromChapter}`]);
  });

  it("flags a missing-record correction at chapter scope", () => {
    expect(stateFlagsFrom(unresolved([correction("missing-state-fact", "A fact is missing.")]), snapshot([A], [])).map((f) => f.scope))
      .toEqual(["chapter"]);
  });

  it("flags an unresolved validation with no observations once, at chapter scope", () => {
    expect(stateFlagsFrom(unresolved([]), snapshot([A], [])).map((f) => ({ code: f.code, scope: f.scope, summary: f.summary })))
      .toEqual([{ code: "STATE_RECORD_DISPUTED", scope: "chapter", summary: "State reconciliation remains unresolved after recalculation." }]);
  });

  it("returns no flags for a consistent validation", () => {
    expect(stateFlagsFrom({ consistent: true, reconciliationRequired: false, observations: [review] }, snapshot([A], []))).toEqual([]);
  });
});

describe("savedStateObservations", () => {
  it("keeps the review observation once and replaces the raw corrections with flags", () => {
    const validation = unresolved([correction("fact-0", "The lamp is out."), review]);
    const flags = stateFlagsFrom(validation, snapshot([A], []));
    const saved = savedStateObservations(validation, flags, "en");
    expect(saved).toEqual([review, ...flags]);
    expect(saved.filter((o) => o.code.startsWith("state-reconciliation:") || o.code === "state-validation")).toEqual([]);
  });

  it("without flags keeps today's list", () => {
    expect(savedStateObservations(unresolved([]), [], "en").map((o) => o.code)).toEqual(["state-validation"]);
  });
});

describe("validateChapterTruthPersistence with state flags", () => {
  const book = {
    id: "tide", title: "Tide", genre: "general", platform: "other", status: "active", targetChapters: 8, chapterWordCount: 60,
    language: "en", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
  } as const;
  const output = (facts: CurrentStateFact[]): WriteChapterOutput => ({
    chapterNumber: 4, title: "The Light", content: "The keeper lit the lamp.", wordCount: 5, postSettlement: "",
    runtimeStateDelta: {
      chapter: 4, factOps: { upsert: [], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [],
    },
    runtimeStateSnapshot: snapshot(facts, []), updatedState: "state", updatedHooks: "hooks", updatedChapterSummaries: "",
    runtimeStateApplied: true,
  } as unknown as WriteChapterOutput);
  const run = (validate: ReturnType<typeof vi.fn>, settleChapterState: ReturnType<typeof vi.fn>, corrected: WriteChapterOutput) =>
    validateChapterTruthPersistence({
      writer: { settleChapterState, settleCorrectionState: vi.fn(async () => corrected) } as never,
      validator: { validate } as never,
      book: book as never, bookDir: "/tmp/unused", chapterNumber: 4, title: "The Light", content: "The keeper lit the lamp.",
      persistenceOutput: output([A]), previousTruth: { oldState: "", oldHooks: "" },
      reducedControlInput: { chapterIntent: "", contextPackage: { chapter: 4, selectedContext: [] } },
      language: "en", logWarn: () => undefined,
    });

  it("applies the lean output flagged unavailable when its validation throws, with no full settle", async () => {
    const corrected = output([B]);
    const validate = vi.fn()
      .mockResolvedValueOnce(unresolved([correction("fact-0", "The lamp is out.")]))
      .mockRejectedValueOnce(Object.assign(new Error("schema"), { code: "WORKER_SCHEMA_INVALID" }));
    const settle = vi.fn();
    const result = await run(validate, settle, corrected);
    expect(result.persistenceOutput).toEqual({ ...corrected, runtimeStateApplied: true });
    expect(result.stateFlags.map((f) => f.code)).toEqual(["state-validation-unavailable"]);
    expect(settle).not.toHaveBeenCalled();
  });

  it("a reconciled run has no flags and today's observations", async () => {
    const corrected = output([B]);
    const validate = vi.fn()
      .mockResolvedValueOnce(unresolved([correction("fact-0", "The lamp is out.")]))
      .mockResolvedValueOnce({ consistent: true, reconciliationRequired: false, observations: [review] });
    const result = await run(validate, vi.fn(), corrected);
    expect({ flags: result.stateFlags, observations: result.validation.observations, output: result.persistenceOutput })
      .toEqual({ flags: [], observations: [review], output: corrected });
  });
  const codedError = (code: string) => Object.assign(new Error(`validator ${code}`), { code });
  const abort = () => new DOMException("stop", "AbortError");

  it("applies and flags unavailable when the first validation throws a schema error", async () => {
    const validate = vi.fn().mockRejectedValueOnce(codedError("WORKER_SCHEMA_INVALID"));
    const r = await run(validate, vi.fn(), output([B]));
    expect({ applied: r.persistenceOutput.runtimeStateApplied, flags: r.stateFlags.map((f) => f.code) })
      .toEqual({ applied: true, flags: ["state-validation-unavailable"] });
  });

  it("rethrows an abort on the first validation", async () => {
    const error = abort();
    const validate = vi.fn().mockRejectedValueOnce(error);
    await expect(run(validate, vi.fn(), output([B]))).rejects.toBe(error);
  });

  it("rethrows an abort on the lean correction's validation, with no full settle", async () => {
    const error = abort();
    const validate = vi.fn()
      .mockResolvedValueOnce(unresolved([correction("fact-0", "The lamp is out.")]))
      .mockRejectedValueOnce(error);
    const settle = vi.fn();
    await expect(run(validate, settle, output([B]))).rejects.toBe(error);
    expect(settle).not.toHaveBeenCalled();
  });

  it("rethrows an abort on the full retry's validation", async () => {
    const error = abort();
    const validate = vi.fn()
      .mockResolvedValueOnce(unresolved([correction("fact-0", "The lamp is out.")]))
      .mockResolvedValueOnce(unresolved([correction("fact-0", "The door is open.")]))
      .mockRejectedValueOnce(error);
    await expect(run(validate, vi.fn(async () => output([A])), output([B]))).rejects.toBe(error);
  });
});

describe("isStateValidationStopError", () => {
  it("is true for an abort and false for a schema error or a string", () => {
    const coded = Object.assign(new Error("schema"), { code: "WORKER_SCHEMA_INVALID" });
    expect([isStateValidationStopError(new DOMException("stop", "AbortError")), isStateValidationStopError(coded), isStateValidationStopError("text")])
      .toEqual([true, false, false]);
  });
});

describe("settleRevisedChapter with a validator error", () => {
  const roots: string[] = [];
  afterAll(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

  async function revise(validate: ReturnType<typeof vi.fn>) {
    const root = await mkdtemp(join(tmpdir(), "inkos-state-flags-revise-"));
    roots.push(root);
    const { bookDir } = await seedBookAtChapter3(root);
    const baselineSnapshot = await loadRuntimeStateSnapshotAtChapter({ bookDir, chapterNumber: 2, language: "en" });
    const lean = { ...(await loadRuntimeStateSnapshotAtChapter({ bookDir, chapterNumber: 3, language: "en" })) };
    const leanOutput = {
      chapterNumber: 3, title: "Watch", content: "The keeper watched the harbor.", wordCount: 5, postSettlement: "",
      runtimeStateDelta: { chapter: 3, factOps: { upsert: [], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [] },
      runtimeStateSnapshot: lean, updatedState: "state", updatedHooks: "hooks", updatedChapterSummaries: "", runtimeStateApplied: true,
    } as unknown as WriteChapterOutput;
    const settleChapterState = vi.fn();
    const params: RevisionSettleParams = {
      writer: { settleChapterState, settleCorrectionState: vi.fn(async () => leanOutput) } as never,
      validator: { validate } as never,
      book: { language: "en" } as never, bookDir, chapterNumber: 3, title: "Watch",
      storedContent: "The keeper watched the harbour.", revisedContent: "The keeper watched the harbor.", mode: "spot-fix",
      changedRanges: [{ before: "harbour", after: "harbor" }],
      controlInput: { chapterIntent: "intent", contextPackage: { chapter: 3, selectedContext: [] } },
      baselineSnapshot, oldState: "old", oldHooks: "hooks", language: "en",
    };
    return { params, settleChapterState };
  }

  it("applies the lean output flagged unavailable, with no full settle", async () => {
    const run = await revise(vi.fn().mockRejectedValueOnce(Object.assign(new Error("schema"), { code: "WORKER_SCHEMA_INVALID" })));
    const r = await settleRevisedChapter(run.params);
    expect({ recovery: r.recovery, code: r.validation.observations[0]?.code, fullSettles: run.settleChapterState.mock.calls.length })
      .toEqual({ recovery: "unresolved", code: "state-validation-unavailable", fullSettles: 0 });
  });

  it("rethrows an abort on the lean validation", async () => {
    const error = new DOMException("stop", "AbortError");
    const run = await revise(vi.fn().mockRejectedValueOnce(error));
    await expect(settleRevisedChapter(run.params)).rejects.toBe(error);
  });
});

describe("mergeStateFlags, keepStateFlags, stateGapMessage", () => {
  const continuity: Observation = { code: "continuity", summary: "A slip.", evidence: [] };
  const pacing: Observation = { code: "pacing", summary: "Slow.", evidence: [] };
  const oldFlag: Observation = { code: "STATE_RECORD_DISPUTED", category: "execution", assessment: "issue", scope: "old", summary: "Old.", evidence: [] };
  const newFlag: Observation = { code: "STATE_RECORD_DISPUTED", category: "execution", assessment: "issue", scope: "new", summary: "New.", evidence: [] };
  const unavailable: Observation = { code: "state-validation-unavailable", category: "execution", assessment: "unavailable", summary: "Down.", evidence: [] };

  it("mergeStateFlags replaces the old flags and keeps the other observations in order", () => {
    const meta = { number: 4, observations: [continuity, oldFlag, pacing, unavailable] } as unknown as ChapterMeta;
    expect(mergeStateFlags(meta, [newFlag]).observations).toEqual([continuity, pacing, newFlag]);
  });

  it("keepStateFlags keeps a review's new list plus the old flags, dropping old non-flag observations", () => {
    expect(keepStateFlags([continuity, oldFlag, unavailable], [pacing])).toEqual([pacing, oldFlag, unavailable]);
  });

  it("stateGapMessage names the chapter and the sync command", () => {
    expect(stateGapMessage("tide", 4)).toBe("Chapter 4 was saved without its story records. Run: inkos write sync tide 4");
  });
});

describe("state notes", () => {
  const note: Observation = { code: "state-projection-review", category: "execution", assessment: "observation", scope: "door / lock / from chapter 4", summary: "A small slip.", evidence: [] };
  const unscoped: Observation = { code: "state-projection-review", category: "execution", assessment: "observation", summary: "Uncertain.", evidence: [] };
  const meta = (observations: Observation[]): ChapterMeta => ({ number: 4, title: "T", wordCount: 1, createdAt: "", updatedAt: "", observations } as unknown as ChapterMeta);

  it("looseEndsBlock lists scoped notes only, in both languages, and is empty without notes", () => {
    expect(looseEndsBlock(meta([note, unscoped]), "en")).toBe("## Known loose ends from chapter 4\n- door / lock / from chapter 4: A small slip.");
    expect(looseEndsBlock(meta([note]), "zh")).toBe("## 第4章遗留的小出入\n- door / lock / from chapter 4: A small slip.");
    expect(looseEndsBlock(meta([unscoped]), "en")).toBe("");
    expect(looseEndsBlock(undefined, "en")).toBe("");
  });

  it("a review keeps the chapter's notes; a merge with notes replaces them", () => {
    const review2: Observation = { code: "continuity", category: "quality", assessment: "observation", summary: "New.", evidence: [] };
    expect(keepStateFlags([note], [review2]).map((o) => o.code)).toEqual(["continuity", "state-projection-review"]);
    const fresh = { ...note, summary: "Newer." };
    expect(mergeStateFlags(meta([note, review2]), [], [fresh]).observations.map((o) => o.summary)).toEqual(["New.", "Newer."]);
    expect(mergeStateFlags(meta([note]), []).observations).toEqual([note]);
  });
});
