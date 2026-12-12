import { createHash } from "node:crypto";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Observation } from "../models/observation.js";
import { loadWorkManifest } from "../harness/work-store.js";
import { resolveStateFlags } from "../pipeline/state-flag-resolve.js";
import { BOOK_ID, seedBookAtChapter3 } from "./helpers/state-flag-book.js";

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

const flag = (code: string): Observation => ({ code, category: "execution", assessment: "issue", scope: "chapter", summary: "Flag.", evidence: [] });

describe("resolveStateFlags", () => {
  it("removes the chapter's state flags, keeps other observations, and accepts hand edits to story files", async () => {
    const root = await mkdtemp(join(tmpdir(), "inkos-resolve-"));
    roots.push(root);
    const { bookDir, state } = await seedBookAtChapter3(root);
    const index = await state.loadChapterIndex(BOOK_ID);
    const continuity: Observation = { code: "continuity", summary: "A slip.", evidence: [] };
    await state.saveChapterIndex(BOOK_ID, index.map((c) => c.number === 3
      ? { ...c, observations: [flag("STATE_RECORD_DISPUTED"), continuity, flag("state-validation-unavailable")] } : c));
    const edited = join(bookDir, "story", "current_state.md");
    await appendFile(edited, "\n- The lamp is lit (hand fix).\n");

    const removed = await resolveStateFlags(root, BOOK_ID, 3);

    const entry3 = (await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 3);
    const manifest = await loadWorkManifest(root, BOOK_ID);
    const artifact = manifest.artifacts.find((a) => a.revisions.some((r) => r.path === "source/story/current_state.md"));
    const current = artifact?.revisions.find((r) => r.id === artifact.currentRevisionId);
    const checksum = `sha256:${createHash("sha256").update(await readFile(edited)).digest("hex")}`;
    expect({ removed, codes: entry3?.observations.map((o) => o.code), accepted: current?.checksum === checksum })
      .toEqual({ removed: 2, codes: ["continuity"], accepted: true });
  });

  it("throws CHAPTER_NOT_FOUND for a chapter the book does not have", async () => {
    const root = await mkdtemp(join(tmpdir(), "inkos-resolve-"));
    roots.push(root);
    await seedBookAtChapter3(root);
    await expect(resolveStateFlags(root, BOOK_ID, 9)).rejects.toMatchObject({ code: "CHAPTER_NOT_FOUND" });
  });
});
