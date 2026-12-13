// pickReviseMode / reviseModeForChapter (spec Q20: repairScope picks the revise mode).
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_REVISE_MODE } from "../agents/reviser.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import { pickReviseMode, reviseModeForChapter, reviseTarget } from "../pipeline/revise-mode.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";

const finding = (code: string, extra: Partial<Observation>): Observation =>
  ({ code, summary: `${code} summary`, evidence: [], category: "quality", assessment: "issue", targetHash: "h", ...extra }) as Observation;

describe("pickReviseMode", () => {
  it("spot-fix when every open issue is local", () => {
    expect(pickReviseMode([finding("a", { repairScope: "local" }), finding("b", { repairScope: "local" })], "h")).toBe("spot-fix");
  });

  it("rework when one open issue is structural", () => {
    expect(pickReviseMode([finding("a", { repairScope: "local" }), finding("b", { repairScope: "structural" })], "h")).toBe("rework");
  });

  it("the default with no open issue, an unknown or missing scope", () => {
    expect(pickReviseMode([], "h")).toBe(DEFAULT_REVISE_MODE);
    expect(pickReviseMode([finding("a", { repairScope: "local" }), finding("b", { repairScope: "unknown" })], "h")).toBe(DEFAULT_REVISE_MODE);
    expect(pickReviseMode([finding("a", {})], "h")).toBe(DEFAULT_REVISE_MODE);
  });

  it("ignores observations, stale findings and execution or scope findings", () => {
    const ignored = [
      finding("o", { assessment: "observation", repairScope: "structural" }),
      finding("s", { targetHash: "old", repairScope: "structural" }),
      finding("e", { category: "execution", repairScope: "structural" }),
      finding("c", { category: "scope", repairScope: "structural" }),
    ];
    expect(pickReviseMode([...ignored, finding("a", { repairScope: "local" })], "h")).toBe("spot-fix");
  });
});

describe("reviseModeForChapter", () => {
  const roots: string[] = [];
  afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

  it("reads the latest chapter's text and index entry", async () => {
    const bookDir = await mkdtemp(join(tmpdir(), "inkos-revise-mode-"));
    roots.push(bookDir);
    await mkdir(join(bookDir, "chapters"));
    const body = "The keeper lit the lamp.";
    await writeFile(join(bookDir, "chapters", "0001_Dark.md"), "# Chapter 1: Dark\n\nThe tower was dark.");
    await writeFile(join(bookDir, "chapters", "0002_Light.md"), `# Chapter 2: Light\n\n${body}`);
    const hash = chapterReviewContentHash(body, 2);
    const index = [
      { number: 1, observations: [] },
      { number: 2, observations: [finding("a", { targetHash: hash, repairScope: "local" })] },
    ] as unknown as ChapterMeta[];
    expect(await reviseModeForChapter(bookDir, index)).toBe("spot-fix");
    expect(await reviseModeForChapter(bookDir, index, 1)).toBe(DEFAULT_REVISE_MODE);
  });
});

describe("reviseTarget", () => {
  const roots: string[] = [];
  afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

  async function book(): Promise<{ bookDir: string; hash: string }> {
    const bookDir = await mkdtemp(join(tmpdir(), "inkos-revise-target-"));
    roots.push(bookDir);
    await mkdir(join(bookDir, "chapters"));
    const body = "The keeper lit the lamp.";
    await writeFile(join(bookDir, "chapters", "0001_Light.md"), `# Chapter 1: Light\n\n${body}`);
    return { bookDir, hash: chapterReviewContentHash(body, 1) };
  }

  it("counts current observations and stale findings apart, with no open issue", async () => {
    const { bookDir, hash } = await book();
    const note = finding("n", { assessment: "observation", targetHash: hash });
    const index = [{ number: 1, observations: [note, finding("s", { targetHash: "old", repairScope: "local" })] }] as unknown as ChapterMeta[];
    expect(await reviseTarget(bookDir, index, 1)).toEqual({ chapterNumber: 1, mode: DEFAULT_REVISE_MODE, openIssues: 0, current: [note], stale: 1 });
  });

  it("picks spot-fix with one current local issue", async () => {
    const { bookDir, hash } = await book();
    const index = [{ number: 1, observations: [finding("a", { targetHash: hash, repairScope: "local" })] }] as unknown as ChapterMeta[];
    const target = await reviseTarget(bookDir, index, 1);
    expect(target?.mode).toBe("spot-fix");
    expect(target?.openIssues).toBe(1);
  });

  it("is undefined without an index entry", async () => {
    const { bookDir } = await book();
    expect(await reviseTarget(bookDir, [], 1)).toBeUndefined();
  });

  it("targets the latest chapter without a number", async () => {
    const { bookDir } = await book();
    const index = [{ number: 1, observations: [] }] as unknown as ChapterMeta[];
    expect((await reviseTarget(bookDir, index))?.chapterNumber).toBe(1);
  });
});
