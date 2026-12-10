import { describe, expect, it } from "vitest";
import type { Observation } from "../models/observation.js";
import { correctionIdentity, identityLabel, identityOfFact, identityOfHook, sameIdentity } from "../pipeline/record-identity.js";

const correction = (targetId: string, quote: string): Observation => ({
  code: `state-reconciliation:${targetId}`, category: "execution", assessment: "issue", summary: "Reason.", evidence: [],
  sourceRefs: [{ sourceId: `projection:${targetId}`, quote }, { sourceId: "chapter", quote: "Line 1." }],
});
const factTarget = { id: "fact-2", kind: "state", active: true,
  after: { subject: "lamp", predicate: "state", object: "lit", validFromChapter: 4, validUntilChapter: null, sourceChapter: 4 } };
const hookTarget = { id: "hook-0", kind: "hook", after: { hookId: "harbour-bell", status: "open" } };

describe("correctionIdentity", () => {
  it("reads a fact's identity from the quoted target", () => {
    expect(correctionIdentity(correction("fact-2", JSON.stringify(factTarget))))
      .toEqual({ kind: "fact", subject: "lamp", predicate: "state", validFromChapter: 4 });
  });

  it("reads a hook's identity from the quoted target", () => {
    expect(correctionIdentity(correction("hook-0", JSON.stringify(hookTarget)))).toEqual({ kind: "hook", hookId: "harbour-bell" });
  });

  it("returns the missing-record ids as they are", () => {
    expect(correctionIdentity(correction("missing-hook", JSON.stringify({ id: "missing-hook" })))).toBe("missing-hook");
    expect(correctionIdentity(correction("missing-state-fact", JSON.stringify({ id: "missing-state-fact" })))).toBe("missing-state-fact");
  });

  it("is undefined for a malformed quote or no projection source", () => {
    expect(correctionIdentity(correction("fact-0", "{not json"))).toBeUndefined();
    expect(correctionIdentity(correction("fact-0", JSON.stringify({ id: "fact-0" })))).toBeUndefined();
    expect(correctionIdentity({ code: "x", summary: "s", evidence: [] })).toBeUndefined();
  });
});

describe("identityLabel and sameIdentity", () => {
  it("labels facts and hooks as the flags show them", () => {
    expect(identityLabel(identityOfFact(factTarget.after))).toBe("lamp / state / from chapter 4");
    expect(identityLabel(identityOfHook({ hookId: "harbour-bell" }))).toBe("harbour-bell");
  });

  it("compares identities, not values", () => {
    expect(sameIdentity(identityOfFact(factTarget.after), identityOfFact({ ...factTarget.after }))).toBe(true);
    expect(sameIdentity(identityOfFact(factTarget.after), identityOfFact({ ...factTarget.after, validFromChapter: 3 }))).toBe(false);
    expect(sameIdentity(identityOfHook({ hookId: "a" }), identityOfFact(factTarget.after))).toBe(false);
    expect(sameIdentity(identityOfHook({ hookId: "a" }), identityOfHook({ hookId: "a" }))).toBe(true);
  });
});
