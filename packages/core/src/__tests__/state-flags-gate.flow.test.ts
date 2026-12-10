// State-flags goal gate (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 1). Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect } from "vitest";
import type { ChapterMeta } from "../models/chapter.js";
import { loadRuntimeStateSnapshot } from "../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, stateFlags, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";
import { TOKEN_FIXTURE, captureRolePrompts, openTokenFixture, promptChars, type RolePrompts } from "./helpers/token-fixture.js";

const RECORD = process.env.STATE_FLAGS_RECORD_GOLDEN === "1";
const GOLDEN_PATH = join(import.meta.dirname, "fixtures", "state-flags-golden.json");
const FIXTURE_CHARS_PATH = join(import.meta.dirname, "fixtures", "state-flags-fixture-chars.json");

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
  let index: ChapterMeta[];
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

  markedGateTest("part1: no pendingStateProjection", () => {
    gateAssertions(() => {
      expect({ pending: entry4?.pendingStateProjection ?? null }).toEqual({ pending: null });
    });
  });

  markedGateTest("part1: lastAppliedChapter is 4", () => {
    gateAssertions(() => {
      expect({ lastApplied: live.manifest.lastAppliedChapter }).toEqual({ lastApplied: 4 });
    });
  });

  markedGateTest("part1: one flag names the full retry's fact-0", () => {
    gateAssertions(() => {
      expect(stateFlags(entry4).map((f) => ({
        scope: f.scope, summary: f.summary,
        cited: f.sourceRefs?.filter((r) => r.sourceId === "chapter").map((r) => [r.startLine, r.endLine]),
      }))).toEqual([{ scope: "bell / state / from chapter 4", summary: "Gate reason 3: the record contradicts line 1.", cited: [[1, 1]] }]);
    });
  });

  markedGateTest("part1: result carries stateFlags", () => {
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

  markedGateTest("part2: chapter 5 is saved", () => {
    gateAssertions(() => {
      expect({ error: e5Error, saved: index.some((c) => c.number === 5) }).toEqual({ error: null, saved: true });
    });
  });

  markedGateTest("part2: no flag text reaches chapter 5's calls", () => {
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
  let index2: ChapterMeta[];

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

  markedGateTest("part2: a count-2 run saves 4 and 5, 4 flagged", () => {
    gateAssertions(() => {
      expect({ saved: index2.map((c) => c.number), flagged4: stateFlags(entry(index2, 4)).length }).toEqual({ saved: [1, 2, 3, 4, 5], flagged4: 1 });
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
