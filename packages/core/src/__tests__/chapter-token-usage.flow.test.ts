// A chapter's saved token record counts every model call of the write (planner,
// state validation and its corrections included); a revise's calls go to
// revisionTokenUsage; the re-review after a spot-fix gets the changed passages
// and the earlier issue findings. Synthetic book only (helpers/state-flag-book.ts).
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChapterMeta } from "../models/chapter.js";
import { ReviserAgent } from "../agents/reviser.js";
import { withExecutionEvidence } from "../harness/execution-evidence.js";
import { loadWorkManifest } from "../harness/work-store.js";
import { revisionForReview } from "../pipeline/runner.js";
import { BOOK_ID, STUB_CHAPTER, gateRunner, seedBookAtChapter3, startModelStub, type ModelStub, type StubRequest } from "./helpers/state-flag-book.js";

const PER_REQUEST = { prompt_tokens: 1000, completion_tokens: 10, total_tokens: 1010 };
const usageOf = (requests: number) => ({
  promptTokens: requests * PER_REQUEST.prompt_tokens,
  completionTokens: requests * PER_REQUEST.completion_tokens,
  totalTokens: requests * PER_REQUEST.total_tokens,
});

const roots: string[] = [];
afterAll(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("chapter token records", () => {
  let stub: ModelStub;
  let writeRequests: StubRequest[];
  let reviseRequests: StubRequest[];
  let afterWrite: ChapterMeta | undefined;
  let afterRevise: ChapterMeta | undefined;
  let reviseResult: { tokenUsage?: unknown } | undefined;

  beforeAll(async () => {
    stub = await startModelStub();
    const root = await mkdtemp(join(tmpdir(), "inkos-chapter-usage-"));
    roots.push(root);
    const { bookDir, state } = await seedBookAtChapter3(root);
    stub.reportUsage(PER_REQUEST);
    stub.settleFacts(["lamp", "door"]);
    stub.disputeValidations(1); // one correction: a corrective settle and a second validation
    stub.reviewObservation("lamp-line");
    await gateRunner(root, stub).writeNextChapter(BOOK_ID);
    writeRequests = [...stub.requests];
    afterWrite = (await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 4);

    // Make the write's review finding an issue, as a real review that asks for a fix would.
    const indexPath = join(bookDir, "chapters", "index.json");
    const index = JSON.parse(await readFile(indexPath, "utf8")) as ChapterMeta[];
    for (const chapter of index) {
      if (chapter.number === 4) chapter.observations = chapter.observations.map((o) => o.code === "lamp-line" ? { ...o, assessment: "issue" } : o);
    }
    await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);

    const last = STUB_CHAPTER.split("\n").at(-1)!;
    const after = "Below, the harbour bell rang three times.";
    vi.spyOn(ReviserAgent.prototype, "reviseChapter").mockImplementation(async (_bookDir, content) =>
      ({ revisedContent: content.replace(last, after), wordCount: 42, changedRanges: [{ before: last, after }] }));
    stub.settleFacts(["lamp"]);
    const before = stub.requests.length;
    const work = await loadWorkManifest(root, BOOK_ID);
    const request = "Change the last line.";
    reviseResult = await withExecutionEvidence(() => {}, () => gateRunner(root, stub).reviseDraft(BOOK_ID, 4, "spot-fix", request), undefined, work, request, work) as { tokenUsage?: unknown };
    reviseRequests = stub.requests.slice(before);
    afterRevise = (await state.loadChapterIndex(BOOK_ID)).find((c) => c.number === 4);
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await stub?.close();
  });

  it("the write made validation and correction calls (the seeded book already has its plan)", () => {
    const kinds = new Set(writeRequests.filter((r) => r.newCall).map((r) => r.kind));
    expect(["draft", "settle", "review", "validation"].every((kind) => kinds.has(kind as StubRequest["kind"]))).toBe(true);
    expect(writeRequests.filter((r) => r.newCall && r.kind === "validation").length).toBe(2);
  });

  it("saves the usage of every request the write made", () => {
    expect(afterWrite?.tokenUsage).toEqual(usageOf(writeRequests.length));
  });

  it("adds the revise's requests to revisionTokenUsage and leaves tokenUsage alone", () => {
    expect(reviseRequests.length).toBeGreaterThan(0);
    expect(afterRevise?.tokenUsage).toEqual(usageOf(writeRequests.length));
    expect(afterRevise?.revisionTokenUsage).toEqual(usageOf(reviseRequests.length));
    expect(reviseResult?.tokenUsage).toEqual(usageOf(reviseRequests.length));
  });

  it("gives the re-review the changed passage and the earlier issue finding", () => {
    const review = reviseRequests.find((r) => r.kind === "review" && r.newCall);
    const text = JSON.stringify(review?.messages ?? []);
    expect(text).toContain("host_verified_ranges");
    expect(text).toContain("Below, the harbour bell rang three times.");
    expect(text).toContain("byte-identical");
    expect(text).toContain("previousFindings");
    expect(text).toContain("lamp-line");
  });
});

describe("revisionForReview", () => {
  const before = "one\n\ntwo\n\nthree";
  it("passes the changed passages when they rebuild the revised text", () => {
    expect(revisionForReview(before, "one\n\n2\n\nthree", [{ before: "two", after: "2" }]))
      .toEqual({ before, changedRanges: [{ before: "two", after: "2" }] });
  });
  it("falls back to the whole pre-edit text when other text changed too", () => {
    expect(revisionForReview(before, "ONE\n\n2\n\nthree", [{ before: "two", after: "2" }])).toEqual({ before });
  });
  it("falls back when a passage is not in the pre-edit text", () => {
    expect(revisionForReview(before, "one\n\n2\n\nthree", [{ before: "four", after: "2" }])).toEqual({ before });
  });
  it("uses the whole pre-edit text without ranges", () => {
    expect(revisionForReview(before, "x")).toEqual({ before });
  });
});
