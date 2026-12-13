import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { StateManager } from "../state/manager.js";
import { readPreviousCraftNote } from "../utils/planning-materials.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";
import { readStoredChapterContent } from "../pipeline/revise-mode.js";
import type { ChapterMeta } from "../models/chapter.js";

const NOW = "2026-01-01T00:00:00.000Z";
const BODY = "The keeper watched the lamp.\n";

describe("readPreviousCraftNote", () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  const meta = (n: number, observations: ChapterMeta["observations"]): ChapterMeta => ({
    number: n, title: String(n), wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations,
  });
  const obs = (code: string, summary: string, targetHash: string): ChapterMeta["observations"][number] => ({
    code, summary, evidence: [], category: "quality", assessment: "observation", targetHash,
  });

  async function book(): Promise<{ root: string; bookDir: string; hash: string }> {
    const root = await mkdtemp(join(tmpdir(), "planning-materials-"));
    roots.push(root);
    const bookDir = join(root, "works/story/source");
    await mkdir(join(bookDir, "chapters"), { recursive: true });
    await writeFile(join(bookDir, "chapters/0001_One.md"), "# Chapter 1: One\n\nOne.\n");
    await writeFile(join(bookDir, "chapters/0002_Two.md"), `# Chapter 2: Two\n\n${BODY}`);
    const hash = chapterReviewContentHash(await readStoredChapterContent(bookDir, 2), 2);
    return { root, bookDir, hash };
  }
  const save = (root: string, bookDir: string, index: ChapterMeta[]) =>
    new StateManager(root).saveChapterIndexAt(bookDir, index);

  it("returns the summary of a current note on the previous chapter", async () => {
    const { root, bookDir, hash } = await book();
    await save(root, bookDir, [meta(1, []), meta(2, [obs("craft-note", "NOTE", hash)])]);
    expect(await readPreviousCraftNote(bookDir, 3)).toBe("NOTE");
  });

  it("returns undefined for a stale targetHash", async () => {
    const { root, bookDir } = await book();
    await save(root, bookDir, [meta(1, []), meta(2, [obs("craft-note", "NOTE", "stale-hash")])]);
    expect(await readPreviousCraftNote(bookDir, 3)).toBeUndefined();
  });

  it("returns undefined when the note is on an earlier chapter", async () => {
    const { root, bookDir, hash } = await book();
    await save(root, bookDir, [meta(1, [obs("craft-note", "NOTE", hash)]), meta(2, [])]);
    expect(await readPreviousCraftNote(bookDir, 3)).toBeUndefined();
  });

  it("returns undefined without a chapter index", async () => {
    const { bookDir } = await book();
    expect(await readPreviousCraftNote(bookDir, 3)).toBeUndefined();
  });

  it("returns the first of two craft notes", async () => {
    const { root, bookDir, hash } = await book();
    await save(root, bookDir, [meta(1, []), meta(2, [obs("craft-note", "FIRST", hash), obs("craft-note", "SECOND", hash)])]);
    expect(await readPreviousCraftNote(bookDir, 3)).toBe("FIRST");
  });

  it("returns undefined for a voice-drift observation only", async () => {
    const { root, bookDir, hash } = await book();
    await save(root, bookDir, [meta(1, []), meta(2, [obs("voice-drift", "DRIFT", hash)])]);
    expect(await readPreviousCraftNote(bookDir, 3)).toBeUndefined();
  });
});
