import type { BookConfig } from "../models/book.js";
import type { BookRules } from "../models/book-rules.js";
import type { CurrentStateFact } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { isActiveFact, promptFacts } from "../state/state-projections.js";

export function buildSettlerSystemPrompt(
  book: BookConfig,
  bookRules: BookRules | null,
  language: "zh" | "en",
): string {
  const fullCast = bookRules?.enableFullCastTracking
    ? language === "en"
      ? "Track every present or explicitly mentioned character in the submitted state delta."
      : "在提交的状态变更中追踪本章出场或明确被提及的角色。"
    : "";
  return language === "en"
    ? `Project only explicit chapter facts into incremental runtime truth. The chapter body is the evidence for what happened; writing requests, outlines and review suggestions are not events. Preserve unrelated state and stable ids. Distinguish intentions, started actions and completed events. Do not improve the story or invent missing scenes to satisfy writing standards. Recording a new value for the same subject and predicate closes the old one; expire only facts that end with no replacement. ${fullCast}\nWork: ${book.title}.`
    : `只把正文明确事实投影为增量运行时 truth。发生了什么以正文为证；写作要求、大纲目标和审稿建议本身不是已发生事件。保留无关状态和稳定 id，区分意图、开始执行和已经完成。不要为达到写作标准而完善故事或补造缺失场面。为同一主体和谓词记录新值会关闭旧值；只有事实结束且没有新值时才使用 expire_chapter_fact。${fullCast}\n作品：${book.title}。`;
}

export function buildSettlerUserPrompt(params: {
  readonly chapterNumber: number;
  readonly title: string;
  readonly content: string;
  readonly selectedEvidenceBlock?: string;
  readonly governedControlBlock: string;
  readonly validationFeedback?: string;
  readonly language?: "zh" | "en";
  /** The previous chapter's notes (`looseEndsBlock`), after the control block. */
  readonly knownLooseEnds?: string;
  /** The operator's note for this chapter (`write sync --brief`), after the reconciliation block. */
  readonly operatorGuidance?: string;
}): string {
  const isEnglish = params.language === "en";
  const heading = (en: string, zh: string) => isEnglish ? en : zh;
  const block = (title: string, value: string) => value
    ? `\n## ${title}\n${value}\n`
    : "";
  const controlBlock = params.governedControlBlock;

  return `${isEnglish ? `Project Chapter ${params.chapterNumber} "${params.title}" into runtime truth.` : `把第${params.chapterNumber}章「${params.title}」投影到运行时 truth。`}
${params.validationFeedback ? block(heading("Reconciliation observations", "状态对账观察"), params.validationFeedback) : ""}${params.operatorGuidance?.trim() ? block(heading("Operator guidance for this chapter", "作者对本章的说明"), params.operatorGuidance.trim()) : ""}
## ${heading("Chapter body", "本章正文")}
${params.content}
${controlBlock}${params.knownLooseEnds ? `\n${params.knownLooseEnds}\n` : ""}
${block(heading("Selected authority and long-range evidence", "已选权威与长程证据"), params.selectedEvidenceBlock ?? "")}`;
}

/**
 * The `## Settlement baseline` block the projector mutates. Facts are the
 * prompt facts, each with its stored id `f<index+1>` for expire_chapter_fact.
 */
export function buildSettlementBaseline(
  baseline: RuntimeStateSnapshot,
  chapterNumber: number,
  allowNewHooks: boolean,
): { text: string; baselineFacts: Array<{ fact: CurrentStateFact; index: number }> } {
  const baselineFacts = promptFacts(baseline.currentState.facts, chapterNumber);
  const json = JSON.stringify({
    chapter: baseline.manifest.lastAppliedChapter,
    currentState: { ...baseline.currentState, facts: baselineFacts.map(({ fact, index }) => ({ id: `f${index + 1}`, ...fact })) },
    hooks: baseline.hooks,
    allowNewHooks,
  });
  return {
    text: `\n\n## Settlement baseline\nApply the delta to this exact baseline. Existing hook operations may name only its hook IDs. Later projections in retrieved context are references, not the baseline to be mutated.\n${json}`,
    baselineFacts,
  };
}

const TOUCHED_FACTS = {
  en: {
    heading: "## Active facts this chapter touches",
    instruction: "Before submitting, decide for each fact below whether this chapter leaves it as it is, or you keep it, expire it or replace it (expire_chapter_fact, or a new value for the same subject and predicate).",
  },
  zh: {
    heading: "## 本章涉及的现有事实",
    instruction: "提交前，逐条判断下列事实：本章是否保持不变，还是需要保留、结束或替换（使用 expire_chapter_fact，或为同一主体和谓词记录新值）。",
  },
} as const;

/** Whether `text` names `subject` as a whole word or phrase, ignoring case ("Al" does not match "also"). */
function namesWord(text: string, subject: string): boolean {
  const escaped = subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(text);
}

/**
 * Stale-fact sweep (spec wave 2, Q11): the active baseline facts whose subject
 * the chapter text names, with the keep/expire/replace instruction; "" when
 * none. English subjects match as whole words, ignoring case; Chinese ones
 * as plain substrings of the original text.
 */
export function buildTouchedFactsBlock(
  baselineFacts: ReadonlyArray<{ fact: CurrentStateFact; index: number }>,
  chapterNumber: number,
  content: string,
  language: "zh" | "en",
): string {
  const touched = baselineFacts.filter(({ fact }) => {
    const subject = fact.subject.trim();
    if (!subject || !isActiveFact(fact, chapterNumber - 1)) return false;
    return language === "en" ? namesWord(content, subject) : content.includes(subject);
  });
  if (touched.length === 0) return "";
  const { heading, instruction } = TOUCHED_FACTS[language];
  const lines = touched.map(({ fact, index }) => JSON.stringify({ id: `f${index + 1}`, subject: fact.subject, predicate: fact.predicate, object: fact.object }));
  return `\n\n${heading}\n${instruction}\n${lines.join("\n")}`;
}
