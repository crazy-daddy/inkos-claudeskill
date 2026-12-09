import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { CHAT_DISABLED_TEXT } from "@actalk/inkos-core";
import { createProgram } from "../program.js";

let dir: string;
let cwd: string;
let stderr: MockInstance;

const stderrText = () => stderr.mock.calls.map((call) => String(call[0])).join("");

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "inkos-cli-guards-"));
  cwd = process.cwd();
  stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterEach(async () => {
  process.chdir(cwd);
  stderr.mockRestore();
  process.exitCode = undefined;
  await rm(dir, { recursive: true, force: true });
});

async function claudeCodeProject(): Promise<void> {
  await writeFile(join(dir, "inkos.json"), JSON.stringify({ name: "p", version: "0.1.0", llm: { provider: "claude-code", model: "opus" } }));
  process.chdir(dir);
}

describe("chat front ends refuse on a claude-code project", () => {
  it("interact with no message refuses at once without reading input", async () => {
    await claudeCodeProject();
    const readInput = vi.fn(async () => "hello");
    await createProgram({ readInteractionInput: readInput }).parseAsync(["node", "inkos", "interact"]);
    expect(readInput).not.toHaveBeenCalled();
    expect(stderrText()).toContain(CHAT_DISABLED_TEXT);
    expect(process.exitCode).toBe(1);
  });

  it("tui refuses and does not launch", async () => {
    await claudeCodeProject();
    const launchTui = vi.fn();
    await createProgram({ launchTui }).parseAsync(["node", "inkos", "tui"]);
    expect(launchTui).not.toHaveBeenCalled();
    expect(stderrText()).toContain(CHAT_DISABLED_TEXT);
    expect(process.exitCode).toBe(1);
  });

  it("tui still launches in a folder without inkos.json", async () => {
    process.chdir(dir);
    const launchTui = vi.fn();
    await createProgram({ launchTui }).parseAsync(["node", "inkos", "tui"]);
    expect(launchTui).toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });
});
