// Task 11: the auditor reports one craft note (spec C-5, C-6).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { ReviserAgent } from "../agents/reviser.js";
import { foldOnce, foldVoiceDrift, CRAFT_NOTE_CODE, VOICE_DRIFT_CODE } from "../agents/continuity.js";
import type { Observation } from "../models/observation.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub } from "./helpers/state-flag-book.js";

type Item = Pick<Observation, "code" | "assessment"> & { repairScope?: "local" | "structural" | "unknown" };
const once = (list: Item[], code: string) => foldOnce(list as unknown as Observation[], code) as unknown as Item[];

describe("foldOnce", () => {
  it("folds craft-note findings to one observation without repair scope", () => {
    const out = once([
      { code: "craft-note-a", assessment: "issue", repairScope: "local" },
      { code: "continuity", assessment: "issue", repairScope: "local" },
      { code: "craft-note", assessment: "issue", repairScope: "local" },
    ], "craft-note");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ code: "craft-note", assessment: "observation" });
    expect("repairScope" in out[0]!).toBe(false);
    expect(out[1]).toMatchObject({ code: "continuity", assessment: "issue", repairScope: "local" });
  });

  it("folding voice drift and then craft note keeps one of each", () => {
    const list = [
      { code: "voice-drift", assessment: "issue", repairScope: "local" },
      { code: "craft-note", assessment: "issue", repairScope: "local" },
      { code: "voice-drift-2", assessment: "issue", repairScope: "local" },
      { code: "craft-note-2", assessment: "issue", repairScope: "local" },
    ] as unknown as Observation[];
    const out = foldOnce(foldVoiceDrift(list), CRAFT_NOTE_CODE);
    expect(out.map((o) => o.code)).toEqual([VOICE_DRIFT_CODE, CRAFT_NOTE_CODE]);
  });
});

describe("explicit revise after a craft-note (C-6)", () => {
  const roots: string[] = [];
  const stubs: ModelStub[] = [];
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => {
    await Promise.all(stubs.splice(0).map((s) => s.close()));
    await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
  });
  async function seed() {
    const root = await mkdtemp(join(tmpdir(), "inkos-craft-note-"));
    roots.push(root);
    const stub = await startModelStub();
    stubs.push(stub);
    await seedBookAtChapter3(root);
    return { root, stub };
  }
  const spy = () => vi.spyOn(ReviserAgent.prototype, "reviseChapter").mockImplementation(async (_dir, content) =>
    ({ revisedContent: content, wordCount: 1, changedRanges: [] }));

  it("hands the note to the reviser when asked with context", async () => {
    const { root, stub } = await seed();
    const revise = spy();
    stub.reviewFindings([{ code: "craft-note", assessment: "observation" }]);
    const runner = gateRunner(root, stub);
    await runner.reviewChapter(BOOK_ID, 3);
    // Swallowed on purpose: the stubbed reviser output may fail later persistence; only the reviser call is asserted.
    await runner.reviseDraft(BOOK_ID, 3, "spot-fix", "Tighten the middle.").catch(() => undefined);
    expect(revise).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(revise.mock.calls[0]![3])).toContain("craft-note");
  }, 60_000);

  it("makes no reviser request without context", async () => {
    const { root, stub } = await seed();
    const revise = spy();
    stub.reviewFindings([{ code: "craft-note", assessment: "observation" }]);
    const runner = gateRunner(root, stub);
    await runner.reviewChapter(BOOK_ID, 3);
    await runner.reviseDraft(BOOK_ID, 3, "spot-fix");
    expect(revise).not.toHaveBeenCalled();
  }, 60_000);
});
