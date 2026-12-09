import { describe, expect, it } from "vitest";
import { currentVolumeSections } from "../utils/volume-sections.js";

const s = (...headings: string[]) => headings.map((heading) => ({ heading }));

describe("currentVolumeSections", () => {
  const twoVolumes = s("Volume 1 · Start", "Chapters 1–10 · Waking", "Chapters 11–22 · Errands", "Volume 2 · Harvest", "Chapters 41–55 · Immortals");

  it("keeps only the current volume", () => {
    expect(currentVolumeSections(twoVolumes, 11)).toEqual(s("Volume 1 · Start", "Chapters 1–10 · Waking", "Chapters 11–22 · Errands"));
  });

  it("keeps everything without volume headings", () => {
    const flat = s("Act One", "Chapters 1–10", "Chapters 11–20");
    expect(currentVolumeSections(flat, 11)).toEqual(flat);
  });

  it("keeps everything when no range covers the chapter", () => {
    expect(currentVolumeSections(twoVolumes, 30)).toEqual(twoVolumes);
  });

  it("keeps sections before the first volume", () => {
    const withPreface = s("Overview", ...twoVolumes.map((section) => section.heading));
    expect(currentVolumeSections(withPreface, 45)).toEqual(s("Overview", "Volume 2 · Harvest", "Chapters 41–55 · Immortals"));
  });

  it("reads Chinese volume headings", () => {
    const zh = s("第一卷 起点", "第1-40章", "第二卷 收获", "第41-55章");
    expect(currentVolumeSections(zh, 45)).toEqual(s("第二卷 收获", "第41-55章"));
  });
});
