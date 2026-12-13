import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { BaseAgent } from "./base.js";
import type { BookConfig } from "../models/book.js";
import type { LengthSpec } from "../models/length-governance.js";
import { buildLengthSpec } from "../utils/length-metrics.js";
import {
  ChapterIntentSchema,
  ChapterMemoSchema,
  type ChapterIntent,
  type ChapterMemo,
  type ContextPackage,
} from "../models/input-governance.js";
import { loadPlanningSeedMaterials, readPreviousCraftNote, readRecentChapterTrail } from "../utils/planning-materials.js";
import { ChapterMemoToolSchema } from "./planner-tool.js";
import {
  buildPlannerUserMessage,
  getPlannerMemoSystemPrompt,
} from "./planner-prompts.js";
import { ComposerAgent } from "./composer.js";
import { withBookRules } from "../utils/book-rules-context.js";

function appendPlannerEntries(
  selected: ContextPackage,
  entries: ReadonlyArray<ContextPackage["selectedContext"][number] | undefined>,
): ContextPackage {
  const added = entries.filter((entry) => entry !== undefined);
  return added.length === 0
    ? selected
    : { ...selected, selectedContext: [...selected.selectedContext, ...added] };
}

export interface PlanChapterInput {
  readonly book: BookConfig;
  readonly bookDir: string;
  readonly chapterNumber: number;
  readonly externalContext?: string;
}

export interface PlanChapterOutput {
  readonly intent: ChapterIntent;
  readonly memo: ChapterMemo;
  readonly intentMarkdown: string;
  readonly plannerInputs: ReadonlyArray<string>;
  readonly runtimePath: string;
}

/**
 * The model submits the semantic plan through a typed Pi tool. The host owns
 * chapter identity and persists a readable projection separately.
 */
export class PlannerAgent extends BaseAgent {
  get name(): string {
    return "planner";
  }

  async planChapter(input: PlanChapterInput): Promise<PlanChapterOutput> {
    const storyDir = join(input.bookDir, "story");
    const runtimeDir = join(storyDir, "runtime");
    await mkdir(runtimeDir, { recursive: true });

    const seedMaterials = await loadPlanningSeedMaterials({
      bookDir: input.bookDir,
      chapterNumber: input.chapterNumber,
      language: input.book.language,
    });
    // `book create --brief` saves the same text as brief.md and author_intent.md,
    // so drop repeated parts before they reach the goal.
    const seedParts = [...new Set([
      input.externalContext,
      seedMaterials.currentFocus,
      seedMaterials.authorIntent,
      seedMaterials.brief,
    ].map((value) => value?.trim() ?? "").filter(Boolean))];
    const taskGoal = seedParts.join("\n\n")
      || (input.book.language === "en"
        ? `Continue chapter ${input.chapterNumber} from the current Work state.`
        : `根据当前作品状态续写第${input.chapterNumber}章。`);
    const taskContext = await new ComposerAgent(this.ctx).selectTaskContext({
      bookDir: input.bookDir,
      chapterNumber: input.chapterNumber,
      goal: taskGoal,
      language: input.book.language,
    });
    const selected = withoutRepeatedSeedParts(taskContext, seedParts, input.externalContext);
    const previousCraftNote = await readPreviousCraftNote(input.bookDir, input.chapterNumber);
    const recentTrail = await readRecentChapterTrail(input.bookDir, input.chapterNumber);
    const contextPackage = appendPlannerEntries(
      await withBookRules(input.bookDir, selected, "Book rules: binding constraints for the plan."),
      [
      seedMaterials.previousEndingExcerpt
        ? {
            source: `runtime/previous_chapter#${input.chapterNumber - 1}`,
            reason: "Ending of the previous chapter, for the chapter transition.",
            excerpt: seedMaterials.previousEndingExcerpt,
            protection: "protected",
          }
        : undefined,
      previousCraftNote
        ? {
            source: `runtime/previous_craft_note#${input.chapterNumber - 1}`,
            reason: "A craft weakness the review found in the previous chapter; do not repeat it.",
            excerpt: previousCraftNote,
            protection: "protected",
          }
        : undefined,
      recentTrail
        ? {
            source: "runtime/recent_chapter_trail",
            reason: "Recent chapter types and moods: vary the next chapter rather than repeat them.",
            excerpt: recentTrail,
            protection: "protected",
          }
        : undefined,
      ],
    );
    const plannerInputs = contextPackage.selectedContext.map((entry) => entry.source);

    const lengthSpec = buildLengthSpec(
      input.book.chapterWordCount,
      input.book.language,
    );
    const memo = await this.planChapterMemo({
      chapterNumber: input.chapterNumber,
      contextPackage,
      currentInstruction: input.externalContext,
      language: input.book.language,
      lengthSpec,
    });

    const intent = ChapterIntentSchema.parse({
      chapter: input.chapterNumber,
      goal: memo.goal,
    });

    const runtimePath = join(runtimeDir, `chapter-${String(input.chapterNumber).padStart(4, "0")}.intent.md`);
    const intentMarkdown = this.renderIntentMarkdown(
      intent,
      memo,
    );
    await writeFile(runtimePath, intentMarkdown, "utf-8");

    return {
      intent,
      memo,
      intentMarkdown,
      plannerInputs,
      runtimePath,
    };
  }

  /** Compile the governed context into a typed semantic chapter memo. */
  async planChapterMemo(input: {
    readonly chapterNumber: number;
    readonly contextPackage: ContextPackage;
    readonly currentInstruction?: string;
    readonly language?: "zh" | "en";
    readonly lengthSpec: LengthSpec;
  }): Promise<ChapterMemo> {
    const language = input.language ?? "zh";

    const userMessage = buildPlannerUserMessage({
      chapterNumber: input.chapterNumber,
      contextPackage: input.contextPackage,
      currentInstruction: input.currentInstruction,
      lengthBudget: {
        target: input.lengthSpec.target,
        unit: input.lengthSpec.countingMode === "en_words" ? "words" : "字",
      },
      language,
    });

    const systemPrompt = getPlannerMemoSystemPrompt(language);

    const { result } = await this.submitStructured(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
      {
        name: "submit_chapter_memo",
        label: "Submit chapter memo",
        description: "Submit the complete semantic chapter plan for host persistence.",
        parameters: ChapterMemoToolSchema,
      },
      { maxTokens: Math.min(plannerOutputCap(this.ctx.client.provider), this.ctx.client.defaults.maxTokens) },
    );
    return ChapterMemoSchema.parse({
      chapter: input.chapterNumber,
      goal: result.goal,
      body: result.body,
      threadRefs: result.threadRefs,
    });
  }

  private renderIntentMarkdown(
    intent: ChapterIntent,
    memo: ChapterMemo,
  ): string {
    const memoBody = memo.body.trim();
    const threadRefsLine = memo.threadRefs.length > 0
      ? memo.threadRefs.map((id) => `- ${id}`).join("\n")
      : "- (none)";

    return [
      "# Chapter Intent",
      "",
      "## Goal",
      intent.goal,
      "",
      "## Chapter Memo",
      "### Thread Refs",
      threadRefsLine,
      "",
      "### Body",
      memoBody,
    ].join("\n");
  }
}

/**
 * The synthesized task memo repeats the seed files that the planner already
 * sees as their own context entries (current_focus.md, author_intent.md) and
 * the instruction it gets as its own section. Keep only the parts shown
 * nowhere else; drop the memo entry when nothing is left.
 */
function withoutRepeatedSeedParts(
  context: ContextPackage,
  seedParts: ReadonlyArray<string>,
  instruction: string | undefined,
): ContextPackage {
  if (seedParts.length === 0) return context;
  const shown = new Set(context.selectedContext
    .filter((entry) => entry.source !== "runtime/chapter_memo")
    .map((entry) => entry.excerpt?.trim() ?? ""));
  const trimmedInstruction = instruction?.trim();
  if (trimmedInstruction) shown.add(trimmedInstruction);
  const remaining = seedParts.filter((part) => !shown.has(part));
  return {
    ...context,
    selectedContext: context.selectedContext.flatMap((entry) => {
      if (entry.source !== "runtime/chapter_memo") return [entry];
      return remaining.length > 0 ? [{ ...entry, excerpt: remaining.join("\n\n") }] : [];
    }),
  };
}

/**
 * Claude Code counts adaptive thinking against the output cap, and at 8192
 * the planner can spend it all before submitting, which makes Claude Code
 * resume with a second call and a second cache write. A subscription run
 * pays for tokens used, not for the cap, so give it more room there.
 */
function plannerOutputCap(provider: string | undefined): number {
  return provider === "claude-code" ? 32_768 : 8192;
}
