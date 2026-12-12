// Goal gate for the claude-code provider, run against the built CLI
// (packages/cli/dist/index.js) with the fake `claude` first on PATH.
// Spec: .planning/specs/2026-12-08-claude-code-skills-design.md, "Goal gate".
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  StateManager,
  createInitialRuntimeState,
  createWorkManifest,
  saveWorkManifest,
} from "@actalk/inkos-core";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { argValue, installFakeClaude, readFakeLog, type FakeInvocation, type FakeScriptEntry } from "./helpers/fake-claude.js";

const testDir = dirname(fileURLToPath(import.meta.url));
const cliEntry = resolve(testDir, "..", "..", "dist", "index.js");

type RunResult = { code: number | null; stdout: string; stderr: string };
type GateProject = {
  root: string;
  env: Record<string, string>;
  logPath: string;
  tripwireRequests(): string[];
  run(args: string[], extraEnv?: Record<string, string>, timeoutMs?: number): RunResult;
  close(): Promise<void>;
};

// The tripwire runs in its own process: `run` uses spawnSync, which blocks this
// process's event loop, so an in-process server could never answer the CLI.
const TRIPWIRE_SOURCE = `
const http = require("node:http");
const fs = require("node:fs");
const [, logPath] = process.argv;
const server = http.createServer((request, response) => {
  fs.appendFileSync(logPath, JSON.stringify({ method: request.method, url: request.url }) + "\\n");
  request.resume();
  response.writeHead(401, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ error: { type: "authentication_error", message: "tripwire" } }));
});
server.listen(0, "127.0.0.1", () => process.stdout.write(String(server.address().port) + "\\n"));
`;

async function startTripwire(dir: string): Promise<{ child: ChildProcess; port: number; requests(): string[] }> {
  const logPath = join(dir, "tripwire.jsonl");
  const child = spawn(process.execPath, ["-e", TRIPWIRE_SOURCE, logPath], { stdio: ["ignore", "pipe", "inherit"] });
  const [chunk] = await once(child.stdout!, "data") as [Buffer];
  const port = Number(chunk.toString("utf8").trim());
  const requests = () => existsSync(logPath)
    ? readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((line) => {
      const entry = JSON.parse(line) as { method: string; url: string };
      return `${entry.method} ${entry.url}`;
    })
    : [];
  return { child, port, requests };
}

async function setupGateBook(root: string, book: { proseLanguage?: string } = {}): Promise<void> {
  const id = "gate";
  const state = new StateManager(root);
  const bookDir = state.bookDir(id);
  const now = new Date().toISOString();
  await saveWorkManifest(root, createWorkManifest({ id, title: "Gate", profileId: "longform-novel", language: "en" }));
  await state.saveBookConfig(id, {
    id, title: "Gate", genre: "general", platform: "other", status: "active", targetChapters: 1,
    chapterWordCount: 20, minChapterLength: 1, maxChapterLength: 30, language: "en", ...book, createdAt: now, updatedAt: now,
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

async function setupGateProject(script: FakeScriptEntry[] = [], book: { proseLanguage?: string } = {}): Promise<GateProject> {
  const base = await mkdtemp(join(tmpdir(), "inkos-claude-code-gate-"));
  const root = join(base, "project");
  const home = join(base, "home");
  const bin = join(base, "bin");
  await Promise.all([mkdir(root), mkdir(join(home, ".inkos"), { recursive: true }), mkdir(bin)]);
  const tripwire = await startTripwire(base);
  await writeFile(join(home, ".inkos", ".env"), [
    "INKOS_LLM_PROVIDER=anthropic",
    `INKOS_LLM_BASE_URL=http://127.0.0.1:${tripwire.port}`,
    "INKOS_LLM_API_KEY=sk-tripwire",
    "",
  ].join("\n"));
  const fake = await installFakeClaude(bin, script);
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !key.startsWith("INKOS_")) as Array<[string, string]>);
  const env: Record<string, string> = { ...inherited, ...fake.env, HOME: home, USERPROFILE: home };

  const run = (args: string[], extraEnv: Record<string, string> = {}, timeoutMs = 60_000): RunResult => {
    const result = spawnSync(process.execPath, [cliEntry, ...args], {
      cwd: root, env: { ...env, ...extraEnv }, encoding: "utf-8", timeout: timeoutMs,
    });
    return { code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };

  const init = run(["init"]);
  if (init.code !== 0) throw new Error(`inkos init failed: ${init.stderr || init.stdout}`);
  await setupGateBook(root, book);

  return {
    root, env, logPath: fake.logPath, tripwireRequests: tripwire.requests, run,
    close: async () => {
      tripwire.child.kill();
      await rm(base, { recursive: true, force: true });
    },
  };
}

// "Exit non-zero": a process killed at the timeout (status null) did not exit.
const exitedNonZero = (code: number | null): boolean => typeof code === "number" && code !== 0;
// A ban is a refusal right before its verb, then the term: "never start … inkos up".
const BANS = (term: string): RegExp =>
  new RegExp(`\\b(never|do not|don't|must not)\\s+(run|start|launch|use|wrap|put|schedule)\\b[^.\\n]*${term}`, "i");

const NAMES_SKILL = /\binkos\b.*skill|skill.*\binkos\b/i;

describe("claude-code goal gate, part 4: no unattended or in-app chat, and doctor is clean", () => {
  let project: GateProject;

  beforeAll(async () => {
    project = await setupGateProject([
      { when: { mode: "text" }, responses: [{ text: "OK" }] },
      { when: { mode: "text" }, responses: [{ text: "OK" }] },
    ]);
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  const invocationCount = () => readFakeLog(project.logPath).length;

  gateTest("part4: inkos up refuses and names the skill", () => {
    const before = invocationCount();
    const { code, stderr } = project.run(["up"], {}, 20_000);
    project.run(["down"]);
    const observed = { nonZero: exitedNonZero(code), namesSkill: NAMES_SKILL.test(stderr), newInvocations: invocationCount() - before };
    gateAssertions(() => {
      expect(observed)
        .toEqual({ nonZero: true, namesSkill: true, newInvocations: 0 });
    });
  }, 60_000);

  gateTest("part4: inkos agent refuses and names the skill", () => {
    const before = invocationCount();
    const { code, stderr } = project.run(["agent", "hello"]);
    const observed = { nonZero: exitedNonZero(code), namesSkill: NAMES_SKILL.test(stderr), newInvocations: invocationCount() - before };
    gateAssertions(() => {
      expect(observed)
        .toEqual({ nonZero: true, namesSkill: true, newInvocations: 0 });
    });
  }, 60_000);

  gateTest("part4: doctor is clean and pings once", () => {
    const before = readFakeLog(project.logPath).map((invocation) => invocation.index);
    const { stdout } = project.run(["doctor"]);
    const newTextInvocations = readFakeLog(project.logPath)
      .filter((invocation) => !before.includes(invocation.index) && !invocation.argv.includes("--mcp-config")).length;
    const observed = {
      keyFailure: /\[!!\] (Global Config|LLM API Key)/.test(stdout),
      pingOk: /\[OK\] API Connectivity/.test(stdout),
      newTextInvocations,
    };
    gateAssertions(() => {
      expect(observed).toEqual({ keyFailure: false, pingOk: true, newTextInvocations: 1 });
    });
  }, 60_000);

  gateTest("part4: init installs the inkos skill", () => {
    const path = join(project.root, ".claude", "skills", "inkos", "SKILL.md");
    const text = existsSync(path) ? readFileSync(path, "utf-8") : null;
    const exists = text !== null;
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text ?? "");
    const front = match?.[1] ?? "";
    const body = match?.[2] ?? "";
    const observed = {
      exists,
      name: /^name:\s*\S/m.test(front),
      description: /^description:\s*\S/m.test(front),
      writeNext: body.includes("write next"),
      auto: /\bauto\b/.test(body),
      noUp: BANS("inkos up\\b").test(body),
      noLoops: BANS("loop").test(body) && BANS("(cron|schedul)").test(body),
    };
    gateAssertions(() => {
      expect(observed).toEqual({ exists: true, name: true, description: true, writeNext: true, auto: true, noUp: true, noLoops: true });
    });
  });

  gateTest("part4: billing guard stops before the prompt", () => {
    const before = readFakeLog(project.logPath).map((invocation) => invocation.index);
    const { code, stdout, stderr } = project.run(["write", "next", "gate"], { FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" });
    const newInvocations = readFakeLog(project.logPath).filter((invocation) => !before.includes(invocation.index));
    // Operator ruling 2026-12-09: the login check (`claude auth status`, no model call)
    // stops the command before any `claude -p` run, so no prompt reaches claude at all.
    const observed = {
      nonZero: exitedNonZero(code),
      code: (stdout + stderr).includes("CLAUDE_CODE_NOT_SUBSCRIPTION"),
      promptRuns: newInvocations.length,
    };
    gateAssertions(() => {
      expect(observed).toEqual({ nonZero: true, code: true, promptRuns: 0 });
    });
  }, 120_000);
});

describe("write commands start at the next chapter", () => {
  let project: GateProject;

  beforeAll(async () => {
    project = await setupGateProject([]);
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  const memoInvocations = () => readFakeLog(project.logPath)
    .filter((invocation) => argValue(invocation.argv, "--allowedTools") === "mcp__inkos__submit_chapter_memo").length;

  it("write next reaches the planner step", () => {
    const { stdout, stderr } = project.run(["write", "next", "gate"], {}, 120_000);
    expect(stdout + stderr).not.toContain("does not match the expected schema");
    expect(memoInvocations()).toBe(1);
  }, 150_000);

  it("short run reaches its first claude step and fails with exit code 1", () => {
    const before = readFakeLog(project.logPath).length;
    const { code, stdout, stderr } = project.run(["short", "run", "--direction", "a lighthouse keeper finds a letter", "--lang", "en", "--no-cover"], {}, 120_000);
    expect(stdout + stderr).not.toContain("does not match the expected schema");
    expect(readFakeLog(project.logPath).length).toBeGreaterThan(before);
    expect(code).toBe(1);
  }, 150_000);

  it("auto reaches the planner step", () => {
    const { stdout, stderr } = project.run(["auto", "gate", "1"], {}, 120_000);
    expect(stdout + stderr).not.toContain("does not match the expected schema");
    expect(memoInvocations()).toBe(2);
  }, 150_000);
});

// The run `write next gate` makes on the fake: five invocations in this order,
// all --model opus (planner memo, draft, state settlement, review, validation).
const GATE_WRITE_SCRIPT: FakeScriptEntry[] = [
  { when: { tool: "submit_chapter_memo" }, responses: [{ toolCalls: [{ name: "submit_chapter_memo", args: { goal: "The witness leaves with the key.", body: "## Plan\nThe witness closes the ledger and leaves with the key.", threadRefs: [] } }] }] },
  { when: { tool: "submit_chapter_draft" }, responses: [
    { toolCalls: [{ name: "submit_chapter_draft", args: { title: "", content: "" } }] },
    { toolCalls: [{ name: "submit_chapter_draft", args: { title: "The Key", content: "The witness closed the ledger. She took the key and left the room without a word." } }] }] },
  { when: { tool: "submit_runtime_state_delta" }, responses: [{ toolCalls: [{ name: "submit_runtime_state_delta", args: { postSettlement: "The witness left with the key.", title: "The Key", characters: "The witness", events: "The witness closed the ledger and left with the key.", stateChanges: "The key left the room.", hookActivity: "none", mood: "quiet", chapterType: "departure", changeIds: [] } }] }] },
  { when: { tool: "submit_chapter_review" }, responses: [
    { toolCalls: [
      { name: "record_review_observation", args: { code: "continuity", summary: "The key leaves the room in line 1.", assessment: "observation", category: "quality", sourceRefs: [{ sourceId: "chapter-1", startLine: 1, endLine: 1 }] } },
      { name: "submit_chapter_review", args: { summary: "One observation.", observationCodes: ["continuity"] } }] },
    { toolCalls: [{ name: "submit_chapter_review", args: { summary: "One observation.", observationCodes: ["continuity"] } }] }] },
  { when: { tool: "submit_state_validation" }, responses: [{ toolCalls: [{ name: "submit_state_validation", args: { correctionIds: [], observations: "" } }] }] },
];

const firstTool = (invocation: FakeInvocation): string =>
  argValue(invocation.argv, "--allowedTools")?.split(",")[0]?.replace("mcp__inkos__", "") ?? "text";

type UsageRecord = {
  command: string; steps: number; failedSteps: number; input: number; cacheCreation: number; cacheRead: number; output: number;
};

const readUsageLog = (root: string): UsageRecord[] => {
  const path = join(root, ".inkos", "claude-code-usage.jsonl");
  return existsSync(path)
    ? readFileSync(path, "utf-8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as UsageRecord)
    : [];
};

type IndexEntry = {
  title?: string;
  tokenUsage?: { totalTokens?: number };
  observations?: Array<{ code?: string; sourceRefs?: Array<{ sourceId?: string }> }>;
};

describe("claude-code goal gate, parts 1-3: Claude Code writes a chapter, validation and review rules hold", () => {
  let project: GateProject;
  let write: RunResult;
  let log: FakeInvocation[];
  let chapterFiles: string[];
  let index: IndexEntry[];
  let chapterText: string;
  let usageLines: UsageRecord[];
  const byTool = (name: string): FakeInvocation | undefined => log.find((invocation) => firstTool(invocation) === name);

  beforeAll(async () => {
    project = await setupGateProject(GATE_WRITE_SCRIPT);
    const usageBefore = readUsageLog(project.root).length;
    write = project.run(["write", "next", "gate"], {}, 120_000);
    usageLines = readUsageLog(project.root).slice(usageBefore);
    log = readFakeLog(project.logPath);
    const chaptersDir = join(project.root, "works", "gate", "source", "chapters");
    chapterFiles = existsSync(chaptersDir) ? readdirSync(chaptersDir) : [];
    index = await new StateManager(project.root).loadChapterIndex("gate").then((entries) => entries as unknown as IndexEntry[], () => []);
    const first = chapterFiles.find((file) => /^0001_.*\.md$/.test(file));
    chapterText = first ? readFileSync(join(chaptersDir, first), "utf-8") : "";
  }, 180_000);

  afterAll(async () => {
    await project?.close();
  });

  gateTest("part1: chapter 1's file exists", () => {
    gateAssertions(() => {
      expect({ exists: chapterFiles.some((f) => /^0001_.*\.md$/.test(f)) }).toEqual({ exists: true });
    });
  });

  gateTest("part1: the chapter's tokenUsage comes from the fake's usage", () => {
    // Operator, 2026-12-10 (replaces wave 3, Questions 2: A): the chapter counts every step of its
    // run, so the saved record matches the run's usage line.
    gateAssertions(() => {
      expect({ entries: index.length, steps: log.map((i) => firstTool(i)), totalTokens: index[0]?.tokenUsage?.totalTokens ?? null })
        // Token-usage spec C2: each run ends at its accepted submit, so usage is the messages' sum
        // (100 in + 50 out from message_delta each): memo 1, draft 2, settlement 1, review 2, validation 1.
        .toEqual({
          entries: 1,
          steps: ["submit_chapter_memo", "submit_chapter_draft", "submit_runtime_state_delta", "submit_chapter_review", "submit_state_validation"],
          totalTokens: 1050,
        });
    });
  });

  gateTest("part1: every invocation uses opus, no built-in tools, no --bare and no key", () => {
    gateAssertions(() => {
      expect({
        atLeastFour: log.length >= 4,
        opus: log.every((i) => argValue(i.argv, "--model") === "opus"),
        noTools: log.every((i) => argValue(i.argv, "--tools") === ""),
        noBare: log.every((i) => !i.argv.includes("--bare")),
        noKey: log.every((i) => i.anthropicKeys.length === 0),
      }).toEqual({ atLeastFour: true, opus: true, noTools: true, noBare: true, noKey: true });
    });
  });

  gateTest("part1: the tripwire received no request", () => {
    gateAssertions(() => {
      expect({ requests: project.tripwireRequests() }).toEqual({ requests: [] });
    });
  });

  gateTest("part2: the empty draft is refused with CHAPTER_DRAFT_EMPTY", () => {
    const draft = byTool("submit_chapter_draft");
    gateAssertions(() => {
      expect({ refused: draft?.calls[0]?.isError === true && (draft?.calls[0]?.text.includes("CHAPTER_DRAFT_EMPTY") ?? false) })
        .toEqual({ refused: true });
    });
  });

  gateTest("part2: a second submission follows in the same invocation", () => {
    const draft = byTool("submit_chapter_draft");
    gateAssertions(() => {
      // C2: the run ends before the accepted submit's reply is written, so the fake logs the second submission
      // as sent; its acceptance shows in the chapter persisted from it (next test).
      expect({ second: draft?.sentCalls[1]?.name === "submit_chapter_draft" && draft?.calls[0]?.isError === true })
        .toEqual({ second: true });
    });
  });

  gateTest("part2: chapter 1 is persisted from the second submission", () => {
    gateAssertions(() => {
      expect({ title: index[0]?.title ?? null, prose: chapterText.includes("She took the key and left the room without a word.") })
        .toEqual({ title: "The Key", prose: true });
    });
  });

  gateTest("part3: the first submit is refused for readback and the second accepted", () => {
    const review = byTool("submit_chapter_review");
    const answered = (review?.calls ?? [])
      .filter((c) => c.name === "submit_chapter_review")
      .map((c) => ({ isError: c.isError, readback: c.text.includes("WORKER_RESULT_READBACK_REQUIRED") }));
    // C2: the run ends before the accepted submit's reply is written, so only the refused one is answered in the
    // fake's log; the accepted one is the second sent, and its observation is persisted (next test).
    const sent = (review?.sentCalls ?? []).filter((c) => c.name === "submit_chapter_review").length;
    gateAssertions(() => {
      expect({ first: answered[0] ?? null, laterRefused: answered.slice(1).some((a) => a.isError), sent })
        .toEqual({ first: { isError: true, readback: true }, laterRefused: false, sent: 2 });
    });
  });

  gateTest("part3: the observation is persisted with the chapter", () => {
    gateAssertions(() => {
      expect({ persisted: (index[0]?.observations ?? []).some((o) => o.code === "continuity" && o.sourceRefs?.[0]?.sourceId === "chapter-1") })
        .toEqual({ persisted: true });
    });
  });

  gateTest("part1: the usage log gains one line and stdout ends with it", () => {
    const rec = usageLines[0];
    const expectedLine = rec
      ? `Claude Code usage: ${rec.steps} steps, input ${rec.input} tokens (cache: ${rec.cacheCreation} written, ${rec.cacheRead} read), output ${rec.output} tokens, ${rec.failedSteps} failed steps`
      : null;
    const observed = {
      lines: usageLines.length,
      steps: rec?.steps === log.length,
      // C2: 7 responses over the 5 runs (memo 1, draft 2, settlement 1, review 2, validation 1), 150 each.
      tokens: rec ? rec.input + rec.output === 1050 : false,
      endsWithLine: write.stdout.trimEnd().split("\n").at(-1) === expectedLine,
    };
    gateAssertions(() => {
      expect(observed).toEqual({ lines: 1, steps: true, tokens: true, endsWithLine: true });
    });
  });
});

describe("usage line", () => {
  let project: GateProject;

  beforeAll(async () => {
    project = await setupGateProject([
      { when: { mode: "text" }, responses: [{ text: "OK" }] },
      { when: { mode: "text" }, responses: [{ text: "OK" }] },
    ]);
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  it("a command without model calls logs and prints nothing", () => {
    const { stdout } = project.run(["status"]);
    expect(existsSync(join(project.root, ".inkos", "claude-code-usage.jsonl"))).toBe(false);
    expect(stdout).not.toContain("Claude Code usage:");
  });

  it("a write that fails after a claude-code step still logs and prints its usage", () => {
    const { code, stdout } = project.run(["write", "next", "gate"], { FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" });
    expect(code).toBe(1);
    const [record] = readUsageLog(project.root);
    expect(record).toMatchObject({ command: "write next", steps: 1, failedSteps: 1 });
    expect(stdout.trimEnd().split("\n").at(-1)).toMatch(/^Claude Code usage: 1 steps/);
  }, 120_000);

  it("with --json the usage line goes to stderr and stdout stays JSON", () => {
    const before = readUsageLog(project.root).length;
    const { stdout, stderr } = project.run(["status", "gate", "--json"]);
    expect(stdout).not.toContain("Claude Code usage:");
    const write = project.run(["write", "next", "gate", "--json"], { FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" });
    expect(write.stdout).not.toContain("Claude Code usage:");
    expect(write.stderr.trimEnd().split("\n").at(-1)).toMatch(/^Claude Code usage: 1 steps/);
    expect(readUsageLog(project.root).slice(before)).toHaveLength(1);
    expect(stderr).not.toContain("Claude Code usage:");
  }, 120_000);
});

describe.skipIf(process.platform === "win32")("usage line on Ctrl+C", () => {
  let project: GateProject;

  beforeAll(async () => {
    project = await setupGateProject([GATE_WRITE_SCRIPT[0]!, {
      when: { tool: "submit_chapter_draft" }, hangMs: 5000,
      responses: [{ toolCalls: [{ name: "submit_chapter_draft", args: { title: "Late", content: "Too late." } }] }],
    }]);
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  it("SIGINT during auto logs the finished steps once and exits 130", async () => {
    const usagePath = join(project.root, ".inkos", "claude-code-usage.jsonl");
    const before = readUsageLog(project.root).length;
    const child = spawn(process.execPath, [cliEntry, "auto", "gate", "1"], { cwd: project.root, env: project.env });
    let stdout = "";
    let stderr = "";
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    const exited = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
    const deadline = Date.now() + 30_000;
    while (!/writing chapter draft/.test(stdout + stderr) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    child.kill("SIGINT");
    const [code] = await exited;
    expect(code).toBe(130);
    const lines = readUsageLog(project.root).slice(before);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ command: "auto", steps: 1 });
    expect(stdout.match(/Claude Code usage:/g)).toHaveLength(1);
    expect(existsSync(usagePath)).toBe(true);
  }, 60_000);
});

describe("doctor on a claude-code project", () => {
  let project: GateProject;
  let stdout: string;

  beforeAll(async () => {
    project = await setupGateProject([{ when: { mode: "text" }, responses: [{ text: "OK" }] }]);
    const configPath = join(project.root, "inkos.json");
    const config = JSON.parse(readFileSync(configPath, "utf-8")) as Record<string, unknown>;
    config.modelOverrides = { ...(config.modelOverrides as object | undefined), auditor: { model: "m", baseUrl: "https://api.anthropic.com/v1" } };
    await writeFile(configPath, JSON.stringify(config, null, 2));
    stdout = project.run(["doctor"], { ANTHROPIC_API_KEY: "sk-should-not-leak" }).stdout;
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  it("names the provider first and needs no key or global config", () => {
    expect(stdout.split("\n").find((line) => /^\s*\[(OK|!!)\]/.test(line))?.trim()).toBe("[OK] LLM Provider: claude-code");
    expect(stdout).toContain("[OK] Global Config: not needed (claude-code)");
    expect(stdout).toContain("[OK] LLM API Key: not needed (claude-code)");
  });

  it("checks the claude CLI and warns about the key and the overrides", () => {
    expect(stdout).toContain("[OK] Claude Code CLI: 0.0.0 (fake)");
    expect(stdout).toContain("[!!]   Claude Code hint: ANTHROPIC_API_KEY is set");
    expect(stdout).toContain("[!!]   Override: auditor: HTTP override without apiKeyEnv sends no key");
    expect(stdout).toContain("[!!]   Override: auditor: HTTP override to the Anthropic API is billed to an API account");
  });

  it("sends nothing to the HTTP endpoint", () => {
    expect(project.tripwireRequests()).toEqual([]);
  });
});

// State-flags goal gate, part 7 (spec 2026-12-10-state-reconciliation-review-cycle-design.md, wave 1).
const SF_CHAPTER = "The witness closed the ledger.\n\nShe took the key and left the room without a word.";
const sfSettle = (subject: string | null, keep = 1): FakeScriptEntry => ({
  when: { tool: "submit_runtime_state_delta" },
  responses: [
    ...(subject ? [{ toolCalls: [{ name: "record_chapter_fact", args: { subject, predicate: "state", object: "set" } }] }] : []),
    { toolCalls: [{ name: "submit_runtime_state_delta", args: {
      postSettlement: "The witness left.", title: "The Key", characters: "The witness", events: "The witness left with the key.",
      stateChanges: "The key left the room.", hookActivity: "none", mood: "quiet", chapterType: "departure", changeIds: subject ? [keep] : [],
    } }] },
  ],
});
const sfValidation = (dispute: boolean): FakeScriptEntry => ({
  when: { tool: "submit_state_validation" },
  responses: dispute
    ? [
      { toolCalls: [{ name: "record_state_correction", args: { targetId: "fact-0", reason: "The record contradicts line 1.", sourceRefs: [{ sourceId: "chapter", startLine: 1, endLine: 1 }] } }] },
      { toolCalls: [{ name: "submit_state_validation", args: { correctionIds: [1], observations: "" } }] },
    ]
    : [{ toolCalls: [{ name: "submit_state_validation", args: { correctionIds: [], observations: "" } }] }],
});
const SF_MEMO: FakeScriptEntry = { when: { tool: "submit_chapter_memo" }, responses: [{ toolCalls: [{ name: "submit_chapter_memo", args: { goal: "The witness leaves with the key.", body: "## Plan\nThe witness leaves with the key.", threadRefs: [] } }] }] };
const SF_DRAFT: FakeScriptEntry = { when: { tool: "submit_chapter_draft" }, responses: [{ toolCalls: [{ name: "submit_chapter_draft", args: { title: "The Key", content: SF_CHAPTER } }] }] };
const SF_REVIEW: FakeScriptEntry = { when: { tool: "submit_chapter_review" }, responses: [{ toolCalls: [{ name: "submit_chapter_review", args: { summary: "No findings.", observationCodes: [] } }] }] };
const sfCleanChapter = (): FakeScriptEntry[] => [SF_MEMO, SF_DRAFT, sfSettle(null), SF_REVIEW, sfValidation(false)];
/** Chapter 4 whose records stay disputed: first settle, lean correction (receipt 1 is the earlier fact), full settle; three disputing validations. */
const sfDisputedChapter = (): FakeScriptEntry[] => [
  SF_MEMO, SF_DRAFT, sfSettle("lamp"), SF_REVIEW, sfValidation(true), sfSettle("door", 2), sfValidation(true), sfSettle("bell"), sfValidation(true),
];
/** write sync of chapter 4: replay settle, lean correction, full settle, three disputing validations, then sync's review. */
const sfDisputedSync = (): FakeScriptEntry[] => [
  sfSettle("lamp"), sfValidation(true), sfSettle("door", 2), sfValidation(true), sfSettle("bell"), sfValidation(true), SF_REVIEW,
];

async function sfProject(script: FakeScriptEntry[]): Promise<GateProject> {
  const project = await setupGateProject(script);
  const state = new StateManager(project.root);
  const book = await state.loadBookConfig("gate");
  await state.saveBookConfig("gate", { ...book, targetChapters: 8 });
  return project;
}

describe("state-flags gate, part 7: CLI warning", () => {
  let projectA: GateProject;
  let seedA: RunResult;
  let next4: RunResult;
  let sync4: RunResult;
  const warned = (r: RunResult) => r.stderr.split("\n").some((l) => l.includes("Chapter 4") && l.includes("disputed") && l.includes("inkos review"));

  beforeAll(async () => {
    projectA = await sfProject([...sfCleanChapter(), ...sfCleanChapter(), ...sfCleanChapter(), ...sfDisputedChapter(), ...sfDisputedSync()]);
    seedA = projectA.run(["write", "next", "gate", "--count", "3"], {}, 180_000);
    // A clean seed chapter whose script does not match the pipeline's calls is a setup failure.
    if (seedA.code !== 0) throw new Error(`Seed run A failed: ${seedA.stderr || seedA.stdout}`);
    next4 = projectA.run(["write", "next", "gate"], {}, 120_000);
    sync4 = projectA.run(["write", "sync", "gate", "4"], {}, 120_000);
  }, 600_000);

  afterAll(async () => {
    await projectA?.close();
  });

  gateTest("part7: write next warns on stderr", () => {
    gateAssertions(() => {
      expect({ code: next4.code, warned: warned(next4) }).toEqual({ code: 0, warned: true });
    });
  });

  gateTest("part7: write sync warns on stderr", () => {
    gateAssertions(() => {
      expect({ code: sync4.code, warned: warned(sync4) }).toEqual({ code: 0, warned: true });
    });
  });
});

describe("state-flags gate, part 7: --json", () => {
  let projectB: GateProject;
  let jsonChapters: Array<{ chapterNumber: number; stateFlags?: unknown[] }>;

  beforeAll(async () => {
    projectB = await sfProject([...sfCleanChapter(), ...sfCleanChapter(), ...sfCleanChapter(), ...sfDisputedChapter()]);
    const seedB = projectB.run(["write", "next", "gate", "--count", "3"], {}, 180_000);
    if (seedB.code !== 0) throw new Error(`Seed run B failed: ${seedB.stderr || seedB.stdout}`);
    const jsonRun = projectB.run(["write", "next", "gate", "--json"], {}, 120_000);
    // A failed or unparsable --json run is a setup failure, never red inside the zone.
    if (jsonRun.code !== 0) throw new Error(`write next --json failed: ${jsonRun.stderr || jsonRun.stdout}`);
    jsonChapters = JSON.parse(jsonRun.stdout) as Array<{ chapterNumber: number; stateFlags?: unknown[] }>;
    if (!Array.isArray(jsonChapters)) throw new Error(`write next --json printed no chapter list: ${jsonRun.stdout}`);
  }, 600_000);

  afterAll(async () => {
    await projectB?.close();
  });

  gateTest("part7: write next --json carries stateFlags", () => {
    gateAssertions(() => {
      expect({ flags: jsonChapters.find((c) => c.chapterNumber === 4)?.stateFlags?.length ?? 0 }).toEqual({ flags: 1 });
    });
  });
});

describe("style-guide gate, G-3 (c)", () => {
  let projectC: GateProject;
  let refresh: RunResult;
  let callsMade: number;

  beforeAll(async () => {
    projectC = await sfProject([...sfCleanChapter(), ...sfCleanChapter(), ...sfCleanChapter()]);
    const seedC = projectC.run(["write", "next", "gate", "--count", "3"], {}, 180_000);
    if (seedC.code !== 0) throw new Error(`Seed run C failed: ${seedC.stderr || seedC.stdout}`);
    const before = readFakeLog(projectC.logPath).length;
    refresh = projectC.run(["style", "refresh", "gate", "--chapters", "2-9"]);
    callsMade = readFakeLog(projectC.logPath).length - before;
  }, 600_000);

  afterAll(async () => {
    await projectC?.close();
  });

  gateTest("G-3c: refresh of missing chapters fails with the code", () => {
    gateAssertions(() => {
      expect({
        nonZero: exitedNonZero(refresh.code),
        code: (refresh.stdout + refresh.stderr).includes("STYLE_GUIDE_CHAPTERS_MISSING"),
      }).toEqual({ nonZero: true, code: true });
    });
  });

  gateTest("G-3c: refresh of missing chapters makes no model call", () => {
    gateAssertions(() => {
      expect({ calls: callsMade }).toEqual({ calls: 0 });
    });
  });
});

const DIRECTIVE_DE = "Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in German. Quote supplied text exactly as written; never translate a quotation. Keep supplied ids, codes, keys, subjects, predicates, tool names and field names exactly as given, and keep section headings, markers and delimiters that the requested output format specifies exactly as specified.";

describe("german prose goal gate, G-1", () => {
  let german: GateProject;
  let english: GateProject;
  let log: FakeInvocation[];
  let englishLog: FakeInvocation[];
  let chapterFiles: string[];

  beforeAll(async () => {
    german = await setupGateProject(GATE_WRITE_SCRIPT, { proseLanguage: "de" });
    german.run(["write", "next", "gate"], {}, 120_000);
    log = readFakeLog(german.logPath);
    const chaptersDir = join(german.root, "works", "gate", "source", "chapters");
    chapterFiles = existsSync(chaptersDir) ? readdirSync(chaptersDir) : [];
    english = await setupGateProject(GATE_WRITE_SCRIPT);
    english.run(["write", "next", "gate"], {}, 120_000);
    englishLog = readFakeLog(english.logPath);
  }, 300_000);

  afterAll(async () => {
    await german?.close();
    await english?.close();
  });

  const sys = (invocation: FakeInvocation): string => invocation.systemPrompt ?? "";

  gateTest("G-1: the German run writes chapter 1", () => {
    const observed = { exists: chapterFiles.some((f) => /^0001_.*\.md$/.test(f)) };
    gateAssertions(() => expect(observed).toEqual({ exists: true }));
  });

  gateTest("G-1: the German run makes at least 4 claude steps", () => {
    const observed = { atLeastFour: log.length >= 4 };
    gateAssertions(() => expect(observed).toEqual({ atLeastFour: true }));
  });

  gateTest("G-1: every German step's system prompt holds the directive", () => {
    const observed = { steps: log.length >= 1, missing: log.filter((i) => !sys(i).includes(DIRECTIVE_DE)).length };
    gateAssertions(() => expect(observed).toEqual({ steps: true, missing: 0 }));
  });

  gateTest("G-1: no German step mentions English", () => {
    const observed = {
      steps: log.length >= 1,
      english: log.flatMap((i, n) => [sys(i), ...i.stdinLines.map((l) => JSON.stringify(l))]
        .filter((t) => /\bEnglish\b/.test(t)).map(() => n)),
    };
    gateAssertions(() => expect(observed).toEqual({ steps: true, english: [] }));
  });

  gateTest("G-1: English prompts are unchanged", () => {
    const observed = englishLog.map((i) => i.systemPrompt);
    const expected = JSON.parse(readFileSync(join(testDir, "fixtures", "german-prose-en-system-prompts.json"), "utf-8"));
    gateAssertions(() => expect(observed).toEqual(expected));
  });
});

describe("book update on a German book", () => {
  let project: GateProject;
  const bookJson = (): string => readFileSync(join(project.root, "works", "gate", "source", "book.json"), "utf-8");

  beforeAll(async () => {
    project = await setupGateProject(undefined, { proseLanguage: "de" });
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  it("book update --lang zh is refused and book.json is unchanged", () => {
    const before = bookJson();
    const { code, stdout, stderr } = project.run(["book", "update", "gate", "--lang", "zh"]);
    expect(exitedNonZero(code)).toBe(true);
    expect(stdout + stderr).toContain("this book's prose language is German; create a new book instead");
    expect(bookJson()).toBe(before);
  });

  it("book update with no flags prints the prose language", () => {
    const { code, stdout } = project.run(["book", "update", "gate"]);
    expect(code).toBe(0);
    expect(stdout).toContain("  Prose language: German (de)");
  });
});

const GATE_CREATE_SCRIPT: FakeScriptEntry[] = [
  { when: { tool: "submit_foundation_outline" }, responses: [{ toolCalls: [{ name: "submit_foundation_outline", args: {
    storyFrame: "Evidence conflict",
    volumes: [
      { title: "Handover", sections: [{ firstChapter: 1, lastChapter: 2, direction: "Deliver the receipt." }] },
      { title: "Return", sections: [{ firstChapter: 3, lastChapter: 3, direction: "Resolve the disputed delivery." }] },
    ],
  } }] }] },
  { when: { tool: "submit_foundation_details" }, responses: [{ toolCalls: [{ name: "submit_foundation_details", args: {
    bookRules: "Keep the receipt",
    bookRulesData: { prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] },
    pendingHooks: [],
  } }] }] },
  { when: { tool: "submit_foundation_cast_index" }, responses: [{ toolCalls: [{ name: "submit_foundation_cast_index", args: {
    roles: [{ tier: "major", name: "Mara" }, { tier: "minor", name: "Witness" }],
  } }] }] },
  { when: { tool: "submit_foundation_cast_documents" }, responses: [{ toolCalls: [{ name: "submit_foundation_cast_documents", args: {
    role_1_content: "An adult clerk says \"Wait.\"\nThe witness keeps the original receipt.",
    role_2_content: "Knows who signed the receipt.",
  } }] }] },
];

describe("german prose goal gate, G-5", () => {
  let project: GateProject;
  let foundation: FakeInvocation[];
  let saved: { proseLanguage?: string; language?: string };

  beforeAll(async () => {
    project = await setupGateProject(GATE_CREATE_SCRIPT);
    await writeFile(join(project.root, "brief.md"), "A clerk and a witness argue over a receipt.");
    project.run(["book", "create", "--title", "Test", "--genre", "children", "--platform", "other", "--prose-lang", "de",
      "--target-chapters", "3", "--chapter-words", "950", "--brief", "brief.md"], {}, 120_000);
    foundation = readFakeLog(project.logPath).filter((i) => firstTool(i).startsWith("submit_foundation_"));
    const bookPath = join(project.root, "works", "test", "source", "book.json");
    saved = existsSync(bookPath) ? JSON.parse(readFileSync(bookPath, "utf-8")) : {};
  }, 180_000);

  afterAll(async () => {
    await project?.close();
  });

  const sys = (invocation: FakeInvocation): string => invocation.systemPrompt ?? "";

  gateTest("G-5: book.json is German on an English base", () => {
    const observed = { proseLanguage: saved.proseLanguage, language: saved.language };
    gateAssertions(() => expect(observed).toEqual({ proseLanguage: "de", language: "en" }));
  });

  gateTest("G-5: the architect is told German", () => {
    const observed = { stages: foundation.length >= 1, missing: foundation.filter((i) => !sys(i).includes(DIRECTIVE_DE)).length };
    gateAssertions(() => expect(observed).toEqual({ stages: true, missing: 0 }));
  });

  gateTest("G-5: the architect is not told English", () => {
    const observed = { stages: foundation.length >= 1, english: foundation.filter((i) => /\bEnglish\b/.test(sys(i))).length };
    gateAssertions(() => expect(observed).toEqual({ stages: true, english: 0 }));
  });
});

describe("german prose goal gate, G-4 (CLI)", () => {
  let project: GateProject;

  beforeAll(async () => {
    project = await setupGateProject([]);
  }, 60_000);

  afterAll(async () => {
    await project?.close();
  });

  const refused = (code: string) => {
    const before = readFakeLog(project.logPath).length;
    const result = project.run(["book", "create", "--title", "X", "--prose-lang", code]);
    return {
      nonZero: exitedNonZero(result.code),
      invocations: readFakeLog(project.logPath).length - before,
      bookDir: existsSync(join(project.root, "works", "x")),
    };
  };

  gateTest("G-4: book create refuses xx-nonsense!", () => {
    const observed = refused("xx-nonsense!");
    gateAssertions(() => expect(observed).toEqual({ nonZero: true, invocations: 0, bookDir: false }));
  });

  gateTest("G-4: book create refuses zh", () => {
    const observed = refused("zh");
    gateAssertions(() => expect(observed).toEqual({ nonZero: true, invocations: 0, bookDir: false }));
  });

  gateTest("G-4: book create refuses ko", () => {
    const observed = refused("ko");
    gateAssertions(() => expect(observed).toEqual({ nonZero: true, invocations: 0, bookDir: false }));
  });
});
