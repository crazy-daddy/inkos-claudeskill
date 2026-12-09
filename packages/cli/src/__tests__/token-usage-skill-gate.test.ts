// Token-usage goal gate, part 4: the `inkos` skill copies.
// Spec: .planning/specs/2026-12-09-token-usage-design.md, "Goal gate" part 4.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect } from "vitest";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const PROJECT_COPY = join(REPO_ROOT, ".claude", "skills", "inkos", "SKILL.md");
const CLI_COPY = join(REPO_ROOT, "packages", "cli", "assets", "skills", "inkos", "SKILL.md");

/** The two C4 rules, as the plan fixes them (Task 3). */
const S1 = "Gather every change the user wants for a chapter into one `inkos revise` call, with all of them in the instruction text.";
const S2 = "After a revise, report the audit notes and ask the user before running another revise for minor notes.";

// Spec: "The two skill copies (.claude/skills/inkos/SKILL.md, packages/cli/assets/skills/inkos/SKILL.md)
// are byte-identical, and both carry the two C4 rules."
describe("part 4: skill copies", () => {
  gateTest("part4: skill copies are byte-identical", () => {
    const [a, b] = [readFileSync(PROJECT_COPY), readFileSync(CLI_COPY)];
    gateAssertions(() => { expect(a.equals(b)).toBe(true); });
  });
  markedGateTest("part4: both skill copies carry the two C4 rules", () => {
    const [a, b] = [readFileSync(PROJECT_COPY, "utf8"), readFileSync(CLI_COPY, "utf8")];
    gateAssertions(() => { expect([a, b].map((t) => [t.includes(S1), t.includes(S2)])).toEqual([[true, true], [true, true]]); });
  });
});
