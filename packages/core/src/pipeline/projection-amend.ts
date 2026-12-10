// A repair amends the rejected projection by record identity: only the
// records the validator corrected take the repair's version; every other
// record stays as the rejected projection had it. The repair may add new
// records, but cannot change or drop one nobody corrected.
import type { RuntimeStateDelta } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";
import { isActiveFact } from "../state/state-projections.js";
import type { CorrectionTarget } from "./record-identity.js";

type FactSelector = { readonly subject: string; readonly predicate: string };
const factKey = (fact: FactSelector) => `${fact.subject}\u0000${fact.predicate}`;

/**
 * `failed` with each corrected record's operations replaced by `repaired`'s,
 * plus the repair's additions: fact upserts on a key neither `failed` touches
 * nor an active baseline fact holds, and hooks neither `failed` nor the
 * baseline knows. A `missing-state-fact` (`missing-hook`) correction lets the
 * repair add operations on any fact key (hook) `failed` does not touch.
 * `failed`'s chapter summary is kept.
 */
export function amendRepairDelta(params: {
  readonly failed: RuntimeStateDelta;
  readonly repaired: RuntimeStateDelta;
  readonly corrected: ReadonlyArray<CorrectionTarget>;
  readonly baseline: RuntimeStateSnapshot;
}): RuntimeStateDelta {
  const { failed, repaired, corrected, baseline } = params;
  const correctedFacts = new Set(corrected.flatMap((target) => typeof target !== "string" && target.kind === "fact" ? [factKey(target)] : []));
  const correctedHooks = new Set(corrected.flatMap((target) => typeof target !== "string" && target.kind === "hook" ? [target.hookId] : []));
  const missingFact = corrected.includes("missing-state-fact");
  const missingHook = corrected.includes("missing-hook");

  const failedFactKeys = new Set([...failed.factOps.upsert, ...failed.factOps.expire].map(factKey));
  const activeBaseline = new Set(baseline.currentState.facts.filter((fact) => isActiveFact(fact, failed.chapter - 1)).map(factKey));
  const takeFact = (fact: FactSelector) => correctedFacts.has(factKey(fact))
    || (!failedFactKeys.has(factKey(fact)) && (missingFact || !activeBaseline.has(factKey(fact))));
  const takeFactOp = (fact: FactSelector) => correctedFacts.has(factKey(fact)) || (missingFact && !failedFactKeys.has(factKey(fact)));
  const keepFailed = (fact: FactSelector) => !correctedFacts.has(factKey(fact));

  const failedHookIds = new Set([
    ...failed.hookOps.upsert.map((hook) => hook.hookId), ...failed.hookOps.mention, ...failed.hookOps.resolve, ...failed.hookOps.defer,
  ]);
  const baselineHookIds = new Set(baseline.hooks.hooks.map((hook) => hook.hookId));
  const takeHook = (hookId: string) => correctedHooks.has(hookId)
    || (!failedHookIds.has(hookId) && (missingHook || !baselineHookIds.has(hookId)));
  const takeTransition = (hookId: string) => correctedHooks.has(hookId) || (missingHook && !failedHookIds.has(hookId));
  const transitions = (operation: "mention" | "resolve" | "defer") => [
    ...failed.hookOps[operation].filter((hookId) => !correctedHooks.has(hookId)),
    ...repaired.hookOps[operation].filter(takeTransition),
  ];

  return {
    ...failed,
    factOps: {
      upsert: [...failed.factOps.upsert.filter(keepFailed), ...repaired.factOps.upsert.filter(takeFact)],
      expire: [...failed.factOps.expire.filter(keepFailed), ...repaired.factOps.expire.filter(takeFactOp)],
    },
    hookOps: {
      upsert: [...failed.hookOps.upsert.filter((hook) => !correctedHooks.has(hook.hookId)), ...repaired.hookOps.upsert.filter((hook) => takeHook(hook.hookId))],
      mention: transitions("mention"),
      resolve: transitions("resolve"),
      defer: transitions("defer"),
    },
    newHookCandidates: [...failed.newHookCandidates, ...repaired.newHookCandidates],
  };
}
