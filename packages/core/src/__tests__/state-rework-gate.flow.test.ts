// State rework goal gate (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 2; plan 2026-12-10-state-rework-review-cycle.md, build wave A).
// Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ValidationResult } from "../agents/state-validator.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { Observation } from "../models/observation.js";
import { stateFlagsFrom } from "../pipeline/state-flags.js";
import { loadRuntimeStateSnapshot } from "../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, stateFlags, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";

const roots: string[] = [];
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-state-rework-gate-"));
  roots.push(root);
  return root;
}
afterAll(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const A = { subject: "lamp", predicate: "state", object: "dark" };
const A2 = { subject: "lamp", predicate: "state", object: "lit" };
const B = { subject: "tower", predicate: "door", object: "shut" };

/** A request's message contents as the model reads them (string contents unescaped). */
function messageText(request: StubRequest | undefined): string {
  return (request?.messages ?? []).map((m) => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
}

/** Validation calls (first request of each call), in order. */
function validationRequests(stub: ModelStub): StubRequest[] {
  return stub.requests.filter((r) => r.kind === "validation" && r.newCall);
}

/** The first settle call's first request at or after `from` (an index into stub.requests). */
function firstSettleRequest(stub: ModelStub, from = 0): StubRequest | undefined {
  return stub.requests.slice(from).find((r) => r.kind === "settle" && r.newCall);
}

/** The user message of a request. */
function userMessage(request: StubRequest | undefined): string {
  const message = request?.messages.find((m) => m.role === "user");
  return typeof message?.content === "string" ? message.content : "";
}

describe("state rework gate, part 2.3: identity-keyed correction", () => {
  // Spec: "A correction keyed to a record's identity still resolves after the
  // proposed list is reordered. Planted: positional ids."
  const fact = (f: typeof A) => ({ ...f, validFromChapter: 4, validUntilChapter: null, sourceChapter: 4 });
  const targetB = { id: "fact-1", kind: "state", active: true, after: fact(B) };
  // Exactly as validateProjection records a correction on fact-1 of [A, B].
  const correction: Observation = {
    code: "state-reconciliation:fact-1", category: "execution", assessment: "issue",
    summary: "Gate reason 1: the record contradicts line 1.", evidence: [],
    sourceRefs: [{ sourceId: "projection:fact-1", quote: JSON.stringify(targetB) }, { sourceId: "chapter", quote: "The keeper lit the lamp at the top of the tower." }],
  };
  const validation: ValidationResult = { consistent: false, reconciliationRequired: true, observations: [correction] };
  const proposed = {
    manifest: { language: "en", lastAppliedChapter: 4 },
    currentState: { chapter: 4, facts: [fact(B), fact(A)] },
    hooks: { hooks: [] },
  } as unknown as RuntimeStateSnapshot;

  gateTest("w2p3: flag names B after reorder", () => {
    const scopes = stateFlagsFrom(validation, proposed, "en").map((f) => f.scope);
    gateAssertions(() => {
      expect(scopes).toEqual(["tower / door / from chapter 4"]);
    });
  });
});

describe("state rework gate, part 2.4: the re-check after a repair", () => {
  // Spec: "After a repair that changed one record, the second validation's prompt
  // contains that record and the original corrections, and none of the records
  // the first validation passed unchanged."
  let stub: ModelStub;
  let text: string;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    await seedBookAtChapter3(root);
    stub.scriptSettles([{ facts: [A, B] }, { facts: [A2], keepPreissued: [2] }]);
    // The reducer orders the proposed facts (B before A), so A is named by its subject.
    stub.scriptValidations([[{ subject: "lamp" }], []]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    const second = validationRequests(stub)[1];
    if (!second) throw new Error("No second validation request");
    text = messageText(second);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p4: contains the repaired record", () => {
    gateAssertions(() => {
      expect(text.includes('"object":"lit"')).toBe(true);
    });
  });

  gateTest("w2p4: contains the original correction", () => {
    gateAssertions(() => {
      expect(text.includes("Gate reason 1")).toBe(true);
    });
  });

  gateTest("w2p4: omits records passed unchanged", () => {
    gateAssertions(() => {
      expect(text.includes('"subject":"tower"')).toBe(false);
    });
  });
});

describe("state rework gate, part 2.5: stale-fact sweep", () => {
  // Spec: "The settler prompt for a chapter whose text names a subject with 3
  // active facts lists those 3 facts with the keep/expire/replace instruction;
  // it lists no fact whose subject the chapter does not name."
  let stub: ModelStub;
  let block: string;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    await seedBookAtChapter3(root, { facts: [
      { subject: "keeper", predicate: "post", object: "head keeper" },
      { subject: "keeper", predicate: "mood", object: "tired" },
      { subject: "keeper", predicate: "keys", object: "two" },
      { subject: "orchard", predicate: "state", object: "bare" },
    ] });
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    const prompt = userMessage(firstSettleRequest(stub));
    const start = prompt.indexOf("## Active facts this chapter touches");
    if (start < 0) {
      block = "";
    } else {
      const end = prompt.indexOf("\n## ", start + 1);
      block = end < 0 ? prompt.slice(start) : prompt.slice(start, end);
    }
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p5: lists the 3 facts with the instruction", () => {
    gateAssertions(() => {
      expect({ head: block.includes("head keeper"), tired: block.includes("tired"), two: block.includes('"two"'), instruction: block.includes("keep it, expire it or replace it") })
        .toEqual({ head: true, tired: true, two: true, instruction: true });
    });
  });

  gateTest("w2p5: no unnamed subject", () => {
    gateAssertions(() => {
      expect({ block: block !== "", orchard: block.includes("orchard") }).toEqual({ block: true, orchard: false });
    });
  });
});

describe("state rework gate, part 2.6: write sync --brief", () => {
  // Spec: "`inkos write sync <book> <n> --brief \"X\"`: the settler prompt contains `X`."
  // Runner seam: `--brief` sets the runner's externalContext (cli write.ts).
  let stub: ModelStub;
  let settle: StubRequest | undefined;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    await seedBookAtChapter3(root, { pendingChapter4: true });
    await gateRunner(root, stub, undefined, { externalContext: "GATE-BRIEF-X" }).resyncChapterStateAndAudit(BOOK_ID, 4);
    settle = firstSettleRequest(stub);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p6: brief in sync settle", () => {
    gateAssertions(() => {
      expect(JSON.stringify(settle?.messages ?? []).includes("GATE-BRIEF-X")).toBe(true);
    });
  });
});

describe("state rework gate, part 2.7: a repair leaves uncorrected records alone", () => {
  // Spec: "After a repair of one record, every record the first validation did
  // not correct is byte-identical in the applied snapshot."
  let stub: ModelStub;
  let bFirst: unknown;
  let bApplied: unknown;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { bookDir } = await seedBookAtChapter3(root);
    // The repair rewrites B and does not keep its receipt.
    stub.scriptSettles([{ facts: [A, B] }, { facts: [A2, { subject: "tower", predicate: "door", object: "open" }] }]);
    // The reducer orders the proposed facts (B before A), so A is named by its subject.
    stub.scriptValidations([[{ subject: "lamp" }], []]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    const first = JSON.parse(userMessage(validationRequests(stub)[0])) as { targets: Array<{ after: { subject: string; predicate: string } }> };
    bFirst = first.targets.find((t) => t.after.subject === "tower" && t.after.predicate === "door")?.after;
    const live = await loadRuntimeStateSnapshot(bookDir);
    bApplied = live.currentState.facts.find((f) => f.subject === "tower" && f.predicate === "door");
    if (!bFirst || !bApplied) throw new Error("B is missing from the first validation or the applied state");
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p7: B byte-identical", () => {
    gateAssertions(() => {
      expect(JSON.stringify(bApplied)).toBe(JSON.stringify(bFirst));
    });
  });
});

describe("state rework gate, part 2.1: a note after a repair", () => {
  // Spec: "Given a first validation with a blocking correction on record A, the
  // repair fixes A, and the second validation raises only a note on record B:
  // the chapter is applied with no `STATE_RECORD_DISPUTED`, one
  // `state-projection-review` observation naming B, and B's note appears in
  // chapter n+1's settle prompt. Planted: severity ignored → repair loop."
  let stub: ModelStub;
  let entry4: ChapterMeta | undefined;
  let settle5: string;
  let lastApplied4: number;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { state, bookDir } = await seedBookAtChapter3(root);
    // A third settle and validation (the full retry) are scripted so that, with
    // severity ignored, the note keeps coming back and the chapter is flagged.
    stub.scriptSettles([{ facts: [A, B] }, { facts: [A2], keepPreissued: [2] }, { facts: [A2, B] }]);
    stub.scriptValidations([
      // The re-check after the repair lists only what the repair changed, so B is named by
      // its id in the full proposed list (fact-0: the reducer orders B before A).
      [{ subject: "lamp", severity: "blocking" }], [{ targetId: "fact-0", severity: "note" }], [{ subject: "tower", severity: "note" }],
    ]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    entry4 = (await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 4);
    lastApplied4 = (await loadRuntimeStateSnapshot(bookDir)).manifest.lastAppliedChapter;
    stub.scriptSettles([]);
    stub.scriptValidations([]);
    const before5 = stub.requests.length;
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    settle5 = messageText(firstSettleRequest(stub, before5));
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p1: chapter 4 is applied", () => {
    gateAssertions(() => {
      expect({ pending: entry4?.pendingStateProjection ?? null, lastApplied: lastApplied4 }).toEqual({ pending: null, lastApplied: 4 });
    });
  });

  gateTest("w2p1: no flag", () => {
    gateAssertions(() => {
      expect(stateFlags(entry4)).toEqual([]);
    });
  });

  gateTest("w2p1: one note names B", () => {
    gateAssertions(() => {
      expect(entry4?.observations.filter((o) => o.code === "state-projection-review").map((o) => o.scope)).toEqual(["tower / door / from chapter 4"]);
    });
  });

  gateTest("w2p1: note in chapter 5 settle", () => {
    gateAssertions(() => {
      expect(settle5.includes("Gate reason 2: the record contradicts line 1.")).toBe(true);
    });
  });
});

describe("state rework gate, part 2.2: a note-only projection", () => {
  // Spec: "Given a projection whose only correction is a note, no repair call is
  // made (settle calls = 1). Planted: notes treated as blocking."
  let stub: ModelStub;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    await seedBookAtChapter3(root);
    stub.scriptValidations([[{ targetId: "fact-0", severity: "note" }]]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p2: one settle call", () => {
    gateAssertions(() => {
      expect({ settleCalls: stub.requests.filter((r) => r.kind === "settle" && r.newCall).length }).toEqual({ settleCalls: 1 });
    });
  });
});

describe("a note on the first validation (no repair)", () => {
  // Review focus 2: the note is saved on the chapter although the validation is consistent.
  let stub: ModelStub;
  let notes: Array<string | undefined>;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { state } = await seedBookAtChapter3(root);
    stub.settleFacts(["lamp"]);
    stub.scriptValidations([[{ targetId: "fact-0", severity: "note" }]]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    notes = ((await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 4)?.observations ?? [])
      .filter((o) => o.code === "state-projection-review").map((o) => o.scope);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  it("saves the note with its record", () => {
    expect(notes).toEqual(["lamp / state / from chapter 4"]);
  });
});

describe("a note on the first validation survives the repair", () => {
  // The re-check shows only what the repair touched, so the first validation's note on an untouched record is kept.
  let stub: ModelStub;
  let notes: Array<string | undefined>;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await tempRoot();
    const { state } = await seedBookAtChapter3(root);
    stub.scriptSettles([{ facts: [A, B] }, { facts: [A2], keepPreissued: [2] }]);
    stub.scriptValidations([[{ subject: "lamp", severity: "blocking" }, { subject: "tower", severity: "note" }], []]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    notes = ((await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 4)?.observations ?? [])
      .filter((o) => o.code === "state-projection-review").map((o) => o.scope);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  it("saves the first validation's note on B", () => {
    expect(notes).toEqual(["tower / door / from chapter 4"]);
  });
});
