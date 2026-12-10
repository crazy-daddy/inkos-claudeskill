// `inkos revise` without --mode: the chapter's open issues pick the mode (spec Q20).
// Synthetic book only: no operator content.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { StateManager, chapterReviewContentHash, type ChapterMeta } from "@actalk/inkos-core";

let projectRoot = "";
const passedModes: unknown[] = [];
const logMock = vi.fn();

vi.mock("@actalk/inkos-core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@actalk/inkos-core")>()),
  PipelineRunner: class { constructor(_config: unknown) {} },
  createReviseChapterTool: () => ({}),
  executeExplicitCapabilityTool: async (input: { parameters: { mode: unknown } }) => {
    passedModes.push(input.parameters.mode);
    return { data: { chapterNumber: 1, wordCount: 5, changed: false, observations: [] } };
  },
}));

vi.mock("../utils.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils.js")>()),
  loadConfig: async () => ({}),
  buildPipelineConfig: () => ({}),
  findProjectRoot: () => projectRoot,
  resolveBookId: async (id: string | undefined) => id ?? "tide",
  resolveCliProfileSkills: async () => [],
  log: (message: string) => logMock(message),
  logError: (message: string) => logMock(message),
}));

const NOW = "2026-12-10T00:00:00.000Z";
const BODY = "The keeper lit the lamp.";

async function bookWithIssues(scopes: ReadonlyArray<"local" | "structural">): Promise<void> {
  projectRoot = await mkdtemp(join(tmpdir(), "inkos-cli-revise-mode-"));
  const state = new StateManager(projectRoot);
  await state.saveBookConfig("tide", { id: "tide", title: "Tide", genre: "general", platform: "other", status: "active", language: "en", targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW });
  await mkdir(join(state.bookDir("tide"), "chapters"), { recursive: true });
  await writeFile(join(state.bookDir("tide"), "chapters", "0001_Light.md"), `# Chapter 1: Light\n\n${BODY}`);
  const hash = chapterReviewContentHash(BODY, 1);
  await state.saveChapterIndex("tide", [{
    number: 1, title: "Light", wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated",
    observations: scopes.map((repairScope, i) => ({ code: `f${i}`, summary: "s", evidence: [], category: "quality", assessment: "issue", targetHash: hash, repairScope })),
  } as unknown as ChapterMeta]);
}

describe("inkos revise without --mode", () => {
  const roots: string[] = [];
  beforeEach(() => { passedModes.length = 0; logMock.mockClear(); });
  afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

  async function revise(args: string[]): Promise<void> {
    roots.push(projectRoot);
    const { reviseCommand } = await import("../commands/revise.js");
    await reviseCommand.parseAsync(["node", "revise", ...args]);
  }

  it("passes spot-fix to the tool when every open issue is local", async () => {
    await bookWithIssues(["local", "local"]);
    await revise(["tide", "1"]);
    expect(passedModes).toEqual(["spot-fix"]);
    expect(logMock.mock.calls.some(([line]) => String(line).includes("[mode: spot-fix]"))).toBe(true);
  });

  it("passes rework when one open issue is structural", async () => {
    await bookWithIssues(["local", "structural"]);
    await revise(["tide", "1"]);
    expect(passedModes).toEqual(["rework"]);
  });

  it("keeps an explicit --mode", async () => {
    await bookWithIssues(["local"]);
    await revise(["tide", "1", "--mode", "polish"]);
    expect(passedModes).toEqual(["polish"]);
  });
});
