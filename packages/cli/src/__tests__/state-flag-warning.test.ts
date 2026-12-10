import { afterEach, describe, expect, it, vi } from "vitest";
import { stateFlagWarning, warnStateFlags } from "../state-flag-warning.js";

describe("state flag warning", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("names the chapter, the count and both review commands", () => {
    expect(stateFlagWarning("tide", 4, 1)).toBe(
      "Chapter 4: 1 story record(s) disputed by the validator; records applied. See: inkos review tide · clear after fixing: inkos review tide --resolve 4",
    );
  });

  it("writes one stderr line per flagged chapter and nothing for the others", () => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    warnStateFlags("tide", [{ chapterNumber: 3 }, { chapterNumber: 4, stateFlags: [{}] }]);
    expect(write.mock.calls.map((call) => call[0])).toEqual([`${stateFlagWarning("tide", 4, 1)}\n`]);
  });
});
