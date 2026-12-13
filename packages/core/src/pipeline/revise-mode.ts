// `inkos revise` without --mode: the chapter's open issues pick the mode (spec Q20).
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_REVISE_MODE, type ReviseMode } from "../agents/reviser.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";

/** The open issues: `issue` findings (not execution or scope) on the current text. */
export function openIssues(observations: ReadonlyArray<Observation>, currentHash: string): Observation[] {
  return observations.filter((o) => o.assessment === "issue" && o.category !== "execution" && o.category !== "scope" && o.targetHash === currentHash);
}

/**
 * Open issues are `issue` findings (not execution or scope) on the current
 * text. Any `structural` one picks rework; a non-empty set of only `local`
 * ones picks spot-fix; anything else keeps the default mode.
 */
export function pickReviseMode(observations: ReadonlyArray<Observation>, currentHash: string): ReviseMode {
  const open = openIssues(observations, currentHash);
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

/** What a revise of `chapterNumber` (the latest when absent) would act on, or undefined without an index entry. */
export async function reviseTarget(bookDir: string, index: ReadonlyArray<ChapterMeta>, chapterNumber?: number): Promise<{ chapterNumber: number; mode: ReviseMode; openIssues: number; current: Observation[]; stale: number } | undefined> {
  const target = chapterNumber ?? Math.max(0, ...index.map((c) => c.number));
  const entry = index.find((c) => c.number === target);
  if (!entry) return undefined;
  const content = await readStoredChapterContent(bookDir, target);
  const hash = chapterReviewContentHash(content, target);
  const current = entry.observations.filter((o) => o.targetHash === hash);
  return {
    chapterNumber: target,
    mode: pickReviseMode(entry.observations, hash),
    openIssues: openIssues(entry.observations, hash).length,
    current,
    stale: entry.observations.length - current.length,
  };
}

/** The mode for a revise of `chapterNumber` (the latest when absent) from its index entry and current text. */
export async function reviseModeForChapter(bookDir: string, index: ReadonlyArray<ChapterMeta>, chapterNumber?: number): Promise<ReviseMode> {
  return (await reviseTarget(bookDir, index, chapterNumber))?.mode ?? DEFAULT_REVISE_MODE;
}
