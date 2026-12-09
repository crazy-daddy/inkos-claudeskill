#!/usr/bin/env node
// Project check: build, typecheck, unit tests, flow tests, then the
// semantic-pattern audit compared against a committed baseline.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PROXY_VARS = [
  "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy",
  "GLOBAL_AGENT_HTTPS_PROXY", "npm_config_https_proxy",
];

function testEnv() {
  const env = { ...process.env };
  for (const name of PROXY_VARS) delete env[name];
  return env;
}

function run(label, args, env = process.env) {
  console.log(`\n== check: ${label}`);
  const result = spawnSync("pnpm", args, { cwd: ROOT, env, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`\ncheck failed at: ${label} (exit ${result.status ?? result.signal})`);
    process.exit(result.status || 1);
  }
}

// A finding is compared without its line number, so edits elsewhere in a
// file do not turn a baseline finding into a new one.
function findingKey(line) {
  return line.replace(/^(packages\/[^:]+):\d+/, "$1").trim();
}

function auditStep() {
  console.log("\n== check: semantic-pattern audit (against baseline)");
  const result = spawnSync(process.execPath, [join(ROOT, "scripts/audit-semantic-patterns.mjs")], { cwd: ROOT, encoding: "utf8" });
  const findings = `${result.stdout ?? ""}${result.stderr ?? ""}`.split(/\r?\n/).filter((line) => line.startsWith("packages/"));
  // Count per key: a second copy of a baselined finding is a new finding.
  const allowed = new Map();
  for (const line of readFileSync(join(ROOT, "scripts/audit-semantic-patterns.baseline.txt"), "utf8").split(/\r?\n/)) {
    if (line.startsWith("packages/")) allowed.set(findingKey(line), (allowed.get(findingKey(line)) ?? 0) + 1);
  }
  const fresh = findings.filter((line) => {
    const left = allowed.get(findingKey(line)) ?? 0;
    allowed.set(findingKey(line), left - 1);
    return left <= 0;
  });
  if (fresh.length > 0) {
    console.error(`New semantic-pattern findings (${fresh.length}), not in scripts/audit-semantic-patterns.baseline.txt:`);
    for (const line of fresh) console.error(line);
    process.exit(1);
  }
  if (result.status !== 0 && findings.length === 0) {
    console.error(result.stdout, result.stderr);
    console.error("audit failed without findings");
    process.exit(1);
  }
  console.log(`audit: ${findings.length} findings, all in the baseline`);
}

// `node scripts/check.mjs audit` runs only the audit step (quick local use);
// `pnpm check` runs everything.
const only = process.argv[2];
if (only !== "audit") {
  run("build", ["build"]);
  run("typecheck", ["typecheck"]);
  run("test", ["test"], testEnv());
  run("test:flows", ["test:flows"], testEnv());
}
auditStep();
console.log("\ncheck: passed");
