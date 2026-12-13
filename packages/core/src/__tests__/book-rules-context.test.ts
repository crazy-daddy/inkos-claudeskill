import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ContextPackage } from "../models/input-governance.js";
import { withBookRules } from "../utils/book-rules-context.js";

describe("withBookRules", () => {
  let dir: string;
  const base: ContextPackage = { chapter: 3, selectedContext: [] };
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "book-rules-"));
    await mkdir(join(dir, "story"), { recursive: true });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("appends the rules as a protected entry, last", async () => {
    await writeFile(join(dir, "story/book_rules.md"), "# Rules\nR1");
    const earlier = { source: "a", reason: "r", excerpt: "x", protection: "protected" as const };
    const result = await withBookRules(dir, { ...base, selectedContext: [earlier] }, "why");
    expect(result.selectedContext).toEqual([
      earlier,
      { source: "story/book_rules.md", reason: "why", excerpt: "# Rules\nR1", protection: "protected" },
    ]);
  });

  it("returns the same package when the file is missing", async () => {
    expect(await withBookRules(dir, base, "why")).toBe(base);
  });

  it("returns the same package when the entry is already there", async () => {
    await writeFile(join(dir, "story/book_rules.md"), "R1");
    const has = { ...base, selectedContext: [{ source: "story/book_rules.md", reason: "r", excerpt: "old", protection: "protected" as const }] };
    expect(await withBookRules(dir, has, "why")).toBe(has);
  });

  it("returns the same package when the file is only whitespace", async () => {
    await writeFile(join(dir, "story/book_rules.md"), " \n\t\n");
    expect(await withBookRules(dir, base, "why")).toBe(base);
  });

  it("throws on any other read error", async () => {
    await mkdir(join(dir, "story/book_rules.md"));
    await expect(withBookRules(dir, base, "why")).rejects.toThrow();
  });
});
