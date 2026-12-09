import type {
  ChapterSummariesState,
  CurrentStateFact,
  CurrentStateState,
  HooksState,
} from "../models/runtime-state.js";

/** A fact is current at `chapter` while it has no end or ends at or after that chapter. */
export function isActiveFact(fact: CurrentStateFact, chapter: number): boolean {
  return fact.validUntilChapter === null || fact.validUntilChapter >= chapter;
}

/**
 * The facts a prompt needs at `chapter`: every active fact, plus, for each
 * subject+predicate with no active fact, its latest expired fact (the later
 * one in stored order on a tie). `index` is the position in `facts`, and the
 * result keeps stored order. Storage is unchanged: expired facts stay stored.
 */
export function promptFacts(
  facts: ReadonlyArray<CurrentStateFact>,
  chapter: number,
): Array<{ fact: CurrentStateFact; index: number }> {
  const key = (fact: CurrentStateFact) => `${fact.subject}\u0000${fact.predicate}`;
  const liveKeys = new Set(facts.filter((fact) => isActiveFact(fact, chapter)).map(key));
  const latestClosed = new Map<string, number>();
  facts.forEach((fact, index) => {
    if (liveKeys.has(key(fact))) return;
    const kept = latestClosed.get(key(fact));
    if (kept === undefined || (fact.validUntilChapter ?? 0) >= (facts[kept]!.validUntilChapter ?? 0)) latestClosed.set(key(fact), index);
  });
  const keptClosed = new Set(latestClosed.values());
  return facts.flatMap((fact, index) => (
    isActiveFact(fact, chapter) || keptClosed.has(index) ? [{ fact, index }] : []
  ));
}

export function renderHooksProjection(
  state: HooksState,
  language: "zh" | "en" = "zh",
  options?: { readonly currentChapter?: number },
): string {
  void options;
  const title = language === "en" ? "# Pending Hooks" : "# 伏笔池";
  const headers = language === "en"
    ? [
      "| hook_id | start_chapter | type | status | last_advanced_chapter | expected_payoff | notes |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    : [
      "| hook_id | 起始章节 | 类型 | 状态 | 最近推进 | 预期回收 | 备注 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    ];

  const rows = [...state.hooks]
    .sort((left, right) => (
      left.startChapter - right.startChapter
      || left.lastAdvancedChapter - right.lastAdvancedChapter
      || left.hookId.localeCompare(right.hookId)
    ))
    .map((hook) => `| ${
        [
          hook.hookId,
          hook.startChapter,
          hook.type,
          hook.status,
          hook.lastAdvancedChapter,
          hook.expectedPayoff,
          hook.notes,
        ].map(escapeTableCell).join(" | ")
      } |`);

  return [title, "", ...headers, ...rows, ""].join("\n");
}

export function renderChapterSummariesProjection(
  state: ChapterSummariesState,
  language: "zh" | "en" = "zh",
): string {
  const title = language === "en" ? "# Chapter Summaries" : "# 章节摘要";
  const headers = language === "en"
    ? [
      "| Chapter | Title | Characters | Key Events | State Changes | Hook Activity | Mood | Chapter Type |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    : [
      "| 章节 | 标题 | 出场人物 | 关键事件 | 状态变化 | 伏笔动态 | 情绪基调 | 章节类型 |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ];

  const rows = [...state.rows]
    .sort((left, right) => left.chapter - right.chapter)
    .map((summary) => `| ${
      [
        summary.chapter,
        summary.title,
        summary.characters,
        summary.events,
        summary.stateChanges,
        summary.hookActivity,
        summary.mood,
        summary.chapterType,
      ].map(escapeTableCell).join(" | ")
    } |`);

  return [title, "", ...headers, ...rows, ""].join("\n");
}

export function renderCurrentStateProjection(
  state: CurrentStateState,
  language: "zh" | "en" = "zh",
): string {
  const title = language === "en" ? "# Current State" : "# 当前状态";
  const chapterLabel = language === "en" ? "Current chapter" : "当前章节";
  const headers = language === "en"
    ? [
        "| Subject | Predicate | Object | Valid from | Source chapter |",
        "| --- | --- | --- | --- | --- |",
      ]
    : [
        "| 主体 | 关系 / 属性 | 当前事实 | 生效章节 | 来源章节 |",
        "| --- | --- | --- | --- | --- |",
      ];
  const facts = state.facts
    .filter((fact) => isActiveFact(fact, state.chapter))
    .sort((left, right) => (
      left.subject.localeCompare(right.subject)
      || left.predicate.localeCompare(right.predicate)
      || left.object.localeCompare(right.object)
    ))
    .map((fact) => `| ${[
      fact.subject,
      fact.predicate,
      fact.object,
      fact.validFromChapter,
      fact.sourceChapter,
    ].map(escapeTableCell).join(" | ")} |`);

  return [
    title,
    "",
    `> ${chapterLabel}: ${state.chapter}`,
    "",
    ...headers,
    ...facts,
    "",
  ].join("\n");
}

function escapeTableCell(value: string | number): string {
  return String(value).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}
