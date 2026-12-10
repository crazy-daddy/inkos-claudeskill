// The re-review after a revise: scoped prompt, alreadySeen, revisionRequest,
// and the memo goal in its context (pipeline/re-review.ts).
import { describe, expect, it, vi } from "vitest";
import { ContinuityAuditor } from "../agents/continuity.js";
import type { ContextPackage } from "../models/input-governance.js";
import type { Observation } from "../models/observation.js";
import { RE_REVIEW_PROMPT, alreadySeenFindings, reReviewContext } from "../pipeline/re-review.js";

type Message = { role: string; content: string };

async function auditMessages(options: Record<string, unknown>): Promise<Message[]> {
  const auditor = new ContinuityAuditor({ client: { defaults: { maxTokens: 8192 } }, model: "m", projectRoot: "/nonexistent" } as never);
  let seen: Message[] = [];
  vi.spyOn(auditor as unknown as { submitSourcedReview: (...args: unknown[]) => unknown }, "submitSourcedReview")
    .mockImplementation(async (messages: unknown) => {
      seen = messages as Message[];
      return { result: { summary: "ok", observations: [] }, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
    });
  await auditor.auditChapter("", "Line one.\n\nLine two.", 4, undefined, {
    language: "en", contextPackage: { chapter: 4, selectedContext: [] }, ...options,
  } as never);
  return seen;
}

const finding = (code: string, assessment: Observation["assessment"], extra: Partial<Observation> = {}): Observation => ({
  code, assessment, category: "quality", summary: `${code} summary`, evidence: [], sourceRefs: [{ sourceId: "chapter-4", quote: "Line one." }], ...extra,
} as Observation);

const revision = { before: "Line zero.\n\nLine two.", changedRanges: [{ before: "Line zero.", after: "Line one." }] };

describe("auditChapter as a re-review", () => {
  it("opens with the re-review prompt when a revision is given", async () => {
    const messages = await auditMessages({ revision });
    expect(messages[0]!.content.startsWith(RE_REVIEW_PROMPT)).toBe(true);
    expect(messages.some((m) => m.content.includes("Audit this chapter"))).toBe(false);
  });

  it("keeps the whole-chapter prompt when the caller asks for it, and without a revision", async () => {
    expect((await auditMessages({ revision, wholeChapter: true }))[0]!.content.startsWith("Audit this chapter")).toBe(true);
    expect((await auditMessages({}))[0]!.content.startsWith("Audit this chapter")).toBe(true);
  });

  it("lists alreadySeen findings and the revision request in the user JSON", async () => {
    const messages = await auditMessages({ revision, alreadySeen: [finding("SEEN", "observation")], revisionRequest: "Fix the bell." });
    const user = JSON.parse(messages.at(-1)!.content) as Record<string, unknown>;
    expect(user.alreadySeen).toEqual([{ code: "SEEN", summary: "SEEN summary" }]);
    expect(user.revisionRequest).toBe("Fix the bell.");
  });

  it("omits alreadySeen and revisionRequest when absent", async () => {
    const user = JSON.parse((await auditMessages({ revision })).at(-1)!.content) as Record<string, unknown>;
    expect("alreadySeen" in user || "revisionRequest" in user).toBe(false);
  });

  it("drops the whole-chapter sentence from the comparison message of a scoped re-review", async () => {
    // Without changedRanges the review compares against the pre-edit text.
    const scoped = await auditMessages({ revision: { before: revision.before } });
    const whole = await auditMessages({ revision: { before: revision.before }, wholeChapter: true });
    const comparison = (messages: Message[]) => messages.find((m) => m.content.startsWith("Separately check"))?.content ?? "";
    expect(comparison(scoped)).not.toContain("whole-chapter");
    expect(comparison(whole)).toContain("A narrow edit request does not narrow a separately requested whole-chapter review.");
  });
});

describe("reReviewContext", () => {
  const pkg: ContextPackage = { chapter: 4, selectedContext: [
    { source: "runtime/chapter_memo", reason: "memo", excerpt: "goal=BRIEF | BRIEF", protection: "protected" },
    { source: "story/book_rules.md", reason: "rules", excerpt: "# Rules", protection: "protected" },
  ] } as ContextPackage;

  it("puts the memo goal in the memo entry", () => {
    expect(reReviewContext(pkg, { goal: "Keep the light.", body: "## Plan\nStorm." }).selectedContext.map((e) => e.excerpt))
      .toEqual(["goal=Keep the light. | ## Plan\nStorm.", "# Rules"]);
  });

  it("adds the memo when an author request replaced it", () => {
    const withoutMemo = { ...pkg, selectedContext: pkg.selectedContext.slice(1) } as ContextPackage;
    const entries = reReviewContext(withoutMemo, { goal: "Keep the light." }).selectedContext;
    expect(entries.map((e) => [e.source, e.excerpt])).toEqual([["story/book_rules.md", "# Rules"], ["runtime/chapter_memo", "goal=Keep the light."]]);
  });

  it("leaves the context alone without a memo goal", () => {
    expect(reReviewContext(pkg, undefined)).toBe(pkg);
  });
});

describe("alreadySeenFindings", () => {
  it("keeps observations on the current text, one per code, without execution or scope findings", () => {
    const indexed = [
      finding("A", "observation", { targetHash: "h" }),
      finding("OLD", "observation", { targetHash: "old" }),
      finding("I", "issue", { targetHash: "h" }),
      finding("X", "observation", { targetHash: "h", category: "execution" }),
    ];
    const reviewed = [finding("A", "observation"), finding("B", "observation"), finding("S", "observation", { category: "scope" })];
    expect(alreadySeenFindings(indexed, reviewed, "h").map((o) => o.code)).toEqual(["A", "B"]);
  });
});
