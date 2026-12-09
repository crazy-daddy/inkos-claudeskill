// Token-usage goal gate, parts 1 and 2 (spec: .planning/specs/2026-12-09-token-usage-design.md).
// Runs only with INKOS_TOKEN_FIXTURE set to the operator's book snapshot; the
// snapshot is never committed (the repository is public).
import { afterAll, beforeAll, describe, expect } from "vitest";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import {
  TOKEN_FIXTURE, captureRolePrompts, excerptFactKeys, factKey, openTokenFixture, promptChars, userText,
  type RolePrompts, type StubRequest, type TokenFixture,
} from "./helpers/token-fixture.js";
import type { CurrentStateFact } from "../models/runtime-state.js";

/** Prompt characters per role on upstream 21bc2d2, measured on the fixture 2026-12-09 (reviser = both calls). */
const TODAY_CHARS = { projector: 265239, validator: 189957, writer: 197200, auditor: 240193, reviser: 382159 } as const;
/** Planner prompt characters on 21bc2d2, reported only (no limit). */
const TODAY_PLANNER_CHARS = 212210;

let fx: TokenFixture;
let prompts: RolePrompts;
let chars: Record<keyof typeof TODAY_CHARS | "planner", number>;
let SUPERSEDED: Set<string>;
let CLOSED: Set<string>;
let EXPIRED10: Set<string>;

function settlementBaseline(request: StubRequest): { currentState: { facts: CurrentStateFact[] } } {
  const text = userText(request);
  const at = text.lastIndexOf("## Settlement baseline\n");
  if (at < 0) throw new Error("Projector prompt has no ## Settlement baseline");
  const json = text.slice(at).split("\n").find((line) => line.startsWith("{"));
  if (!json) throw new Error("Settlement baseline has no JSON line");
  return JSON.parse(json) as { currentState: { facts: CurrentStateFact[] } };
}

/** Every proposed fact the validator prompt names: full targets, and any id-only list such as E2's unchangedActive. */
function validatorFactKeys(request: StubRequest, proposed: ReadonlyArray<CurrentStateFact>): string[] {
  const user = request.body.messages.find((message) => message.role === "user");
  const input = JSON.parse(String(user?.content)) as Record<string, unknown>;
  const keys = validatorTargets(request).map((target) => factKey(target.after));
  for (const [field, value] of Object.entries(input)) {
    if (field === "targets" || !Array.isArray(value)) continue;
    for (const entry of value as unknown[]) {
      const record = (typeof entry === "object" && entry !== null ? entry : { id: entry }) as { id?: unknown; subject?: unknown };
      const match = typeof record.id === "string" ? /^fact-(\d+)$/.exec(record.id) : null;
      if (!match) {
        // Fail closed: a fact listed without a resolvable id would be invisible to this check.
        if (record.subject !== undefined || (typeof record.id === "string" && record.id.startsWith("fact"))) {
          throw new Error(`Validator prompt field ${field} lists a fact this check cannot resolve: ${JSON.stringify(entry)}`);
        }
        continue;
      }
      const entryId = record.id as string;
      const fact = proposed[Number(match[1])];
      if (!fact) throw new Error(`Validator prompt names unknown fact id ${entryId}`);
      keys.push(factKey(fact));
    }
  }
  return keys;
}

function validatorTargets(request: StubRequest): Array<{ kind: string; before?: CurrentStateFact; after: CurrentStateFact }> {
  const user = request.body.messages.find((message) => message.role === "user");
  return (JSON.parse(String(user?.content)) as { targets: Array<{ kind: string; before?: CurrentStateFact; after: CurrentStateFact }> })
    .targets.filter((target) => target.kind === "state");
}

function deriveFactSets(facts: ReadonlyArray<CurrentStateFact>): void {
  const expired = facts.filter((fact) => fact.validUntilChapter !== null && fact.validUntilChapter < 10);
  const liveKeys = new Set(facts.filter((fact) => fact.validUntilChapter === null || fact.validUntilChapter >= 10)
    .map((fact) => `${fact.subject}|${fact.predicate}`));
  EXPIRED10 = new Set(expired.map(factKey));
  SUPERSEDED = new Set(expired.filter((fact) => liveKeys.has(`${fact.subject}|${fact.predicate}`)).map(factKey));
  CLOSED = new Set([...EXPIRED10].filter((key) => !SUPERSEDED.has(key)));
}

function guardSetup(): void {
  const facts = fx.snapshot10.currentState.facts;
  if (fx.snapshot10.manifest.lastAppliedChapter !== 10) throw new Error("Snapshot 10 is not at chapter 10");
  if (prompts.composerSnapshotChapter !== 10) throw new Error(`Composer loaded chapter ${prompts.composerSnapshotChapter}, not the chapter-10 rollback`);
  if (facts.length !== 135) throw new Error(`Snapshot 10 has ${facts.length} facts, expected 135`);
  if (SUPERSEDED.size !== 75 || CLOSED.size !== 2 || EXPIRED10.size !== 77) {
    throw new Error(`Fact sets ${SUPERSEDED.size}/${CLOSED.size}/${EXPIRED10.size}, expected 75/2/77`);
  }
  for (const role of ["projector", "validator", "writer", "auditor", "planner"]) {
    if (prompts.requestCounts[role] !== 1) throw new Error(`Role ${role} made ${prompts.requestCounts[role]} requests, expected 1`);
  }
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe.skipIf(!TOKEN_FIXTURE)("token-usage goal gate on the fixture", () => {
  beforeAll(async () => {
    fx = await openTokenFixture(TOKEN_FIXTURE!);
    prompts = await captureRolePrompts(fx);
    chars = {
      projector: promptChars(prompts.projector), validator: promptChars(prompts.validator),
      writer: promptChars(prompts.writer), auditor: promptChars(prompts.auditor),
      reviser: promptChars(prompts.reviser[0]) + promptChars(prompts.reviser[1]), planner: promptChars(prompts.planner),
    };
    deriveFactSets(fx.snapshot10.currentState.facts);
    guardSetup();
    const rows = Object.entries(chars).map(([role, now]) => {
      const before = role === "planner" ? TODAY_PLANNER_CHARS : TODAY_CHARS[role as keyof typeof TODAY_CHARS];
      return { role, before, now, ratio: (now / before).toFixed(3) };
    });
    console.table(rows);
  }, 180_000);
  afterAll(async () => { await fx?.cleanup(); });

  // Part 1. Spec: "Given the fixture with chapter 11 as the chapter being settled, and the baseline at
  // chapter 10. When the projector, validator, writer and auditor prompts for chapter 11 are built.
  // Then: projector at most 60% of today's; validator 40%; writer 80%; auditor 80%; reviser (both
  // calls) 80%; planner reported, no limit."
  // Operator ruling 2026-12-09 20:38 UTC (wave 2 Question 1, "Relax the limit to 65%"):
  // the projector limit is 65% of today's; only the spec's cuts are built.
  markedGateTest("part1: projector prompt within 60% of today", () => {
    gateAssertions(() => { expect(chars.projector).toBeLessThanOrEqual(Math.floor(0.65 * TODAY_CHARS.projector)); });
  });
  markedGateTest("part1: validator prompt within 40% of today", () => {
    gateAssertions(() => { expect(chars.validator).toBeLessThanOrEqual(Math.floor(0.4 * TODAY_CHARS.validator)); });
  });
  gateTest("part1: writer prompt within 80% of today", () => {
    gateAssertions(() => { expect(chars.writer).toBeLessThanOrEqual(Math.floor(0.8 * TODAY_CHARS.writer)); });
  });
  gateTest("part1: auditor prompt within 80% of today", () => {
    gateAssertions(() => { expect(chars.auditor).toBeLessThanOrEqual(Math.floor(0.8 * TODAY_CHARS.auditor)); });
  });
  gateTest("part1: reviser prompts within 80% of today", () => {
    gateAssertions(() => { expect(chars.reviser).toBeLessThanOrEqual(Math.floor(0.8 * TODAY_CHARS.reviser)); });
  });

  // Part 1, E4. Spec: "each duplicate E4 removes occurs exactly once in its prompt."
  // (a) The chapter control text occurs in both ## Chapter Control Inputs and Context 1 of the projector prompt.
  // The control text is the goal and the memo body; each memo section is stood for by its first prose line
  // (heading lines are re-rendered in the settler's control block, prose lines are not).
  gateTest("part1: E4 a occurs once", () => {
    const text = userText(prompts.projector);
    const sectionLines = fx.plan11.memo.body.split(/^## .*$/m).slice(1)
      .map((section, index) => {
        const line = section.split("\n").find((candidate) => candidate.trim() && !candidate.startsWith("#"));
        if (line === undefined) throw new Error(`Chapter-11 memo section ${index + 1} has no prose line`);
        return line;
      });
    if (sectionLines.length === 0) throw new Error("Chapter-11 memo body has no sections");
    const occurrences = { goal: count(text, fx.plan11.intent.goal), memoSections: sectionLines.map((line) => count(text, line)) };
    gateAssertions(() => { expect(occurrences).toEqual({ goal: 1, memoSections: sectionLines.map(() => 1) }); });
  });

  // (b) volume_map.md is included beyond the current volume (chapter 11 is in Volume 1).
  gateTest("part1: E4 b occurs once", () => {
    const text = userText(prompts.projector) + "\n" + userText(prompts.writer);
    const otherVolumeHeadings = [...text.matchAll(/## Volume (\d+) · /g)].filter((match) => match[1] !== "1").length;
    gateAssertions(() => { expect(otherVolumeHeadings).toBe(0); });
  });

  // Part 2. Spec: "Projector baseline JSON and the composer's current-state candidate list (the
  // selector's input, captured by a test selector): none of the 75 appears; the 2 closed-key facts do appear."
  gateTest("part2: projector baseline carries none of the 75", () => {
    const baselineKeys = settlementBaseline(prompts.projector).currentState.facts.map(factKey);
    if (baselineKeys.length <= CLOSED.size) throw new Error(`Projector baseline holds ${baselineKeys.length} facts; the active facts are missing`);
    gateAssertions(() => { expect(baselineKeys.filter((key) => SUPERSEDED.has(key))).toEqual([]); });
  });
  gateTest("part2: projector baseline keeps the 2 closed-key facts", () => {
    const baselineKeys = settlementBaseline(prompts.projector).currentState.facts.map(factKey);
    gateAssertions(() => { expect([...CLOSED].filter((key) => !baselineKeys.includes(key))).toEqual([]); });
  });
  gateTest("part2: selector candidates carry none of the 75", () => {
    const keys = prompts.currentStateCandidates.flatMap((candidate) => excerptFactKeys(candidate.excerpt));
    if (keys.length !== prompts.currentStateCandidates.length) throw new Error("A candidate excerpt has no fact key");
    gateAssertions(() => { expect(keys.filter((key) => SUPERSEDED.has(key))).toEqual([]); });
  });
  gateTest("part2: selector candidates keep the 2 closed-key facts", () => {
    const keys = prompts.currentStateCandidates.flatMap((candidate) => excerptFactKeys(candidate.excerpt));
    gateAssertions(() => { expect([...CLOSED].filter((key) => !keys.includes(key))).toEqual([]); });
  });
  // Spec: "Writer prompt: none of the 75 appears."
  gateTest("part2: writer prompt carries none of the 75", () => {
    const keys = excerptFactKeys(userText(prompts.writer));
    if (keys.length === 0) throw new Error("Writer prompt carries no current-state fact");
    gateAssertions(() => { expect(keys.filter((key) => SUPERSEDED.has(key))).toEqual([]); });
  });
  // Spec: "Validator prompt, on the proposed chapter-11 state: none of the 77 facts already expired in
  // the chapter-10 baseline appears; facts closed by chapter 11 itself are changed targets
  // (validUntilChapter null → 10) and do appear, as E2 intends."
  gateTest("part2: validator carries none of the 77", () => {
    const keys = validatorFactKeys(prompts.validator, fx.snapshot11.currentState.facts);
    gateAssertions(() => { expect(keys.filter((key) => EXPIRED10.has(key))).toEqual([]); });
  });
  gateTest("part2: validator shows facts closed by chapter 11 as changed targets", () => {
    const open10 = new Set(fx.snapshot10.currentState.facts.filter((fact) => fact.validUntilChapter === null).map(factKey));
    const closedBy11 = fx.snapshot11.currentState.facts.filter((fact) => fact.validUntilChapter === 10 && open10.has(factKey(fact))).map(factKey);
    if (closedBy11.length === 0) throw new Error("Fixture has no fact closed by chapter 11");
    const shown = validatorTargets(prompts.validator)
      .filter((target) => target.before?.validUntilChapter === null && target.after.validUntilChapter === 10)
      .map((target) => factKey(target.after));
    gateAssertions(() => { expect(closedBy11.filter((key) => !shown.includes(key))).toEqual([]); });
  });
});
