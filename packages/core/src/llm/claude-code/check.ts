// `inkos doctor` and Studio's doctor on a claude-code project: is the claude
// CLI runnable, and is an API key set in this shell. Starts no model call.
import { execFile } from "node:child_process";
import { resolveClaudeBin } from "./spawn.js";

export interface ClaudeCodeCliCheck {
  readonly ok: boolean;
  readonly version?: string;
  readonly apiKeyInShell: boolean;
  readonly error?: string;
}

export function checkClaudeCodeCli(): Promise<ClaudeCodeCliCheck> {
  const apiKeyInShell = Boolean(process.env.ANTHROPIC_API_KEY);
  return new Promise((resolve) => {
    let bin: ReturnType<typeof resolveClaudeBin>;
    try {
      bin = resolveClaudeBin();
    } catch (error) {
      resolve({ ok: false, apiKeyInShell, error: `claude not found or not runnable: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    execFile(bin.command, [...bin.prefixArgs, "--version"], { shell: bin.shell, timeout: 10_000, windowsHide: true }, (error, stdout) => {
      if (error) {
        resolve({ ok: false, apiKeyInShell, error: `claude not found or not runnable: ${error.message}` });
        return;
      }
      const version = String(stdout).split(/\r?\n/)[0]?.trim() ?? "";
      resolve({ ok: true, version, apiKeyInShell });
    });
  });
}
