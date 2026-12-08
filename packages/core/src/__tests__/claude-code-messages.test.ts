import { describe, expect, it } from "vitest";
import { CONTINUE_SENTENCE, toClaudePrompt } from "../llm/claude-code/messages.js";

describe("toClaudePrompt", () => {
  it("joins system messages with a blank line", () => {
    const { systemPrompt } = toClaudePrompt([{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "u" }]);
    expect(systemPrompt).toBe("A\n\nB");
  });

  it("renders prior assistant output into the user text and adds the continue sentence", () => {
    const { userContent } = toClaudePrompt([
      { role: "user", content: "u1" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "u2" },
    ]);
    expect(userContent).toHaveLength(1);
    const text = (userContent[0] as { text: string }).text;
    const order = ["u1", "<previous-assistant-output>a1</previous-assistant-output>", "u2"].map((part) => text.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text.indexOf(CONTINUE_SENTENCE)).toBeGreaterThan(text.indexOf("u2"));
  });

  it("adds no continue sentence without prior assistant output", () => {
    const { userContent } = toClaudePrompt([{ role: "user", content: "u1" }, { role: "user", content: "u2" }]);
    expect((userContent[0] as { text: string }).text).not.toContain(CONTINUE_SENTENCE);
  });

  it("maps images to base64 source blocks", () => {
    const { userContent } = toClaudePrompt([{ role: "user", content: "look" }], [{ type: "image", mimeType: "image/png", data: "AAA" }]);
    expect(userContent[1]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } });
  });

  it("throws without a non-system message", () => {
    expect(() => toClaudePrompt([{ role: "system", content: "S" }])).toThrow();
  });
});
