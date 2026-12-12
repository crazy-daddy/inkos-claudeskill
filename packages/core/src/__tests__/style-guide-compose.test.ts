import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { composeStyleGuide, unquotedExemplars } from "../agents/style-guide.js";
import { outputLanguageDirective } from "../utils/prose-language.js";
import { startModelStub, stubClient, type ModelStub } from "./helpers/state-flag-book.js";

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
const NO_RHYTHM = GUIDE_OK.replace("## Rhythm", "## Pace");
const CHAPTERS = "## Chapter 2\n\nThe keeper trimmed the wick.";
const UNQUOTED = GUIDE_OK.replace("> The keeper trimmed the wick.", "The keeper trimmed the wick.");
const FOUNDATION = { kind: "foundation", foundation: "FOUNDATION-MARKER a lighthouse." } as const;

const roots: string[] = [];
let stub: ModelStub;
let root: string;

beforeEach(async () => {
  stub = await startModelStub();
  root = await mkdtemp(join(tmpdir(), "style-compose-"));
  roots.push(root);
});
afterEach(async () => { await stub.close(); });
afterAll(async () => { await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))); });

const base = () => ({ client: stubClient(stub), model: "fixture", projectRoot: root, language: "en" as const });
const texts = () => stub.requests.filter((r) => r.tool === "text");
const textOf = (r: { messages: unknown }) => JSON.stringify(r.messages);
const extra = (n: number) => `${GUIDE_OK}\n${"word ".repeat(n)}\n`;

describe("composeStyleGuide", () => {
  it("foundation mode returns a valid reply", async () => {
    stub.scriptText([GUIDE_OK]);
    const result = await composeStyleGuide({ ...base(), source: FOUNDATION });
    expect(result).toEqual({ guide: GUIDE_OK.trim(), overCap: false });
    expect(texts()).toHaveLength(1);
    const req = textOf(texts()[0]!);
    for (const marker of [OUTLINE_LINE, "provisional", "1200", "FOUNDATION-MARKER"]) expect(req).toContain(marker);
  });

  it("retries once on a missing heading", async () => {
    stub.scriptText([NO_RHYTHM, GUIDE_OK]);
    const result = await composeStyleGuide({ ...base(), source: FOUNDATION });
    expect(result.guide).toBe(GUIDE_OK.trim());
    expect(texts()).toHaveLength(2);
    const last = texts()[1]!.messages.filter((m) => m.role === "user").at(-1);
    expect(String(last?.content)).toContain("## Rhythm");
  });

  it("names the shape and the quote problems together in one retry", async () => {
    stub.scriptText([NO_RHYTHM.replace("> The keeper trimmed the wick.", "> Never written."), GUIDE_OK]);
    await composeStyleGuide({ ...base(), source: { kind: "chapters", chapters: CHAPTERS } });
    const last = String(texts()[1]!.messages.filter((m) => m.role === "user").at(-1)?.content);
    expect(last).toContain("## Rhythm");
    expect(last).toContain("Never written.");
  });

  it("rejects STYLE_GUIDE_SHAPE after the retry", async () => {
    stub.scriptText([NO_RHYTHM, NO_RHYTHM]);
    await expect(composeStyleGuide({ ...base(), source: FOUNDATION })).rejects.toMatchObject({ code: "STYLE_GUIDE_SHAPE" });
    expect(texts()).toHaveLength(2);
  });

  it("chapters mode accepts a quoted exemplar and sends chapters and current guide", async () => {
    stub.scriptText([GUIDE_OK]);
    await composeStyleGuide({ ...base(), source: { kind: "chapters", chapters: CHAPTERS, currentGuide: "OLD" } });
    const req = textOf(texts()[0]!);
    expect(req).toContain("The keeper trimmed the wick.");
    expect(req).toContain("OLD");
  });

  it("chapters mode accepts the provisional exemplar heading", async () => {
    stub.scriptText([GUIDE_OK]);
    await expect(composeStyleGuide({ ...base(), source: { kind: "chapters", chapters: CHAPTERS } })).resolves.toMatchObject({ overCap: false });
  });

  it("rejects STYLE_GUIDE_EXEMPLAR_UNQUOTED when unquoted twice", async () => {
    stub.scriptText([UNQUOTED, UNQUOTED]);
    await expect(composeStyleGuide({ ...base(), source: { kind: "chapters", chapters: CHAPTERS } }))
      .rejects.toMatchObject({ code: "STYLE_GUIDE_EXEMPLAR_UNQUOTED" });
    expect(texts()).toHaveLength(2);
  });

  it("flags overCap after the retry (en words)", async () => {
    stub.scriptText([extra(1250), extra(1250)]);
    const result = await composeStyleGuide({ ...base(), source: FOUNDATION });
    expect(result.overCap).toBe(true);
    expect(texts()).toHaveLength(2);
    expect(textOf(texts()[1]!)).toContain("1200");
  });

  it("flags overCap after the retry (zh chars)", async () => {
    const long = `${GUIDE_OK}\n${"字".repeat(2100)}\n`;
    stub.scriptText([long, long]);
    const result = await composeStyleGuide({ ...base(), language: "zh", source: FOUNDATION });
    expect(result.overCap).toBe(true);
    expect(texts()).toHaveLength(2);
  });
});

describe("composeStyleGuide prose language", () => {
  it("puts the German directive once into the foundation request", async () => {
    stub.scriptText([GUIDE_OK]);
    await composeStyleGuide({ ...base(), proseLanguage: "de", source: FOUNDATION });
    expect(texts()).toHaveLength(1);
    const req = textOf(texts()[0]!);
    expect(req.split(JSON.stringify(outputLanguageDirective("German")).slice(1, -1))).toHaveLength(2);
    expect(req).toContain(OUTLINE_LINE);
  });

  it("rejects an unknown prose language code before any request", async () => {
    await expect(composeStyleGuide({ ...base(), proseLanguage: "xx-nonsense!", source: FOUNDATION }))
      .rejects.toThrow("Unknown prose language code xx-nonsense! in book.json");
    expect(texts()).toHaveLength(0);
  });

  it("sends no directive without a prose language", async () => {
    stub.scriptText([GUIDE_OK]);
    await composeStyleGuide({ ...base(), source: FOUNDATION });
    for (const r of texts()) expect(textOf(r)).not.toContain("Output language:");
  });
});

describe("unquotedExemplars", () => {
  const guideWith = (quote: string) => `${GUIDE_OK.split("## Exemplars")[0]}## Exemplars\n\n${quote}\n`;

  it("normalises quotes, dashes, ellipses, emphasis and whitespace on both sides", () => {
    const chapters = "She said \"wait\" - then\nit's  over... *really*.";
    expect(unquotedExemplars(guideWith("> She said “wait” — then it’s over… _really_."), chapters)).toEqual([]);
    expect(unquotedExemplars(guideWith("> She said “wait” – then it’s over… really."), chapters)).toEqual([]);
  });

  it("checks each paragraph of a blockquote on its own", () => {
    const quote = "> The keeper trimmed the wick.\n>\n> Nobody wrote this line.";
    expect(unquotedExemplars(guideWith(quote), CHAPTERS)).toEqual(["Nobody wrote this line."]);
  });

  it("does not accept the chapter headers as a quote", () => {
    expect(unquotedExemplars(guideWith("> Chapter 2"), CHAPTERS)).toEqual(["Chapter 2"]);
  });

  it("does not accept a quote that spans a chapter boundary", () => {
    const chapters = "## Chapter 1\n\nThe door closed at last.\n\n## Chapter 2\n\nMorning came slowly.";
    expect(unquotedExemplars(guideWith("> at last. Morning came"), chapters)).toEqual(["at last. Morning came"]);
    expect(unquotedExemplars(guideWith("> Morning came slowly."), chapters)).toEqual([]);
  });

  it("treats guillemets as quotes", () => {
    expect(unquotedExemplars("## Exemplars\n\n> \"Trim it\", said the keeper. 'Now.'\n", "»Trim it«, said the keeper. ‹Now.›")).toEqual([]);
  });

  it("treats low-9 and high-reversed double quotes as quotes", () => {
    expect(unquotedExemplars("## Exemplars\n\n> \"Trim it,\" said the keeper.\n", "„Trim it,“ said the keeper.")).toEqual([]);
  });

  it("returns a marker when there is no blockquote", () => {
    expect(unquotedExemplars(UNQUOTED, CHAPTERS)).toEqual(["(no exemplar)"]);
  });
});
