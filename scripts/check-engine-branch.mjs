#!/usr/bin/env node
// Goal gate part 6 (token-usage spec): the engine branch holds engine commits only.
// Usage: node scripts/check-engine-branch.mjs <ref>
// Lists every path the ref changed since upstream 21bc2d2 that lies under a
// claude-code or skill path, and every changed .ts file that imports one.
import { execFileSync } from "node:child_process";

const UPSTREAM = "21bc2d2a9cde9cdbb31a40b970cd96229d35cf71";
const FORBIDDEN = [
  "packages/core/src/llm/claude-code/",
  "packages/core/src/agent/claude-code-worker.ts",
  ".claude/skills/",
  "packages/cli/assets/skills/",
];
const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

const ref = process.argv[2];
if (!ref) {
  console.error("usage: node scripts/check-engine-branch.mjs <ref>");
  process.exit(2);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const changed = git("diff", "--name-only", `${UPSTREAM}...${ref}`).split("\n").filter(Boolean);
const problems = [];
for (const path of changed) {
  if (FORBIDDEN.some((prefix) => path === prefix || path.startsWith(prefix))) problems.push(`${path}: forbidden path`);
}
for (const path of changed.filter((file) => file.endsWith(".ts"))) {
  let text;
  try {
    text = git("show", `${ref}:${path}`);
  } catch {
    continue; // deleted at <ref>: nothing there can import anything
  }
  for (const match of text.matchAll(IMPORT)) {
    if (match[1].includes("llm/claude-code/") || match[1].includes("claude-code-worker")) {
      problems.push(`${path}: imports ${match[1]}`);
    }
  }
}
if (problems.length) {
  console.error(`engine branch: not engine-only (${problems.length})`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log("engine branch: engine-only");
