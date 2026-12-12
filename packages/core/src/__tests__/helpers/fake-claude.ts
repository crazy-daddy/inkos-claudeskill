// Test harness for the fake `claude` CLI (fixtures/fake-claude.mjs in core).
// Identical copies live in core, cli and studio: tsc rootDir forbids
// cross-package test imports, so the fixture is found by walking up.
import { chmod, copyFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type FakeScriptEntry = {
  when?: { tool?: string; mode?: "text" | "tools" };
  responses: Array<{ text?: string; toolCalls?: Array<{ name: string; args: unknown }> }>;
  apiError?: string;
  crash?: boolean;
  /** Printed as the result's `api_error_status`. */
  apiErrorStatus?: number;
  /** Printed as the result's `result` field instead of the joined text. */
  resultText?: string;
  /** After system:init and the first stdin line, silence this long before the first response. */
  hangMs?: number;
  /** Usage on every assistant line instead of the default 100/20. */
  messageUsage?: Record<string, unknown>;
  /** No MCP wait before a response: the next request starts right after a tool result, as in the real CLI. */
  noWait?: boolean;
  /** Written to stderr before the fake exits. */
  stderr?: string;
};

export type FakeInvocation = {
  index: number;
  argv: string[];
  /** The system prompt the run was given, read by the fake from its file at start. */
  systemPrompt?: string;
  cwd?: string;
  anthropicKeys: string[];
  useKeys: string[];
  maxOutputTokens?: string;
  entryIndex?: number;
  stdinLines: unknown[];
  toolLists: Array<Array<{ name: string; inputSchema: unknown }>>;
  listChangedPushes: number;
  /** Tool calls the fake sent, answered or not (a run ended after its submit never sees the reply). */
  sentCalls: Array<{ name: string; args: unknown; response: number }>;
  /** Tool calls the fake got a reply to. */
  calls: Array<{ name: string; args: unknown; isError: boolean; text: string; content?: unknown[]; response: number }>;
  results: Array<{ isError: boolean; apiError?: string }>;
  /** Model requests the fake answered (its `response` events). */
  responses: number;
  crashed: boolean;
};

const FIXTURE_RELATIVE = join("packages", "core", "src", "__tests__", "fixtures", "fake-claude.mjs");

function findFixture(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, FIXTURE_RELATIVE);
    if (existsSync(candidate)) return candidate;
    const parent = resolve(dir, "..");
    if (parent === dir) throw new Error(`fake-claude fixture not found above ${dirname(fileURLToPath(import.meta.url))}`);
    dir = parent;
  }
}

export async function installFakeClaude(dir: string, script: FakeScriptEntry[]): Promise<{
  env: Record<string, string>;
  logPath: string;
  scriptPath: string;
}> {
  const fixture = join(dir, "fake-claude.mjs");
  await copyFile(findFixture(), fixture);
  const launcher = join(dir, "claude");
  await writeFile(launcher, `#!/bin/sh\nexec node "${fixture}" "$@"\n`);
  await chmod(launcher, 0o755);
  await writeFile(join(dir, "claude.cmd"), `@node "%~dp0\\fake-claude.mjs" %*\r\n`);
  const scriptPath = join(dir, "fake-claude-script.json");
  const logPath = join(dir, "fake-claude-log.jsonl");
  await writeFile(scriptPath, JSON.stringify(script));
  return {
    env: {
      PATH: `${dir}${delimiter}${process.env.PATH ?? ""}`,
      FAKE_CLAUDE_SCRIPT: scriptPath,
      FAKE_CLAUDE_LOG: logPath,
      ANTHROPIC_API_KEY: "sk-should-not-leak",
    },
    logPath,
    scriptPath,
  };
}

function emptyInvocation(index: number): FakeInvocation {
  return {
    index, argv: [], anthropicKeys: [], useKeys: [], stdinLines: [], toolLists: [],
    listChangedPushes: 0, sentCalls: [], calls: [], results: [], responses: 0, crashed: false,
  };
}

type LogEvent = Record<string, unknown> & { inv: number; event: string };

function applyEvent(target: FakeInvocation, event: LogEvent): void {
  switch (event.event) {
    case "start":
      target.argv = event.argv as string[];
      target.cwd = event.cwd as string;
      if (typeof event.systemPrompt === "string") target.systemPrompt = event.systemPrompt;
      target.anthropicKeys = event.anthropicKeys as string[];
      target.useKeys = event.useKeys as string[];
      if (typeof event.maxOutputTokens === "string") target.maxOutputTokens = event.maxOutputTokens;
      break;
    case "entry": target.entryIndex = event.index as number; break;
    case "stdin": target.stdinLines.push(event.line); break;
    case "tools": target.toolLists.push(event.list as FakeInvocation["toolLists"][number]); break;
    case "listChanged": target.listChangedPushes += 1; break;
    case "call-sent": target.sentCalls.push({ name: event.name as string, args: event.args, response: event.response as number }); break;
    case "call": target.calls.push({
      name: event.name as string, args: event.args, isError: event.isError as boolean,
      text: event.text as string, content: event.content as unknown[], response: event.response as number,
    }); break;
    case "result": target.results.push({
      isError: event.isError as boolean, ...(event.apiError ? { apiError: event.apiError as string } : {}),
    }); break;
    case "response": target.responses += 1; break;
    case "crash": target.crashed = true; break;
    default: break;
  }
}

export function readFakeLog(logPath: string): FakeInvocation[] {
  if (!existsSync(logPath)) return [];
  const byIndex = new Map<number, FakeInvocation>();
  for (const line of readFileSync(logPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const event = JSON.parse(line) as LogEvent;
    const target = byIndex.get(event.inv) ?? emptyInvocation(event.inv);
    byIndex.set(event.inv, target);
    applyEvent(target, event);
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

export function argValue(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}
