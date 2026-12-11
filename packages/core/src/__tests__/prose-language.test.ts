import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProseLanguageName, prepareWorkerMessages } from "../agents/base.js";
import { BookConfigSchema } from "../models/book.js";
import { createWorkManifest, saveWorkManifest } from "../harness/work-store.js";
import { StateManager } from "../state/manager.js";
import { compileStyleGuide } from "../agents/style-guide.js";
import { PipelineRunner } from "../pipeline/runner.js";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { createLLMClient } from "../llm/provider.js";
import type { LLMClient, LLMMessage } from "../llm/provider.js";
import {
  outputLanguageDirective, proseLanguageName, proseLanguageScriptSupported, targetLanguageName,
} from "../utils/prose-language.js";

const DIRECTIVE_DE = "Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in German. Quote supplied text exactly as written; never translate a quotation. Keep supplied ids, codes, keys, subjects, predicates, tool names and field names exactly as given, and keep section headings, markers and delimiters that the requested output format specifies exactly as specified.";

const NOW = "2026-01-01T00:00:00.000Z";

function bookJson(id: string, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    id, title: "T", genre: "other", platform: "other", status: "active", targetChapters: 3,
    chapterWordCount: 300, language: "en", createdAt: NOW, updatedAt: NOW, ...extra,
  };
}

describe("prose language module", () => {
  it("outputLanguageDirective(German) is the directive text", () => {
    expect(outputLanguageDirective("German")).toBe(DIRECTIVE_DE);
  });

  it("proseLanguageName names valid codes", () => {
    expect(proseLanguageName("de")).toBe("German");
    expect(proseLanguageName("xx-nonsense!")).toBeUndefined();
  });

  it("proseLanguageScriptSupported refuses scripts without word spacing", () => {
    for (const code of ["de", "fr", "ru"]) expect(proseLanguageScriptSupported(code)).toBe(true);
    for (const code of ["zh", "zh-TW", "ja", "ko", "th"]) expect(proseLanguageScriptSupported(code)).toBe(false);
  });

  it("targetLanguageName follows the book", () => {
    expect(targetLanguageName({ language: "en" })).toBe("English");
    expect(targetLanguageName({ language: "zh" })).toBe("Chinese");
    expect(targetLanguageName({ language: "en", proseLanguage: "de" })).toBe("German");
    expect(() => targetLanguageName({ language: "en", proseLanguage: "xx" })).toThrow("Unknown prose language code xx in book.json");
  });
});

describe("prose language in the worker messages", () => {
  let root: string;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "inkos-prose-language-")); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  async function writeBook(id: string, extra: Record<string, unknown>): Promise<void> {
    const dir = new StateManager(root).bookDir(id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "book.json"), JSON.stringify(bookJson(id, extra)), "utf-8");
  }

  it("loadProseLanguageName reads book.json", async () => {
    await writeBook("de-book", { proseLanguage: "de" });
    await writeBook("zh-de", { language: "zh", proseLanguage: "de" });
    await writeBook("en-book", {});
    expect(await loadProseLanguageName({ projectRoot: root })).toBeUndefined();
    expect(await loadProseLanguageName({ projectRoot: root, bookId: "missing" })).toBeUndefined();
    expect(await loadProseLanguageName({ projectRoot: root, bookId: "en-book" })).toBeUndefined();
    expect(await loadProseLanguageName({ projectRoot: root, bookId: "de-book" })).toBe("German");
    await expect(loadProseLanguageName({ projectRoot: root, bookId: "zh-de" })).rejects.toThrow("prose language needs an English-based book");
  });

  it("BookConfigSchema.strip keeps proseLanguage", () => {
    const parsed = BookConfigSchema.strip().parse(bookJson("b", { proseLanguage: "de" }));
    expect(parsed.proseLanguage).toBe("de");
  });

  const plain = { defaults: { maxTokens: 1024 } } as unknown as LLMClient;
  const windowed = { defaults: { maxTokens: 1024 }, _piModel: { contextWindow: 200_000 } } as unknown as LLMClient;
  const sysA: LLMMessage = { role: "system", content: "A" };
  const sysB: LLMMessage = { role: "system", content: "B" };
  const user: LLMMessage = { role: "user", content: "U" };
  const directive: LLMMessage = { role: "system", content: DIRECTIVE_DE };

  for (const [label, client] of [["no window", plain], ["window", windowed]] as const) {
    it(`inserts the directive after the leading system messages (${label})`, async () => {
      await writeBook("de-book", { proseLanguage: "de" });
      const context = { client, projectRoot: root, bookId: "de-book" };
      const withSystems = await prepareWorkerMessages(context, [sysA, sysB, user], undefined, "worker", false);
      expect(withSystems.map((m) => m.content)).toEqual(["A", "B", DIRECTIVE_DE, "U"]);
      const userOnly = await prepareWorkerMessages(context, [user], undefined, "worker", false);
      expect(userOnly).toEqual([directive, user]);
    });

    it(`leaves zh books and missing book.json unchanged (${label})`, async () => {
      await writeBook("zh-book", { language: "zh" });
      const input = [sysA, user];
      const base = await prepareWorkerMessages({ client, projectRoot: root }, input, undefined, "worker", false);
      expect(await prepareWorkerMessages({ client, projectRoot: root, bookId: "zh-book" }, input, undefined, "worker", false)).toEqual(base);
      expect(await prepareWorkerMessages({ client, projectRoot: root, bookId: "missing" }, input, undefined, "worker", false)).toEqual(base);
    });
  }

  it("the current-work fragment names the prose language", async () => {
    await writeBook("de-book", { proseLanguage: "de" });
    await writeBook("en-book", {});
    for (const id of ["de-book", "en-book"]) {
      await saveWorkManifest(root, createWorkManifest({ id, title: "T", profileId: "longform-novel", language: "en" }));
    }
    // The work fragment is part of the recipe only with professional guidance on.
    const de = await prepareWorkerMessages({ client: windowed, projectRoot: root, bookId: "de-book" }, [user]);
    const en = await prepareWorkerMessages({ client: windowed, projectRoot: root, bookId: "en-book" }, [user]);
    expect(de.some((m) => m.content.includes('"language":"en","proseLanguage":"de"'))).toBe(true);
    expect(de.filter((m) => m.content === DIRECTIVE_DE)).toHaveLength(1);
    const work = en.find((m) => m.content.includes('"workId":"en-book"'));
    expect(work).toBeDefined();
    expect(work!.content).not.toContain("proseLanguage");
  });
});

describe("prose language in the state validator", () => {
  let root: string;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "inkos-prose-validator-")); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it("the state validator answers in the book's language", async () => {
    const state = new StateManager(root);
    for (const [id, extra] of [["de-book", { proseLanguage: "de" }], ["en-book", {}]] as const) {
      const dir = state.bookDir(id);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "book.json"), JSON.stringify(bookJson(id, extra)), "utf-8");
    }
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push(body);
      const name = body.tools[0].function.name;
      const args = name === "submit_state_validation" && body.tools[0].function.parameters.properties.correctionIds
        ? { correctionIds: [], observations: "" }
        : { reconciliationRequired: false, reportMarkdown: "" };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: `call-${requests.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      const snapshot = {
        currentState: { chapter: 1, facts: [] },
        hooks: { hooks: [] },
      } as never;
      const system = (i: number) => requests[i]!.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      for (const [bookId, sentence, other] of [["de-book", "Respond in German.", "Respond in English."], ["en-book", "Respond in English.", "Respond in German."]] as const) {
        const agent = new StateValidatorAgent({ client, model: "fixture", projectRoot: root, bookId });
        const before = requests.length;
        await agent.validate("Mara waits.", 1, "state", "state", "hooks", "hooks", "en", { storyFrame: "frame" });
        await agent.validate("Mara waits.", 1, "state", "state", "hooks", "hooks", "en", { projection: { previous: snapshot, proposed: snapshot } });
        expect(requests.length - before).toBe(2);
        for (const i of [before, before + 1]) {
          expect(system(i)).toContain(sentence);
          expect(system(i)).not.toContain(other);
        }
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  }, 15000);
});

describe("style import follows the prose language", () => {
  let root: string;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "inkos-prose-style-")); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  async function withClient<T>(run: (client: LLMClient, requests: Array<{ messages: Array<{ role: string; content: string }> }>) => Promise<T>): Promise<T> {
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      requests.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "# Style guide\n\n- short sentences" } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      return await run(client, requests);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  }

  const system = (r: { messages: Array<{ role: string; content: string }> }) => r.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");

  it("style guide compile sends the directive first, only with a prose language", async () => {
    await withClient(async (client, requests) => {
      const base = { client, model: "fixture", projectRoot: root, referenceText: "Es regnete.", language: "en" as const };
      await compileStyleGuide(base);
      await compileStyleGuide({ ...base, proseLanguage: "de" });
      await compileStyleGuide(base);
      expect(requests[0]!.messages).toEqual(requests[2]!.messages);
      expect(system(requests[0]!)).not.toContain("Output language:");
      expect(system(requests[1]!).startsWith(DIRECTIVE_DE)).toBe(true);
      await expect(compileStyleGuide({ ...base, proseLanguage: "xx" })).rejects.toThrow("Unknown prose language code xx in book.json");
    });
  }, 15000);

  it("style guide generation in the runner uses the book's prose language", async () => {
    await withClient(async (client, requests) => {
      const state = new StateManager(root);
      for (const [id, extra] of [["de-book", { proseLanguage: "de" }], ["en-book", {}]] as const) {
        const dir = state.bookDir(id);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "book.json"), JSON.stringify(bookJson(id, extra)), "utf-8");
        await saveWorkManifest(root, createWorkManifest({ id, title: "T", profileId: "longform-novel", language: "en" }));
      }
      const runner = new PipelineRunner({ client, model: "fixture", projectRoot: root });
      await runner.generateStyleGuide("de-book", "Es regnete.");
      await runner.generateStyleGuide("en-book", "Es regnete.");
      expect(system(requests[0]!).startsWith(DIRECTIVE_DE)).toBe(true);
      expect(system(requests[1]!)).not.toContain("Output language:");
    });
  }, 15000);
});
