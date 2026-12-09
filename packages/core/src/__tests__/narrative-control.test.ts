import { describe, expect, it } from "vitest";
import { renderNarrativeSelectedContext } from "../utils/narrative-control.js";

describe("renderNarrativeSelectedContext", () => {
  it("current-state entries render the source once in the heading", () => {
    const text = renderNarrativeSelectedContext([
      { source: "runtime/current_state#3-x", reason: "Current fact.", excerpt: "subject: A", protection: "compressible" },
    ], "en");
    expect(text).toBe("### Context 1: runtime/current_state#3-x\n- detail: subject: A");
  });

  it("other entries keep the source line and reason", () => {
    const text = renderNarrativeSelectedContext([
      { source: "story/author_intent.md", reason: "Author direction.", excerpt: "Keep it tight.", protection: "protected" },
    ], "en");
    expect(text).toBe([
      "### Context 1",
      JSON.stringify({ source: "story/author_intent.md", protection: "protected" }),
      "- reason: Author direction.",
      "- detail: Keep it tight.",
    ].join("\n"));
  });
});
