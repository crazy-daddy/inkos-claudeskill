import { describe, expect, it } from "vitest";
import {
  CHAT_DISABLED_TEXT,
  ClaudeCodeDisabledError,
  DAEMON_DISABLED_TEXT,
  REMOTE_STUDIO_DISABLED_TEXT,
  refusalOf,
  refuseChatUnderClaudeCode,
  refuseDaemon,
  refuseRemoteStudioUnderClaudeCode,
} from "../llm/claude-code/guards.js";

const CLAUDE = { provider: "claude-code" };
const OPENAI = { provider: "openai" };
// Same as the CLI gate's NAMES_SKILL (packages/cli/src/__tests__/claude-code.flow.test.ts).
const NAMES_SKILL = /\binkos\b.*skill|skill.*\binkos\b/i;

const refusal = (guard: () => void) => refusalOf(guard);

describe("claude-code guards", () => {
  it("refuses chat only on claude-code projects", () => {
    expect(refusal(() => refuseChatUnderClaudeCode(CLAUDE))).toMatchObject({ code: "CLAUDE_CODE_CHAT_DISABLED", message: CHAT_DISABLED_TEXT });
    expect(refusal(() => refuseChatUnderClaudeCode(OPENAI))).toBeUndefined();
    expect(refusal(() => refuseChatUnderClaudeCode(undefined))).toBeUndefined();
  });

  it("refuses the daemon always", () => {
    const error = refusal(refuseDaemon);
    expect(error).toBeInstanceOf(ClaudeCodeDisabledError);
    expect(error).toMatchObject({ code: "DAEMON_DISABLED", message: DAEMON_DISABLED_TEXT });
  });

  it("refuses a remote Studio host only on claude-code projects", () => {
    for (const host of [undefined, "", "LOCALHOST", "::1", " 127.0.0.1 ", "[::1]"]) {
      expect(refusal(() => refuseRemoteStudioUnderClaudeCode(CLAUDE, host))).toBeUndefined();
    }
    for (const host of ["0.0.0.0", "studio.example"]) {
      expect(refusal(() => refuseRemoteStudioUnderClaudeCode(CLAUDE, host)))
        .toMatchObject({ code: "CLAUDE_CODE_REMOTE_STUDIO_DISABLED", message: REMOTE_STUDIO_DISABLED_TEXT });
      expect(refusal(() => refuseRemoteStudioUnderClaudeCode(OPENAI, host))).toBeUndefined();
    }
  });

  it("refusalOf rethrows other errors", () => {
    expect(() => refusalOf(() => { throw new Error("other"); })).toThrow("other");
  });

  it("the chat and daemon texts name the inkos skill", () => {
    expect(NAMES_SKILL.test(CHAT_DISABLED_TEXT)).toBe(true);
    expect(NAMES_SKILL.test(DAEMON_DISABLED_TEXT)).toBe(true);
  });
});
