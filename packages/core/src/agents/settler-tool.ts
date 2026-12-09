import type { AgentTool } from "@mariozechner/pi-agent-core";
import { RuntimeStateDeltaSchema, type CurrentStateFact, type RuntimeStateDelta } from "../models/runtime-state.js";
import { RecordedInputs } from "../agent/recorded-inputs.js";
import { Type, type Static } from "@sinclair/typebox";

const HookRecordToolSchema = Type.Object({
  hookId: Type.String(),
  startChapter: Type.Integer({ minimum: 0 }),
  type: Type.String(),
  status: Type.Union([
    Type.Literal("open"),
    Type.Literal("progressing"),
    Type.Literal("deferred"),
    Type.Literal("resolved"),
    Type.Literal("superseded"),
  ]),
  lastAdvancedChapter: Type.Integer({ minimum: 0 }),
  expectedPayoff: Type.String(),
  notes: Type.String(),
  dependsOn: Type.Optional(Type.Array(Type.String())),
  paysOffInArc: Type.Optional(Type.String()),
});

const ChapterSummaryToolSchema = Type.Object({
  title: Type.String(),
  characters: Type.String(),
  events: Type.String(),
  stateChanges: Type.String(),
  hookActivity: Type.String(),
  mood: Type.String(),
  chapterType: Type.String(),
});

const StateFactToolSchema = Type.Object({
  subject: Type.String({ minLength: 1, description: "Stable entity or scope the fact describes." }),
  predicate: Type.String({ minLength: 1, description: "Natural-language relation or state name." }),
  object: Type.String({ minLength: 1, description: "Value explicitly established by the chapter." }),
});

const ExpireFactToolSchema = Type.Object({
  factId: Type.String({ minLength: 1 }),
});

const EXPIRE_DESCRIPTION = "End a baseline fact, by its id, that this chapter ends with no replacement. Recording a new value for the same subject and predicate closes the old one; expire only facts that end with no replacement.";

const CandidateSchema = Type.Object({
  type: Type.String({minLength:1}), expectedPayoff: Type.String({minLength:1}), notes: Type.String(),
});

export const SettlementSelectionSchema = Type.Object({
  postSettlement: Type.String({description:"Account of what changed in this chapter."}),
  ...ChapterSummaryToolSchema.properties,
  changeIds: Type.Array(Type.Integer({minimum:1}), {uniqueItems:true,
    description:"Receipt numbers of the chapter changes to apply, in order. Omit withdrawn changes."}),
}, {additionalProperties:false});

export type SettlementChanges = Pick<RuntimeStateDelta, "factOps" | "hookOps" | "newHookCandidates">;

export interface PreissuedReceipt { readonly changeId: number; readonly operation: string; readonly change: unknown }

type BaselineFact = { readonly fact: CurrentStateFact; readonly index: number };

/** Map a baseline fact id (`f<index+1>`, as the settlement baseline prints it) to its stored selector. */
function baselineFactSelector(baselineFacts: ReadonlyArray<BaselineFact>, factId: string) {
  const entry = baselineFacts.find(candidate => `f${candidate.index + 1}` === factId);
  if (!entry) {
    throw Object.assign(new Error(`No fact with this ID exists in the settlement baseline: ${factId}`),
      {code:"STATE_FACT_ID_UNKNOWN",factId});
  }
  return {subject:entry.fact.subject,predicate:entry.fact.predicate,object:entry.fact.object};
}

/** Record one grounded operation per call; review and select a whole chapter at once. */
export function createSettlementTools(knownHookIds: ReadonlySet<string>, allowNewHooks: boolean,
  baselineFacts: ReadonlyArray<BaselineFact>, _preissued?: SettlementChanges) {
  const recorded = new RecordedInputs<(changes: SettlementChanges) => void>();
  function existingHook(id: string) {
    if (!knownHookIds.has(id)) {
      throw Object.assign(new Error(`No hook with this ID exists in the settlement baseline: ${id}`),
        {code:"STATE_HOOK_ID_UNKNOWN",hookId:id});
    }
  }
  const tools: AgentTool[] = [
    recorded.tool("record_chapter_fact","Record a fact established by this chapter.",StateFactToolSchema,
      fact=>changes=>changes.factOps.upsert.push(fact),fact=>`${fact.subject} / ${fact.predicate}`),
    recorded.tool("expire_chapter_fact",EXPIRE_DESCRIPTION,ExpireFactToolSchema,
      input=>{const selector=baselineFactSelector(baselineFacts,input.factId);return changes=>changes.factOps.expire.push(selector);},
      input=>input.factId),
    recorded.tool("update_existing_hook","Record a full update to a registered hook. A superseded premise needs explicit withdrawal authority in its notes.",HookRecordToolSchema,
      hook=>{existingHook(hook.hookId);return changes=>changes.hookOps.upsert.push(hook);},hook=>hook.hookId),
    recorded.tool("record_hook_transition","Record how this chapter mentions, resolves or defers a registered hook.",
      Type.Object({hookId:Type.String(),operation:Type.Union([Type.Literal("mention"),Type.Literal("resolve"),Type.Literal("defer")])}),
      input=>{existingHook(input.hookId);return changes=>changes.hookOps[input.operation].push(input.hookId);},input=>input.hookId),
  ];
  if (allowNewHooks) {
    tools.push(recorded.tool("propose_new_hook","Record a new unresolved promise. The host assigns its ID.",CandidateSchema,
      candidate=>changes=>changes.newHookCandidates.push(candidate),candidate=>candidate.type));
  }
  function selectedChanges(ids: readonly number[]): SettlementChanges {
    const changes:SettlementChanges={factOps:{upsert:[],expire:[]},hookOps:{upsert:[],mention:[],resolve:[],defer:[]},newHookCandidates:[]};
    for(const apply of recorded.select(ids,"STATE_CHANGE_RECEIPT_UNKNOWN")) apply(changes);
    return changes;
  }
  const preissuedReceipts: ReadonlyArray<PreissuedReceipt> = [];
  return {tools,selectedChanges,preissuedReceipts};
}

/** The chapter's delta from the selected changes and the submitted summary. */
export function settlementDelta(chapter: number, changes: SettlementChanges,
  result: Static<typeof SettlementSelectionSchema>): RuntimeStateDelta {
  return RuntimeStateDeltaSchema.parse({
    chapter,
    ...changes,
    chapterSummary: {
      chapter,
      title: result.title,
      characters: result.characters,
      events: result.events,
      stateChanges: result.stateChanges,
      hookActivity: result.hookActivity,
      mood: result.mood,
      chapterType: result.chapterType,
    },
  });
}
