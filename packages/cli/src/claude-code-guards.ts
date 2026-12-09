// CLI side of the claude-code guards: print the refusal and set exit code 1.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { refusalOf, refuseChatUnderClaudeCode } from "@actalk/inkos-core";
import { logError } from "./utils.js";

/** Runs a guard; on a refusal prints it, sets exit code 1 and returns true. */
export function refused(guard: () => void): boolean {
  const refusal = refusalOf(guard);
  if (!refusal) return false;
  logError(refusal.message);
  process.exitCode = 1;
  return true;
}

/** Refuses the in-app chat when `<dir>/inkos.json` uses claude-code. */
export async function chatRefusedAt(dir: string): Promise<boolean> {
  let llm: unknown;
  try {
    llm = (JSON.parse(await readFile(join(dir, "inkos.json"), "utf-8")) as { llm?: unknown } | null)?.llm;
  } catch {
    // no readable inkos.json: not a claude-code project, so nothing to refuse
    llm = undefined;
  }
  return refused(() => refuseChatUnderClaudeCode(llm));
}
