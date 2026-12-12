import { describe, expect, it } from "vitest";
import { parseChapterList } from "../commands/style.js";

describe("parseChapterList", () => {
  it("expands ranges and lists, sorted and distinct", () => {
    expect(parseChapterList("1-3,7")).toEqual([1, 2, 3, 7]);
    expect(parseChapterList("7, 1 - 2,2")).toEqual([1, 2, 7]);
    expect(parseChapterList(" 1 - 3 , 7")).toEqual([1, 2, 3, 7]);
    expect(parseChapterList("2-9")).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("rejects malformed lists", () => {
    for (const bad of ["3-1", "1,,2", "", "0", "0-2", "a", "1 2", "1-99999999999", "1-9", "1-5,6-10"]) {
      expect(() => parseChapterList(bad)).toThrow(`invalid --chapters list: ${bad}`);
    }
  });
});
