// `inkos revise` without --mode or --brief and without an open issue changes nothing (D-4).
// Synthetic book only: no operator content.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_REVISE_MODE, StateManager, chapterReviewContentHash, type ChapterMeta } from "@actalk/inkos-core";
import { formatNotifyReviseBody } from "../localization.js";

let projectRoot = "";
const calls: unknown[] = [];
const notifications: Array<{ title: string; body: string }> = [];
const logMock = vi.fn();

vi.mock("@actalk/inkos-core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@actalk/inkos-core")>()),
  PipelineRunner: class { constructor(_config: unknown) {} },
  createReviseChapterTool: () => ({}),
  executeExplicitCapabilityTool: async (input: { parameters: { mode: unknown } }) => {
    calls.push(input.parameters.mode);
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

vi.mock("../notify-helper.js", () => ({
  sendCommandNotification: async (payload: { title: string; body: string }) => { notifications.push(payload); },
}));

const NOW = "2026-12-10T00:00:00.000Z";
const BODY = "The keeper lit the lamp.";

function obs(code: string, assessment: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { code, summary: `${code} summary`, evidence: [], category: "quality", assessment, targetHash: chapterReviewContentHash(BODY, 1), ...extra };
}

describe("inkos revise without an open issue", () => {
  const roots: string[] = [];
  beforeEach(() => { calls.length = 0; notifications.length = 0; logMock.mockClear(); });
  afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

  async function revise(observations: Record<string, unknown>[] | undefined, args: string[]): Promise<string> {
    projectRoot = await mkdtemp(join(tmpdir(), "inkos-cli-revise-bare-"));
    roots.push(projectRoot);
    const state = new StateManager(projectRoot);
    await state.saveBookConfig("tide", { id: "tide", title: "Tide", genre: "general", platform: "other", status: "active", language: "en", targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW });
    await mkdir(join(state.bookDir("tide"), "chapters"), { recursive: true });
    await writeFile(join(state.bookDir("tide"), "chapters", "0001_Light.md"), `# Chapter 1: Light\n\n${BODY}`);
    await state.saveChapterIndex("tide", [{
      number: observations === undefined ? 2 : 1, title: "Light", wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations: observations ?? [],
    } as unknown as ChapterMeta]);
    // commander keeps an option's value between parseAsync calls on the same command.
    vi.resetModules();
    const { reviseCommand } = await import("../commands/revise.js");
    await reviseCommand.parseAsync(["node", "revise", ...args]);
    return logMock.mock.calls.map((c) => String(c[0])).join("\n");
  }

  const two = (): Record<string, unknown>[] => [obs("voice-drift", "observation"), obs("craft-note", "observation")];

  it("--json prints the current observations and makes no tool call", async () => {
    const logged = await revise(two(), ["tide", "1", "--json"]);
    expect(JSON.parse(logged)).toEqual({ chapterNumber: 1, changed: false, observations: two() });
    expect(calls).toEqual([]);
  });

  it("says how many findings are for an earlier text", async () => {
    const logged = await revise([obs("voice-drift", "observation"), obs("old", "issue", { targetHash: "old" })], ["tide", "1"]);
    expect(logged).toContain("1 findings are for an earlier text and are not shown.");
    expect(calls).toEqual([]);
  });

  it("--notify sends one revise notification", async () => {
    await revise(two(), ["tide", "1", "--notify"]);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.body).toBe(formatNotifyReviseBody("en", { chapterNumber: 1, changed: false, wordCount: 5, observationCount: 2 }));
  });

  it("calls the tool with the default mode when the index has no entry", async () => {
    await revise(undefined, ["tide", "1"]);
    expect(calls).toEqual([DEFAULT_REVISE_MODE]);
  });

  it("--brief still revises", async () => {
    await revise(two(), ["tide", "1", "--brief", "x"]);
    expect(calls).toHaveLength(1);
  });
});
