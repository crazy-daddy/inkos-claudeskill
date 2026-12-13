import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WriterAgent } from "../agents/writer.js";
import { createLLMClient } from "../llm/provider.js";
import type { BookConfig } from "../models/book.js";
import { createInitialRuntimeState } from "../state/runtime-state-store.js";
import { buildLengthSpec } from "../utils/length-metrics.js";

const NOW = "2026-12-13T00:00:00.000Z";
const ZH_BOOK: BookConfig = {
  id: "story", title: "Story", genre: "general", platform: "other", status: "active", targetChapters: 3, chapterWordCount: 10, language: "zh", createdAt: NOW, updatedAt: NOW,
};
const PARAS = Array.from({ length: 30 }, (_, i) =>
  `${i === 0 ? "首段标记" : i === 29 ? "末段标记" : ""}${"字".repeat(i === 0 || i === 29 ? 46 : 50)}`);
const SETTLE_ARGS = {
  postSettlement: "钥匙已归还。", changeIds: [], title: "归还", characters: "Mara", events: "钥匙已归还。",
  stateChanges: "", hookActivity: "", mood: "calm", chapterType: "resolution",
};
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("writer previous-chapter tail", () => {
  let root: string;
  let closeServer: () => Promise<void>;
  let draftUser: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "inkos-writer-tail-"));
    await mkdir(join(root, "story"), { recursive: true });
    await writeFile(join(root, "story/book_rules.json"), JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }));
    await writeFile(join(root, "story/book_rules.md"), "# Rules\nKeep facts.");
    await createInitialRuntimeState({ bookDir: root, language: "zh" });
    const manifestPath = join(root, "story/state/manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    await writeFile(manifestPath, JSON.stringify({ ...manifest, lastAppliedChapter: 1 }, null, 2));
    await mkdir(join(root, "chapters"), { recursive: true });
    await writeFile(join(root, "chapters/0001_一.md"), `# 第1章 一\n\n${PARAS.join("\n\n")}\n`);

    const requests: Array<{ tool: string; messages: Array<{ role: string; content: unknown }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
      const body = JSON.parse(Buffer.concat(chunks).toString()) as { messages: typeof requests[number]["messages"]; tools: Array<{ function: { name: string } }> };
      const name = body.tools[0]!.function.name;
      requests.push({ tool: name, messages: body.messages });
      const args = name === "submit_chapter_draft" ? { title: "归还", content: "玛拉把借来的钥匙还了回去，然后站在门边等着。" } : SETTLE_ARGS;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: `call-${requests.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    closeServer = async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    };
    const client = createLLMClient({
      provider: "openai", service: "custom", configSource: "studio", apiFormat: "chat", stream: false, model: "fixture", apiKey: "fixture",
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, thinkingBudget: 0,
    });
    await new WriterAgent({ client, model: "fixture", projectRoot: root }).writeChapter({
      book: ZH_BOOK, bookDir: root, chapterNumber: 2, chapterIntent: "归还钥匙。",
      chapterMemo: { chapter: 2, goal: "归还钥匙。", body: "玛拉归还钥匙。", threadRefs: [] },
      contextPackage: { chapter: 2, selectedContext: [{ source: "runtime/chapter_memo", reason: "Carry the planner's chapter memo into governed writing.", excerpt: "goal=归还钥匙。 | 玛拉归还钥匙。", protection: "protected" }] },
      lengthSpec: buildLengthSpec(10, "zh", { minChapterLength: 8, maxChapterLength: 40 }),
    });
    const draft = requests.find((r) => r.tool === "submit_chapter_draft")!;
    draftUser = String(draft.messages.find((m) => m.role === "user")?.content ?? "");
  });

  afterAll(async () => {
    await closeServer?.();
    await rm(root, { recursive: true, force: true });
  });

  it("puts the previous chapter's ending before the memo", () => {
    expect(draftUser).toContain("## 上一章结尾");
    expect(draftUser).toContain("从这里接着写，不要复述。");
    expect(count(draftUser, "末段标记")).toBe(1);
    expect(draftUser).not.toContain("首段标记");
    expect(draftUser.indexOf("## 上一章结尾")).toBeLessThan(draftUser.indexOf("## 目标"));
  });
});
