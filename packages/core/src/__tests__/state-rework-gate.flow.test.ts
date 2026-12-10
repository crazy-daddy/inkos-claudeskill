// State rework goal gate (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 2; plan 2026-12-10-state-rework-review-cycle.md, build wave A).
// Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect } from "vitest";
import type { ValidationResult } from "../agents/state-validator.js";
import type { Observation } from "../models/observation.js";
import { stateFlagsFrom } from "../pipeline/state-flags.js";
import { loadRuntimeStateSnapshot } from "../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";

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

  markedGateTest("w2p3: flag names B after reorder", () => {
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
    stub.scriptValidations([[{ targetId: "fact-0" }], []]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    text = messageText(validationRequests(stub)[1]);
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  gateTest("w2p4: contains the repaired record", () => {
    gateAssertions(() => {
      expect(text.includes('"object":"lit"')).toBe(true);
    });
  });

  markedGateTest("w2p4: contains the original correction", () => {
    gateAssertions(() => {
      expect(text.includes("Gate reason 1")).toBe(true);
    });
  });

  markedGateTest("w2p4: omits records passed unchanged", () => {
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

  markedGateTest("w2p5: lists the 3 facts with the instruction", () => {
    gateAssertions(() => {
      expect({ head: block.includes("head keeper"), tired: block.includes("tired"), two: block.includes('"two"'), instruction: block.includes("keep it, expire it or replace it") })
        .toEqual({ head: true, tired: true, two: true, instruction: true });
    });
  });

  markedGateTest("w2p5: no unnamed subject", () => {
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

  markedGateTest("w2p6: brief in sync settle", () => {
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
    stub.scriptValidations([[{ targetId: "fact-0" }], []]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    const first = JSON.parse(userMessage(validationRequests(stub)[0])) as { targets: Array<{ after: { subject: string; predicate: string } }> };
    bFirst = first.targets.find((t) => t.after.subject === "tower" && t.after.predicate === "door")?.after;
    const live = await loadRuntimeStateSnapshot(bookDir);
    bApplied = live.currentState.facts.find((f) => f.subject === "tower" && f.predicate === "door");
  }, 120_000);

  afterAll(async () => {
    await stub?.close();
  });

  markedGateTest("w2p7: B byte-identical", () => {
    gateAssertions(() => {
      expect(JSON.stringify(bApplied)).toBe(JSON.stringify(bFirst));
    });
  });
});
