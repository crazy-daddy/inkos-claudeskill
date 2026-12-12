// `inkos revise` without --mode: the chapter's open issues pick the mode (spec Q20).
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_REVISE_MODE, type ReviseMode } from "../agents/reviser.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";

/**
 * Open issues are `issue` findings (not execution or scope) on the current
 * text. Any `structural` one picks rework; a non-empty set of only `local`
 * ones picks spot-fix; anything else keeps the default mode.
 */
export function pickReviseMode(observations: ReadonlyArray<Observation>, currentHash: string): ReviseMode {
  const open = observations.filter((o) => o.assessment === "issue" && o.category !== "execution" && o.category !== "scope" && o.targetHash === currentHash);
  if (open.some((o) => o.repairScope === "structural")) return "rework";
  if (open.length > 0 && open.every((o) => o.repairScope === "local")) return "spot-fix";
  return DEFAULT_REVISE_MODE;
}

/** A saved chapter's text without its title line, as the pipeline reads it. */
export async function readStoredChapterContent(bookDir: string, chapterNumber: number): Promise<string> {
  const chaptersDir = join(bookDir, "chapters");
  const paddedNum = String(chapterNumber).padStart(4, "0");
  const chapterFile = (await readdir(chaptersDir)).find((f) => f.startsWith(paddedNum) && f.endsWith(".md"));
  if (!chapterFile) throw new Error(`Chapter ${chapterNumber} file not found in ${chaptersDir}`);
  const raw = await readFile(join(chaptersDir, chapterFile), "utf-8");
  const lines = raw.split("\n");
  const contentStart = lines.findIndex((l, i) => i > 0 && l.trim().length > 0);
  return contentStart >= 0 ? lines.slice(contentStart).join("\n") : raw;
}

/** The mode for a revise of `chapterNumber` (the latest when absent) from its index entry and current text. */
export async function reviseModeForChapter(bookDir: string, index: ReadonlyArray<ChapterMeta>, chapterNumber?: number): Promise<ReviseMode> {
  const target = chapterNumber ?? Math.max(0, ...index.map((c) => c.number));
  const entry = index.find((c) => c.number === target);
  if (!entry) return DEFAULT_REVISE_MODE;
  const content = await readStoredChapterContent(bookDir, target);
  return pickReviseMode(entry.observations, chapterReviewContentHash(content, target));
}
