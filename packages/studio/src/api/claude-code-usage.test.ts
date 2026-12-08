import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as core from "@actalk/inkos-core";

vi.mock("@actalk/inkos-core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@actalk/inkos-core")>(),
  executeExplicitCapabilityTool: vi.fn(),
}));

const { executeWithClaudeUsage } = await import("./claude-code-usage.js");
const stub = vi.mocked(core.executeExplicitCapabilityTool);

const run = (model: string): core.ClaudeRunLedgerEntry => ({
  step: "submit_chapter_draft", model, usage: { input: 1000, cacheCreation: 0, cacheRead: 0, output: 200 }, ok: true, longestSilenceMs: 10,
});
const RESULT = { ok: true } as unknown as core.ActionResult;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

let root: string;
const input = (workId = "gate") => ({
  projectRoot: root,
  binding: { capabilityId: "longform", actionId: "write_chapters", profileId: "longform-novel", risk: "recoverable-write" },
  tool: {},
  parameters: {},
  workId,
}) as unknown as Parameters<typeof executeWithClaudeUsage>[0];
const usageLines = () => {
  const path = join(root, ".inkos", "claude-code-usage.jsonl");
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "inkos-studio-usage-"));
  core.takeProcessClaudeUsage();
});
afterEach(async () => {
  stub.mockReset();
  await rm(root, { recursive: true, force: true });
});

describe("executeWithClaudeUsage", () => {
  it("logs one line per action, after it settles", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    stub.mockImplementation(async () => {
      core.recordClaudeRun(run("opus"));
      await tick();
      core.recordClaudeRun(run("opus"));
      await gate;
      return RESULT;
    });
    const pending = executeWithClaudeUsage(input());
    await tick();
    await tick();
    expect(usageLines()).toEqual([]);
    release();
    await expect(pending).resolves.toBe(RESULT);
    expect(usageLines()).toEqual([expect.objectContaining({ command: "studio longform.write_chapters", args: ["gate"], steps: 2 })]);
  });

  it("writes nothing when the action made no claude run", async () => {
    stub.mockResolvedValue(RESULT);
    await executeWithClaudeUsage(input());
    expect(existsSync(join(root, ".inkos", "claude-code-usage.jsonl"))).toBe(false);
  });

  it("logs a rejected action's runs and rejects", async () => {
    stub.mockImplementation(async () => {
      core.recordClaudeRun({ ...run("opus"), ok: false });
      throw new Error("boom");
    });
    await expect(executeWithClaudeUsage(input())).rejects.toThrow("boom");
    expect(usageLines()).toEqual([expect.objectContaining({ steps: 1, failedSteps: 1 })]);
  });

  it("keeps two concurrent actions apart, and leaves outside runs out", async () => {
    stub.mockImplementation(async (args) => {
      const model = args.workId === "a" ? "opus" : "sonnet";
      await tick();
      core.recordClaudeRun(run(model));
      await tick();
      return RESULT;
    });
    const both = Promise.all([executeWithClaudeUsage(input("a")), executeWithClaudeUsage(input("b"))]);
    core.recordClaudeRun(run("haiku"));
    await both;
    const lines = usageLines();
    expect(lines).toHaveLength(2);
    const byArgs = Object.fromEntries(lines.map((line) => [line.args[0], line]));
    expect(byArgs.a).toMatchObject({ steps: 1, byModel: { opus: { steps: 1 } } });
    expect(byArgs.b).toMatchObject({ steps: 1, byModel: { sonnet: { steps: 1 } } });
    expect(lines.some((line) => "haiku" in line.byModel)).toBe(false);
    expect(core.takeProcessClaudeUsage()?.byModel).toHaveProperty("haiku");
  });
});
