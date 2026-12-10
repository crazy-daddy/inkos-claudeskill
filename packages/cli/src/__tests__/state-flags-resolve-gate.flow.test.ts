// State-flags goal gate part 6 (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 1): `inkos review <book> --resolve <n>`. Synthetic book only: no operator content.
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StateManager, createWorkManifest, saveWorkManifest, syncWorkSourceArtifacts, type ChapterMeta } from "@actalk/inkos-core";
import { gateAssertions, gateTest } from "./helpers/gate.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const cliEntry = resolve(testDir, "..", "..", "dist", "index.js");
const BOOK = "tide";
const NOW = "2026-12-10T00:00:00.000Z";
const SCOPE = "lamp / state / from chapter 4";

function run(cwd: string, args: string[]): { code: number; stdout: string; stderr: string } {
  const result = spawnSync("node", [cliEntry, ...args], {
    cwd, encoding: "utf-8", timeout: 30_000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("INKOS_"))), HOME: cwd },
  });
  return { code: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/** A book whose chapter 4 holds one disputed-record flag, one unavailable flag and one auditor observation. */
async function seedFlaggedBook(root: string): Promise<StateManager> {
  run(root, ["init"]);
  await saveWorkManifest(root, createWorkManifest({ id: BOOK, title: "Tide", profileId: "longform-novel", language: "en" }));
  const state = new StateManager(root);
  await state.saveBookConfig(BOOK, {
    id: BOOK, title: "Tide", genre: "general", platform: "other", status: "active", language: "en",
    targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW,
  });
  const index: ChapterMeta[] = [1, 2, 3, 4].map((number) => ({
    number, title: `Watch ${number}`, wordCount: 6, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations: [],
  }) as unknown as ChapterMeta);
  (index[3] as { observations: unknown[] }).observations = [
    { code: "STATE_RECORD_DISPUTED", category: "execution", assessment: "issue", scope: SCOPE, summary: "The lamp is out in line 1.", evidence: [] },
    { code: "state-validation-unavailable", category: "execution", assessment: "unavailable", scope: "state-projection", summary: "State validation was unavailable.", evidence: [] },
    { code: "continuity", summary: "The bell rings once, not twice.", evidence: [] },
  ];
  await state.saveChapterIndex(BOOK, index);
  await syncWorkSourceArtifacts({ projectRoot: root, workId: BOOK, accept: true });
  return state;
}

describe("state-flags gate, part 6: review --resolve", () => {
  let root: string;
  let listing: { code: number; stdout: string };
  let resolved: { code: number; stdout: string };
  let entry4: ChapterMeta;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "inkos-resolve-gate-"));
    const state = await seedFlaggedBook(root);
    listing = run(root, ["review", BOOK]);
    resolved = run(root, ["review", BOOK, "--resolve", "4"]);
    entry4 = (await state.loadChapterIndex(BOOK)).find((chapter) => chapter.number === 4)!;
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  gateTest("part6: --resolve exits 0 and prints 2", () => {
    gateAssertions(() => {
      expect({ code: resolved.code, printed: resolved.stdout.includes("Chapter 4: removed 2 state flag(s).") }).toEqual({ code: 0, printed: true });
    });
  });

  gateTest("part6: only the auditor observation is left", () => {
    gateAssertions(() => {
      expect(entry4.observations.map((o) => o.code)).toEqual(["continuity"]);
    });
  });

  gateTest("part6: the listing shows both flags with the record's scope", () => {
    gateAssertions(() => {
      const lines = listing.stdout.split("\n");
      expect({
        disputed: lines.some((l) => l.includes("STATE_RECORD_DISPUTED") && l.includes(SCOPE)),
        unavailable: lines.some((l) => l.includes("state-validation-unavailable")),
      }).toEqual({ disputed: true, unavailable: true });
    });
  });
});

describe("review --resolve while the book is busy", () => {
  let root: string;
  let outcome: { code: number; unchanged: boolean };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "inkos-resolve-busy-"));
    const state = await seedFlaggedBook(root);
    const before = await state.loadChapterIndex(BOOK);
    const release = await state.acquireBookLock(BOOK);
    try {
      const result = run(root, ["review", BOOK, "--resolve", "4"]);
      outcome = { code: result.code, unchanged: JSON.stringify(await state.loadChapterIndex(BOOK)) === JSON.stringify(before) };
    } finally {
      await release();
    }
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("--resolve fails while the book is busy", () => {
    expect(outcome).toEqual({ code: 1, unchanged: true });
  });
});
