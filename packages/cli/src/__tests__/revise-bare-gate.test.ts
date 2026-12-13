// Goal gate G-7 of the narrative audits plan. Synthetic book only: no operator content.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, describe, vi } from "vitest";
import { StateManager, chapterReviewContentHash, type ChapterMeta } from "@actalk/inkos-core";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";

let projectRoot = "";
const calls: unknown[] = [];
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

const NOW = "2026-12-10T00:00:00.000Z";
const BODY = "The keeper lit the lamp.";

function obs(code: string, assessment: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { code, summary: `${code} summary`, evidence: [], category: "quality", assessment, targetHash: chapterReviewContentHash(BODY, 1), ...extra };
}

const NOTES = (): Record<string, unknown>[] => [obs("voice-drift", "observation"), obs("craft-note", "observation")];

const roots: string[] = [];

async function run(observations: Record<string, unknown>[], args: string[]): Promise<{ calls: unknown[]; logged: string }> {
  projectRoot = await mkdtemp(join(tmpdir(), "inkos-cli-revise-bare-"));
  roots.push(projectRoot);
  const state = new StateManager(projectRoot);
  await state.saveBookConfig("tide", { id: "tide", title: "Tide", genre: "general", platform: "other", status: "active", language: "en", targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW });
  await mkdir(join(state.bookDir("tide"), "chapters"), { recursive: true });
  await writeFile(join(state.bookDir("tide"), "chapters", "0001_Light.md"), `# Chapter 1: Light\n\n${BODY}`);
  await state.saveChapterIndex("tide", [{
    number: 1, title: "Light", wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations,
  } as unknown as ChapterMeta]);
  // commander keeps an option's value between parseAsync calls on the same command.
  vi.resetModules();
  const { reviseCommand } = await import("../commands/revise.js");
  await reviseCommand.parseAsync(["node", "revise", ...args]);
  return { calls: [...calls], logged: logMock.mock.calls.map((c) => String(c[0])).join("\n") };
}

// Spec wording: "Given chapter 1 whose saved observations on the current text are one `voice-drift`
// and one `craft-note` (both `observation`), `inkos revise tide 1` does not call
// `executeExplicitCapabilityTool` and logs both codes and \"nothing revised\"; `inkos revise tide 1
// --mode rewrite` calls it with mode `rewrite`; a chapter with an open `local` issue still calls it
// with `spot-fix`."
describe("narrative-audits gate, G-7", () => {
  beforeEach(() => { calls.length = 0; logMock.mockClear(); });
  afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

  markedGateTest("G-7: a bare revise without an open issue makes no tool call", async () => {
    const { calls: made } = await run(NOTES(), ["tide", "1"]);
    const observed = { calls: made };
    gateAssertions(() => expect(observed).toEqual({ calls: [] }));
  });

  markedGateTest("G-7: it logs both codes", async () => {
    const { logged } = await run(NOTES(), ["tide", "1"]);
    const observed = { codes: [logged.includes("voice-drift"), logged.includes("craft-note")] };
    gateAssertions(() => expect(observed).toEqual({ codes: [true, true] }));
  });

  markedGateTest("G-7: it says nothing was revised", async () => {
    const { logged } = await run(NOTES(), ["tide", "1"]);
    const observed = { nothing: logged.includes("nothing revised") };
    gateAssertions(() => expect(observed).toEqual({ nothing: true }));
  });

  gateTest("G-7: --mode rewrite still revises", async () => {
    const { calls: made } = await run(NOTES(), ["tide", "1", "--mode", "rewrite"]);
    const observed = { calls: made };
    gateAssertions(() => expect(observed).toEqual({ calls: ["rewrite"] }));
  });

  gateTest("G-7: an open local issue still picks spot-fix", async () => {
    const { calls: made } = await run([obs("f0", "issue", { repairScope: "local" })], ["tide", "1"]);
    const observed = { calls: made };
    gateAssertions(() => expect(observed).toEqual({ calls: ["spot-fix"] }));
  });
});
