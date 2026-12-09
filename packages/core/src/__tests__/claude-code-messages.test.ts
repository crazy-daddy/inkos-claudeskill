import { describe, expect, it } from "vitest";
import { CONTINUE_SENTENCE, toClaudePrompt } from "../llm/claude-code/messages.js";

describe("toClaudePrompt", () => {
  it("joins system messages with a blank line", () => {
    const { systemPrompt } = toClaudePrompt([{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "u" }]);
    expect(systemPrompt).toBe("A\n\nB");
  });

  it("messages: each message is its own block", () => {
    const { userContent } = toClaudePrompt([
      { role: "system", content: "S" },
      { role: "user", content: "u1" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "u2" },
    ]);
    expect(userContent).toEqual([
      { type: "text", text: "u1" },
      { type: "text", text: "<previous-assistant-output>a1</previous-assistant-output>" },
      { type: "text", text: `u2\n\n${CONTINUE_SENTENCE}` },
    ]);
  });

  it("messages: the continue sentence ends the last block", () => {
    const { userContent } = toClaudePrompt([
      { role: "user", content: "u1" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "u2" },
    ]);
    const texts = userContent.map((block) => (block as { text: string }).text);
    expect(texts.at(-1)!.endsWith(CONTINUE_SENTENCE)).toBe(true);
    expect(texts.slice(0, -1).some((text) => text.includes(CONTINUE_SENTENCE))).toBe(false);
  });

  it("adds no continue sentence without prior assistant output", () => {
    const { userContent } = toClaudePrompt([{ role: "user", content: "u1" }, { role: "user", content: "u2" }]);
    expect(userContent).toEqual([{ type: "text", text: "u1" }, { type: "text", text: "u2" }]);
  });

  it("maps images to base64 source blocks", () => {
    const { userContent } = toClaudePrompt([{ role: "user", content: "look" }], [{ type: "image", mimeType: "image/png", data: "AAA" }]);
    expect(userContent[1]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } });
  });

  it("throws without a non-system message", () => {
    expect(() => toClaudePrompt([{ role: "system", content: "S" }])).toThrow();
  });
});
