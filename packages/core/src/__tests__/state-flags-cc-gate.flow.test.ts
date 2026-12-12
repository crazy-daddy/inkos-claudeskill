// State-flags goal gate, part 3 (cc): a usage limit from the validator stops
// the write (spec 2026-12-10-state-reconciliation-review-cycle-design.md, wave 1).
// Synthetic book only (helpers/state-flag-book.ts).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub } from "./helpers/state-flag-book.js";
import { StateManager } from "../state/manager.js";

describe("state-flags gate, part 3 (cc): usage limit", () => {
  let stub: ModelStub;
  let root: string;
  let outcome: { errorCode: string | null };

  beforeAll(async () => {
    stub = await startModelStub();
    root = await mkdtemp(join(tmpdir(), "inkos-state-flags-cc-gate-"));
    await seedBookAtChapter3(root);
    const spy = vi.spyOn(StateValidatorAgent.prototype, "validate")
      .mockRejectedValueOnce(Object.assign(new Error("Claude Code usage limit reached"), { code: "CLAUDE_CODE_USAGE_LIMIT" }));
    try {
      await gateRunner(root, stub).writeNextChapter(BOOK_ID);
      outcome = { errorCode: null };
    } catch (error) {
      outcome = { errorCode: error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : String(error) };
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
    await rm(root, { recursive: true, force: true });
  });

  gateTest("part3 cc: usage limit from the validator throws", () => {
    gateAssertions(() => {
      expect({ code: outcome.errorCode }).toEqual({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    });
  });
});

describe("a usage limit on the lean correction's validation", () => {
  let stub: ModelStub;
  let root: string;
  let outcome: { code: string | null; saved4: boolean };

  beforeAll(async () => {
    stub = await startModelStub();
    root = await mkdtemp(join(tmpdir(), "inkos-state-flags-cc-lean-"));
    await seedBookAtChapter3(root);
    const correction = {
      code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "The record contradicts line 1.", evidence: [],
    };
    const spy = vi.spyOn(StateValidatorAgent.prototype, "validate")
      .mockResolvedValueOnce({ consistent: false, reconciliationRequired: true, observations: [correction] } as never)
      .mockRejectedValueOnce(Object.assign(new Error("Claude Code usage limit reached"), { code: "CLAUDE_CODE_USAGE_LIMIT" }));
    let code: string | null = null;
    try {
      await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    } catch (error) {
      code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : String(error);
    } finally {
      spy.mockRestore();
    }
    const index = await new StateManager(root).loadChapterIndex(BOOK_ID);
    outcome = { code, saved4: index.some((chapter) => chapter.number === 4) };
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
    await rm(root, { recursive: true, force: true });
  });

  it("a usage limit on the lean correction's validation throws", () => {
    expect(outcome).toEqual({ code: "CLAUDE_CODE_USAGE_LIMIT", saved4: false });
  });
});
