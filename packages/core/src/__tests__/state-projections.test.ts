import { describe, expect, it } from "vitest";
import {
  promptFacts,
  renderChapterSummariesProjection,
  renderCurrentStateProjection,
  renderHooksProjection,
} from "../state/state-projections.js";
import type { CurrentStateFact } from "../models/runtime-state.js";

const fact = (subject: string, predicate: string, validFromChapter: number, validUntilChapter: number | null): CurrentStateFact => ({
  subject, predicate, object: `${subject} ${predicate} ${validFromChapter}`, validFromChapter, validUntilChapter, sourceChapter: validFromChapter,
});

describe("promptFacts", () => {
  it("promptFacts keeps active facts and drops expired ones on a live key", () => {
    const facts = [fact("Mara", "location", 1, 4), fact("Mara", "location", 5, null), fact("Key", "owner", 2, null)];
    expect(promptFacts(facts, 6).map((entry) => entry.fact)).toEqual([facts[1], facts[2]]);
  });

  it("promptFacts keeps only the latest expired fact of a closed key", () => {
    const facts = [fact("Crew", "plan", 1, 3), fact("Crew", "plan", 4, 5), fact("Mara", "mood", 1, null)];
    expect(promptFacts(facts, 8).map((entry) => entry.fact)).toEqual([facts[1], facts[2]]);
  });

  it("promptFacts keeps one fact per closed key on a tie", () => {
    const facts = [fact("Crew", "plan", 1, 5), fact("Crew", "plan", 2, 5)];
    expect(promptFacts(facts, 8)).toEqual([{ fact: facts[1], index: 1 }]);
  });

  it("promptFacts returns stored indexes in stored order", () => {
    const facts = [fact("A", "p", 1, 2), fact("B", "p", 1, null), fact("A", "p", 3, null), fact("C", "p", 1, 1)];
    expect(promptFacts(facts, 5)).toEqual([{ fact: facts[1], index: 1 }, { fact: facts[2], index: 2 }, { fact: facts[3], index: 3 }]);
  });

  it("promptFacts treats a fact valid until the chapter as active", () => {
    const facts = [fact("A", "p", 1, 5), fact("A", "p", 6, null)];
    expect(promptFacts(facts, 5).map((entry) => entry.index)).toEqual([0, 1]);
  });
});

describe("state projections", () => {
  it("renders pending hooks projection with deterministic English ordering", () => {
    const markdown = renderHooksProjection({
      hooks: [
        {
          hookId: "b-courier",
          startChapter: 12,
          type: "mystery",
          status: "open",
          lastAdvancedChapter: 13,
          expectedPayoff: "Identify the courier.",
          notes: "The seal is still broken.",
        },
        {
          hookId: "a-debt",
          startChapter: 4,
          type: "relationship",
          status: "progressing",
          lastAdvancedChapter: 11,
          expectedPayoff: "Reveal the debt.",
          notes: "Old oath token resurfaces.",
        },
      ],
    }, "en");

    expect(markdown).toBe([
      "# Pending Hooks",
      "",
      "| hook_id | start_chapter | type | status | last_advanced_chapter | expected_payoff | notes |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| a-debt | 4 | relationship | progressing | 11 | Reveal the debt. | Old oath token resurfaces. |",
      "| b-courier | 12 | mystery | open | 13 | Identify the courier. | The seal is still broken. |",
      "",
    ].join("\n"));
  });

  it("renders chapter summaries projection with deterministic Chinese ordering", () => {
    const markdown = renderChapterSummariesProjection({
      rows: [
        {
          chapter: 12,
          title: "河埠对账",
          characters: "林月",
          events: "林月核对货单与誓令碎片",
          stateChanges: "师债线索进一步收束",
          hookActivity: "mentor-debt 推进",
          mood: "紧绷",
          chapterType: "主线推进",
        },
        {
          chapter: 11,
          title: "雨巷旧账",
          characters: "林月",
          events: "林月查到旧账册断页",
          stateChanges: "师债线被重新钉牢",
          hookActivity: "mentor-debt 推进",
          mood: "压抑",
          chapterType: "主线推进",
        },
      ],
    }, "zh");

    expect(markdown).toBe([
      "# 章节摘要",
      "",
      "| 章节 | 标题 | 出场人物 | 关键事件 | 状态变化 | 伏笔动态 | 情绪基调 | 章节类型 |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
      "| 11 | 雨巷旧账 | 林月 | 林月查到旧账册断页 | 师债线被重新钉牢 | mentor-debt 推进 | 压抑 | 主线推进 |",
      "| 12 | 河埠对账 | 林月 | 林月核对货单与誓令碎片 | 师债线索进一步收束 | mentor-debt 推进 | 紧绷 | 主线推进 |",
      "",
    ].join("\n"));
  });

  it("renders current state as generic typed facts without semantic slots", () => {
    const markdown = renderCurrentStateProjection({
      chapter: 12,
      facts: [
        {
          subject: "protagonist",
          predicate: "Current Goal",
          object: "Track the mentor debt through the river-port ledger.",
          validFromChapter: 12,
          validUntilChapter: null,
          sourceChapter: 12,
        },
        {
          subject: "protagonist",
          predicate: "Current Conflict",
          object: "Guild pressure keeps pulling against the debt trail.",
          validFromChapter: 12,
          validUntilChapter: null,
          sourceChapter: 12,
        },
        {
          subject: "current_state",
          predicate: "note_1",
          object: "Lin Yue still hides the broken oath token.",
          validFromChapter: 12,
          validUntilChapter: null,
          sourceChapter: 12,
        },
      ],
    }, "en");

    expect(markdown).toBe([
      "# Current State",
      "",
      "> Current chapter: 12",
      "",
      "| Subject | Predicate | Object | Valid from | Source chapter |",
      "| --- | --- | --- | --- | --- |",
      "| current_state | note_1 | Lin Yue still hides the broken oath token. | 12 | 12 |",
      "| protagonist | Current Conflict | Guild pressure keeps pulling against the debt trail. | 12 | 12 |",
      "| protagonist | Current Goal | Track the mentor debt through the river-port ledger. | 12 | 12 |",
      "",
    ].join("\n"));
  });
});
