// Task 3: a style guide is composed when a book is created (spec D-3, D-4, D-5, D-2 caller warning).
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ArchitectAgent, type ArchitectOutput } from "../agents/architect.js";
import type { BookConfig } from "../models/book.js";
import { BookRulesSchema } from "../models/book-rules.js";
import { PipelineRunner } from "../pipeline/runner.js";
import { outputLanguageDirective } from "../utils/prose-language.js";
import { StateManager } from "../state/manager.js";
import type { Logger } from "../utils/logger.js";
import { startModelStub, stubClient, type ModelStub } from "./helpers/state-flag-book.js";

const HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"];
const GUIDE_OK = [
  "# Style guide",
  "",
  ...HEADINGS.slice(0, 6).flatMap((h) => [`## ${h}`, "", `A plain line for ${h}.`, ""]),
  "## Exemplars (provisional)",
  "",
  "> The keeper trimmed the wick.",
  "",
].join("\n");
const NOW = "2026-12-11T00:00:00.000Z";
const book = (id: string): BookConfig => ({
  id, title: id, genre: "general", platform: "other", status: "outlining", language: "en", targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW,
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
const warnings: string[] = [];
const logger: Logger = {
  debug: () => undefined, info: () => undefined, error: () => undefined,
  warn: (msg) => { warnings.push(msg); },
  child: () => logger,
};

async function setup(): Promise<{ root: string; stub: ModelStub; runner: PipelineRunner; state: StateManager }> {
  const root = await mkdtemp(join(tmpdir(), "inkos-style-guide-create-"));
  roots.push(root);
  const stub = await startModelStub();
  stubs.push(stub);
  const runner = new PipelineRunner({ projectRoot: root, client: stubClient(stub), model: "fixture", logger });
  return { root, stub, runner, state: new StateManager(root) };
}
const guideOf = (state: StateManager, id: string) =>
  readFile(join(state.bookDir(id), "story", "style_guide.md"), "utf8").catch(() => "");
const texts = (stub: ModelStub) => stub.requests.filter((r) => r.tool === "text");
const LONG = `${GUIDE_OK}\n${"word ".repeat(1250)}`;

beforeAll(() => {
  vi.spyOn(ArchitectAgent.prototype, "generateFoundation").mockResolvedValue(FOUNDATION);
});
afterEach(() => { warnings.length = 0; });
afterAll(async () => {
  vi.restoreAllMocks();
  await Promise.all(stubs.splice(0).map((stub) => stub.close()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("style guide at book creation", () => {
  it("saves a guide still over the cap after the retry and warns with the count and the cap", async () => {
    const { stub, runner, state } = await setup();
    stub.scriptText([LONG, LONG]);
    await runner.initBook(book("over"));
    expect(await guideOf(state, "over")).toContain("## Rhythm");
    const warned = warnings.filter((w) => w.includes("1200"));
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/style guide is \d+ words, over the 1200-word cap; saved anyway\./);
  });

  it("composes the guide in the book's prose language", async () => {
    const { stub, runner } = await setup();
    stub.scriptText([GUIDE_OK]);
    await runner.initBook({ ...book("beacon-de"), proseLanguage: "de" }, { externalContext: "BRIEF-MARKER x" });
    expect(texts(stub).map((r) => JSON.stringify(r.messages)).join("\n")).toContain(JSON.stringify(outputLanguageDirective("German")).slice(1, -1));
  });

  it("leaves an existing guide alone and makes no style-guide request", async () => {
    const { stub, runner, state } = await setup();
    const b = book("kept");
    await runner.prepareDraftBook(b);
    await mkdir(join(state.bookDir("kept"), "story"), { recursive: true });
    await writeFile(join(state.bookDir("kept"), "story", "style_guide.md"), "KEEP", "utf8");
    await runner.initBook(b);
    expect(texts(stub)).toHaveLength(0);
    expect(await guideOf(state, "kept")).toBe("KEEP");
  });

  it("creates the book without a guide when composition fails, and warns", async () => {
    const { stub, runner, state } = await setup();
    stub.scriptText(["no headings", "no headings"]);
    await runner.initBook(book("failed"));
    expect(await state.isCompleteBookDirectory(state.bookDir("failed"))).toBe(true);
    expect(await guideOf(state, "failed")).toBe("");
    expect(warnings.filter((w) => w.includes("inkos style refresh"))).toHaveLength(1);
  });

  it.each(["CLAUDE_CODE_USAGE_LIMIT", "CLAUDE_CODE_NOT_SUBSCRIPTION"])("rethrows %s", async (code) => {
    const { runner } = await setup();
    const error = Object.assign(new Error(`${code}: x`), { code });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(error);
    try {
      await expect(runner.initBook(book(`stop-${code.toLowerCase()}`))).rejects.toMatchObject({ message: expect.stringContaining(code) });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("skipStyleGuide writes no guide and makes no request", async () => {
    const { stub, runner, state } = await setup();
    await runner.initBook(book("skipped"), { skipStyleGuide: true });
    expect(texts(stub)).toHaveLength(0);
    expect(await guideOf(state, "skipped")).toBe("");
  });
});

describe("style guide on draft recovery", () => {
  async function recover(id: string, files: Record<string, string>, script: string[]) {
    const { stub, runner, state } = await setup();
    await runner.prepareDraftBook(book(id));
    await mkdir(join(state.bookDir(id), "story"), { recursive: true });
    for (const [name, text] of Object.entries(files)) await writeFile(join(state.bookDir(id), "story", name), text, "utf8");
    stub.scriptText(script);
    await runner.reviseFoundation(id, "Complete the preserved draft.");
    return { stub, state };
  }

  it("composes a guide for a plain draft with every outline heading", async () => {
    const { stub, state } = await recover("rec-plain", {}, [GUIDE_OK]);
    const guide = await guideOf(state, "rec-plain");
    for (const h of HEADINGS) expect(guide).toContain(`## ${h}`);
    expect(texts(stub)).toHaveLength(1);
  });

  it("leaves an existing guide alone", async () => {
    const { stub, state } = await recover("rec-kept", { "style_guide.md": "KEEP" }, [GUIDE_OK]);
    expect(texts(stub)).toHaveLength(0);
    expect(await guideOf(state, "rec-kept")).toBe("KEEP");
  });

  it.each(["parent_canon.md", "fanfic_canon.md"])("makes no guide for a draft with %s", async (name) => {
    const { stub, state } = await recover(`rec-${name.slice(0, 6)}`, { [name]: "Canon text." }, [GUIDE_OK]);
    expect(texts(stub)).toHaveLength(0);
    expect(await guideOf(state, `rec-${name.slice(0, 6)}`)).toBe("");
  });

  it("makes only the imitation reference call for a draft with imitation_reference.md", async () => {
    const { stub } = await recover("rec-imit", { "imitation_reference.md": "A short reference passage." }, [GUIDE_OK]);
    expect(texts(stub)).toHaveLength(1);
  });

  it("completes without a guide when composition fails, and warns", async () => {
    const { state } = await recover("rec-fail", {}, ["no headings", "no headings"]);
    expect(await state.isCompleteBookDirectory(state.bookDir("rec-fail"))).toBe(true);
    expect(await guideOf(state, "rec-fail")).toBe("");
    expect(warnings.filter((w) => w.includes("inkos style refresh"))).toHaveLength(1);
  });
});
