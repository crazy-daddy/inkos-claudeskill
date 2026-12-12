import { describe, expect, it } from "vitest";
import { buildWriterSystemPrompt } from "../agents/writer-prompts.js";
import type { BookConfig } from "../models/book.js";

function book(language: "zh" | "en"): BookConfig {
  return {
    id: "b1",
    title: "T",
    platform: "other",
    genre: "general",
    status: "active",
    targetChapters: 10,
    chapterWordCount: 1000,
    language,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("buildWriterSystemPrompt authority", () => {
  it("en: memo/style-guide sentence follows the memo sentence", () => {
    const prompt = buildWriterSystemPrompt(book("en"), null, "", "");
    const memo = "do not duplicate or rename an existing narrative promise.";
    const added = "The chapter memo decides what happens; the style guide decides how it sounds.";
    expect(prompt).toContain(`${memo} ${added}`);
  });

  it("zh: memo/style-guide sentence follows the memo sentence", () => {
    const prompt = buildWriterSystemPrompt(book("zh"), null, "", "");
    const memo = "也不要改名既有叙事承诺。";
    const added = "chapter memo 决定发生什么，文风指南决定怎么写。";
    expect(prompt).toContain(`${memo} ${added}`);
  });
});
