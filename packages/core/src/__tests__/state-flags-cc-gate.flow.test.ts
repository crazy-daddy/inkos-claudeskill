// State-flags goal gate, part 3 (cc): a usage limit from the validator stops
// the write (spec 2026-12-10-state-reconciliation-review-cycle-design.md, wave 1).
// Synthetic book only (helpers/state-flag-book.ts).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { gateAssertions, markedGateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub } from "./helpers/state-flag-book.js";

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

  markedGateTest("part3 cc: usage limit from the validator throws", () => {
    gateAssertions(() => {
      expect({ code: outcome.errorCode }).toEqual({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    });
  });
});
