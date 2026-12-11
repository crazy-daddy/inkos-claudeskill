// Task 9: voice drift is one observation and never starts a revise (spec D-11, D-15, C-4).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { ReviserAgent } from "../agents/reviser.js";
import { foldVoiceDrift } from "../agents/continuity.js";
import type { Observation } from "../models/observation.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub } from "./helpers/state-flag-book.js";

type Item = Pick<Observation, "code" | "assessment"> & { repairScope?: "local" | "structural" | "unknown" };
const fold = (list: Item[]) => foldVoiceDrift(list as unknown as Observation[]) as unknown as Item[];

describe("foldVoiceDrift", () => {
  it("keeps the first drift finding as one observation without repair scope", () => {
    const out = fold([
      { code: "voice-drift", assessment: "issue", repairScope: "local" },
      { code: "continuity", assessment: "issue", repairScope: "local" },
      { code: "voice-drift-2", assessment: "issue", repairScope: "local" },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ code: "voice-drift", assessment: "observation" });
    expect("repairScope" in out[0]!).toBe(false);
    expect(out[1]).toMatchObject({ code: "continuity", assessment: "issue", repairScope: "local" });
  });

  it("keeps the order: drift stays at its index", () => {
    const out = fold([
      { code: "continuity", assessment: "issue", repairScope: "local" },
      { code: "voice-drift-2", assessment: "issue", repairScope: "local" },
      { code: "voice-drift", assessment: "issue", repairScope: "local" },
    ]);
    expect(out.map((o) => o.code)).toEqual(["continuity", "voice-drift"]);
  });

  it("returns a list without drift equal", () => {
    const list: Item[] = [{ code: "continuity", assessment: "issue", repairScope: "local" }, { code: "x", assessment: "observation" }];
    expect(fold(list)).toEqual(list);
  });

  it("renames a lone voice-drift-x observation", () => {
    expect(fold([{ code: "voice-drift-x", assessment: "observation" }])).toEqual([{ code: "voice-drift", assessment: "observation" }]);
  });
});

describe("explicit revise after a voice-drift note (D-15)", () => {
  const roots: string[] = [];
  const stubs: ModelStub[] = [];
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => {
    await Promise.all(stubs.splice(0).map((s) => s.close()));
    await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
  });
  async function seed() {
    const root = await mkdtemp(join(tmpdir(), "inkos-voice-drift-"));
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
    stub.reviewFindings([{ code: "voice-drift", assessment: "observation" }]);
    const runner = gateRunner(root, stub);
    await runner.reviewChapter(BOOK_ID, 3);
    // Swallowed on purpose: the stubbed reviser output may fail later persistence; only the reviser call is asserted.
    await runner.reviseDraft(BOOK_ID, 3, "spot-fix", "Fix the narrator's register.").catch(() => undefined);
    expect(revise).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(revise.mock.calls[0]![3])).toContain("voice-drift");
  }, 60_000);

  it("makes no reviser request without context", async () => {
    const { root, stub } = await seed();
    const revise = spy();
    stub.reviewFindings([{ code: "voice-drift", assessment: "observation" }]);
    await gateRunner(root, stub).reviseDraft(BOOK_ID, 3, "spot-fix");
    expect(revise).not.toHaveBeenCalled();
  }, 60_000);
});
