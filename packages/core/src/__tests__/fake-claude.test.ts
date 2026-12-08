import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setup(script: FakeScriptEntry[]) {
  const dir = await mkdtemp(join(tmpdir(), "inkos-fake-claude-"));
  dirs.push(dir);
  return installFakeClaude(dir, script);
}

type Child = { lines: Array<Record<string, unknown>>; send(line: unknown): void; close(): void; exited: Promise<number | null>; alive(): boolean };

function start(env: Record<string, string>, args: string[]): Child {
  const child = spawn("claude", args, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const lines: Array<Record<string, unknown>> = [];
  let buffer = "";
  let exited = false;
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (line.trim()) lines.push(JSON.parse(line) as Record<string, unknown>);
    }
  });
  return {
    lines,
    send: (line) => child.stdin.write(`${JSON.stringify(line)}\n`),
    close: () => child.stdin.end(),
    exited: new Promise((resolve) => child.on("exit", (code) => { exited = true; resolve(code); })),
    alive: () => !exited,
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const TEXT_ARGS = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--input-format", "stream-json", "--model", "opus"];
const USER_LINE = { type: "user", message: { role: "user", content: [{ type: "text", text: "hello" }] } };

describe("fake claude", () => {
  it("answers --version", async () => {
    const { env } = await setup([]);
    let stdout = "";
    const proc = spawn("claude", ["--version"], { env: { ...process.env, ...env } });
    proc.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    await new Promise((resolve) => proc.on("exit", resolve));
    expect(stdout.trim()).toBe("0.0.0 (fake)");
  });

  it("runs a text-mode invocation and waits for stdin to close", async () => {
    const { env, logPath } = await setup([{ responses: [{ text: "hi" }] }]);
    const child = start(env, TEXT_ARGS);
    await waitFor(() => child.lines.some((line) => line.type === "system"));
    child.send(USER_LINE);
    await waitFor(() => child.lines.some((line) => line.type === "result"));

    expect(child.lines[0]).toMatchObject({ type: "system", subtype: "init", apiKeySource: "none" });
    expect(child.lines).toContainEqual(expect.objectContaining({
      type: "stream_event",
      event: expect.objectContaining({ delta: { type: "text_delta", text: "hi" } }),
    }));
    expect(child.lines).toContainEqual(expect.objectContaining({
      type: "assistant",
      message: expect.objectContaining({ content: [{ type: "text", text: "hi" }] }),
    }));
    expect(child.lines.at(-1)).toMatchObject({ type: "result", is_error: false, usage: { input_tokens: 1000, output_tokens: 200 } });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(child.alive()).toBe(true);
    child.close();
    expect(await child.exited).toBe(0);

    const log = readFakeLog(logPath);
    expect(log).toHaveLength(1);
    expect(log[0]!.anthropicKeys).toContain("ANTHROPIC_API_KEY");
    expect(log[0]!.stdinLines).toEqual([USER_LINE]);
  });

  it("reports the api key source it is told to", async () => {
    const { env } = await setup([{ responses: [{ text: "hi" }] }]);
    const child = start({ ...env, FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" }, TEXT_ARGS);
    await waitFor(() => child.lines.some((line) => line.type === "system"));
    expect(child.lines[0]).toMatchObject({ type: "system", apiKeySource: "ANTHROPIC_API_KEY" });
    child.close();
    await child.exited;
  });

  it("ends with fake_script_exhausted when no entry matches", async () => {
    const { env } = await setup([{ when: { mode: "tools" }, responses: [{ text: "x" }] }]);
    const child = start(env, TEXT_ARGS);
    await waitFor(() => child.lines.some((line) => line.type === "system"));
    child.send(USER_LINE);
    expect(await child.exited).toBe(1);
    expect(child.lines.at(-1)).toMatchObject({ type: "result", is_error: true, api_error: "fake_script_exhausted" });
  });
});
