// State-flags goal gate (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 1). Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChapterMeta } from "../models/chapter.js";
import { ReviserAgent } from "../agents/reviser.js";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { withExecutionEvidence } from "../harness/execution-evidence.js";
import { loadWorkManifest } from "../harness/work-store.js";
import type { PipelineRunner } from "../pipeline/runner.js";
import { loadRuntimeStateSnapshot } from "../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { BOOK_ID, STUB_CHAPTER, gateRunner, seedBookAtChapter3, startModelStub, stateFlags, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";
import { TOKEN_FIXTURE, captureRolePrompts, openTokenFixture, promptChars, type RolePrompts } from "./helpers/token-fixture.js";

const RECORD = process.env.STATE_FLAGS_RECORD_GOLDEN === "1";
const GOLDEN_PATH = join(import.meta.dirname, "fixtures", "state-flags-golden.json");
// The cc branch's planner prompt is shorter than the engine branch's (planner brief dedup), so cc
// keeps its own counts, recorded before the unblock build (operator ruling 2026-12-10).
const CC_FIXTURE_CHARS_PATH = join(import.meta.dirname, "fixtures", "state-flags-fixture-chars.cc.json");
const FIXTURE_CHARS_PATH = existsSync(CC_FIXTURE_CHARS_PATH)
  ? CC_FIXTURE_CHARS_PATH
  : join(import.meta.dirname, "fixtures", "state-flags-fixture-chars.json");

const roots: string[] = [];
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-state-flags-gate-"));
  roots.push(root);
  return root;
}
afterAll(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function caught(task: () => Promise<unknown>): Promise<{ value: unknown; error: string | null; message: string }> {
  try {
    return { value: await task(), error: null, message: "" };
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : null;
    const message = error instanceof Error ? error.message : String(error);
    return { value: undefined, error: code ?? message, message };
  }
}

/** Line 1 of the stub chapter, as the validator's cited lines 1–1 resolve. */
const CHAPTER_LINE_1 = STUB_CHAPTER.split("\n")[0]!;

const entry = (index: ReadonlyArray<ChapterMeta>, n: number) => index.find((c) => c.number === n);

/**
 * Run-varying values in recorded messages, replaced by a fixed token before
 * recording and comparing: the temp root (book paths in prompts).
 */
function stable(messages: StubRequest["messages"], root: string): unknown {
  return JSON.parse(JSON.stringify(messages).split(root).join("<ROOT>"));
}

describe("state-flags gate, parts 1, 2, 5: an unresolved new chapter", () => {
  let stub: ModelStub;
  let root: string;
  let result: { value: unknown; error: string | null };
  let entry4: ChapterMeta | undefined;
  let live: RuntimeStateSnapshot;
  let chapter4Requests: StubRequest[];
  let e5Error: string | null;
  let index: ReadonlyArray<ChapterMeta>;
  let chapter5Requests: StubRequest[];

  beforeAll(async () => {
    stub = await startModelStub();
    root = await tempRoot();
    const { bookDir, state } = await seedBookAtChapter3(root);
    stub.settleFacts(["lamp", "door", "bell"]);
    stub.disputeValidations(3);
    result = await caught(() => gateRunner(root, stub).writeNextChapter(BOOK_ID));
    chapter4Requests = [...stub.requests];
    entry4 = entry(await state.loadChapterIndex(BOOK_ID), 4);
    live = await loadRuntimeStateSnapshot(bookDir);
    // Part 2: chapter 5 on the same book.
    stub.reviewObservation(null);
    stub.settleFacts(["kite"]);
    const before5 = stub.requests.length;
    e5Error = (await caught(() => gateRunner(root, stub).writeNextChapter(BOOK_ID))).error;
    chapter5Requests = stub.requests.slice(before5);
    index = await state.loadChapterIndex(BOOK_ID);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("part1: no pendingStateProjection", () => {
    gateAssertions(() => {
      expect({ pending: entry4?.pendingStateProjection ?? null }).toEqual({ pending: null });
    });
  });

  gateTest("part1: lastAppliedChapter is 4", () => {
    gateAssertions(() => {
      expect({ lastApplied: live.manifest.lastAppliedChapter }).toEqual({ lastApplied: 4 });
    });
  });

  gateTest("part1: one flag names the full retry's fact-0", () => {
    gateAssertions(() => {
      // Stored sourceRefs hold the cited lines as their resolved text (models/observation.ts:14 keeps
      // only sourceId and quote), so the cited lines 1–1 are compared as line 1's text.
      expect(stateFlags(entry4).map((f) => ({
        scope: f.scope, summary: f.summary,
        cited: f.sourceRefs?.filter((r) => r.sourceId === "chapter").map((r) => r.quote),
      }))).toEqual([{ scope: "bell / state / from chapter 4", summary: "Gate reason 3: the record contradicts line 1.", cited: [CHAPTER_LINE_1] }]);
    });
  });

  gateTest("part1: result carries stateFlags", () => {
    gateAssertions(() => {
      expect({ flags: (result.value as { stateFlags?: unknown[] } | undefined)?.stateFlags?.length ?? 0 }).toEqual({ flags: 1 });
    });
  });

  gateTest("part5: six settle and validation calls", () => {
    gateAssertions(() => {
      expect(chapter4Requests.filter((r) => r.newCall && (r.kind === "settle" || r.kind === "validation")).map((r) => r.kind))
        .toEqual(["settle", "validation", "settle", "validation", "settle", "validation"]);
    });
  });

  gateTest("part5: settler and validator messages match the golden", async () => {
    const sent = chapter4Requests.filter((r) => r.kind === "settle" || r.kind === "validation").map((r) => stable(r.messages, root));
    if (RECORD) {
      await writeFile(GOLDEN_PATH, `${JSON.stringify(sent, null, 1)}\n`);
      throw new Error("Recorded the golden; a recording run never passes.");
    }
    const golden = JSON.parse(await readFile(GOLDEN_PATH, "utf8")) as unknown;
    gateAssertions(() => {
      expect(sent).toEqual(golden);
    });
  });

  gateTest("part2: chapter 5 is saved", () => {
    gateAssertions(() => {
      expect({ error: e5Error, saved: index.some((c) => c.number === 5) }).toEqual({ error: null, saved: true });
    });
  });

  gateTest("part2: no flag text reaches chapter 5's calls", () => {
    gateAssertions(() => {
      expect({
        sent: chapter5Requests.length > 0,
        leaking: chapter5Requests.filter((r) => JSON.stringify(r.messages).includes("STATE_RECORD_DISPUTED")
          || JSON.stringify(r.messages).includes("Gate reason 3")).length,
      }).toEqual({ sent: true, leaking: 0 });
    });
  });
});

describe("state-flags gate, part 2: a count-2 run", () => {
  let stub: ModelStub;
  let index2: ReadonlyArray<ChapterMeta>;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { state } = await seedBookAtChapter3(root);
    stub.disputeValidations(3);
    await caught(() => gateRunner(root, stub).writeChapters(BOOK_ID, 2));
    index2 = await state.loadChapterIndex(BOOK_ID);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("part2: a count-2 run saves 4 and 5, 4 flagged", () => {
    gateAssertions(() => {
      expect({ saved: index2.map((c) => c.number), flagged4: stateFlags(entry(index2, 4)).length }).toEqual({ saved: [1, 2, 3, 4, 5], flagged4: 1 });
    });
  });
});

/** A spot-fix revise of the stub chapter: the reviser changes its last line (as longform-harness.flow.test.ts does). */
async function reviseLastLine(root: string, runner: PipelineRunner, chapter: number): Promise<unknown> {
  const last = STUB_CHAPTER.split("\n").at(-1)!;
  const after = "Below, the harbour bell rang three times.";
  vi.spyOn(ReviserAgent.prototype, "reviseChapter").mockImplementation(async (_bookDir, content) =>
    ({ revisedContent: content.replace(last, after), wordCount: 42, changedRanges: [{ before: last, after }] }));
  const work = await loadWorkManifest(root, BOOK_ID);
  const request = "Change the last line.";
  return withExecutionEvidence(() => {}, () => runner.reviseDraft(BOOK_ID, chapter, "spot-fix", request), undefined, work, request, work);
}

const codedError = (code: string) => Object.assign(new Error(`Gate validator error ${code}`), { code });

describe("state-flags gate, part 3 (engine): validator errors", () => {
  let stub: ModelStub;
  let schema: { lastApplied: number; unavailable: number };
  let outcome: { rejected: boolean };
  let isReason = false;

  beforeAll(async () => {
    stub = await startModelStub();
    // A: the first validation throws a schema error.
    const rootA = await tempRoot();
    const a = await seedBookAtChapter3(rootA);
    const spyA = vi.spyOn(StateValidatorAgent.prototype, "validate").mockRejectedValueOnce(codedError("WORKER_SCHEMA_INVALID"));
    await caught(() => gateRunner(rootA, stub).writeNextChapter(BOOK_ID));
    spyA.mockRestore();
    schema = {
      lastApplied: (await loadRuntimeStateSnapshot(a.bookDir)).manifest.lastAppliedChapter,
      unavailable: stateFlags(entry(await a.state.loadChapterIndex(BOOK_ID), 4), "state-validation-unavailable").length,
    };
    // B: the operation is aborted during validation.
    const rootB = await tempRoot();
    await seedBookAtChapter3(rootB);
    const controller = new AbortController();
    const spyB = vi.spyOn(StateValidatorAgent.prototype, "validate").mockImplementationOnce(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    const runner = gateRunner(rootB, stub);
    let rejection: unknown;
    const b = await caught(() => runner.runWithAgentContext({ signal: controller.signal }, () => runner.writeNextChapter(BOOK_ID))
      .catch((error: unknown) => { rejection = error; throw error; }));
    spyB.mockRestore();
    outcome = { rejected: b.error !== null };
    isReason = rejection !== undefined && rejection === controller.signal.reason;
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("part3: schema error applies with one unavailable flag", () => {
    gateAssertions(() => {
      expect(schema).toEqual({ lastApplied: 4, unavailable: 1 });
    });
  });

  gateTest("part3: abort during validation throws", () => {
    gateAssertions(() => {
      expect({ rejected: outcome.rejected }).toEqual({ rejected: true });
    });
  });

  it("part3: the abort surfaces as the signal's reason", () => {
    expect(isReason).toBe(true);
  });
});

describe("state-flags gate, part 8: one validator key", () => {
  const validationModels = (requests: ReadonlyArray<StubRequest>) => [...new Set(requests.filter((r) => r.kind === "validation").map((r) => r.model))];
  let write: string[];
  let sync: string[];
  let revise: string[];
  let writeResult: unknown;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeAll(async () => {
    const stub = await startModelStub();
    try {
      const root = await tempRoot();
      await seedBookAtChapter3(root);
      const runner = gateRunner(root, stub, { "state-validator": { model: "validator-x" } });
      let start = stub.requests.length;
      writeResult = (await caught(() => runner.writeNextChapter(BOOK_ID))).value;
      write = validationModels(stub.requests.slice(start));
      start = stub.requests.length;
      await caught(() => runner.resyncChapterStateAndAudit(BOOK_ID, 3));
      sync = validationModels(stub.requests.slice(start));
      start = stub.requests.length;
      await caught(() => reviseLastLine(root, runner, 4));
      vi.restoreAllMocks();
      revise = validationModels(stub.requests.slice(start));
    } finally {
      await stub.close();
    }
  }, 120_000);

  gateTest("part8: write path", () => {
    gateAssertions(() => {
      expect(write).toEqual(["validator-x"]);
    });
  });

  gateTest("part8: sync path", () => {
    gateAssertions(() => {
      expect(sync).toEqual(["validator-x"]);
    });
  });

  // Review focus 5 (not a gate part): a reconciled chapter's result carries no stateFlags key.
  it("a clean chapter's result has no stateFlags", () => {
    expect({ saved: typeof writeResult === "object" && writeResult !== null, hasFlags: typeof writeResult === "object" && writeResult !== null && "stateFlags" in writeResult })
      .toEqual({ saved: true, hasFlags: false });
  });

  gateTest("part8: revise path", () => {
    gateAssertions(() => {
      expect(revise).toEqual(["validator-x"]);
    });
  });

  it("the old stateValidator key still works alone, and state-validator wins over it", async () => {
    const stub = await startModelStub();
    try {
      const writeModels = async (overrides: Record<string, { model: string }>) => {
        const root = await tempRoot();
        await seedBookAtChapter3(root);
        const start = stub.requests.length;
        await caught(() => gateRunner(root, stub, overrides).writeNextChapter(BOOK_ID));
        return validationModels(stub.requests.slice(start));
      };
      expect({
        legacy: await writeModels({ stateValidator: { model: "legacy-x" } }),
        both: await writeModels({ stateValidator: { model: "legacy-x" }, "state-validator": { model: "validator-x" } }),
      }).toEqual({ legacy: ["legacy-x"], both: ["validator-x"] });
    } finally {
      await stub.close();
    }
  }, 120_000);
});

describe("state-flags gate, part 4a: revise", () => {
  let stub: ModelStub;
  let reviseError: string | null;
  let entry4: ChapterMeta | undefined;
  let live: RuntimeStateSnapshot;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { bookDir, state } = await seedBookAtChapter3(root);
    const runner = gateRunner(root, stub);
    await caught(() => runner.writeNextChapter(BOOK_ID));
    stub.settleFacts(["oar", "sail", "mast", "rope"]);
    stub.disputeValidations(4);
    reviseError = (await caught(() => reviseLastLine(root, runner, 4))).error;
    vi.restoreAllMocks();
    entry4 = entry(await state.loadChapterIndex(BOOK_ID), 4);
    live = await loadRuntimeStateSnapshot(bookDir);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("part4a: the revised projection is applied", () => {
    gateAssertions(() => {
      expect({ error: reviseError, pending: entry4?.pendingStateProjection ?? null, rope: live.currentState.facts.some((f) => f.subject === "rope") })
        .toEqual({ error: null, pending: null, rope: true });
    });
  });

  gateTest("part4a: the revise is flagged", () => {
    gateAssertions(() => {
      expect(stateFlags(entry4).map((f) => f.scope)).toEqual(["rope / state / from chapter 4"]);
    });
  });
});

describe("a disputed revise of an older chapter", () => {
  let stub: ModelStub;
  let observed: { code: string | undefined; flagged: boolean; lastApplied: number };

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { bookDir, state } = await seedBookAtChapter3(root);
    const runner = gateRunner(root, stub);
    await caught(() => runner.writeNextChapter(BOOK_ID));
    stub.disputeValidations(4);
    await caught(() => reviseLastLine(root, runner, 3));
    vi.restoreAllMocks();
    const entry3 = entry(await state.loadChapterIndex(BOOK_ID), 3);
    const live = await loadRuntimeStateSnapshot(bookDir);
    observed = { code: entry3?.pendingStateProjection?.code, flagged: stateFlags(entry3).length > 0, lastApplied: live.manifest.lastAppliedChapter };
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  it("an older chapter's disputed revise keeps its pending mark and carries flags", () => {
    expect(observed).toEqual({ code: "STATE_PROJECTION_SOURCE_CHANGED", flagged: true, lastApplied: 4 });
  });
});

describe("state-flags gate, part 4b: a chapter saved pending today, then write sync", () => {
  let stub: ModelStub;
  let e1Message: string;
  let eSync: string | null;
  let entry4: ChapterMeta;
  let live: RuntimeStateSnapshot;
  let e5: string | null;
  let index: ReadonlyArray<ChapterMeta>;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { bookDir, state } = await seedBookAtChapter3(root, { pendingChapter4: true });
    const runner = gateRunner(root, stub);
    e1Message = (await caught(() => runner.writeNextChapter(BOOK_ID))).message;
    stub.disputeValidations(3);
    stub.settleFacts(["lamp", "door", "bell"]);
    stub.reviewObservation("continuity");
    eSync = (await caught(() => runner.resyncChapterStateAndAudit(BOOK_ID, 4))).error;
    entry4 = entry(await state.loadChapterIndex(BOOK_ID), 4)!;
    live = await loadRuntimeStateSnapshot(bookDir);
    stub.reviewObservation(null);
    stub.settleFacts(["kite"]);
    e5 = (await caught(() => runner.writeNextChapter(BOOK_ID))).error;
    index = await state.loadChapterIndex(BOOK_ID);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("part4b: the block names the chapter and the sync command", () => {
    gateAssertions(() => {
      expect({ chapter: e1Message.includes("Chapter 4"), command: e1Message.includes("inkos write sync tide 4") }).toEqual({ chapter: true, command: true });
    });
  });

  gateTest("part4b: sync applies chapter 4 with flags", () => {
    gateAssertions(() => {
      expect({ error: eSync, lastApplied: live.manifest.lastAppliedChapter, flagged: stateFlags(entry4).length > 0 })
        .toEqual({ error: null, lastApplied: 4, flagged: true });
    });
  });

  gateTest("part4b: the old raw observations are gone", () => {
    gateAssertions(() => {
      expect(entry4.observations.filter((o) => o.code.startsWith("state-reconciliation:") || o.code === "state-validation").map((o) => o.code)).toEqual([]);
    });
  });

  gateTest("part4b: flags survive sync's review", () => {
    gateAssertions(() => {
      expect({ flagged: stateFlags(entry4).length > 0, reviewed: entry4.observations.some((o) => o.code === "continuity") })
        .toEqual({ flagged: true, reviewed: true });
    });
  });

  gateTest("part4b: chapter 5 is saved after the sync", () => {
    gateAssertions(() => {
      expect({ error: e5, saved: index.some((c) => c.number === 5) }).toEqual({ error: null, saved: true });
    });
  });
});

const charsPerRole = (prompts: RolePrompts) => ({
  projector: promptChars(prompts.projector),
  validator: promptChars(prompts.validator),
  writer: promptChars(prompts.writer),
  auditor: promptChars(prompts.auditor),
  reviser0: promptChars(prompts.reviser[0]),
  reviser1: promptChars(prompts.reviser[1]),
  planner: promptChars(prompts.planner),
});

describe.skipIf(!TOKEN_FIXTURE)("state-flags gate, part 5: fixture prompts", () => {
  gateTest("part5: fixture prompt chars unchanged", async () => {
    const fx = await openTokenFixture(TOKEN_FIXTURE!);
    try {
      const chars = charsPerRole(await captureRolePrompts(fx));
      if (RECORD) {
        await writeFile(FIXTURE_CHARS_PATH, `${JSON.stringify(chars, null, 2)}\n`);
        throw new Error("Recorded the fixture chars; a recording run never passes.");
      }
      const recorded = JSON.parse(await readFile(FIXTURE_CHARS_PATH, "utf8")) as unknown;
      gateAssertions(() => {
        expect(chars).toEqual(recorded);
      });
    } finally {
      await fx.cleanup();
    }
  }, 300_000);
});

describe("state flags after a later review or a clean sync", () => {
  let stub: ModelStub;
  let reviewed: { flags: number; continuity: boolean };
  let resynced: { flags: number; lastApplied: number };
  let unavailableSync: { error: string | null; unavailable: number; lastApplied: number };

  /** Part 1's scenario: chapter 4 saved with one flag. */
  async function flaggedChapter4() {
    const root = await tempRoot();
    const seeded = await seedBookAtChapter3(root);
    const runner = gateRunner(root, stub);
    stub.settleFacts(["lamp", "door", "bell"]);
    stub.disputeValidations(3);
    await caught(() => runner.writeNextChapter(BOOK_ID));
    return { ...seeded, runner };
  }

  beforeAll(async () => {
    stub = await startModelStub();
    // (a) a later review keeps the flag.
    const a = await flaggedChapter4();
    stub.reviewObservation("continuity");
    await caught(() => a.runner.reviewChapter(BOOK_ID, 4));
    stub.reviewObservation(null);
    const a4 = entry(await a.state.loadChapterIndex(BOOK_ID), 4);
    reviewed = { flags: stateFlags(a4).length, continuity: a4?.observations.some((o) => o.code === "continuity") ?? false };
    // (b) a clean re-sync clears it.
    const b = await flaggedChapter4();
    stub.settleFacts(["lamp"]);
    await caught(() => b.runner.resyncChapterStateAndAudit(BOOK_ID, 4));
    const b4 = entry(await b.state.loadChapterIndex(BOOK_ID), 4);
    resynced = {
      flags: stateFlags(b4).length + stateFlags(b4, "state-validation-unavailable").length,
      lastApplied: (await loadRuntimeStateSnapshot(b.bookDir)).manifest.lastAppliedChapter,
    };
    // (c) a sync whose first validation fails with a schema error applies it flagged unavailable.
    const rootC = await tempRoot();
    const c = await seedBookAtChapter3(rootC, { pendingChapter4: true });
    const spy = vi.spyOn(StateValidatorAgent.prototype, "validate").mockRejectedValueOnce(codedError("WORKER_SCHEMA_INVALID"));
    const eC = (await caught(() => gateRunner(rootC, stub).resyncChapterStateAndAudit(BOOK_ID, 4))).error;
    spy.mockRestore();
    unavailableSync = {
      error: eC,
      unavailable: stateFlags(entry(await c.state.loadChapterIndex(BOOK_ID), 4), "state-validation-unavailable").length,
      lastApplied: (await loadRuntimeStateSnapshot(c.bookDir)).manifest.lastAppliedChapter,
    };
  }, 180_000);

  afterAll(async () => {
    await stub?.close();
  });

  it("a later review of a flagged chapter keeps its flags", () => {
    expect(reviewed).toEqual({ flags: 1, continuity: true });
  });

  it("a clean re-sync of a flagged chapter removes its flags", () => {
    expect(resynced).toEqual({ flags: 0, lastApplied: 4 });
  });

  it("a sync whose first validation errors applies with one unavailable flag", () => {
    expect(unavailableSync).toEqual({ error: null, unavailable: 1, lastApplied: 4 });
  });
});
