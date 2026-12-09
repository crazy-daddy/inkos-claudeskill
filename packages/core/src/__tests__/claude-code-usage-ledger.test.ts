import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runClaude, startClaude } from "../llm/claude-code/spawn.js";
import {
  CLAUDE_CODE_USAGE_LOG,
  appendClaudeUsageRecord,
  bindClaudeRunRecorder,
  claudeUsageLine,
  claudeUsageRecord,
  recordClaudeRun,
  runInClaudeUsageScope,
  takeProcessClaudeUsage,
  type ClaudeRunLedgerEntry,
  type ClaudeUsageSummary,
} from "../llm/claude-code/usage-ledger.js";
import { installFakeClaude, type FakeScriptEntry } from "./helpers/fake-claude.js";

const OPUS: ClaudeRunLedgerEntry = { step: "submit_chapter_draft", model: "opus", usage: { input: 1000, cacheCreation: 0, cacheRead: 0, output: 200 }, ok: true, longestSilenceMs: 50 };
const SONNET: ClaudeRunLedgerEntry = { step: "text", model: "sonnet", usage: { input: 10, cacheCreation: 5, cacheRead: 7, output: 2 }, ok: false, apiError: "overloaded_error", longestSilenceMs: 70 };
const SUMMARY: ClaudeUsageSummary = {
  steps: 2, failedSteps: 1, input: 1010, cacheCreation: 5, cacheRead: 7, output: 202,
  byModel: {
    opus: { steps: 1, input: 1000, cacheCreation: 0, cacheRead: 0, output: 200 },
    sonnet: { steps: 1, input: 10, cacheCreation: 5, cacheRead: 7, output: 2 },
  },
  byStep: { submit_chapter_draft: { runs: 1, longestSilenceMs: 50 }, text: { runs: 1, longestSilenceMs: 70 } },
};

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "FAKE_CLAUDE_API_KEY_SOURCE"] as const;
const saved: Partial<Record<string, string | undefined>> = {};
const dirs: string[] = [];

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  takeProcessClaudeUsage();
});
afterEach(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-usage-"));
  dirs.push(dir);
  return dir;
}

async function install(script: FakeScriptEntry[]): Promise<void> {
  const fake = await installFakeClaude(await tempDir(), script);
  Object.assign(process.env, fake.env);
}

const TEXT_INPUT = { model: "opus", systemPrompt: "S", userContent: [{ type: "text" as const, text: "hi" }] };

describe("usage ledger", () => {
  it("sums the process scope and empties it", () => {
    recordClaudeRun(OPUS);
    recordClaudeRun(SONNET);
    expect(takeProcessClaudeUsage()).toEqual(SUMMARY);
    expect(takeProcessClaudeUsage()).toBeUndefined();
  });

  it("keeps a scope's runs, across awaits and timers, out of the process scope", async () => {
    const done: Array<ClaudeUsageSummary | undefined> = [];
    await runInClaudeUsageScope(async () => {
      await Promise.resolve();
      recordClaudeRun(OPUS);
      await new Promise<void>((resolve) => setTimeout(() => { recordClaudeRun(SONNET); resolve(); }, 5));
    }, (usage) => done.push(usage));
    expect(done).toEqual([SUMMARY]);
    expect(takeProcessClaudeUsage()).toBeUndefined();
  });

  it("calls onDone with undefined when no run was recorded, and on a rejection", async () => {
    const done: Array<ClaudeUsageSummary | undefined> = [];
    await runInClaudeUsageScope(async () => undefined, (usage) => done.push(usage));
    await expect(runInClaudeUsageScope(async () => {
      recordClaudeRun(OPUS);
      throw new Error("boom");
    }, (usage) => done.push(usage))).rejects.toThrow("boom");
    expect(done).toEqual([undefined, expect.objectContaining({ steps: 1 })]);
  });

  it("a bound recorder records into its scope while open, then into the process scope", async () => {
    let record: ((entry: ClaudeRunLedgerEntry) => void) | undefined;
    const done: Array<ClaudeUsageSummary | undefined> = [];
    await runInClaudeUsageScope(async () => {
      record = bindClaudeRunRecorder();
      await Promise.resolve();
    }, (usage) => done.push(usage));
    expect(done).toEqual([undefined]);
    record!(OPUS);
    expect(takeProcessClaudeUsage()?.steps).toBe(1);

    let inner: ((entry: ClaudeRunLedgerEntry) => void) | undefined;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const scoped = runInClaudeUsageScope(async () => {
      inner = bindClaudeRunRecorder();
      await gate;
    }, (usage) => done.push(usage));
    await Promise.resolve();
    inner!(SONNET); // called from outside the scope's async context, while it is open
    release();
    await scoped;
    expect(done[1]?.steps).toBe(1);
    expect(takeProcessClaudeUsage()).toBeUndefined();
  });

  it("formats the usage line", () => {
    expect(claudeUsageLine(SUMMARY))
      .toBe("Claude Code usage: 2 steps, input 1010 tokens (cache: 5 written, 7 read), output 202 tokens, 1 failed steps");
  });

  it("appends parsable records with keys in order, creating .inkos", async () => {
    const root = await tempDir();
    const at = new Date("2026-12-08T00:00:00Z");
    appendClaudeUsageRecord(root, claudeUsageRecord(SUMMARY, "write next", ["write", "next"], at));
    appendClaudeUsageRecord(root, claudeUsageRecord(SUMMARY, "auto", ["auto"], at));
    const lines = (await readFile(join(root, CLAUDE_CODE_USAGE_LOG), "utf8")).split("\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(Object.keys(JSON.parse(lines[0]!))).toEqual([
      "at", "command", "args", "steps", "failedSteps", "input", "cacheCreation", "cacheRead", "output", "byModel", "byStep",
    ]);
    expect(JSON.parse(lines[1]!)).toMatchObject({ at: "2026-12-08T00:00:00.000Z", command: "auto", args: ["auto"], steps: 2 });
  });
});

describe("spawn records each run", () => {
  it("a text run adds one ok step named text", async () => {
    await install([{ responses: [{ text: "hi" }] }]);
    await runClaude(TEXT_INPUT);
    expect(takeProcessClaudeUsage()).toMatchObject({
      steps: 1, failedSteps: 0, input: 1000, output: 200, byStep: { text: { runs: 1 } }, byModel: { opus: { steps: 1 } },
    });
  });

  it("a billing-guard refusal adds one failed step", async () => {
    await install([{ responses: [{ text: "hi" }] }]);
    process.env.FAKE_CLAUDE_API_KEY_SOURCE = "ANTHROPIC_API_KEY";
    await expect(runClaude(TEXT_INPUT)).rejects.toMatchObject({ code: "CLAUDE_CODE_NOT_SUBSCRIPTION" });
    expect(takeProcessClaudeUsage()).toMatchObject({ steps: 1, failedSteps: 1 });
  });

  it("a killed silent run adds one failed step with its silence", async () => {
    await install([{ hangMs: 300, responses: [{ text: "late" }] }]);
    const run = startClaude(TEXT_INPUT, {});
    await new Promise((resolve) => setTimeout(resolve, 350));
    run.kill();
    await run.done.catch(() => undefined);
    const usage = takeProcessClaudeUsage();
    expect(usage).toMatchObject({ steps: 1, failedSteps: 1 });
    expect(usage!.byStep.text!.longestSilenceMs).toBeGreaterThanOrEqual(250);
  });
});
