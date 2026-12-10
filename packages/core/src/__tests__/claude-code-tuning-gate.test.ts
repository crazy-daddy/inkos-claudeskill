// Review cycle goal gate, cc parts (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 3: parts 3.4, 3.6, the audit claim of 3.3 and the bundled-skill claim of 3.7;
// plan 2026-12-10-state-rework-review-cycle.md, build wave B). No operator content.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, vi } from "vitest";
import { BaseAgent } from "../agents/base.js";
import { ContinuityAuditor } from "../agents/continuity.js";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
afterEach(() => { vi.restoreAllMocks(); });

const STOP = "gate: stop after the first call";

/** The maxTokens the first submitStructured call of `run` carries (the call is stopped there). */
async function firstMaxTokens(run: () => Promise<unknown>): Promise<number | undefined> {
  let seen: number | undefined;
  vi.spyOn(BaseAgent.prototype as unknown as { submitStructured: (...args: unknown[]) => unknown }, "submitStructured")
    .mockImplementation(async (_messages: unknown, _tool: unknown, options: unknown) => {
      seen = (options as { maxTokens?: number } | undefined)?.maxTokens;
      throw new Error(STOP);
    });
  await run().catch((error: unknown) => { if (!(error instanceof Error && error.message === STOP)) throw error; });
  vi.restoreAllMocks();
  return seen;
}

/** The maxTokens the auditor and the state validator send on a client of `provider`. */
async function caps(provider: "claude-code" | "openai"): Promise<{ auditor: number | undefined; validator: number | undefined }> {
  const ctx = { client: { provider, defaults: { maxTokens: 64000 } }, model: "fixture", projectRoot: "/nonexistent" } as never;
  const auditor = await firstMaxTokens(() => new ContinuityAuditor(ctx).auditChapter("", "The keeper lit the lamp.", 1, undefined, {
    language: "en", contextPackage: { chapter: 1, selectedContext: [] },
  }));
  const snapshot = { currentState: { chapter: 1, facts: [] }, hooks: { hooks: [] } };
  const validator = await firstMaxTokens(() => new StateValidatorAgent(ctx).validate("The keeper lit the lamp.", 1, "", "", "", "", "en", {
    projection: { previous: snapshot, proposed: snapshot },
  } as never));
  return { auditor, validator };
}

describe("review cycle gate, part 3.6: output caps on claude-code", () => {
  // Spec: "On claude-code the auditor and validator calls carry `maxTokens` 16384;
  // on HTTP they are unchanged."
  markedGateTest("w3p6: claude-code caps", async () => {
    const seen = await caps("claude-code");
    gateAssertions(() => {
      expect(seen).toEqual({ auditor: 16384, validator: 16384 });
    });
  });

  gateTest("w3p6: HTTP unchanged", async () => {
    const seen = await caps("openai");
    gateAssertions(() => {
      expect(seen).toEqual({ auditor: 8192, validator: 8192 });
    });
  });
});

describe("review cycle gate, part 3.3: audit claim", () => {
  // Spec: "... `pnpm check`'s semantic audit passes with the `repairScope` entry removed."
  markedGateTest("w3p3: audit without repairScope", async () => {
    const audit = spawnSync(process.execPath, [join(REPO, "scripts", "check.mjs"), "audit"], { cwd: REPO, encoding: "utf8", timeout: 120_000 });
    const entries = await readFile(join(REPO, "scripts", "audit-semantic-patterns.mjs"), "utf8");
    const seen = { exit: audit.status, listed: entries.includes('["repairScope",') };
    gateAssertions(() => {
      expect(seen).toEqual({ exit: 0, listed: false });
    });
  }, 120_000);
});

describe("review cycle gate, part 3.7: bundled skill", () => {
  // Spec: "Small items: ... the long-writing skill and bundled skill contain the new sections."
  markedGateTest("w3p7: bundled skill", async () => {
    const files = [join(REPO, "packages", "cli", "assets", "skills", "inkos", "SKILL.md"), join(REPO, ".claude", "skills", "inkos", "SKILL.md")];
    const seen = await Promise.all(files.map(async (file) => (await readFile(file, "utf8")).includes("## Revise briefs")));
    gateAssertions(() => {
      expect(seen).toEqual([true, true]);
    });
  });
});
