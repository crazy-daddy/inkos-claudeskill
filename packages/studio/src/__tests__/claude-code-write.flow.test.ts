// Studio's Write next on a claude-code project reaches the pipeline: it
// passes the next chapter number, so the first step (the planner memo) runs.
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  StateManager,
  createInitialRuntimeState,
  createWorkManifest,
  saveWorkManifest,
} from "@actalk/inkos-core";
import { createStudioServer } from "../api/server.js";
import { argValue, installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";

// Same book as the CLI gate's setupGateBook (packages/cli/src/__tests__/claude-code.flow.test.ts).
async function setupGateBook(root: string): Promise<void> {
  const id = "gate";
  const state = new StateManager(root);
  const bookDir = state.bookDir(id);
  const now = new Date().toISOString();
  await saveWorkManifest(root, createWorkManifest({ id, title: "Gate", profileId: "longform-novel", language: "en" }));
  await state.saveBookConfig(id, {
    id, title: "Gate", genre: "general", platform: "other", status: "active", targetChapters: 1,
    chapterWordCount: 20, minChapterLength: 1, maxChapterLength: 30, language: "en", createdAt: now, updatedAt: now,
  });
  await mkdir(join(bookDir, "story/outline"), { recursive: true });
  const files: Record<string, string> = {
    "outline/story_frame.md": "The witness leaves with the key.",
    "outline/volume_map.md": "One departure scene.",
    "book_rules.md": "Preserve the ledger closing.",
    "book_rules.json": JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }),
  };
  for (const [name, content] of Object.entries(files)) await writeFile(join(bookDir, "story", name), content);
  await createInitialRuntimeState({ bookDir, language: "en" });
  await state.saveChapterIndex(id, []);
  await state.snapshotState(id, 0);
}

describe("Studio Write next on a claude-code project", () => {
  let base: string;
  let root: string;
  let logPath: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "inkos-studio-claude-code-write-"));
    root = join(base, "project");
    const bin = join(base, "bin");
    await Promise.all([mkdir(join(root, ".inkos"), { recursive: true }), mkdir(bin)]);
    await writeFile(join(root, "inkos.json"), JSON.stringify({
      name: "gate", version: "0.1.0", language: "en",
      llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true },
    }));
    await setupGateBook(root);
    const fake = await installFakeClaude(bin, []);
    logPath = fake.logPath;
    for (const [key, value] of Object.entries(fake.env)) {
      savedEnv[key] = process.env[key];
      process.env[key] = value;
    }
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(base, { recursive: true, force: true });
  });

  it("starts the planner step for the next chapter", async () => {
    const app = createStudioServer({} as never, root);
    const response = await app.request("/api/v1/books/gate/write-next", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
    });
    expect(await response.json()).toMatchObject({ status: "writing" });
    const memoInvocations = () => readFakeLog(logPath)
      .filter((invocation) => argValue(invocation.argv, "--allowedTools") === "mcp__inkos__submit_chapter_memo").length;
    const deadline = Date.now() + 10_000;
    while (memoInvocations() === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    expect(memoInvocations()).toBe(1);
    // The action runs on after the response; it logs its usage line when it settles.
    // Wait for that so the project folder is not removed under it.
    const usageLog = join(root, ".inkos", "claude-code-usage.jsonl");
    while (!existsSync(usageLog) && Date.now() < deadline + 10_000) await new Promise((r) => setTimeout(r, 100));
    expect(existsSync(usageLog)).toBe(true);
  }, 30_000);
});
