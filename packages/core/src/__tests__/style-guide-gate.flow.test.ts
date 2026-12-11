// Style-guide goal gate (spec 2026-12-11-style-guide-voice-design.md, G-1, G-2, G-4).
// Synthetic book only (helpers/state-flag-book.ts): no operator content.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import { ArchitectAgent, type ArchitectOutput } from "../agents/architect.js";
import type { BookConfig } from "../models/book.js";
import { BookRulesSchema } from "../models/book-rules.js";
import type { ChapterMeta } from "../models/chapter.js";
import { pickReviseMode, readStoredChapterContent } from "../pipeline/revise-mode.js";
import { StateManager } from "../state/manager.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import { BOOK_ID, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";

const HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"];
const OUTLINE_LINE = "Copy these seven section headings verbatim, in English, whatever language the book is written in.";
const GUIDE_OK = [
  "# Style guide",
  "",
  ...HEADINGS.slice(0, 6).flatMap((h) => [`## ${h}`, "", `A plain line for ${h}.`, ""]),
  "## Exemplars (provisional)",
  "",
  "> The keeper trimmed the wick.",
  "",
].join("\n");
const hasHeadings = (text: string) => HEADINGS.map((h) => text.split("\n").some((l) => l.startsWith(`## ${h}`)));
const ALL_TRUE = HEADINGS.map(() => true);
const textOf = (r: StubRequest) => JSON.stringify(r.messages);
const count = (text: string, marker: string) => text.split(marker).length - 1;

const NOW = "2026-12-11T00:00:00.000Z";
const book = (id: string, language: "en" | "zh"): BookConfig => ({
  id, title: id, genre: "general", platform: "other", status: "outlining", language, targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW,
});

const FOUNDATION: ArchitectOutput = {
  storyFrame: "A keeper keeps one light.",
  volumeMap: "Eight watches.",
  bookRules: "# Rules\nRULES-MARKER-5 Keep the lamp lit.",
  bookRulesData: BookRulesSchema.parse({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }),
  roles: [{ tier: "major", name: "Keeper", content: "ROLE-MARKER-3 The keeper speaks in short sentences." }],
  initialHooks: [],
  pendingHooks: "",
};

const roots: string[] = [];
const stubs: ModelStub[] = [];
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-style-guide-gate-"));
  roots.push(root);
  return root;
}
async function newStub(): Promise<ModelStub> {
  const stub = await startModelStub();
  stubs.push(stub);
  return stub;
}
afterAll(async () => {
  vi.restoreAllMocks();
  await Promise.all(stubs.splice(0).map((stub) => stub.close()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("style-guide gate, G-1", () => {
  let guide: string;
  let zhGuide: string;
  let texts: StubRequest[];
  let imitationTexts: StubRequest[];
  let req: string;
  let chapters: number;

  beforeAll(async () => {
    vi.spyOn(ArchitectAgent.prototype, "generateFoundation").mockResolvedValue(FOUNDATION);
    const read = (root: string, id: string) => readFile(join(new StateManager(root).bookDir(id), "story", "style_guide.md"), "utf8").catch(() => "");

    const stub = await newStub();
    const root = await tempRoot();
    stub.scriptText([GUIDE_OK]);
    await gateRunner(root, stub).initBook(book("beacon", "en"), { externalContext: "BRIEF-MARKER A keeper and one storm." });
    guide = await read(root, "beacon");
    texts = stub.requests.filter((r) => r.tool === "text");
    req = texts.map(textOf).join("\n");
    chapters = (await new StateManager(root).loadChapterIndex("beacon")).length;

    const zhStub = await newStub();
    const zhRoot = await tempRoot();
    zhStub.scriptText([GUIDE_OK]);
    await gateRunner(zhRoot, zhStub).initBook(book("beacon-zh", "zh"), { externalContext: "BRIEF-MARKER A keeper and one storm." });
    zhGuide = await read(zhRoot, "beacon-zh");

    const imitationStub = await newStub();
    const imitationRoot = await tempRoot();
    imitationStub.scriptText([GUIDE_OK]);
    await gateRunner(imitationRoot, imitationStub).initImitationBook(book("echo", "en"), "Reference prose. The sea is grey.", "A keeper and one storm.", "ref");
    imitationTexts = imitationStub.requests.filter((r) => r.tool === "text");
  }, 60_000);

  markedGateTest("G-1: the new book has a guide with every outline heading", () => {
    const observed = { headings: hasHeadings(guide) };
    gateAssertions(() => expect(observed).toEqual({ headings: ALL_TRUE }));
  });
  markedGateTest("G-1: one tool-less request", () => {
    const observed = { count: texts.length };
    gateAssertions(() => expect(observed).toEqual({ count: 1 }));
  });
  markedGateTest("G-1: the request holds the brief", () => {
    const observed = { brief: req.includes("BRIEF-MARKER") };
    gateAssertions(() => expect(observed).toEqual({ brief: true }));
  });
  markedGateTest("G-1: the request holds a roles line", () => {
    const observed = { role: req.includes("ROLE-MARKER-3") };
    gateAssertions(() => expect(observed).toEqual({ role: true }));
  });
  markedGateTest("G-1: the request holds a book_rules line", () => {
    const observed = { rules: req.includes("RULES-MARKER-5") };
    gateAssertions(() => expect(observed).toEqual({ rules: true }));
  });
  markedGateTest("G-1: the request holds the outline", () => {
    const observed = { outline: req.includes(OUTLINE_LINE) };
    gateAssertions(() => expect(observed).toEqual({ outline: true }));
  });
  markedGateTest("G-1: the request says provisional", () => {
    const observed = { provisional: req.includes("provisional") };
    gateAssertions(() => expect(observed).toEqual({ provisional: true }));
  });
  gateTest("G-1: no chapter exists", () => {
    const observed = { chapters };
    gateAssertions(() => expect(observed).toEqual({ chapters: 0 }));
  });
  markedGateTest("G-1: a zh book's guide passes with English headings", () => {
    const observed = { headings: hasHeadings(zhGuide) };
    gateAssertions(() => expect(observed).toEqual({ headings: ALL_TRUE }));
  });
  gateTest("G-1: imitation makes one tool-less request", () => {
    const observed = { count: imitationTexts.length };
    gateAssertions(() => expect(observed).toEqual({ count: 1 }));
  });
});

describe("style-guide gate, G-2", () => {
  let stub: ModelStub;
  let draft: StubRequest | undefined;
  let review: StubRequest | undefined;
  let settles: StubRequest[];

  beforeAll(async () => {
    stub = await newStub();
    const root = await tempRoot();
    await seedBookAtChapter3(root, { styleGuide: "# Guide\n\nGUIDE-MARKER-7 The narrator keeps a plain register.\n" });
    stub.settleFacts(["lamp"]);
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    draft = stub.requests.find((r) => r.kind === "draft");
    review = stub.requests.find((r) => r.kind === "review");
    settles = stub.requests.filter((r) => r.kind === "settle");
  }, 60_000);

  markedGateTest("G-2: the draft request holds the guide once", () => {
    const observed = { draft: draft ? count(textOf(draft), "GUIDE-MARKER-7") : -1 };
    gateAssertions(() => expect(observed).toEqual({ draft: 1 }));
  });
  markedGateTest("G-2: no settle request holds the guide", () => {
    const observed = { settle: settles.length > 0 ? settles.reduce((n, r) => n + count(textOf(r), "GUIDE-MARKER-7"), 0) : -1 };
    gateAssertions(() => expect(observed).toEqual({ settle: 0 }));
  });
  gateTest("G-2: the review request holds the guide once", () => {
    const observed = { review: review ? count(textOf(review), "GUIDE-MARKER-7") : -1 };
    gateAssertions(() => expect(observed).toEqual({ review: 1 }));
  });
  markedGateTest("G-2: the review request names voice-drift", () => {
    const observed = { voiceDrift: review ? textOf(review).includes("voice-drift") : false };
    gateAssertions(() => expect(observed).toEqual({ voiceDrift: true }));
  });
  gateTest("G-2: only the style-guide call carries the outline", () => {
    const observed = { others: stub.requests.filter((r) => r.tool !== "text" && textOf(r).includes(OUTLINE_LINE)).map((r) => r.kind) };
    gateAssertions(() => expect(observed).toEqual({ others: [] }));
  });
});

describe("style-guide gate, G-4", () => {
  let entry3: ChapterMeta | undefined;
  let drift: ChapterMeta["observations"];
  let hash: string;

  beforeAll(async () => {
    const stub = await newStub();
    const root = await tempRoot();
    const { bookDir, state } = await seedBookAtChapter3(root);
    stub.reviewFindings([
      { code: "voice-drift", assessment: "issue", repairScope: "local" },
      { code: "voice-drift-2", assessment: "issue", repairScope: "local" },
    ]);
    await gateRunner(root, stub).reviewChapter(BOOK_ID, 3);
    entry3 = (await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 3);
    drift = (entry3?.observations ?? []).filter((o) => o.code.startsWith("voice-drift"));
    hash = chapterReviewContentHash(await readStoredChapterContent(bookDir, 3), 3);
  }, 60_000);

  markedGateTest("G-4: one voice-drift observation is saved", () => {
    const observed = { codes: drift.map((o) => o.code) };
    gateAssertions(() => expect(observed).toEqual({ codes: ["voice-drift"] }));
  });
  markedGateTest("G-4: it is an observation without repair scope", () => {
    const observed = { shape: drift.map((o) => ({ assessment: o.assessment, repairScope: o.repairScope ?? null })) };
    gateAssertions(() => expect(observed).toEqual({ shape: [{ assessment: "observation", repairScope: null }] }));
  });
  markedGateTest("G-4: pickReviseMode ignores it", () => {
    const observed = { mode: pickReviseMode(entry3?.observations ?? [], hash) };
    gateAssertions(() => expect(observed).toEqual({ mode: pickReviseMode([], hash) }));
  });
});
