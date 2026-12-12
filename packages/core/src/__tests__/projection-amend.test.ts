import { describe, expect, it } from "vitest";
import type { HookRecord, RuntimeStateDelta } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { amendRepairDelta } from "../pipeline/projection-amend.js";

const op = (subject: string, predicate: string, object: string) => ({ subject, predicate, object });
const hook = (hookId: string, notes = ""): HookRecord =>
  ({ hookId, startChapter: 1, type: "mystery", status: "open", lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes });
const delta = (parts: Partial<Pick<RuntimeStateDelta, "factOps" | "hookOps">>): RuntimeStateDelta => ({
  chapter: 4,
  factOps: parts.factOps ?? { upsert: [], expire: [] },
  hookOps: parts.hookOps ?? { upsert: [], mention: [], resolve: [], defer: [] },
  newHookCandidates: [],
});
const baseline = {
  currentState: { chapter: 3, facts: [
    { subject: "keeper", predicate: "mood", object: "tired", validFromChapter: 2, validUntilChapter: null, sourceChapter: 2 },
  ] },
  hooks: { hooks: [hook("bell")] },
} as unknown as RuntimeStateSnapshot;
const fact = (subject: string, predicate: string, validFromChapter = 4) => ({ kind: "fact" as const, subject, predicate, validFromChapter });

describe("amendRepairDelta", () => {
  const failed = delta({ factOps: { upsert: [op("lamp", "state", "dark"), op("tower", "door", "shut")], expire: [] } });

  it("keeps an uncorrected upsert as failed had it although the repair changed it, and takes the corrected one", () => {
    const repaired = delta({ factOps: { upsert: [op("lamp", "state", "lit"), op("tower", "door", "open")], expire: [] } });
    const amended = amendRepairDelta({ failed, repaired, corrected: [fact("lamp", "state")], baseline });
    expect(amended.factOps.upsert).toEqual([op("tower", "door", "shut"), op("lamp", "state", "lit")]);
  });

  it("drops a corrected record the repair omits", () => {
    const repaired = delta({ factOps: { upsert: [op("tower", "door", "shut")], expire: [] } });
    expect(amendRepairDelta({ failed, repaired, corrected: [fact("lamp", "state")], baseline }).factOps.upsert).toEqual([op("tower", "door", "shut")]);
  });

  it("keeps an addition on a new key", () => {
    const repaired = delta({ factOps: { upsert: [op("lamp", "state", "lit"), op("tower", "door", "shut"), op("bell", "rung", "twice")], expire: [] } });
    expect(amendRepairDelta({ failed, repaired, corrected: [fact("lamp", "state")], baseline }).factOps.upsert)
      .toEqual([op("tower", "door", "shut"), op("lamp", "state", "lit"), op("bell", "rung", "twice")]);
  });

  it("reverts a repair's expire or change of an uncorrected baseline fact", () => {
    const repaired = delta({ factOps: { upsert: [op("lamp", "state", "lit"), op("tower", "door", "shut"), op("keeper", "mood", "glad")], expire: [op("keeper", "mood", "tired")] } });
    const amended = amendRepairDelta({ failed, repaired, corrected: [fact("lamp", "state")], baseline });
    expect(amended.factOps).toEqual({ upsert: [op("tower", "door", "shut"), op("lamp", "state", "lit")], expire: [] });
  });

  it("lets a corrected baseline fact change (review focus 1)", () => {
    const repaired = delta({ factOps: { upsert: [op("lamp", "state", "dark"), op("tower", "door", "shut"), op("keeper", "mood", "glad")], expire: [] } });
    const amended = amendRepairDelta({ failed, repaired, corrected: [fact("keeper", "mood", 2)], baseline });
    expect(amended.factOps.upsert).toEqual([op("lamp", "state", "dark"), op("tower", "door", "shut"), op("keeper", "mood", "glad")]);
  });

  it("lets a missing-state-fact correction add an update to a baseline fact", () => {
    const repaired = delta({ factOps: { upsert: [op("lamp", "state", "dark"), op("tower", "door", "shut"), op("keeper", "mood", "glad")], expire: [] } });
    expect(amendRepairDelta({ failed, repaired, corrected: ["missing-state-fact"], baseline }).factOps.upsert)
      .toEqual([op("lamp", "state", "dark"), op("tower", "door", "shut"), op("keeper", "mood", "glad")]);
  });

  it("replaces a corrected hook's operations and keeps an uncorrected one's", () => {
    const hooked = delta({ hookOps: { upsert: [hook("bell", "rang")], mention: ["gate"], resolve: [], defer: [] } });
    const repaired = delta({ hookOps: { upsert: [hook("bell", "rang twice")], mention: [], resolve: ["gate"], defer: [] } });
    const amended = amendRepairDelta({ failed: hooked, repaired, corrected: [{ kind: "hook", hookId: "bell" }], baseline });
    expect(amended.hookOps).toEqual({ upsert: [hook("bell", "rang twice")], mention: ["gate"], resolve: [], defer: [] });
  });

  it("keeps a new hook the repair created and the failed chapter summary", () => {
    const withSummary = { ...failed, chapterSummary: { chapter: 4, title: "T", characters: "", events: "", stateChanges: "", hookActivity: "", mood: "", chapterType: "" } };
    const repaired = delta({ factOps: failed.factOps, hookOps: { upsert: [hook("H-4-1")], mention: [], resolve: [], defer: [] } });
    const amended = amendRepairDelta({ failed: withSummary, repaired, corrected: [fact("lamp", "state")], baseline });
    expect({ hooks: amended.hookOps.upsert.map((h) => h.hookId), summary: amended.chapterSummary?.title }).toEqual({ hooks: ["H-4-1"], summary: "T" });
  });
});
