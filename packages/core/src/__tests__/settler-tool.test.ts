import { describe, expect, it } from "vitest";
import { createSettlementTools } from "../agents/settler-tool.js";
import { buildSettlementBaseline } from "../agents/settler-prompts.js";
import type { CurrentStateFact } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";

const fact = (subject: string, predicate: string, object: string, validUntilChapter: number | null = null): CurrentStateFact =>
  ({ subject, predicate, object, validFromChapter: 1, validUntilChapter, sourceChapter: 1 });

function toolNamed(tools: ReturnType<typeof createSettlementTools>["tools"], name: string) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool;
}

describe("settlement tools (E6)", () => {
  const A = fact("Nina", "location", "gallery");
  const E = fact("key", "location", "pocket");
  const baselineFacts = [{ fact: A, index: 0 }, { fact: E, index: 4 }];

  it("expire_chapter_fact maps a baseline id to its selector", async () => {
    const settlement = createSettlementTools(new Set(), true, baselineFacts);
    await toolNamed(settlement.tools, "expire_chapter_fact").execute("c1", { factId: "f5" });
    expect(settlement.selectedChanges([1]).factOps.expire).toEqual([{ subject: E.subject, predicate: E.predicate, object: E.object }]);
  });

  it("an unknown fact id is refused", async () => {
    const settlement = createSettlementTools(new Set(), true, baselineFacts);
    await expect(toolNamed(settlement.tools, "expire_chapter_fact").execute("c1", { factId: "f2" }))
      .rejects.toMatchObject({ code: "STATE_FACT_ID_UNKNOWN", factId: "f2" });
  });

  it("receipts label each settlement operation", async () => {
    const settlement = createSettlementTools(new Set(["H1"]), true, baselineFacts);
    const hook = { hookId: "H1", startChapter: 1, type: "mystery", status: "open", lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes: "n" };
    const labels = [
      await toolNamed(settlement.tools, "record_chapter_fact").execute("c1", { subject: "Nina", predicate: "mood", object: "calm" }),
      await toolNamed(settlement.tools, "expire_chapter_fact").execute("c2", { factId: "f1" }),
      await toolNamed(settlement.tools, "update_existing_hook").execute("c3", hook),
      await toolNamed(settlement.tools, "record_hook_transition").execute("c4", { hookId: "H1", operation: "mention" }),
      await toolNamed(settlement.tools, "propose_new_hook").execute("c5", { type: "debt", expectedPayoff: "Paid", notes: "" }),
    ].map((result) => (result.details as { label?: string }).label);
    expect(labels).toEqual(["Nina / mood", "f1", "H1", "H1", "debt"]);
  });

  it("the settlement baseline gives each fact its stored id", () => {
    const snapshot: RuntimeStateSnapshot = {
      manifest: { schemaVersion: 2, language: "en", lastAppliedChapter: 4, projectionVersion: 1 },
      currentState: { chapter: 4, facts: [fact("Nina", "location", "old", 2), fact("Nina", "location", "gallery"), fact("key", "location", "pocket")] },
      hooks: { hooks: [] },
      chapterSummaries: { rows: [] },
    };
    const { text, baselineFacts: kept } = buildSettlementBaseline(snapshot, 5, true);
    const json = JSON.parse(text.trim().split("\n").at(-1)!);
    expect(json.currentState.facts.map((entry: { id: string; object: string }) => [entry.id, entry.object])).toEqual([["f2", "gallery"], ["f3", "pocket"]]);
    expect(kept.map((entry) => entry.index)).toEqual([1, 2]);
  });
});
