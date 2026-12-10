import { describe, expect, it, vi } from "vitest";
import { leanRevisionRanges, previousDeltaFromSnapshots, reconcileChapterStateAfterReview, settleRevisedChapter, type RevisionSettleParams, type SettlementRetryParams } from "../pipeline/chapter-state-recovery.js";
import { applyRuntimeStateDelta, type RuntimeStateSnapshot } from "../state/state-reducer.js";
import type { CurrentStateFact, HookRecord } from "../models/runtime-state.js";
import type { ValidationResult } from "../agents/state-validator.js";
import type { WriteChapterOutput } from "../agents/writer.js";
import type { RuntimeStateDelta } from "../models/runtime-state.js";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLLMClient } from "../llm/provider.js";
import { WriterAgent } from "../agents/writer.js";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { renderCurrentStateProjection, renderHooksProjection } from "../state/state-projections.js";

const failedDelta: RuntimeStateDelta = { chapter: 2, factOps: { upsert: [{ subject: "Nina", predicate: "location", object: "gallery" }], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [] };
const accept: ValidationResult = { consistent: true, reconciliationRequired: false, observations: [] };
const reject: ValidationResult = { consistent: false, reconciliationRequired: true, observations: [{ code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "Nina moved.", evidence: [] }] };
const output = (label: string) => ({ updatedState: label, updatedHooks: "hooks", runtimeStateDelta: failedDelta }) as unknown as WriteChapterOutput;
const coded = (code: string) => Object.assign(new Error(code), { code });

function params(writer: SettlementRetryParams["writer"], validations: ValidationResult[]): SettlementRetryParams & { validate: ReturnType<typeof vi.fn> } {
  const validate = vi.fn();
  for (const validation of validations) validate.mockResolvedValueOnce(validation);
  return {
    writer, validator: { validate }, validate, book: {} as never, bookDir: "/unused", chapterNumber: 2, title: "T", content: "Body",
    reducedControlInput: { chapterIntent: "intent", contextPackage: { chapter: 2, selectedContext: [] } },
    oldState: "old", oldHooks: "hooks", originalValidation: reject, failedDelta, language: "en",
    previousProjection: { currentState: { chapter: 1, facts: [] }, hooks: { hooks: [] } } as never,
  };
}

describe("reconcileChapterStateAfterReview", () => {
  it("reconciliation runs the correction pass first", async () => {
    const writer = { settleChapterState: vi.fn(), settleCorrectionState: vi.fn().mockResolvedValue(output("corrected")), projectDelta: vi.fn().mockResolvedValue(output("corrected")) };
    const result = await reconcileChapterStateAfterReview(params(writer, [accept]));
    expect(result.kind).toBe("reconciled");
    expect(writer.settleChapterState).not.toHaveBeenCalled();
    expect(writer.settleCorrectionState).toHaveBeenCalledTimes(1);
    const input = writer.settleCorrectionState.mock.calls[0]![0];
    expect([input.previous, input.trigger.kind]).toEqual([failedDelta, "validation"]);
  });

  it("a rejected correction runs one full settle", async () => {
    const writer = { settleChapterState: vi.fn().mockResolvedValue(output("full")), settleCorrectionState: vi.fn().mockResolvedValue(output("corrected")), projectDelta: vi.fn().mockResolvedValue(output("corrected")) };
    const p = params(writer, [reject, accept]);
    const result = await reconcileChapterStateAfterReview(p);
    expect(result.kind).toBe("reconciled");
    expect(p.validate).toHaveBeenCalledTimes(2);
    expect(writer.settleChapterState).toHaveBeenCalledTimes(1);
    expect(writer.settleChapterState.mock.calls[0]![0].validationFeedback).toContain("[state-reconciliation:fact-0]");
  });

  it("a schema-invalid correction runs one full settle", async () => {
    const writer = { settleChapterState: vi.fn().mockResolvedValue(output("full")), settleCorrectionState: vi.fn().mockRejectedValue(coded("WORKER_SCHEMA_INVALID")), projectDelta: vi.fn() };
    const result = await reconcileChapterStateAfterReview(params(writer, [accept]));
    expect(result.kind).toBe("reconciled");
    expect(writer.settleChapterState).toHaveBeenCalledTimes(1);
  });

  it("a usage-limit error propagates with no further settle", async () => {
    const writer = { settleChapterState: vi.fn(), settleCorrectionState: vi.fn().mockRejectedValue(coded("CLAUDE_CODE_USAGE_LIMIT")), projectDelta: vi.fn() };
    await expect(reconcileChapterStateAfterReview(params(writer, []))).rejects.toMatchObject({ code: "CLAUDE_CODE_USAGE_LIMIT" });
    expect(writer.settleChapterState).not.toHaveBeenCalled();
  });

  it("a failed fallback is unresolved", async () => {
    const writer = { settleChapterState: vi.fn().mockResolvedValue(output("full")), settleCorrectionState: vi.fn().mockResolvedValue(output("corrected")), projectDelta: vi.fn().mockResolvedValue(output("corrected")) };
    const result = await reconcileChapterStateAfterReview(params(writer, [reject, reject]));
    expect(result.kind).toBe("unresolved");
    expect(writer.settleChapterState.mock.calls.length + writer.settleCorrectionState.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe("smallest reconciliation retry (Build step 1, second demonstration)", () => {
  it("the smallest reconciliation retry", async () => {
    type Message = { role: string; content: string };
    const bookDir = await mkdtemp(join(tmpdir(), "inkos-smallest-retry-"));
    await mkdir(join(bookDir, "story"), { recursive: true });
    await writeFile(join(bookDir, "story/book_rules.md"), "# Rules");
    await writeFile(join(bookDir, "story/book_rules.json"), JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }));
    const baseline = {
      manifest: { schemaVersion: 2 as const, language: "en" as const, lastAppliedChapter: 1, projectionVersion: 1 },
      currentState: { chapter: 1, facts: [
        { subject: "Nina", predicate: "location", object: "gallery", validFromChapter: 1, validUntilChapter: null, sourceChapter: 1 },
        { subject: "key", predicate: "location", object: "pocket", validFromChapter: 1, validUntilChapter: null, sourceChapter: 1 },
      ] },
      hooks: { hooks: [] }, chapterSummaries: { rows: [] },
    };
    const chapter = "Nina leaves the key on the desk and enters the hall.";
    const projectorPrompts: string[] = [];
    let validations = 0;
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages: Message[] };
      const user = body.messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const toolResults = body.messages.filter((m) => m.role === "tool").length;
      const call = (name: string, args: unknown) => ({ id: `c${toolResults}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
      const summary = { postSettlement: "", title: "Move", characters: "Nina", events: "Nina moves.", stateChanges: "", hookActivity: "", mood: "", chapterType: "" };
      let calls;
      if (user.startsWith("{\"chapter\"")) {
        validations += 1;
        calls = [call("submit_state_validation", { correctionIds: [], observations: "" })];
      } else {
        if (toolResults === 0) projectorPrompts.push(body.messages.map((m) => m.content).join(""));
        const correction = user.includes("## Previous projection of this chapter");
        calls = !correction ? [call("submit_runtime_state_delta", { ...summary, changeIds: [] })]
          : toolResults === 0 ? [call("record_chapter_fact", { subject: "key", predicate: "location", object: "desk" })]
          : [call("submit_runtime_state_delta", { ...summary, changeIds: [1, 2] })];
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: calls } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      const ctx = { client, model: "fixture", projectRoot: "/tmp" };
      const writer = new WriterAgent(ctx);
      const book = { title: "Book", language: "en" } as never;
      const control = { chapterIntent: "Record the scene.", contextPackage: { chapter: 2, selectedContext: [{ source: "story/book_rules.md", reason: "Author constraints.", excerpt: "# Rules", protection: "protected" as const }] } };
      await writer.settleChapterState({ book, bookDir, chapterNumber: 2, title: "Move", content: chapter, baselineSnapshot: baseline, ...control });
      const failedDelta: RuntimeStateDelta = { chapter: 2, factOps: { upsert: [{ subject: "Nina", predicate: "location", object: "hall" }], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [] };
      const result = await reconcileChapterStateAfterReview({
        writer, validator: new StateValidatorAgent(ctx), book, bookDir, chapterNumber: 2, failedDelta, title: "Move", content: chapter,
        reducedControlInput: control, oldState: renderCurrentStateProjection(baseline.currentState, "en"), oldHooks: renderHooksProjection(baseline.hooks, "en"),
        originalValidation: reject, previousProjection: baseline, language: "en",
      });
      console.log(`smallest reconciliation retry: full projection prompt ${projectorPrompts[0]!.length} chars, correction prompt ${projectorPrompts[1]!.length} chars`);
      expect(result.kind).toBe("reconciled");
      expect(projectorPrompts).toHaveLength(2);
      expect(validations).toBe(1);
      const facts = result.output.runtimeStateSnapshot.currentState.facts.filter((fact) => fact.validUntilChapter === null).map((fact) => `${fact.subject}:${fact.object}`).sort();
      expect(facts).toEqual(["Nina:hall", "key:desk"]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await rm(bookDir, { recursive: true, force: true });
    }
  }, 15000);
});

describe("revise path (E5)", () => {
  const f = (subject: string, predicate: string, object: string, validFromChapter: number, validUntilChapter: number | null): CurrentStateFact =>
    ({ subject, predicate, object, validFromChapter, validUntilChapter, sourceChapter: validFromChapter });
  const h = (hookId: string, status: HookRecord["status"], notes: string): HookRecord =>
    ({ hookId, startChapter: 1, type: "mystery", status, lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes });
  const snapshot = (chapter: number, facts: CurrentStateFact[], hooks: HookRecord[], rows: RuntimeStateSnapshot["chapterSummaries"]["rows"] = []): RuntimeStateSnapshot => ({
    manifest: { schemaVersion: 2, language: "en", lastAppliedChapter: chapter, projectionVersion: 1 },
    currentState: { chapter, facts }, hooks: { hooks }, chapterSummaries: { rows },
  });
  const baseline = snapshot(1, [f("Nina", "location", "gallery", 1, null), f("key", "location", "pocket", 1, null), f("lamp", "state", "lit", 1, null)], [h("H1", "open", "Plan")]);
  const row = { chapter: 2, title: "Move", characters: "Nina", events: "Moves.", stateChanges: "", hookActivity: "", mood: "", chapterType: "" };
  const stored = snapshot(2, [
    f("Nina", "location", "gallery", 1, 1), f("Nina", "location", "hall", 2, null),
    f("key", "location", "pocket", 1, 1), f("lamp", "state", "lit", 1, null),
  ], [h("H1", "superseded", "Plan\nWithdrawn by the author.")], [row]);

  it("previousDeltaFromSnapshots turns new facts into upserts", () => {
    expect(previousDeltaFromSnapshots(baseline, stored, 2).factOps.upsert).toEqual([{ subject: "Nina", predicate: "location", object: "hall" }]);
  });

  it("previousDeltaFromSnapshots expires a fact closed with no replacement", () => {
    expect(previousDeltaFromSnapshots(baseline, stored, 2).factOps.expire).toEqual([{ subject: "key", predicate: "location", object: "pocket" }]);
  });

  it("previousDeltaFromSnapshots keeps superseded notes single", () => {
    const delta = previousDeltaFromSnapshots(baseline, stored, 2);
    const reapplied = applyRuntimeStateDelta({ snapshot: baseline, delta });
    expect(reapplied.hooks.hooks.find((hook) => hook.hookId === "H1")).toEqual(stored.hooks.hooks[0]);
  });

  it("leanRevisionRanges refuses rewrite and rework", () => {
    const text = "One.\nTwo.\nThree.\n";
    expect([leanRevisionRanges({ mode: "rewrite", stored: text, revised: "One.\nTwo!\nThree.\n" }),
      leanRevisionRanges({ mode: "rework", stored: text, revised: "One.\nTwo!\nThree.\n" })]).toEqual([undefined, undefined]);
  });

  it("leanRevisionRanges refuses changes over 30%", () => {
    const text = "Alpha line.\nBeta line.\nGamma line.\n";
    expect(leanRevisionRanges({ mode: "polish", stored: text, revised: "Alpha line.\nBeta and much more text here.\nGamma line.\n" })).toBeUndefined();
  });

  it("leanRevisionRanges falls back to the changed region", () => {
    const text = Array.from({ length: 10 }, (_, i) => `Line number ${i}.\n`).join("");
    const revisedText = text.replace("Line number 4.", "Line number four.");
    expect(leanRevisionRanges({ mode: "polish", stored: text, revised: revisedText })).toEqual([{ before: "Line number 4.\n", after: "Line number four.\n" }]);
  });

  async function revisionParams(withStoredSnapshot: boolean, validations: ValidationResult[]) {
    const bookDir = await mkdtemp(join(tmpdir(), "inkos-lean-revise-"));
    if (withStoredSnapshot) {
      const dir = join(bookDir, "story", "snapshots", "2", "state");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "manifest.json"), JSON.stringify(stored.manifest));
      await writeFile(join(dir, "current_state.json"), JSON.stringify(stored.currentState));
      await writeFile(join(dir, "hooks.json"), JSON.stringify(stored.hooks));
      await writeFile(join(dir, "chapter_summaries.json"), JSON.stringify(stored.chapterSummaries));
    }
    const sequence: string[] = [];
    const writer = {
      settleChapterState: vi.fn(async () => { sequence.push("full"); return output("full"); }),
      settleCorrectionState: vi.fn(async () => { sequence.push("lean"); return output("lean"); }),
      projectDelta: vi.fn(async () => output("lean")),
    };
    const validate = vi.fn();
    for (const validation of validations) validate.mockResolvedValueOnce(validation);
    const text = Array.from({ length: 10 }, (_, i) => `Line number ${i}.\n`).join("");
    const params: RevisionSettleParams = {
      writer, validator: { validate }, book: { language: "en" } as never, bookDir, chapterNumber: 2, title: "Move",
      storedContent: text, revisedContent: text.replace("Line number 4.", "Line number four."), mode: "spot-fix",
      controlInput: { chapterIntent: "intent", contextPackage: { chapter: 2, selectedContext: [] } },
      baselineSnapshot: baseline, oldState: "old", oldHooks: "hooks", language: "en",
    };
    return { params, sequence, writer, cleanup: () => rm(bookDir, { recursive: true, force: true }) };
  }

  it("missing stored snapshot runs a full settle", async () => {
    const run = await revisionParams(false, [accept]);
    try {
      const result = await settleRevisedChapter(run.params);
      expect([run.sequence, result.recovery]).toEqual([["full"], undefined]);
    } finally { await run.cleanup(); }
  });

  it("a rejected lean result is followed by today's full settle and single retry", async () => {
    const run = await revisionParams(true, [reject, reject, reject, reject]);
    try {
      const result = await settleRevisedChapter(run.params);
      expect(run.sequence).toEqual(["lean", "full", "lean", "full"]);
      expect(result.recovery).toBe("unresolved");
      const [input] = run.writer.settleCorrectionState.mock.calls[0] as unknown as [{ trigger: { kind: string }; previous: RuntimeStateDelta }];
      expect(input.trigger.kind).toBe("revision");
      expect(input.previous.factOps.upsert).toEqual([{ subject: "Nina", predicate: "location", object: "hall" }]);
    } finally { await run.cleanup(); }
  });
});
