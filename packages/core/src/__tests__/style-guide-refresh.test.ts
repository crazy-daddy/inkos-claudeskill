// Task 4: style guide refresh from named chapters, and the backup before every replace (spec D-6..D-9, D-14).
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { outputLanguageDirective } from "../utils/prose-language.js";
import { StateManager } from "../state/manager.js";
import { PipelineRunner } from "../pipeline/runner.js";
import type { Logger } from "../utils/logger.js";
import { BOOK_ID, seedBookAtChapter3, startModelStub, stubClient, type ModelStub } from "./helpers/state-flag-book.js";

const HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"];
const GUIDE_OK = [
  "# Style guide",
  "",
  ...HEADINGS.slice(0, 6).flatMap((h) => [`## ${h}`, "", `A plain line for ${h}.`, ""]),
  "## Exemplars",
  "",
  "> The keeper trimmed the wick.",
  "",
].join("\n");
const LONG = `${GUIDE_OK}\n${"word ".repeat(1250)}`;

const roots: string[] = [];
const stubs: ModelStub[] = [];
const warnings: string[] = [];
const logger: Logger = {
  debug: () => undefined, info: () => undefined, error: () => undefined,
  warn: (msg) => { warnings.push(msg); },
  child: () => logger,
};

async function setup(styleGuide?: string): Promise<{ root: string; stub: ModelStub; runner: PipelineRunner; guidePath: string }> {
  const root = await mkdtemp(join(tmpdir(), "inkos-style-guide-refresh-"));
  roots.push(root);
  const stub = await startModelStub();
  stubs.push(stub);
  const { bookDir } = await seedBookAtChapter3(root, styleGuide === undefined ? undefined : { styleGuide });
  const runner = new PipelineRunner({ projectRoot: root, client: stubClient(stub), model: "fixture", logger });
  return { root, stub, runner, guidePath: join(bookDir, "story", "style_guide.md") };
}
const texts = (stub: ModelStub) => stub.requests.filter((r) => r.tool === "text");
const backupsOf = (root: string) => readdir(join(root, ".inkos", "style-guide-backups", BOOK_ID)).catch(() => [] as string[]);

afterEach(() => { warnings.length = 0; });
afterAll(async () => {
  await Promise.all(stubs.splice(0).map((stub) => stub.close()));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("style guide refresh", () => {
  it("saves a guide for a book with none, with no backup", async () => {
    const { root, stub, runner, guidePath } = await setup();
    stub.scriptText([GUIDE_OK]);
    const result = await runner.refreshStyleGuide(BOOK_ID, [1, 2, 3]);
    expect(result.backupPath).toBeUndefined();
    expect(result.guide).toBe(GUIDE_OK.trim());
    expect((await readFile(guidePath, "utf8")).trim()).toBe(GUIDE_OK.trim());
    expect(await backupsOf(root)).toEqual([]);
  });

  it("refreshes in the book's prose language", async () => {
    const { root, stub, runner } = await setup("OLD-GUIDE-MARKER");
    const state = new StateManager(root);
    await state.saveBookConfig(BOOK_ID, { ...(await state.loadBookConfig(BOOK_ID)), proseLanguage: "de" });
    stub.scriptText([GUIDE_OK]);
    await runner.refreshStyleGuide(BOOK_ID, [1, 2, 3]);
    expect(JSON.stringify(texts(stub)[0]!.messages)).toContain(JSON.stringify(outputLanguageDirective("German")).slice(1, -1));
  });

  it("rejects more than eight chapters before any model call", async () => {
    const { stub, runner } = await setup();
    await expect(runner.refreshStyleGuide(BOOK_ID, [1, 2, 3, 4, 5, 6, 7, 8, 9]))
      .rejects.toMatchObject({ code: "STYLE_GUIDE_CHAPTERS_TOO_MANY" });
    expect(texts(stub)).toHaveLength(0);
  });

  it("rejects chapters that do not exist and names them", async () => {
    const { stub, runner } = await setup();
    const error = await runner.refreshStyleGuide(BOOK_ID, [2, 9]).catch((e: unknown) => e as Error & { code?: string });
    expect(error).toMatchObject({ code: "STYLE_GUIDE_CHAPTERS_MISSING" });
    expect((error as Error).message).toContain("9");
    expect(texts(stub)).toHaveLength(0);
  });

  it("saves a guide over the cap and warns with the count", async () => {
    const { stub, runner, guidePath } = await setup();
    stub.scriptText([LONG, LONG]);
    await runner.refreshStyleGuide(BOOK_ID, [1, 2]);
    expect(await readFile(guidePath, "utf8")).toContain("## Rhythm");
    const warned = warnings.filter((w) => w.includes("1200"));
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/style guide is \d+ words, over the 1200-word cap; saved anyway\./);
  });

  it("backs up the old guide before a refresh and writes nothing when composing fails", async () => {
    const { root, stub, runner, guidePath } = await setup("OLD-GUIDE-MARKER");
    stub.scriptText(["no headings", "no headings"]);
    await expect(runner.refreshStyleGuide(BOOK_ID, [1])).rejects.toMatchObject({ code: "STYLE_GUIDE_SHAPE" });
    expect(await backupsOf(root)).toEqual([]);
    expect(await readFile(guidePath, "utf8")).toBe("OLD-GUIDE-MARKER");
  });

  it("rejects and writes nothing when the current guide cannot be read for a reason other than a missing file", async () => {
    const { root, stub, runner, guidePath } = await setup();
    await rm(guidePath, { force: true });
    await mkdir(guidePath);
    stub.scriptText([GUIDE_OK]);
    await expect(runner.refreshStyleGuide(BOOK_ID, [1])).rejects.toMatchObject({ code: "EISDIR" });
    expect(await backupsOf(root)).toEqual([]);
    expect((await stat(guidePath)).isDirectory()).toBe(true);
  });

  it("generateStyleGuide backs up the old guide, then saves the new one", async () => {
    const { root, stub, runner, guidePath } = await setup("OLD-GUIDE-MARKER");
    stub.scriptText(["# Imported guide\n\nNEW-GUIDE-MARKER"]);
    await runner.generateStyleGuide(BOOK_ID, "Some reference prose.", "ref");
    const names = await backupsOf(root);
    expect(names).toHaveLength(1);
    expect(await readFile(join(root, ".inkos", "style-guide-backups", BOOK_ID, names[0]!), "utf8")).toBe("OLD-GUIDE-MARKER");
    expect(await readFile(guidePath, "utf8")).toContain("NEW-GUIDE-MARKER");
  });

  it("generateStyleGuide rejects with EISDIR and creates no backup directory when the current guide is a directory", async () => {
    const { root, stub, runner, guidePath } = await setup();
    await rm(guidePath, { force: true });
    await mkdir(guidePath);
    stub.scriptText(["# Imported guide\n\nNEW-GUIDE-MARKER"]);
    await expect(runner.generateStyleGuide(BOOK_ID, "Some reference prose.", "ref")).rejects.toMatchObject({ code: "EISDIR" });
    await expect(stat(join(root, ".inkos", "style-guide-backups", BOOK_ID))).rejects.toMatchObject({ code: "ENOENT" });
    expect((await stat(guidePath)).isDirectory()).toBe(true);
  });
});
