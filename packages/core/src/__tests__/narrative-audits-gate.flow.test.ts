// Narrative-audits goal gate (core): G-1 to G-6.
// Synthetic book only: no operator content.
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { ContinuityAuditor } from "../agents/continuity.js";
import { PlannerAgent } from "../agents/planner.js";
import { buildPlannerUserMessage } from "../agents/planner-prompts.js";
import { WriterAgent } from "../agents/writer.js";
import { buildWriterSystemPrompt } from "../agents/writer-prompts.js";
import { createLLMClient, type LLMClient } from "../llm/provider.js";
import type { BookConfig } from "../models/book.js";
import { BookRulesSchema } from "../models/book-rules.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { ChapterMemo, ContextPackage } from "../models/input-governance.js";
import { reviewChapterDraft } from "../pipeline/chapter-review.js";
import { readStoredChapterContent } from "../pipeline/revise-mode.js";
import { createInitialRuntimeState } from "../state/runtime-state-store.js";
import { StateManager } from "../state/manager.js";
import { chapterReviewContentHash } from "../utils/chapter-review-hash.js";
import { buildLengthSpec } from "../utils/length-metrics.js";
import { currentVolumeSections } from "../utils/volume-sections.js";
import { gateAssertions, gateTest, markedGateTest } from "./helpers/gate.js";
import { CHAPTER_BODIES, seedBookAtChapter3, startModelStub, stubClient, type ModelStub } from "./helpers/state-flag-book.js";

const NOW = "2026-12-13T00:00:00.000Z";
const count = (text: string, needle: string) => text.split(needle).length - 1;
const EN_BOOK = (words: number): BookConfig => ({
  id: "story", title: "Story", genre: "general", platform: "other", status: "active", targetChapters: 3, chapterWordCount: words, language: "en", createdAt: NOW, updatedAt: NOW,
});
const PREV_BODY = Array.from({ length: 40 }, (_, i) => {
  const marker = i === 0 ? "FIRST-PARA-MARKER " : i === 39 ? "LAST-PARA-MARKER " : "";
  return `${marker}${"word ".repeat(i === 0 || i === 39 ? 48 : 50).trim()}`;
}).join("\n\n");
const SETTLE_ARGS = {
  postSettlement: "The key is returned.", changeIds: [], title: "Return", characters: "Mara", events: "The key is returned.",
  stateChanges: "", hookActivity: "", mood: "calm", chapterType: "resolution",
};
const HERO_EN = "Write one chapter for the active general Work on other using the activated professional Skills.\n\n## Authority\nThe current user instruction and chapter memo govern this chapter. Established facts, explicit prohibitions, selected context, and real hook ids remain binding. The outline is a fallback only when it does not conflict with higher authority. Satisfy every populated memo requirement in the prose; do not duplicate or rename an existing narrative promise. The chapter memo decides what happens; the style guide decides how it sounds.\n\n## Length\nUser target: 1000 words. Preserve scene completeness instead of padding or cutting mechanically.\n\n## Protagonist authority\nName: Mara\nPersonality: steady\nBehavioral constraints: keeps promises\nBook prohibitions: PROHIBIT-MARKER";
const HERO_ZH = "按已激活的专业 Skill 为当前general作品写一章。平台：other。\n\n## 权威顺序\n当前用户指令和 chapter memo 决定本章任务；既成事实、显式禁令、已选上下文和真实 hook id 必须保留。卷纲仅在无冲突时作为兜底。memo 已填写的每项要求都要在正文落地，不要为同一承诺重复开 hook，也不要改名既有叙事承诺。 chapter memo 决定发生什么，文风指南决定怎么写。\n\n## 字数\n用户目标：1000 字。保持场景完整，不要机械注水或裁切。\n\n## 主角权威\n名字：Mara\n性格锁：steady\n行为约束：keeps promises\n本书禁忌：PROHIBIT-MARKER";

type Body = { messages: Array<{ role: string; content: unknown }>; tools: Array<{ function: { name: string } }> };

const roots: string[] = [];
const closers: Array<() => Promise<void>> = [];
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "inkos-narrative-gate-"));
  roots.push(root);
  return root;
}
afterAll(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** An OpenAI-chat stub answering each request by the submit tool it offers; records every request body. */
async function scripted(handler: (tool: string) => unknown): Promise<{ client: LLMClient; requests: Array<{ tool: string; messages: Body["messages"] }> }> {
  const requests: Array<{ tool: string; messages: Body["messages"] }> = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Body;
    const name = body.tools[0]!.function.name;
    requests.push({ tool: name, messages: body.messages });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: `call-${requests.length}`, type: "function", function: { name, arguments: JSON.stringify(handler(name)) } }] } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const client = createLLMClient({
    provider: "openai", service: "custom", configSource: "studio", apiFormat: "chat", stream: false, model: "fixture", apiKey: "fixture",
    baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, thinkingBudget: 0,
  });
  return { client, requests };
}

async function writerBook(root: string, rulesMd: string): Promise<void> {
  await mkdir(join(root, "story"), { recursive: true });
  await writeFile(join(root, "story/book_rules.json"), JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }));
  await writeFile(join(root, "story/book_rules.md"), rulesMd);
  await createInitialRuntimeState({ bookDir: root, language: "en" });
}

const userText = (messages: Body["messages"]) => String(messages.find((m) => m.role === "user")?.content ?? "");

// Spec wording (Goal gate, G-1): "Given section headings as `splitMarkdownSections` in `composer.ts` produces them (without the leading `#`s): `Volume 1 · A`, `Chapter 1 · a`, `Chapter 2 · b`, `Volume 2 · B`, `Chapter 3 · c`, `Chapter 4 · d` and the same in Chinese (`第1卷 · A`, `第1章 · a`, …), `currentVolumeSections(sections, 3)` returns exactly the three Volume 2 headings and `currentVolumeSections(sections, 2)` exactly the three Volume 1 headings, in both languages. Range headings (`Chapters 3–4`) still work, and a heading `Chapter 1 · Days 3–7` in Volume 1 does not make Volume 1 cover chapter 3."
describe("narrative-audits gate, G-1", () => {
  const s = (...headings: string[]) => headings.map((heading) => ({ heading }));
  const h = (list: ReadonlyArray<{ heading: string }>) => list.map((x) => x.heading);
  const EN = s("Volume 1 · A", "Chapter 1 · a", "Chapter 2 · b", "Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d");
  const ZH = s("第1卷 · A", "第1章 · a", "第2章 · b", "第2卷 · B", "第3章 · c", "第4章 · d");
  const RANGE = s("Volume 1 · A", "Chapters 1–2 · a", "Volume 2 · B", "Chapters 3–4 · c");
  const DAYS = s("Volume 1 · A", "Chapter 1 · Days 3–7", "Chapter 2 · b", "Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d");

  markedGateTest("G-1: en chapter 3 gets volume 2", () => {
    const actual = { headings: h(currentVolumeSections(EN, 3)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d"] }));
  });
  markedGateTest("G-1: en chapter 2 gets volume 1", () => {
    const actual = { headings: h(currentVolumeSections(EN, 2)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["Volume 1 · A", "Chapter 1 · a", "Chapter 2 · b"] }));
  });
  markedGateTest("G-1: zh chapter 3 gets volume 2", () => {
    const actual = { headings: h(currentVolumeSections(ZH, 3)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["第2卷 · B", "第3章 · c", "第4章 · d"] }));
  });
  markedGateTest("G-1: zh chapter 2 gets volume 1", () => {
    const actual = { headings: h(currentVolumeSections(ZH, 2)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["第1卷 · A", "第1章 · a", "第2章 · b"] }));
  });
  gateTest("G-1: range headings still work", () => {
    const actual = { headings: h(currentVolumeSections(RANGE, 3)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["Volume 2 · B", "Chapters 3–4 · c"] }));
  });
  markedGateTest("G-1: a later number in a heading is not a chapter range", () => {
    const actual = { headings: h(currentVolumeSections(DAYS, 3)) };
    gateAssertions(() => expect(actual).toEqual({ headings: ["Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d"] }));
  });
});

// Spec wording (Goal gate, G-2): "Given a book whose chapter 1 has 40 paragraphs of 50 words each, the first containing `FIRST-PARA-MARKER` and the last `LAST-PARA-MARKER`, and a context package for chapter 2 containing a `runtime/chapter_memo` entry whose text is the memo with `MEMO-MARKER`, the creative user message contains `LAST-PARA-MARKER` once, does not contain `FIRST-PARA-MARKER`, and contains `MEMO-MARKER` once; the settler's request contains neither paragraph marker."
describe("narrative-audits gate, G-2", () => {
  let draftUser: string;
  let settle: string;

  beforeAll(async () => {
    const root = await tempRoot();
    await writerBook(root, "# Rules\nKeep facts.");
    // Chapter 1 counts as settled: the settler of chapter 2 needs an applied previous chapter.
    const manifestPath = join(root, "story/state/manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    await writeFile(manifestPath, JSON.stringify({ ...manifest, lastAppliedChapter: 1 }, null, 2));
    await mkdir(join(root, "chapters"), { recursive: true });
    await writeFile(join(root, "chapters/0001_One.md"), `# Chapter 1: One\n\n${PREV_BODY}\n`);
    const { client, requests } = await scripted((tool) => tool === "submit_chapter_draft"
      ? { title: "Return", content: "Mara returns the borrowed key and waits beside the door." }
      : SETTLE_ARGS);
    await new WriterAgent({ client, model: "fixture", projectRoot: root }).writeChapter({
      book: EN_BOOK(10), bookDir: root, chapterNumber: 2, chapterIntent: "Return the key.",
      chapterMemo: { chapter: 2, goal: "Return the key.", body: "MEMO-MARKER Mara returns the key.", threadRefs: [] },
      contextPackage: { chapter: 2, selectedContext: [{ source: "runtime/chapter_memo", reason: "Carry the planner's chapter memo into governed writing.", excerpt: "goal=Return the key. | MEMO-MARKER Mara returns the key.", protection: "protected" }] },
      lengthSpec: buildLengthSpec(10, "en", { minChapterLength: 8, maxChapterLength: 12 }),
    });
    draftUser = userText(requests.find((r) => r.tool === "submit_chapter_draft")!.messages);
    settle = JSON.stringify(requests.find((r) => r.tool === "submit_runtime_state_delta")!.messages);
  });

  markedGateTest("G-2: the draft holds the previous chapter's last paragraph once", () => {
    const actual = { last: count(draftUser, "LAST-PARA-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ last: 1 }));
  });
  gateTest("G-2: the draft does not hold the previous chapter's first paragraph", () => {
    const actual = { first: count(draftUser, "FIRST-PARA-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ first: 0 }));
  });
  markedGateTest("G-2: the draft holds the memo once", () => {
    const actual = { memo: count(draftUser, "MEMO-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ memo: 1 }));
  });
  gateTest("G-2: the settle request holds neither paragraph marker", () => {
    const actual = { markers: [count(settle, "FIRST-PARA-MARKER"), count(settle, "LAST-PARA-MARKER")] };
    gateAssertions(() => expect(actual).toEqual({ markers: [0, 0] }));
  });
});

// Spec wording (Goal gate, G-3): "Given a book at chapter 3 with `story/book_rules.md` containing `RULES-MARKER`, chapter 2 as in G-2, a chapter index whose chapter 2 holds an observation `craft-note` with summary `CRAFT-MARKER` and the `targetHash` of chapter 2's stored text (a second variant with a stale `targetHash` must not show `CRAFT-MARKER`), and `chapter_summaries.json` rows 1–2 with chapterType `TYPE-ONE`/`TYPE-TWO` and mood `MOOD-ONE`/`MOOD-TWO`, the planner message contains `RULES-MARKER`, `CRAFT-MARKER`, `TYPE-TWO`, `MOOD-TWO` and `LAST-PARA-MARKER` once each, and does not contain `FIRST-PARA-MARKER`."
describe("narrative-audits gate, G-3", () => {
  // A client whose context window holds everything, so selection runs in "complete" mode and never calls a model.
  const client = { _piModel: { contextWindow: 200_000 }, defaults: { maxTokens: 1000 } } as unknown as LLMClient;
  const meta = (n: number, observations: ChapterMeta["observations"]): ChapterMeta => ({
    number: n, title: String(n), wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations,
  });
  let message: string;
  let staleMessage: string;

  async function plannerBook(stale: boolean): Promise<string> {
    const root = await tempRoot();
    const bookDir = join(root, "works/story/source");
    await createInitialRuntimeState({ bookDir, language: "en" });
    await writeFile(join(bookDir, "story/book_rules.md"), "# Rules\nRULES-MARKER Keep the lamp lit.");
    await mkdir(join(bookDir, "story/outline"), { recursive: true });
    await mkdir(join(bookDir, "chapters"), { recursive: true });
    await writeFile(join(bookDir, "chapters/0001_One.md"), "# Chapter 1: One\n\nThe keeper climbed the stairs.\n");
    await writeFile(join(bookDir, "chapters/0002_Two.md"), `# Chapter 2: Two\n\n${PREV_BODY}\n`);
    await writeFile(join(bookDir, "story/state/chapter_summaries.json"), JSON.stringify({ rows: [
      { chapter: 1, title: "One", characters: "", events: "Climb.", stateChanges: "", hookActivity: "", mood: "MOOD-ONE", chapterType: "TYPE-ONE" },
      { chapter: 2, title: "Two", characters: "", events: "Watch.", stateChanges: "", hookActivity: "", mood: "MOOD-TWO", chapterType: "TYPE-TWO" },
    ] }));
    const targetHash = stale ? "stale-hash" : chapterReviewContentHash(await readStoredChapterContent(bookDir, 2), 2);
    await new StateManager(root).saveChapterIndexAt(bookDir, [
      meta(1, []),
      meta(2, [{ code: "craft-note", summary: "CRAFT-MARKER The middle drags.", evidence: [], category: "quality", assessment: "observation", targetHash }]),
    ]);
    return bookDir;
  }

  async function plannerMessage(stale: boolean): Promise<string> {
    const bookDir = await plannerBook(stale);
    let captured: { contextPackage: ContextPackage; currentInstruction?: string } | undefined;
    const spy = PlannerAgent.prototype as unknown as { planChapterMemo: (input: typeof captured) => Promise<ChapterMemo> };
    const original = spy.planChapterMemo;
    spy.planChapterMemo = async (input) => {
      captured = input;
      return { chapter: 3, goal: "Plan chapter 3.", body: "Plan body.", threadRefs: [] } as ChapterMemo;
    };
    try {
      await new PlannerAgent({ client, model: "fixture", projectRoot: "." }).planChapter({ book: { ...EN_BOOK(1000), id: "story" }, bookDir, chapterNumber: 3 });
    } finally {
      spy.planChapterMemo = original;
    }
    if (!captured) throw new Error("planner was not called");
    return buildPlannerUserMessage({
      chapterNumber: 3, contextPackage: captured.contextPackage, currentInstruction: undefined,
      lengthBudget: { target: 1000, unit: "words" }, language: "en",
    });
  }

  beforeAll(async () => {
    message = await plannerMessage(false);
    staleMessage = await plannerMessage(true);
  });

  markedGateTest("G-3: the planner sees the book rules once", () => {
    const actual = { rules: count(message, "RULES-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ rules: 1 }));
  });
  markedGateTest("G-3: the planner sees the previous craft note once", () => {
    const actual = { craft: count(message, "CRAFT-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ craft: 1 }));
  });
  markedGateTest("G-3: the planner sees chapter 2's type once", () => {
    const actual = { type: count(message, "TYPE-TWO") };
    gateAssertions(() => expect(actual).toEqual({ type: 1 }));
  });
  markedGateTest("G-3: the planner sees chapter 2's mood once", () => {
    const actual = { mood: count(message, "MOOD-TWO") };
    gateAssertions(() => expect(actual).toEqual({ mood: 1 }));
  });
  gateTest("G-3: the planner sees the previous chapter's last paragraph once", () => {
    const actual = { last: count(message, "LAST-PARA-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ last: 1 }));
  });
  markedGateTest("G-3: the planner does not see the previous chapter's first paragraph", () => {
    const actual = { first: count(message, "FIRST-PARA-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ first: 0 }));
  });
  gateTest("G-3: a stale craft note is not shown", () => {
    const actual = { craft: count(staleMessage, "CRAFT-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ craft: 0 }));
  });
});

// Spec wording (Goal gate, G-4): "(a) Given a book with `story/book_rules.md` containing `RULES-MARKER`, `reviewChapterDraft` hands the auditor a context package with one `story/book_rules.md` entry holding `RULES-MARKER`. (b) A full audit's system prompt contains `craft-note` in English and in Chinese; a scoped re-review's does not. (c) When the model returns two `craft-note` findings, both with `repairScope: \"local\"` and assessment `issue`, the result holds one `craft-note` observation with assessment `observation` and no `repairScope`."
describe("narrative-audits gate, G-4", () => {
  const stubs: ModelStub[] = [];
  afterAll(async () => { await Promise.all(stubs.splice(0).map((stub) => stub.close())); });
  const noContext = { chapter: 3, selectedContext: [] as never[] };
  let pkg: ContextPackage | undefined;
  let reviewRequests: Array<{ messages: ReadonlyArray<{ role: string; content: unknown }> }>;
  let craft: Array<{ code: string; assessment: string; repairScope?: string }>;

  beforeAll(async () => {
    // (a)
    const bookDir = await tempRoot();
    await mkdir(join(bookDir, "story"), { recursive: true });
    await writeFile(join(bookDir, "story/book_rules.md"), "# Rules\nRULES-MARKER Keep the lamp lit.");
    await reviewChapterDraft({
      book: { genre: "general" }, bookDir, chapterNumber: 3, output: { content: "The keeper watched the harbour." },
      controlInput: { contextPackage: { chapter: 3, selectedContext: [] } }, lengthSpec: buildLengthSpec(9, "en"),
      initialUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      auditor: { auditChapter: async (_d, _c, _n, _g, options) => { pkg = options.contextPackage; return { observations: [], summary: "ok" } as never; } },
      assertNotEmpty: () => undefined, addUsage: (left) => left,
    });

    // (b)
    const stub = await startModelStub();
    stubs.push(stub);
    const root = await tempRoot();
    const seeded = await seedBookAtChapter3(root);
    stub.reviewFindings(null);
    const auditor = new ContinuityAuditor({ client: stubClient(stub), model: "fixture", projectRoot: root });
    await auditor.auditChapter(seeded.bookDir, CHAPTER_BODIES[2]!, 3, "general", { language: "en", contextPackage: noContext });
    await auditor.auditChapter(seeded.bookDir, CHAPTER_BODIES[2]!, 3, "general", { language: "zh", contextPackage: noContext });
    await auditor.auditChapter(seeded.bookDir, CHAPTER_BODIES[2]!, 3, "general", { language: "en", contextPackage: noContext, revision: { before: CHAPTER_BODIES[1]! } });
    reviewRequests = stub.requests.filter((r) => r.kind === "review" && r.newCall);

    // (c)
    const stubC = await startModelStub();
    stubs.push(stubC);
    const rootC = await tempRoot();
    const seededC = await seedBookAtChapter3(rootC);
    stubC.reviewFindings([{ code: "craft-note", assessment: "issue", repairScope: "local" }, { code: "craft-note-2", assessment: "issue", repairScope: "local" }]);
    const result = await new ContinuityAuditor({ client: stubClient(stubC), model: "fixture", projectRoot: rootC })
      .auditChapter(seededC.bookDir, CHAPTER_BODIES[2]!, 3, "general", { language: "en", contextPackage: noContext });
    craft = result.observations.filter((o) => o.code.startsWith("craft-note")) as typeof craft;
  });
  const sys = (i: number) => String(reviewRequests[i]!.messages[0]!.content);

  markedGateTest("G-4a: the auditor gets the book rules", () => {
    const actual = { rules: pkg!.selectedContext.filter((e) => e.source === "story/book_rules.md").map((e) => (e.excerpt ?? "").includes("RULES-MARKER")) };
    gateAssertions(() => expect(actual).toEqual({ rules: [true] }));
  });
  markedGateTest("G-4b: an en full audit asks for a craft note", () => {
    const actual = { craft: sys(0).includes("craft-note") };
    gateAssertions(() => expect(actual).toEqual({ craft: true }));
  });
  markedGateTest("G-4b: a zh full audit asks for a craft note", () => {
    const actual = { craft: sys(1).includes("craft-note") };
    gateAssertions(() => expect(actual).toEqual({ craft: true }));
  });
  gateTest("G-4b: a scoped re-review does not ask for one", () => {
    const actual = { craft: sys(2).includes("craft-note") };
    gateAssertions(() => expect(actual).toEqual({ craft: false }));
  });
  markedGateTest("G-4c: two craft findings fold to one craft-note", () => {
    const actual = { codes: craft.map((o) => o.code) };
    gateAssertions(() => expect(actual).toEqual({ codes: ["craft-note"] }));
  });
  markedGateTest("G-4c: it is an observation without repair scope", () => {
    const actual = { shape: craft.map((o) => ({ assessment: o.assessment, repairScope: o.repairScope ?? null })) };
    gateAssertions(() => expect(actual).toEqual({ shape: [{ assessment: "observation", repairScope: null }] }));
  });
});

// Spec wording (Goal gate, G-5): "Given a context package with a `story/style_guide.md` entry containing `STYLE-MARKER`, the length-repair request contains `STYLE-MARKER` and, for a book whose `story/book_rules.md` contains `RULES-MARKER`, `RULES-MARKER`."
describe("narrative-audits gate, G-5", () => {
  let repair: string;

  beforeAll(async () => {
    const root = await tempRoot();
    await writerBook(root, "# Rules\nRULES-MARKER Keep the lamp lit.");
    const { client, requests } = await scripted((tool) => tool === "submit_chapter_draft"
      ? { title: "Return", content: "word ".repeat(30).trim() }
      : tool === "submit_revised_chapter"
        ? { revisedContent: "Mara returns the borrowed key and waits beside the door." }
        : SETTLE_ARGS);
    await new WriterAgent({ client, model: "fixture", projectRoot: root }).writeChapter({
      book: EN_BOOK(10), bookDir: root, chapterNumber: 1, chapterIntent: "Return the key.",
      chapterMemo: { chapter: 1, goal: "Return the key.", body: "Mara returns the key.", threadRefs: [] },
      contextPackage: { chapter: 1, selectedContext: [{ source: "story/style_guide.md", reason: "User-approved style guidance for this Work.", excerpt: "STYLE-MARKER Plain words.", protection: "protected" }] },
      lengthSpec: buildLengthSpec(10, "en", { minChapterLength: 8, maxChapterLength: 12 }),
    });
    repair = JSON.stringify(requests.find((r) => r.tool === "submit_revised_chapter")!.messages);
  });

  markedGateTest("G-5: the length repair holds the style guide", () => {
    const actual = { style: repair.includes("STYLE-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ style: true }));
  });
  markedGateTest("G-5: the length repair holds the book rules", () => {
    const actual = { rules: repair.includes("RULES-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ rules: true }));
  });
});

// Spec wording (Goal gate, G-6): "Given book rules with no protagonist and prohibitions `[\"PROHIBIT-MARKER\"]`, the English and Chinese system prompts each contain `PROHIBIT-MARKER`; with a protagonist the output equals today's."
describe("narrative-audits gate, G-6", () => {
  const RULES = BookRulesSchema.parse({ version: "2", prohibitions: ["PROHIBIT-MARKER"], enableFullCastTracking: false, allowedDeviations: [] });
  const WITH_HERO = BookRulesSchema.parse({ ...RULES, protagonist: { name: "Mara", personalityLock: ["steady"], behavioralConstraints: ["keeps promises"] } });
  const book = (language: "zh" | "en"): BookConfig => ({ ...EN_BOOK(1000), id: "b1", title: "T", targetChapters: 10, language });

  markedGateTest("G-6: en prompt has prohibitions without a protagonist", () => {
    const actual = { has: buildWriterSystemPrompt(book("en"), RULES, "", "").includes("PROHIBIT-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ has: true }));
  });
  markedGateTest("G-6: zh prompt has prohibitions without a protagonist", () => {
    const actual = { has: buildWriterSystemPrompt(book("zh"), RULES, "", "").includes("PROHIBIT-MARKER") };
    gateAssertions(() => expect(actual).toEqual({ has: true }));
  });
  gateTest("G-6: en prompt with a protagonist is unchanged", () => {
    const actual = { prompt: buildWriterSystemPrompt(book("en"), WITH_HERO, "", "") };
    gateAssertions(() => expect(actual).toEqual({ prompt: HERO_EN }));
  });
  gateTest("G-6: zh prompt with a protagonist is unchanged", () => {
    const actual = { prompt: buildWriterSystemPrompt(book("zh"), WITH_HERO, "", "") };
    gateAssertions(() => expect(actual).toEqual({ prompt: HERO_ZH }));
  });
});
