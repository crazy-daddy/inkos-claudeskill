// Prints and logs the Claude Code usage of one CLI command (claude-code
// provider): at exit, or on Ctrl+C, the runs the command made are summed into
// one line on stdout (stderr with --json) and one record in .inkos/claude-code-usage.jsonl.
import { existsSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "commander";
import {
  appendClaudeUsageRecord,
  claudeUsageLine,
  claudeUsageRecord,
  takeProcessClaudeUsage,
} from "@actalk/inkos-core";
import { findProjectRoot } from "./utils.js";

function commandPath(command: Command): string {
  const names: string[] = [];
  for (let current: Command | null = command; current?.parent; current = current.parent) names.unshift(current.name());
  return names.join(" ");
}

export function installClaudeUsageReport(program: Command): void {
  let command = "";
  let root: string | undefined;
  let reported = false;

  program.hook("preAction", (_thisCommand, actionCommand) => {
    command = commandPath(actionCommand);
    try { root = findProjectRoot(); } catch { root = undefined; } // outside a project: print the line, log nothing
  });

  const report = (): void => {
    if (reported) return;
    reported = true;
    const summary = takeProcessClaudeUsage();
    if (!summary) return;
    if (root && existsSync(join(root, "inkos.json"))) {
      try {
        appendClaudeUsageRecord(root, claudeUsageRecord(summary, command, process.argv.slice(2)));
      } catch { /* the usage line below still reports it */ }
    }
    // With --json, stdout must stay parseable: the line goes to stderr (operator ruling 2026-12-09).
    writeSync(process.argv.includes("--json") ? 2 : 1, `${claudeUsageLine(summary)}\n`);
  };

  process.once("exit", report);
  process.once("SIGINT", () => {
    report();
    if (process.listenerCount("SIGINT") === 0) process.exit(130);
  });
}
