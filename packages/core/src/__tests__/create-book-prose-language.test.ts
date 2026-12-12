import { describe, expect, it, vi } from "vitest";
import { createBookFoundationTool } from "../harness/tools/longform-production.js";
import type { PipelineRunner } from "../pipeline/runner.js";

function setup() {
  const initBook = vi.fn(async () => undefined);
  const pipeline = {
    initBook,
    runWithAgentContext: (_ctx: unknown, task: () => Promise<unknown>) => task(),
  } as unknown as PipelineRunner;
  const run = (params: Record<string, unknown>) =>
    createBookFoundationTool(pipeline).execute("call", { instruction: "x", title: "Buch", ...params } as never, undefined, undefined);
  return { initBook, run };
}

describe("create_book proseLanguage validation", () => {
  it("rejects an unknown code before initBook", async () => {
    const { initBook, run } = setup();
    await expect(run({ language: "en", proseLanguage: "German" })).rejects.toThrow(/proseLanguage/);
    expect(initBook).not.toHaveBeenCalled();
  });

  it("rejects an unsupported script", async () => {
    const { initBook, run } = setup();
    await expect(run({ language: "en", proseLanguage: "ja" })).rejects.toThrow(/proseLanguage/);
    expect(initBook).not.toHaveBeenCalled();
  });

  it("rejects language zh with proseLanguage", async () => {
    const { initBook, run } = setup();
    await expect(run({ language: "zh", proseLanguage: "de" })).rejects.toThrow(/language "en"/);
    expect(initBook).not.toHaveBeenCalled();
  });

  it("saves the canonical code", async () => {
    const { initBook, run } = setup();
    await run({ language: "en", proseLanguage: "DE" });
    expect(initBook).toHaveBeenCalledWith(expect.objectContaining({ proseLanguage: "de", language: "en" }), expect.anything());
  });
});
