// Token-usage goal gate, part 3: the lean correction pass on a small revise
// (spec: .planning/specs/2026-12-09-token-usage-design.md, Goal gate part 3).
// Runs only with INKOS_TOKEN_FIXTURE set to the operator's book snapshot; the
// snapshot is never committed (the repository is public).
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import {
  TODAY_CHARS, TOKEN_FIXTURE, agentContext, composeChapter11, factKey, openTokenFixture, promptChars, startStub, userText,
  type Stub, type StubRequest, type TokenFixture,
} from "./helpers/token-fixture.js";
import { WriterAgent, type WriteChapterOutput } from "../agents/writer.js";
import type { ValidationResult } from "../agents/state-validator.js";
import type { ContextPackage } from "../models/input-governance.js";
import type { CurrentStateFact } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { renderCurrentStateProjection, renderHooksProjection } from "../state/state-projections.js";
import { settleRevisedChapter, type RevisionSettleParams } from "../pipeline/chapter-state-recovery.js";

/** Operator ruling 2026-12-09 20:39 UTC (wave 2 Question 2, 2A): 35% of today's full projector prompt. */
const LEAN_LIMIT = 0.35;
const LEAN_BASIS = TODAY_CHARS.projector;
const PREVIOUS_HEADING = "## Previous projection of this chapter";

const accept: ValidationResult = { consistent: true, reconciliationRequired: false, observations: [] };
const reject: ValidationResult = { consistent: false, reconciliationRequired: true, observations: [
  { code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "Gate: the projection needs a correction.", evidence: [] },
] };

type Settle = "lean" | "full";
interface CaseRun {
  readonly output?: WriteChapterOutput;
  readonly errorCode?: string;
  readonly sequence: Settle[];
  readonly projectorRequests: StubRequest[];
}

let fx: TokenFixture;
let stub: Stub;
let contextPackage: ContextPackage;
let revised: { content: string; ranges: Array<{ before: string; after: string }> };
let K: CurrentStateFact;

const isProjector = (request: StubRequest) => userText(request).includes("## Settlement baseline");
const fullSettles = (run: CaseRun) => run.sequence.filter((settle) => settle === "full").length;

/** Chapter 11 with " She paused." after the first sentence of its third non-empty paragraph. */
function reviseOneParagraph(content: string) {
  const paragraphs = content.split(/(\n\s*\n)/);
  const textual = paragraphs.map((part, index) => ({ part, index })).filter(({ part }) => part.trim() && !/^\n\s*\n$/.test(part));
  const third = textual[2];
  if (!third) throw new Error("Fixture chapter 11 has fewer than three paragraphs");
  const sentence = /^([\s\S]*?[.!?]["”’)]*)(?=\s|$)/.exec(third.part);
  if (!sentence) throw new Error("Third paragraph has no sentence end");
  const after = sentence[1] + " She paused." + third.part.slice(sentence[1]!.length);
  const parts = [...paragraphs];
  parts[third.index] = after;
  return { content: parts.join(""), ranges: [{ before: third.part, after }] };
}

function summaryOf(snapshot: RuntimeStateSnapshot) {
  const row = snapshot.chapterSummaries.rows.find((entry) => entry.chapter === 11);
  if (!row) throw new Error("Stored chapter-11 snapshot has no summary row");
  const { chapter: _chapter, ...fields } = row;
  return { postSettlement: "", ...fields };
}

function submit(changeIds: number[]) {
  const call = { id: `submit-${changeIds.length}`, type: "function", function: { name: "submit_runtime_state_delta", arguments: JSON.stringify({ ...summaryOf(fx.snapshot11), changeIds }) } };
  return { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call] } }] };
}

function issuedReceipts(text: string): Array<{ changeId: number; change: unknown }> {
  return text.split("\n").filter((line) => line.startsWith("{\"changeId\":")).map((line) => JSON.parse(line) as { changeId: number; change: unknown });
}

/** Keeps every pre-issued receipt; full projections record nothing. */
function keepAllReply(body: StubRequest["body"]): unknown {
  const text = userText({ body });
  if (!text.includes(PREVIOUS_HEADING)) return submit([]);
  const highest = Math.max(0, ...[...text.matchAll(/"changeId":(\d+)/g)].map((match) => Number(match[1])));
  return submit(Array.from({ length: highest }, (_, index) => index + 1));
}

/** Records K with a revised object, then keeps every receipt except K's. */
function changeOneFactReply(body: StubRequest["body"]): unknown {
  const text = userText({ body });
  if (!text.includes(PREVIOUS_HEADING)) return submit([]);
  const answered = body.messages.some((message) => message.role === "tool");
  if (!answered) {
    const args = { subject: K.subject, predicate: K.predicate, object: `${K.object} (revised)` };
    const call = { id: "record-k", type: "function", function: { name: "record_chapter_fact", arguments: JSON.stringify(args) } };
    return { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call] } }] };
  }
  const receipts = issuedReceipts(text);
  const kReceipt = receipts.find((receipt) => JSON.stringify(receipt.change) === JSON.stringify({ subject: K.subject, predicate: K.predicate, object: K.object }));
  if (!kReceipt) throw new Error("No pre-issued receipt records K");
  return submit([...receipts.filter((receipt) => receipt !== kReceipt).map((receipt) => receipt.changeId), receipts.length + 1]);
}

async function runCase(options: {
  readonly validations: ValidationResult[];
  readonly reply: (body: StubRequest["body"]) => unknown;
  readonly correctionError?: string;
}): Promise<CaseRun> {
  const real = new WriterAgent(agentContext(fx, stub));
  const sequence: Settle[] = [];
  const writer: RevisionSettleParams["writer"] = {
    settleChapterState: (input) => { sequence.push("full"); return real.settleChapterState(input); },
    settleCorrectionState: (input) => {
      sequence.push("lean");
      return options.correctionError
        ? Promise.reject(Object.assign(new Error(options.correctionError), { code: options.correctionError }))
        : real.settleCorrectionState(input);
    },
    projectDelta: (input, delta) => real.projectDelta(input, delta),
  };
  const validate = vi.fn();
  for (const validation of options.validations) validate.mockResolvedValueOnce(validation);
  validate.mockResolvedValue(accept);
  const start = stub.requests.length;
  stub.reply = options.reply;
  const language = fx.book.language;
  try {
    const result = await settleRevisedChapter({
      writer, validator: { validate }, book: fx.book, bookDir: fx.bookDir, chapterNumber: 11, title: fx.chapter11.title,
      storedContent: fx.chapter11.content, revisedContent: revised.content, mode: "spot-fix", changedRanges: revised.ranges,
      controlInput: { chapterIntent: fx.intent11, contextPackage }, baselineSnapshot: fx.snapshot10,
      oldState: renderCurrentStateProjection(fx.snapshot10.currentState, language), oldHooks: renderHooksProjection(fx.snapshot10.hooks, language),
      language,
    });
    return { output: result.output, sequence, projectorRequests: projectorRequestsSince(start) };
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : String(error);
    return { errorCode: code, sequence, projectorRequests: projectorRequestsSince(start) };
  } finally {
    stub.reply = undefined;
  }
}

function projectorRequestsSince(start: number): StubRequest[] {
  return stub.requests.slice(start).map((entry) => entry.request).filter(isProjector);
}

const stateOf = (snapshot: RuntimeStateSnapshot) => ({ currentState: snapshot.currentState, hooks: snapshot.hooks, chapterSummaries: snapshot.chapterSummaries });

/** Facts whose object or validUntilChapter differ, or that exist on one side only, as `{ key, object }` from `b`. */
function factDifferences(a: RuntimeStateSnapshot, b: RuntimeStateSnapshot): Array<{ key: string; object: string | undefined }> {
  const byKey = (snapshot: RuntimeStateSnapshot) => new Map(snapshot.currentState.facts.map((fact) => [factKey(fact), fact]));
  const left = byKey(a), right = byKey(b);
  return [...new Set([...left.keys(), ...right.keys()])].flatMap((key) => {
    const x = left.get(key), y = right.get(key);
    const same = x && y && x.object === y.object && x.validUntilChapter === y.validUntilChapter;
    return same ? [] : [{ key, object: y?.object }];
  });
}

describe.skipIf(!TOKEN_FIXTURE)("token-usage goal gate part 3 on the fixture", () => {
  let accepting: CaseRun;
  let rejectedLean: CaseRun;
  let schemaInvalid: CaseRun;
  let usageLimit: CaseRun;
  let oneChanged: CaseRun;

  beforeAll(async () => {
    fx = await openTokenFixture(TOKEN_FIXTURE!);
    stub = await startStub();
    contextPackage = (await composeChapter11(fx, agentContext(fx, stub), stub)).contextPackage;
    revised = reviseOneParagraph(fx.chapter11.content);
    const first = fx.snapshot11.currentState.facts.find((fact) => fact.validFromChapter === 11);
    if (!first) throw new Error("Stored chapter-11 snapshot has no chapter-11 fact");
    K = first;
    accepting = await runCase({ validations: [accept], reply: keepAllReply });
    rejectedLean = await runCase({ validations: [reject, accept], reply: keepAllReply });
    schemaInvalid = await runCase({ validations: [accept], reply: keepAllReply, correctionError: "WORKER_SCHEMA_INVALID" });
    usageLimit = await runCase({ validations: [accept], reply: keepAllReply, correctionError: "CLAUDE_CODE_USAGE_LIMIT" });
    oneChanged = await runCase({ validations: [accept], reply: changeOneFactReply });
    for (const [name, run] of Object.entries({ accepting, rejectedLean, schemaInvalid, oneChanged })) {
      if (!run.output) throw new Error(`Case ${name} failed: ${run.errorCode}`);
      if (run.projectorRequests.length === 0) throw new Error(`Case ${name} made no projector request`);
    }
    const total = accepting.projectorRequests.reduce((sum, request) => sum + promptChars(request), 0);
    console.log(`part3 one-paragraph revise: ${accepting.sequence.length} settle(s) [${accepting.sequence.join(", ")}], `
      + `projector prompt characters ${total} (today: 1 full settle, ${TODAY_CHARS.projector})`);
  }, 300_000);

  afterAll(async () => {
    await stub?.close();
    await fx?.cleanup();
  });

  // Spec part 3: "Given a revise of chapter 11 that changes one paragraph. When state is settled.
  // Then: the projector prompt has no Selected Context and is at most 35% of the full projection prompt"
  gateTest("part3: lean projector prompt has no Selected Context", () => {
    const firstProjector = accepting.projectorRequests[0]!;
    gateAssertions(() => { expect(userText(firstProjector).includes("Selected Context")).toBe(false); });
  });

  // Spec part 3: "the projector prompt has no Selected Context and is at most 35% of the full projection prompt"
  // (35% of today's full projection prompt: operator ruling 2026-12-09 20:39 UTC, 2A).
  gateTest("part3: lean projector prompt within 35% of the full projection", () => {
    const firstProjector = accepting.projectorRequests[0]!;
    gateAssertions(() => { expect(promptChars(firstProjector)).toBeLessThanOrEqual(Math.floor(LEAN_LIMIT * LEAN_BASIS)); });
  });

  // Spec part 3: "when the fake validator rejects the lean result, one full projection runs."
  gateTest("part3: a rejected lean result runs one full projection", () => {
    gateAssertions(() => { expect(rejectedLean.sequence).toEqual(["lean", "full"]); });
  });

  // Spec part 3: "when the lean call fails with WORKER_SCHEMA_INVALID, one full projection runs"
  gateTest("part3: WORKER_SCHEMA_INVALID on the lean call runs one full projection", () => {
    gateAssertions(() => { expect(schemaInvalid.sequence).toEqual(["lean", "full"]); });
  });

  // Spec part 3: "with CLAUDE_CODE_USAGE_LIMIT, the error propagates and no further settle runs"
  gateTest("part3: CLAUDE_CODE_USAGE_LIMIT on the lean call propagates", () => {
    gateAssertions(() => { expect(usageLimit.errorCode).toBe("CLAUDE_CODE_USAGE_LIMIT"); });
  });

  // Spec part 3: "with CLAUDE_CODE_USAGE_LIMIT, the error propagates and no further settle runs"
  gateTest("part3: CLAUDE_CODE_USAGE_LIMIT on the lean call runs no further settle", () => {
    // Corrected towards "no further settle runs" (final review): the whole settle sequence is the lean call alone.
    gateAssertions(() => { expect(usageLimit.sequence).toEqual(["lean"]); });
  });

  // Spec part 3: "state correctness: when the fake model keeps every pre-issued receipt and adds none,
  // the resulting state equals the stored chapter state, so every earlier expire still closes its fact."
  gateTest("part3: keeping every receipt reproduces the stored chapter state", () => {
    const observed = stateOf(accepting.output!.runtimeStateSnapshot);
    gateAssertions(() => { expect(observed).toEqual(stateOf(fx.snapshot11)); });
  });

  // Spec part 3: "When it records one changed fact, only that fact differs."
  gateTest("part3: recording one changed fact changes only that fact", () => {
    const observed = factDifferences(fx.snapshot11, oneChanged.output!.runtimeStateSnapshot);
    gateAssertions(() => { expect(observed).toEqual([{ key: factKey(K), object: `${K.object} (revised)` }]); });
  });
});
// Planted violation (spec part 3): settleRevisedChapter always calls settleChapterState. The two prompt tests go red.
