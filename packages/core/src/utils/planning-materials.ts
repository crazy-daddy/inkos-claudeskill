import { readFile, readdir } from "node:fs/promises";
import { isTemplateCurrentFocus } from "./control-templates.js";
import { join } from "node:path";
import { z } from "zod";
import { ChapterMetaSchema } from "../models/chapter.js";
import { ChapterSummariesStateSchema } from "../models/runtime-state.js";
import { CRAFT_NOTE_CODE } from "../agents/continuity.js";
import { readStoredChapterContent } from "../pipeline/revise-mode.js";
import { chapterReviewContentHash } from "./chapter-review-hash.js";
import type { LengthCountingMode } from "../models/length-governance.js";
import { countChapterLength, resolveLengthCountingMode } from "./length-metrics.js";

export interface PlanningSeedMaterials {
  readonly authorIntent: string;
  readonly currentFocus: string;
  readonly brief: string;
  readonly previousEndingExcerpt?: string;
}

async function readFileOrDefault(path: string): Promise<string> {
  try {
    return await readFile(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

const TAIL_MINIMUM: Record<LengthCountingMode, number> = { en_words: 600, zh_chars: 1000 };

/** The previous chapter's ending: whole paragraphs from the end until the minimum length, at most the whole body. */
export async function readPreviousChapterTail(
  bookDir: string,
  chapterNumber: number,
  countingMode: LengthCountingMode,
): Promise<string | undefined> {
  const previousChapter = chapterNumber - 1;
  if (previousChapter < 1) {
    return undefined;
  }

  const chaptersDir = join(bookDir, "chapters");
  const padded = String(previousChapter).padStart(4, "0");
  try {
    const files = await readdir(chaptersDir);
    const match = files.find((file) => file.startsWith(padded) && file.endsWith(".md"));
    if (!match) {
      return undefined;
    }
    const markdown = await readFile(join(chaptersDir, match), "utf-8");
    const body = markdown
      .split("\n")
      .slice(1)
      .join("\n")
      .trim();
    if (!body) {
      return undefined;
    }
    let paragraphs = body.split(/\n\s*\n/);
    // A chapter whose paragraphs are separated by single newlines would otherwise come back whole.
    if (
      paragraphs.length === 1
      && body.includes("\n")
      && countChapterLength(body, countingMode) > TAIL_MINIMUM[countingMode]
    ) {
      paragraphs = body.split(/\n+/).filter((line) => line.trim());
    }
    const taken: string[] = [];
    for (let i = paragraphs.length - 1; i >= 0; i--) {
      taken.unshift(paragraphs[i]!);
      if (countChapterLength(taken.join("\n\n"), countingMode) >= TAIL_MINIMUM[countingMode]) break;
    }
    return taken.join("\n\n");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function loadPlanningSeedMaterials(params: {
  readonly bookDir: string;
  readonly chapterNumber: number;
  readonly language: "zh" | "en";
}): Promise<PlanningSeedMaterials> {
  const storyDir = join(params.bookDir, "story");
  const sourcePaths = {
    authorIntent: join(storyDir, "author_intent.md"),
    currentFocus: join(storyDir, "current_focus.md"),
    brief: join(storyDir, "brief.md"),
  } as const;
  const [
    authorIntent,
    currentFocus,
    previousEndingExcerpt,
    brief,
  ] = await Promise.all([
    readFileOrDefault(sourcePaths.authorIntent),
    readFileOrDefault(sourcePaths.currentFocus),
    readPreviousChapterTail(params.bookDir, params.chapterNumber, resolveLengthCountingMode(params.language)),
    readFileOrDefault(sourcePaths.brief),
  ]);

  return {
    authorIntent,
    // The shipped template says nothing about this chapter.
    currentFocus: isTemplateCurrentFocus(currentFocus) ? "" : currentFocus,
    brief,
    previousEndingExcerpt,
  };
}

/** The previous chapter's craft note, when it was made for the chapter's current text. */
export async function readPreviousCraftNote(
  bookDir: string,
  chapterNumber: number,
): Promise<string | undefined> {
  const previous = chapterNumber - 1;
  if (previous < 1) return undefined;
  let raw: string;
  try {
    raw = await readFile(join(bookDir, "chapters", "index.json"), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const entry = z.array(ChapterMetaSchema).parse(JSON.parse(raw)).find((c) => c.number === previous);
  const notes = entry?.observations.filter((o) => o.code === CRAFT_NOTE_CODE) ?? [];
  if (notes.length === 0) return undefined;
  let text: string;
  try {
    text = await readStoredChapterContent(bookDir, previous);
  } catch (error) {
    // No chapter file (or chapters directory) means there is no text to match a note against.
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || /file not found/.test((error as Error).message)) return undefined;
    throw error;
  }
  const hash = chapterReviewContentHash(text, previous);
  return notes.find((o) => o.targetHash === hash)?.summary;
}

export async function readRecentChapterTrail(
  bookDir: string,
  chapterNumber: number,
): Promise<string | undefined> {
  let raw: string;
  try {
    raw = await readFile(join(bookDir, "story/state/chapter_summaries.json"), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const { rows } = ChapterSummariesStateSchema.parse(JSON.parse(raw));
  const recent = rows
    .filter((row) => row.chapter < chapterNumber)
    .sort((a, b) => a.chapter - b.chapter)
    .filter((row) => row.chapterType.trim() !== "" || row.mood.trim() !== "")
    .slice(-5);
  if (recent.length === 0) return undefined;
  return recent.map((row) => `Chapter ${row.chapter}: ${row.chapterType} · ${row.mood}`).join("\n");
}
