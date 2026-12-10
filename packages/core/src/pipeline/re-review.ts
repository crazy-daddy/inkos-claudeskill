// The review that runs after a revise: scoped to the changed passages and the
// lines that depend on them, with the chapter's original memo goal.
import type { ContextPackage } from "../models/input-governance.js";
import type { Observation } from "../models/observation.js";

export const RE_REVIEW_PROMPT = "Re-check this revised chapter. Recheck each previous finding. Report new findings only in the changed passages and in lines that state or depend on what they changed. alreadySeen lists earlier observations: do not report them again as issues.";
export const RE_REVIEW_PROMPT_ZH = "复查这份修订后的章节。逐条复查此前的发现。只在改动的段落以及陈述或依赖其改动内容的行中报告新发现。alreadySeen 列出此前的观察：不要再把它们报告为问题。";

/**
 * The re-review's context: the `runtime/chapter_memo` entry carries the
 * chapter's original memo goal, not the revise brief that
 * prepareExistingChapterContext synthesized into it. Unchanged when the
 * chapter has no persisted plan (`memoGoal` undefined).
 */
export function reReviewContext(contextPackage: ContextPackage, memoGoal: string | undefined): ContextPackage {
  if (memoGoal === undefined || !memoGoal.trim()) return contextPackage;
  return {
    ...contextPackage,
    selectedContext: contextPackage.selectedContext.map((entry) => entry.source === "runtime/chapter_memo"
      ? { ...entry, excerpt: `goal=${memoGoal}` }
      : entry),
  };
}

/**
 * The chapter's earlier `observation` findings on the reviewed text (index
 * entries at `currentHash`, plus the review that started this revise), minus
 * execution and scope findings; one per code.
 */
export function alreadySeenFindings(
  indexed: ReadonlyArray<Observation>, reviewed: ReadonlyArray<Observation>, currentHash: string,
): Observation[] {
  const seen = new Map<string, Observation>();
  for (const finding of [...indexed.filter((o) => o.targetHash === currentHash), ...reviewed]) {
    if (finding.assessment !== "observation" || finding.category === "execution" || finding.category === "scope") continue;
    if (!seen.has(finding.code)) seen.set(finding.code, finding);
  }
  return [...seen.values()];
}
