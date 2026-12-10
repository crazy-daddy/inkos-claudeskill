// `inkos review` prints a finding's repairScope (spec Q20: the field has readers).
// Synthetic book only: no operator content.
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { StateManager, createWorkManifest, saveWorkManifest, type ChapterMeta } from "@actalk/inkos-core";

const cliEntry = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "index.js");
const NOW = "2026-12-10T00:00:00.000Z";
const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

it("prints repairScope beside a finding that has one", async () => {
  const root = await mkdtemp(join(tmpdir(), "inkos-review-scope-"));
  roots.push(root);
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("INKOS_"))), HOME: root };
  spawnSync("node", [cliEntry, "init"], { cwd: root, env, encoding: "utf-8" });
  await saveWorkManifest(root, createWorkManifest({ id: "tide", title: "Tide", profileId: "longform-novel", language: "en" }));
  const state = new StateManager(root);
  await state.saveBookConfig("tide", { id: "tide", title: "Tide", genre: "general", platform: "other", status: "active", language: "en", targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW });
  await state.saveChapterIndex("tide", [{
    number: 1, title: "Watch 1", wordCount: 6, createdAt: NOW, updatedAt: NOW, provenance: "generated",
    observations: [
      { code: "bell", assessment: "issue", summary: "The bell rings twice.", evidence: [], repairScope: "local" },
      { code: "tone", assessment: "observation", summary: "A quieter close would fit.", evidence: [] },
    ],
  } as unknown as ChapterMeta]);
  const result = spawnSync("node", [cliEntry, "review", "tide"], { cwd: root, env, encoding: "utf-8" });
  const lines = (result.stdout ?? "").split("\n");
  expect(lines.find((line) => line.includes("bell:"))).toContain("[repair: local]");
  expect(lines.find((line) => line.includes("tone:"))).not.toContain("[repair:");
}, 60_000);
