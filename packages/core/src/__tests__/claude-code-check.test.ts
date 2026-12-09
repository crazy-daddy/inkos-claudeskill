import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkClaudeCodeCli } from "../llm/claude-code/check.js";
import { installFakeClaude } from "./helpers/fake-claude.js";

const ENV_KEYS = ["PATH", "FAKE_CLAUDE_SCRIPT", "FAKE_CLAUDE_LOG", "ANTHROPIC_API_KEY"] as const;
const saved: Partial<Record<string, string | undefined>> = {};
const dirs: string[] = [];

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
});
afterEach(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-check-"));
  dirs.push(dir);
  return dir;
}

describe("checkClaudeCodeCli", () => {
  it("reports the version of the claude on PATH and whether a key is in the shell", async () => {
    Object.assign(process.env, (await installFakeClaude(await tempDir(), [])).env);
    delete process.env.ANTHROPIC_API_KEY;
    expect(await checkClaudeCodeCli()).toEqual({ ok: true, version: "0.0.0 (fake)", apiKeyInShell: false });
    process.env.ANTHROPIC_API_KEY = "sk-x";
    expect(await checkClaudeCodeCli()).toEqual({ ok: true, version: "0.0.0 (fake)", apiKeyInShell: true });
  });

  it("fails when claude is not on PATH", async () => {
    process.env.PATH = await tempDir();
    const result = await checkClaudeCodeCli();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("claude");
  });
});
