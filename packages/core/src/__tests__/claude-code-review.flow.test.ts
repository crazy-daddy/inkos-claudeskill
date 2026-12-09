// Second demonstration (plan Task 13): the continuity audit (a review step
// with supporting tools, readback and a changing tool list) through `claude -p`.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComposerAgent } from "../agents/composer.js";
import { createLLMClient, type LLMClient } from "../llm/provider.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL } from "../llm/claude-code/constants.js";
import { PipelineRunner } from "../pipeline/runner.js";
import { createWorkManifest, saveWorkManifest } from "../harness/work-store.js";
import { syncWorkSourceArtifacts } from "../harness/source-sync.js";
import { StateManager } from "../state/manager.js";
import { argValue, installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const dirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function claudeCodeClient(): LLMClient {
  return createLLMClient({
    provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL,
    apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0,
  });
}

async function museumBook(): Promise<{ root: string; state: StateManager }> {
  const root = await mkdtemp(join(tmpdir(), "inkos-cc-review-"));
  dirs.push(root);
  const bookId = "museum";
  const state = new StateManager(root);
  const now = new Date().toISOString();
  await saveWorkManifest(root, createWorkManifest({ id: bookId, title: "Inventory", profileId: "longform-novel", language: "en" }));
  await state.saveBookConfig(bookId, { id: bookId, title: "Inventory", genre: "general", platform: "other", status: "active",
    targetChapters: 1, chapterWordCount: 1000, language: "en", createdAt: now, updatedAt: now });
  const dir = state.bookDir(bookId);
  await mkdir(join(dir, "story"), { recursive: true });
  await mkdir(join(dir, "chapters"), { recursive: true });
  await writeFile(join(dir, "story/book_rules.md"), "Review museum records.");
  await state.saveChapterIndex(bookId, [{ number: 1, title: "Inventory", provenance: "imported", wordCount: 20,
    createdAt: now, updatedAt: now, observations: [] } as never]);
  const prose = "The curator labels a pair of paintings: Dawn, Noon, and Dusk.\nThe inventory assigns all three to Gallery B.";
  await syncWorkSourceArtifacts({ projectRoot: root, workId: bookId, accept: true,
    writes: [{ relativePath: "works/museum/source/chapters/0001_Inventory.md", content: `# Chapter 1: Inventory\n\n${prose}\n` }] });
  return { root, state };
}

const OBSERVATION = { code: "COUNT", summary: "A pair lists three names.", category: "quality", assessment: "issue",
  sourceRefs: [{ sourceId: "chapter-1", startLine: 1, endLine: 1 }] };
const FINAL = { summary: "Reviewed.", observationCodes: ["COUNT"] };

describe("claude-code: continuity audit through claude -p", () => {
  it("records an observation, enforces readback and persists the review", async () => {
    const { root, state } = await museumBook();
    const dir = await mkdtemp(join(tmpdir(), "inkos-cc-review-fake-"));
    dirs.push(dir);
    const fake = await installFakeClaude(dir, [{ when: { tool: "submit_chapter_review" }, responses: [
      { toolCalls: [{ name: "record_review_observation", args: OBSERVATION }, { name: "submit_chapter_review", args: FINAL }] },
      { toolCalls: [{ name: "submit_chapter_review", args: FINAL }] },
    ] }]);
    Object.assign(process.env, fake.env);
    vi.spyOn(ComposerAgent.prototype, "selectTaskContext").mockResolvedValue({ chapter: 1, selectedContext: [] } as never);
    const runner = new PipelineRunner({ projectRoot: root, client: claudeCodeClient(), model: "opus" });
    const review = await runner.reviewChapter("museum", 1);
    const log = readFakeLog(fake.logPath);
    const calls = log.flatMap((invocation) => invocation.calls);
    expect(calls[0]).toMatchObject({ name: "record_review_observation", isError: false });
    expect(calls[1]).toMatchObject({ name: "submit_chapter_review", isError: true });
    expect(calls[1]!.text).toContain("WORKER_RESULT_READBACK_REQUIRED");
    // C2: the run ends as soon as the accepted submit's reply is sent, so the fake logs it as sent;
    // its acceptance is the persisted review below.
    expect(log.flatMap((invocation) => invocation.sentCalls).filter((call) => call.name === "submit_chapter_review")).toHaveLength(2);
    expect(review.observations).toMatchObject([{ code: "COUNT", assessment: "issue" }]);
    expect((await state.loadChapterIndex("museum"))[0]!.observations).toEqual(review.observations);
    for (const invocation of log) {
      expect(argValue(invocation.argv, "--model")).toBe("opus");
      expect(invocation.anthropicKeys).toEqual([]);
    }
  }, 30_000);
});
