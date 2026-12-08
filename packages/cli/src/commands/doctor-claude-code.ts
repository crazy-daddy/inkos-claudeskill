// `inkos doctor` checks for claude-code projects: the claude CLI, a key in the
// shell, and per-agent HTTP overrides that send no key or bill an API account.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { checkClaudeCodeCli, claudeCodeOverrideWarnings, usesClaudeCode } from "@actalk/inkos-core";

export type DoctorCheck = { name: string; ok: boolean; detail: string };

async function readProjectConfig(root: string): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed = JSON.parse(await readFile(join(root, "inkos.json"), "utf-8")) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined; // doctor's inkos.json check reports a missing file; its LLM config checks report a broken one
  }
}

/** The project's `inkos.json` `llm`, `undefined` when missing or unparsable. */
export async function readProjectLlm(root: string): Promise<Record<string, unknown> | undefined> {
  const llm = (await readProjectConfig(root))?.llm;
  return llm && typeof llm === "object" ? llm as Record<string, unknown> : undefined;
}

export async function claudeCodeDoctorChecks(root: string): Promise<DoctorCheck[]> {
  const config = await readProjectConfig(root);
  if (!usesClaudeCode(config?.llm)) return [];
  const cli = await checkClaudeCodeCli();
  const checks: DoctorCheck[] = [{ name: "Claude Code CLI", ok: cli.ok, detail: cli.version ?? cli.error ?? "" }];
  if (cli.apiKeyInShell) {
    checks.push({
      name: "  Claude Code hint",
      ok: false,
      detail: "ANTHROPIC_API_KEY is set in this shell. InkOS removes it before starting claude, but other tools may bill it to an API account.",
    });
  }
  const overrides = config?.modelOverrides as Parameters<typeof claudeCodeOverrideWarnings>[0];
  for (const warning of claudeCodeOverrideWarnings(overrides)) checks.push({ name: "  Override", ok: false, detail: warning });
  return checks;
}
