import { describe, expect, it, vi } from "vitest";
import { claudeCodeLabel, confirmLeavingClaudeCode } from "./claude-code-provider";

describe("claude-code provider on the model page", () => {
  it("labels the active provider", () => {
    expect(claudeCodeLabel("opus")).toBe("Claude Code (model: opus)");
  });

  it("asks nothing on a project that is not on claude-code", () => {
    const confirm = vi.fn((_message: string) => true);
    expect(confirmLeavingClaudeCode(null, "OpenAI", confirm, false)).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks before leaving claude-code and returns the answer", () => {
    for (const answer of [true, false]) {
      const confirm = vi.fn((_message: string) => answer);
      expect(confirmLeavingClaudeCode({ model: "opus" }, "OpenAI", confirm, false)).toBe(answer);
      const message = confirm.mock.calls[0]![0];
      expect(message).toContain("Claude Code (model: opus)");
      expect(message).toContain("OpenAI");
    }
    const zh = vi.fn((_message: string) => true);
    confirmLeavingClaudeCode({ model: "opus" }, "OpenAI", zh, true);
    expect(zh.mock.calls[0]![0]).toContain("Claude Code (model: opus)");
  });
});
