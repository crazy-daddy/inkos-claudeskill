// Record identity of a state correction: the validator quotes the exact
// target it saw (projection:<id>, state-validator.ts), so the record a
// correction names is read from that quote, not from its position in a list.
import type { CurrentStateFact } from "../models/runtime-state.js";
import type { Observation } from "../models/observation.js";

export type RecordIdentity =
  | { readonly kind: "fact"; readonly subject: string; readonly predicate: string; readonly validFromChapter: number }
  | { readonly kind: "hook"; readonly hookId: string };

export type CorrectionTarget = RecordIdentity | "missing-state-fact" | "missing-hook";

const PROJECTION_PREFIX = "projection:";

/** The record a correction names, from its first `projection:` source; undefined when absent or unreadable. */
export function correctionIdentity(observation: Observation): CorrectionTarget | undefined {
  const ref = observation.sourceRefs?.find((item) => item.sourceId.startsWith(PROJECTION_PREFIX));
  if (!ref) return undefined;
  const targetId = ref.sourceId.slice(PROJECTION_PREFIX.length);
  if (targetId === "missing-state-fact" || targetId === "missing-hook") return targetId;
  let target: { kind?: unknown; after?: Record<string, unknown> };
  try {
    target = JSON.parse(ref.quote ?? "") as typeof target;
  } catch {
    // An unreadable quote names no record; the caller treats it as chapter-level.
    return undefined;
  }
  const after = target?.after;
  if (!after || typeof after !== "object") return undefined;
  if (target.kind === "state" && typeof after.subject === "string" && typeof after.predicate === "string"
    && typeof after.validFromChapter === "number") {
    return { kind: "fact", subject: after.subject, predicate: after.predicate, validFromChapter: after.validFromChapter };
  }
  if (target.kind === "hook" && typeof after.hookId === "string") return { kind: "hook", hookId: after.hookId };
  return undefined;
}

/** `<subject> / <predicate> / from chapter <n>`, or the hookId. */
export function identityLabel(identity: RecordIdentity): string {
  return identity.kind === "hook" ? identity.hookId : `${identity.subject} / ${identity.predicate} / from chapter ${identity.validFromChapter}`;
}

export function sameIdentity(a: RecordIdentity, b: RecordIdentity): boolean {
  if (a.kind === "hook" || b.kind === "hook") return a.kind === b.kind && (a as { hookId: string }).hookId === (b as { hookId: string }).hookId;
  return a.subject === b.subject && a.predicate === b.predicate && a.validFromChapter === b.validFromChapter;
}

export function identityOfFact(fact: Pick<CurrentStateFact, "subject" | "predicate" | "validFromChapter">): RecordIdentity {
  return { kind: "fact", subject: fact.subject, predicate: fact.predicate, validFromChapter: fact.validFromChapter };
}

export function identityOfHook(hook: { readonly hookId: string }): RecordIdentity {
  return { kind: "hook", hookId: hook.hookId };
}
