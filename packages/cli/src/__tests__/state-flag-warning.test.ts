import { afterEach, describe, expect, it, vi } from "vitest";
import { stateFlagSyncWarning, stateFlagWarning, warnStateFlags } from "../state-flag-warning.js";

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

  it("a chapter waiting for write sync gets the sync command instead of \"records applied\"", () => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    warnStateFlags("tide", [{ chapterNumber: 3, stateFlags: [{}, {}], pendingSync: true }]);
    expect(write.mock.calls.map((call) => call[0])).toEqual([
      "Chapter 3: 2 story record(s) disputed by the validator; saved as flags, not applied yet. Run: inkos write sync tide 3\n",
    ]);
    expect(stateFlagSyncWarning("tide", 3, 2)).not.toContain("records applied");
  });
});
