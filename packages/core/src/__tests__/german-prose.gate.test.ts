import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArchitectAgent } from "../agents/architect.js";
import { createLLMClient } from "../llm/provider.js";
import type { BookConfig } from "../models/book.js";
import { StateManager } from "../state/manager.js";
import { countChapterLength } from "../utils/length-metrics.js";
import { proseLanguageName } from "../utils/prose-language.js";
import { fixtureToolCalls } from "./tool-call-fixtures.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";

const fetchWithProxyMock = vi.hoisted(() => vi.fn());

vi.mock("../utils/proxy-fetch.js", () => ({
  fetchWithProxy: (url: string, init: RequestInit) => fetchWithProxyMock(url, init),
}));

const DIRECTIVE_DE = "Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in German. Quote supplied text exactly as written; never translate a quotation. Keep supplied ids, codes, keys, subjects, predicates, tool names and field names exactly as given, and keep section headings, markers and delimiters that the requested output format specifies exactly as specified.";

type Message = { role: string; content: string };

const BOOK = {
  id: "gate-book", title: "Key", genre: "other", platform: "other", language: "en", proseLanguage: "de",
  status: "outlining", targetChapters: 3, chapterWordCount: 300, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
};

const VOLUME = { title: "Handover", sections: [{ firstChapter: 1, lastChapter: 3, direction: "Return the key." }] };

function submission(name: string): unknown {
  if (name === "submit_foundation_outline") return { storyFrame: "A lost key", volumes: [VOLUME] };
  if (name === "submit_foundation_details") {
    return { bookRules: "Keep the key", bookRulesData: { prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }, pendingHooks: [] };
  }
  if (name === "submit_foundation_cast_index") return { roles: [{ tier: "major", name: "Mara" }] };
  return { role_1_content: "A girl who finds the key." };
}

async function runFoundation(book: Record<string, unknown>): Promise<{ requests: Array<{ messages: Message[] }>; root: string }> {
  const root = await mkdtemp(join(tmpdir(), "inkos-german-gate-"));
  const bookDir = new StateManager(root).bookDir(String(book.id));
  await mkdir(bookDir, { recursive: true });
  await writeFile(join(bookDir, "book.json"), JSON.stringify(book), "utf-8");
  const requests: Array<{ messages: Message[] }> = [];
  fetchWithProxyMock.mockImplementation(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push({ messages: body.messages });
    const name = body.tools[0].function.name as string;
    return new Response(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: fixtureToolCalls(name, submission(name), name, body.messages) } }] }));
  });
  const transport = createLLMClient({ provider: "openai", service: "custom", configSource: "studio", baseUrl: "https://example.test/v1", model: "test-model", apiKey: "fixture", apiFormat: "chat", stream: false, temperature: 0, thinkingBudget: 0 });
  const client = { ...transport, _piModel: { ...transport._piModel!, maxTokens: 16384 } };
  await new ArchitectAgent({ client, model: "test-model", projectRoot: root, bookId: String(book.id) })
    .generateFoundation(book as unknown as BookConfig, "A girl finds a lost key.");
  return { requests, root };
}

describe("german prose goal gate, G-2", () => {
  const roots: string[] = [];
  beforeEach(() => { fetchWithProxyMock.mockReset(); });
  afterEach(async () => { await Promise.all(roots.splice(0).map(r => rm(r, { recursive: true, force: true }))); });

  async function german() {
    const run = await runFoundation(BOOK);
    roots.push(run.root);
    return run.requests;
  }
  const joined = (requests: Array<{ messages: Message[] }>) => requests.flatMap(r => r.messages.map(m => m.content)).join("\n");

  gateTest("G-2: every foundation request holds the directive", async () => {
    const requests = await german();
    const observed = requests.map(r => r.messages.some(m => m.role === "system" && m.content.includes(DIRECTIVE_DE)));
    gateAssertions(() => expect(observed).toEqual(requests.map(() => true)));
  });

  gateTest("G-2: the foundation sentences name German", async () => {
    const all = joined(await german());
    const observed = {
      override: all.includes("All submitted foundation content, character names, place names, and prose must be in German."),
      user: all.includes("Write everything in German."),
    };
    gateAssertions(() => expect(observed).toEqual({ override: true, user: true }));
  });

  gateTest("G-2: no foundation request says in English", async () => {
    const observed = { inEnglish: joined(await german()).includes("in English") };
    gateAssertions(() => expect(observed).toEqual({ inEnglish: false }));
  });

  it("the import foundation names the book's language", async () => {
    const root = await mkdtemp(join(tmpdir(), "inkos-german-import-"));
    roots.push(root);
    const bookDir = new StateManager(root).bookDir(BOOK.id);
    await mkdir(bookDir, { recursive: true });
    await writeFile(join(bookDir, "book.json"), JSON.stringify(BOOK), "utf-8");
    const requests: Array<{ messages: Message[] }> = [];
    fetchWithProxyMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      requests.push({ messages: body.messages });
      const name = body.tools[0].function.name as string;
      return new Response(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: fixtureToolCalls(name, submission(name), name, body.messages) } }] }));
    });
    const transport = createLLMClient({ provider: "openai", service: "custom", configSource: "studio", baseUrl: "https://example.test/v1", model: "test-model", apiKey: "fixture", apiFormat: "chat", stream: false, temperature: 0, thinkingBudget: 0 });
    const client = { ...transport, _piModel: { ...transport._piModel!, maxTokens: 16384 } };
    await new ArchitectAgent({ client, model: "test-model", projectRoot: root, bookId: BOOK.id })
      .generateFoundationFromImport(BOOK as unknown as BookConfig, "Chapter 1\nA girl finds a key.");
    const first = requests[0]!.messages;
    const system = first.filter(m => m.role === "system").map(m => m.content).join("\n");
    const user = first.filter(m => m.role === "user").map(m => m.content).join("\n");
    expect(system).toContain("ALL output MUST be written in German.");
    expect(user).toContain("Write everything in German.");
  });

  gateTest("G-2: English foundation requests are unchanged", async () => {
    const { proseLanguage: _drop, ...english } = BOOK;
    const run = await runFoundation(english);
    roots.push(run.root);
    const observed = JSON.parse(JSON.stringify(run.requests.map(r => r.messages)).split(run.root).join("<root>"));
    const url = new URL("./fixtures/german-prose-architect-en-messages.json", import.meta.url);
    const expected = JSON.parse(await readFile(url, "utf-8"));
    gateAssertions(() => expect(observed).toEqual(expected));
  });
});

describe("german prose goal gate, G-3", () => {
  gateTest("G-3: a German sentence counts 8 words", () => {
    const observed = { count: countChapterLength("Das Mädchen öffnete die Tür, größer als gedacht.", "en_words") };
    gateAssertions(() => expect(observed).toEqual({ count: 8 }));
  });

  gateTest("G-3: It's a café counts 3 words", () => {
    const observed = { count: countChapterLength("It's a café.", "en_words") };
    gateAssertions(() => expect(observed).toEqual({ count: 3 }));
  });
});

describe("german prose goal gate, G-4 (core part)", () => {
  gateTest("G-4: de is German", () => {
    const observed = { name: proseLanguageName("de") };
    gateAssertions(() => expect(observed).toEqual({ name: "German" }));
  });

  gateTest("G-4: fr is French", () => {
    const observed = { name: proseLanguageName("fr") };
    gateAssertions(() => expect(observed).toEqual({ name: "French" }));
  });

  gateTest("G-4: a nonsense code has no name", () => {
    const observed = { name: proseLanguageName("xx-nonsense!") };
    gateAssertions(() => expect(observed).toEqual({ name: undefined }));
  });
});
