// Opt-in transcripts for claude-code runs: with `llm.persistSessions: true`
// in inkos.json, each `claude -p` run keeps its session, filed by Claude Code
// under one project per book (~/.inkos/sessions/<book-id>).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "commander";
import { GLOBAL_CONFIG_DIR, persistClaudeSessions } from "@actalk/inkos-core";
import { findProjectRoot } from "./utils.js";

export const CLAUDE_SESSIONS_DIR = join(GLOBAL_CONFIG_DIR, "sessions");

function wantsPersistence(root: string): boolean {
  try {
    const llm = (JSON.parse(readFileSync(join(root, "inkos.json"), "utf8")) as { llm?: Record<string, unknown> }).llm;
    return llm?.provider === "claude-code" && llm.persistSessions === true;
  } catch {
    return false; // no project or unreadable inkos.json: config loading reports that
  }
}

export function installClaudeSessionPersistence(program: Command): void {
  program.hook("preAction", () => {
    let root: string;
    try { root = findProjectRoot(); } catch { return; }
    if (wantsPersistence(root)) persistClaudeSessions(CLAUDE_SESSIONS_DIR);
  });
}
