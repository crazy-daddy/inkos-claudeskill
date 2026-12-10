// Review cycle goal gate (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 3, engine parts; plan 2026-12-10-state-rework-review-cycle.md, build wave B).
// Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Value } from "@sinclair/typebox/value";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { SourcedReviewIndexToolSchema } from "../agents/review-tool.js";
import { ContinuityAuditor } from "../agents/continuity.js";
import { pickReviseMode } from "../pipeline/revise-mode.js";
import type { ChapterMeta } from "../models/chapter.js";
import { StateManager } from "../state/manager.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { BOOK_ID, STUB_CHAPTER, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";

const roots: string[] = [];
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-review-cycle-gate-"));
  roots.push(root);
  return root;
}
afterAll(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function caught<T>(task: () => Promise<T>): Promise<{ value: T | undefined; error: string | null }> {
  try {
    return { value: await task(), error: null };
  } catch (error) {
    return { value: undefined, error: error instanceof Error ? error.message : String(error) };
  }
}

/** A request's message contents as the model reads them (string contents unescaped). */
function messageText(request: StubRequest | undefined): string {
  return (request?.messages ?? []).map((m) => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
}

/** The `runtime/chapter_memo` entry of the governed context a review request carries ("" when absent). */
function memoExcerpt(request: StubRequest | undefined): string {
  for (const message of request?.messages ?? []) {
    if (message.role !== "user" || typeof message.content !== "string") continue;
    try {
      const parsed = JSON.parse(message.content) as { sources?: Array<{ sourceId: string; numberedLines?: string }> };
      const governed = parsed.sources?.find((s) => s.sourceId === "governed-context")?.numberedLines;
      const entry = governed?.split("### Context").find((section) => section.includes("runtime/chapter_memo"));
      if (entry !== undefined) return entry;
    } catch { /* not a JSON user message */ }
  }
  return "";
}

const REVISER_TOOLS = new Set(["submit_chapter_edit_ranges", "submit_chapter_range_replacements", "submit_revised_chapter"]);
const BELL_LINE = STUB_CHAPTER.split("\n").at(-1)!;

/** Chapter 4 written by the stub; its review recorded `seen` as an observation. */
async function bookWithChapter4(stub: ModelStub, seen: string | null): Promise<{ root: string; bookDir: string; state: StateManager }> {
  const root = await tempRoot();
  const { bookDir, state } = await seedBookAtChapter3(root);
  stub.reviewFinding(seen ? { code: seen, assessment: "observation" } : null);
  await gateRunner(root, stub).writeNextChapter(BOOK_ID);
  stub.reviewFinding(null);
  return { root, bookDir, state };
}

/** Rewrites chapter 4's index entry. */
async function editEntry4(bookDir: string, edit: (entry: ChapterMeta) => ChapterMeta): Promise<void> {
  const path = join(bookDir, "chapters", "index.json");
  const index = JSON.parse(await readFile(path, "utf8")) as ChapterMeta[];
  await writeFile(path, `${JSON.stringify(index.map((c) => c.number === 4 ? edit(c) : c), null, 2)}\n`);
}

describe("review cycle gate, parts 3.1 and 3.2: the re-review after a revise", () => {
  // Spec 3.1: "After a revise, the re-review's prompt carries the previous `issue`
  // findings as required checks and the `observation` findings as already seen,
  // carries the original memo goal (not the revise brief), and has no
  // whole-chapter instruction unless the caller asked. Planted: today's hash
  // filter (no prior findings)."
  // Spec 3.2: "Planted knock-on case: a revise that fixes finding F but
  // contradicts a line outside the changed region that depends on F; the
  // re-review receives that dependent line in its scope."
  let stub: ModelStub;
  let rr: StubRequest | undefined;
  let text = "";

  beforeAll(async () => {
    stub = await startModelStub();
    const { root, bookDir } = await bookWithChapter4(stub, "GATE-SEEN");
    // GATE-ISSUE is F: it cites the bell line (the line the stub's range replacement changes);
    // the logged hour (line 3 of the text) depends on it. GATE-SEEN cites line 1, current hash.
    await editEntry4(bookDir, (entry) => {
      const seen = entry.observations.find((o) => o.code === "GATE-SEEN");
      if (!seen) throw new Error("Setup: the write's review did not record GATE-SEEN");
      const issue = { ...seen, code: "GATE-ISSUE", assessment: "issue" as const, summary: "The bell count contradicts the logged hour.",
        sourceRefs: [{ sourceId: "chapter-4", quote: BELL_LINE }] };
      return { ...entry, observations: [...entry.observations, issue] };
    });
    stub.reviewAnswers("resolve"); // the re-review must answer its required checks
    const before = stub.requests.length;
    await gateRunner(root, stub).reviseDraft(BOOK_ID, 4, "spot-fix", "GATE-REVISE-BRIEF");
    rr = stub.requests.slice(before).filter((r) => r.kind === "review" && r.newCall).at(-1);
    if (!rr) throw new Error("Setup: the revise made no re-review");
    text = messageText(rr);
  }, 120_000);
  afterAll(async () => { await stub?.close(); });

  gateTest("w3p1: issue as required check", () => {
    gateAssertions(() => {
      expect(text.includes('"reviewQuestions"') && text.includes("GATE-ISSUE")).toBe(true);
    });
  });

  gateTest("w3p1: observation as already seen", () => {
    gateAssertions(() => {
      expect(text.includes('"alreadySeen"') && text.includes("GATE-SEEN")).toBe(true);
    });
  });

  gateTest("w3p1: memo goal, not the brief", () => {
    const memo = memoExcerpt(rr);
    gateAssertions(() => {
      expect({ goal: memo.includes("The keeper keeps the light."), brief: memo.includes("GATE-REVISE-BRIEF") }).toEqual({ goal: true, brief: false });
    });
  });

  gateTest("w3p1: no whole-chapter instruction", () => {
    gateAssertions(() => {
      expect({ audit: text.includes("Audit this chapter"), whole: text.includes("whole-chapter") }).toEqual({ audit: false, whole: false });
    });
  });

  gateTest("w3p1: whole-chapter instruction when the caller asks", async () => {
    // "... unless the caller asked": the same re-review with wholeChapter keeps today's whole-chapter audit prompt.
    const auditor = new ContinuityAuditor({ client: { provider: "openai", defaults: { maxTokens: 8192 } }, model: "fixture", projectRoot: "/nonexistent" } as never);
    let first = "";
    vi.spyOn(auditor as unknown as { submitSourcedReview: (...args: unknown[]) => unknown }, "submitSourcedReview")
      .mockImplementation(async (messages: unknown) => {
        first = (messages as Array<{ content: string }>)[0]!.content;
        return { result: { summary: "ok", observations: [] }, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
      });
    const revision = { before: STUB_CHAPTER, changedRanges: [{ before: BELL_LINE, after: "Below, the harbour bell rang three times." }] };
    await auditor.auditChapter("", STUB_CHAPTER.replace(BELL_LINE, "Below, the harbour bell rang three times."), 4, undefined,
      { language: "en", contextPackage: { chapter: 4, selectedContext: [] }, revision, wholeChapter: true });
    vi.restoreAllMocks();
    gateAssertions(() => {
      expect(first.startsWith("Audit this chapter")).toBe(true);
    });
  });

  gateTest("w3p2: dependent line reaches the re-review", () => {
    gateAssertions(() => {
      expect(text.includes("She wrote the hour in the log")).toBe(true);
    });
  });

  gateTest("w3p2: scope names dependent lines", () => {
    gateAssertions(() => {
      expect(text.includes("lines that state or depend on")).toBe(true);
    });
  });
});

describe("review cycle gate, part 3.3: review criteria, repairScope, issue-only revise", () => {
  // Spec: "The review tool schema accepts `repairScope`; its description contains
  // the issue/observation criteria; only `issue` findings start a revise; `inkos
  // revise` with no `--mode` on a chapter whose open issues are all `local` runs
  // spot-fix, and rework when one is `structural`; `pnpm check`'s semantic audit
  // passes with the `repairScope` entry removed."
  gateTest("w3p3: schema accepts repairScope", () => {
    const accepted = Value.Check(SourcedReviewIndexToolSchema.properties.observations.items,
      { code: "x", summary: "s", assessment: "issue", sourceRefs: [{ sourceId: "chapter-4", startLine: 1, endLine: 1 }], repairScope: "local" });
    gateAssertions(() => {
      expect(accepted).toBe(true);
    });
  });

  gateTest("w3p3: description has criteria", () => {
    const schema = JSON.stringify(SourcedReviewIndexToolSchema);
    gateAssertions(() => {
      expect(schema.includes("contradicts an established fact")).toBe(true);
    });
  });

  gateTest("w3p3: mode pick", () => {
    const issue = (code: string, repairScope: "local" | "structural") =>
      ({ code, summary: `${code} summary`, evidence: [], category: "quality" as const, assessment: "issue" as const, targetHash: "h", repairScope });
    const picked = [pickReviseMode([issue("a", "local")], "h"), pickReviseMode([issue("a", "local"), issue("b", "structural")], "h")];
    gateAssertions(() => {
      expect(picked).toEqual(["spot-fix", "rework"]);
    });
  });

  let stub: ModelStub;
  let changed: boolean | undefined;
  let reviserCalls = -1;
  beforeAll(async () => {
    stub = await startModelStub();
    const { root } = await bookWithChapter4(stub, null);
    stub.reviewFinding({ code: "GATE-OBSERVATION", assessment: "observation" });
    const before = stub.requests.length;
    const result = await caught(() => gateRunner(root, stub).reviseDraft(BOOK_ID, 4, "polish"));
    const requests = stub.requests.slice(before);
    if (!requests.some((r) => r.kind === "review" && r.newCall)) throw new Error(`Setup: the revise made no review (${result.error ?? "no error"})`);
    changed = result.value?.changed;
    reviserCalls = requests.filter((r) => r.newCall && REVISER_TOOLS.has(r.tool)).length;
  }, 120_000);
  afterAll(async () => { await stub?.close(); });

  gateTest("w3p3: observation-only review starts no revise", () => {
    gateAssertions(() => {
      expect({ changed, reviserCalls }).toEqual({ changed: false, reviserCalls: 0 });
    });
  });
});

describe("review cycle gate, part 3.5: settler and reviser-selection keys", () => {
  // Spec: "With `modelOverrides.settler = {model: \"s\"}` the settle and correction
  // calls use `s`, the writer does not; without it they use the writer's. Same
  // for `reviser-selection`."
  const models = (requests: StubRequest[], keep: (r: StubRequest) => boolean) => [...new Set(requests.filter(keep).map((r) => r.model))];

  /** Writes chapter 4 with one validation dispute (a correction settle follows) under `overrides`. */
  async function writeWith(overrides: Record<string, { model: string }>): Promise<StubRequest[]> {
    const stub = await startModelStub();
    try {
      const root = await tempRoot();
      await seedBookAtChapter3(root);
      stub.disputeValidations(1);
      await gateRunner(root, stub, overrides).writeNextChapter(BOOK_ID);
      const requests = [...stub.requests];
      if (requests.filter((r) => r.kind === "settle" && r.newCall).length < 2) throw new Error("Setup: no correction settle");
      return requests;
    } finally {
      await stub.close();
    }
  }

  /** A spot-fix revise of chapter 4 (one issue finding, no brief) under `overrides`. */
  async function reviseWith(overrides: Record<string, { model: string }>): Promise<StubRequest[]> {
    const stub = await startModelStub();
    try {
      const { root } = await bookWithChapter4(stub, null);
      stub.reviewFinding({ code: "GATE-F", assessment: "issue" });
      const before = stub.requests.length;
      await gateRunner(root, stub, overrides).reviseDraft(BOOK_ID, 4, "spot-fix");
      const requests = stub.requests.slice(before);
      if (!requests.some((r) => r.tool === "submit_chapter_edit_ranges") || !requests.some((r) => r.tool === "submit_chapter_range_replacements")) {
        throw new Error("Setup: the revise made no range selection and replacement");
      }
      return requests;
    } finally {
      await stub.close();
    }
  }

  const settle = (r: StubRequest) => r.kind === "settle";
  const draft = (r: StubRequest) => r.kind === "draft";
  const selection = (r: StubRequest) => r.tool === "submit_chapter_edit_ranges";
  const replacement = (r: StubRequest) => r.tool === "submit_chapter_range_replacements";

  gateTest("w3p5: settler key", async () => {
    const requests = await writeWith({ settler: { model: "s" } });
    const seen = { settle: models(requests, settle), draft: models(requests, draft) };
    gateAssertions(() => {
      expect(seen).toEqual({ settle: ["s"], draft: ["fixture"] });
    });
  }, 120_000);

  gateTest("w3p5: settler falls back to writer", async () => {
    const requests = await writeWith({ writer: { model: "w" } });
    const seen = models(requests, settle);
    gateAssertions(() => {
      expect(seen).toEqual(["w"]);
    });
  }, 120_000);

  gateTest("w3p5: reviser-selection key", async () => {
    const requests = await reviseWith({ "reviser-selection": { model: "r" } });
    const seen = { selection: models(requests, selection), replacementUsesR: models(requests, replacement).includes("r") };
    gateAssertions(() => {
      expect(seen).toEqual({ selection: ["r"], replacementUsesR: false });
    });
  }, 120_000);

  gateTest("w3p5: reviser-selection falls back to reviser", async () => {
    const requests = await reviseWith({ reviser: { model: "v" } });
    const seen = { selection: models(requests, selection), replacement: models(requests, replacement) };
    gateAssertions(() => {
      expect(seen).toEqual({ selection: ["v"], replacement: ["v"] });
    });
  }, 120_000);
});

describe("review cycle gate, part 3.7: small items (engine claims)", () => {
  // Spec: "Small items: a template-equal `current_focus.md` is absent from
  // context; the spot-fix instruction contains the dependent-lines sentence; the
  // long-writing skill and bundled skill contain the new sections."
  gateTest("w3p7: template focus absent", async () => {
    const stub = await startModelStub();
    let seen: { plannerRan: boolean; planner: boolean; draft: boolean };
    try {
      const root = await tempRoot();
      const { bookDir } = await seedBookAtChapter3(root);
      const template = (StateManager as unknown as { defaultCurrentFocus(language: "en"): string }).defaultCurrentFocus("en");
      await writeFile(join(bookDir, "story", "current_focus.md"), template);
      // No persisted plan for chapter 4: the planner runs.
      await rm(join(bookDir, "story", "runtime", "chapter-0004.plan.json"), { force: true });
      await rm(join(bookDir, "story", "runtime", "chapter-0004.intent.md"), { force: true });
      await gateRunner(root, stub).writeNextChapter(BOOK_ID);
      const marker = "Describe what the next 1-3 chapters should prioritize";
      const planner = stub.requests.filter((r) => r.kind === "memo");
      const drafts = stub.requests.filter((r) => r.kind === "draft");
      if (drafts.length === 0) throw new Error("Setup: no draft request");
      seen = {
        plannerRan: planner.length > 0,
        planner: planner.some((r) => messageText(r).includes(marker)),
        draft: drafts.some((r) => messageText(r).includes(marker)),
      };
    } finally {
      await stub.close();
    }
    gateAssertions(() => {
      expect(seen).toEqual({ plannerRan: true, planner: false, draft: false });
    });
  }, 120_000);

  gateTest("w3p7: spot-fix dependent-lines sentence", async () => {
    const stub = await startModelStub();
    let offered: string;
    try {
      const { root } = await bookWithChapter4(stub, null);
      stub.reviewFinding({ code: "GATE-F", assessment: "issue" });
      await gateRunner(root, stub).reviseDraft(BOOK_ID, 4, "spot-fix");
      const selection = stub.requests.find((r) => r.tool === "submit_chapter_edit_ranges");
      if (!selection) throw new Error("Setup: no range selection request");
      offered = `${messageText(selection)}\n${selection.toolText}`;
    } finally {
      await stub.close();
    }
    gateAssertions(() => {
      expect(offered.includes("Include every line that states or depends on the fact you change.")).toBe(true);
    });
  }, 120_000);

  gateTest("w3p7: long-writing skill", async () => {
    const skill = await readFile(join(import.meta.dirname, "..", "..", "skills", "inkos-long-writing", "SKILL.md"), "utf8");
    gateAssertions(() => {
      expect(skill.includes("## Count and story clock")).toBe(true);
    });
  });
});
