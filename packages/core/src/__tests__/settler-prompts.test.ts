import { describe, expect, it } from "vitest";
import type { CurrentStateFact } from "../models/runtime-state.js";
import { buildSettlerUserPrompt, buildTouchedFactsBlock } from "../agents/settler-prompts.js";

const fact = (subject: string, predicate: string, object: string, validUntilChapter: number | null = null): CurrentStateFact =>
  ({ subject, predicate, object, validFromChapter: 1, validUntilChapter, sourceChapter: 1 });

describe("buildTouchedFactsBlock (stale-fact sweep)", () => {
  const facts = [fact("Keeper", "post", "head keeper"), fact("Keeper", "mood", "tired"), fact("Keeper", "keys", "two"), fact("orchard", "state", "bare"), fact("Keeper", "hat", "red", 2)]
    .map((f, index) => ({ fact: f, index }));

  it("lists the active facts whose subject the English text names, case-insensitively, with the instruction", () => {
    const block = buildTouchedFactsBlock(facts, 5, "The keeper lit the lamp.", "en");
    expect(block).toBe([
      "",
      "",
      "## Active facts this chapter touches",
      "Before submitting, decide for each fact below whether this chapter leaves it as it is, or you keep it, expire it or replace it (expire_chapter_fact, or a new value for the same subject and predicate).",
      '{"id":"f1","subject":"Keeper","predicate":"post","object":"head keeper"}',
      '{"id":"f2","subject":"Keeper","predicate":"mood","object":"tired"}',
      '{"id":"f3","subject":"Keeper","predicate":"keys","object":"two"}',
    ].join("\n"));
  });

  it("matches Chinese subjects as plain substrings (review focus 3)", () => {
    const zh = [fact("守灯人", "职位", "主管"), fact("果园", "状态", "光秃")].map((f, index) => ({ fact: f, index }));
    const block = buildTouchedFactsBlock(zh, 5, "守灯人点亮了灯。", "zh");
    expect({ heading: block.includes("## 本章涉及的现有事实"), instruction: block.includes("保留、结束或替换"), keeper: block.includes("主管"), orchard: block.includes("果园") })
      .toEqual({ heading: true, instruction: true, keeper: true, orchard: false });
  });

  it("matches English subjects as whole words only", () => {
    const al = [fact("Al", "mood", "calm")].map((f, index) => ({ fact: f, index }));
    expect(buildTouchedFactsBlock(al, 5, "It was also raining.", "en")).toBe("");
    expect(buildTouchedFactsBlock(al, 5, "Al lit the lamp.", "en")).toContain('"object":"calm"');
  });

  it("is empty when the text names no subject", () => {
    expect(buildTouchedFactsBlock(facts, 5, "Rain fell on the sea.", "en")).toBe("");
  });
});

describe("buildSettlerUserPrompt operator guidance (write sync --brief)", () => {
  const base = { chapterNumber: 4, title: "T", content: "Body.", governedControlBlock: "## Control\nC", validationFeedback: "F", language: "en" as const };
  // The prompt as it was before operator guidance existed.
  const today = "Project Chapter 4 \"T\" into runtime truth.\n\n## Reconciliation observations\nF\n\n## Chapter body\nBody.\n## Control\nC\n";

  it("without guidance is byte-identical to today's prompt", () => {
    expect(buildSettlerUserPrompt(base)).toBe(today);
    expect(buildSettlerUserPrompt({ ...base, operatorGuidance: "  " })).toBe(today);
  });

  it("renders the guidance right after the reconciliation block", () => {
    expect(buildSettlerUserPrompt({ ...base, operatorGuidance: "Keep the lamp lit." }))
      .toBe("Project Chapter 4 \"T\" into runtime truth.\n\n## Reconciliation observations\nF\n\n## Operator guidance for this chapter\nKeep the lamp lit.\n\n## Chapter body\nBody.\n## Control\nC\n");
    expect(buildSettlerUserPrompt({ ...base, language: "zh", operatorGuidance: "灯一直亮着。" })).toContain("## 作者对本章的说明\n灯一直亮着。");
  });
});
