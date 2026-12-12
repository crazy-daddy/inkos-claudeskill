import { RecordedInputs } from "../agent/recorded-inputs.js";
import { validatorOutputCap } from "../llm/claude-code/output-caps.js";
import { BaseAgent, loadProseLanguageName } from "./base.js";
import { type Static } from "@sinclair/typebox";
import { StateCorrectionToolSchema, StateValidationToolSchema, StateProjectionReviewToolSchema } from "./state-validation-tool.js";
import type { Observation } from "../models/observation.js";
import { numberReviewSource, resolveObservationSources } from '../models/observation.js';
import type { RuntimeStateSnapshot } from '../state/state-reducer.js';
import { isActiveFact } from '../state/state-projections.js';
import { isDeepStrictEqual } from 'node:util';
import { SEVERITY_LINE } from './correction-severity.js';
import { correctionIdentity, identityLabel, identityOfFact, identityOfHook, sameIdentity, type RecordIdentity } from '../pipeline/record-identity.js';
import type { CurrentStateFact } from '../models/runtime-state.js';

type ProjectionStates = Pick<RuntimeStateSnapshot,'currentState'|'hooks'>;

/** Every proposed record, with its baseline twin; ids index the full proposed lists. */
export function projectionTargets(previous:ProjectionStates,proposed:ProjectionStates) {
  return [
    ...proposed.currentState.facts.map((after,index)=>({
      id:`fact-${index}`,kind:'state',
      active:isActiveFact(after,proposed.currentState.chapter),
      before:previous.currentState.facts.find(fact=>fact.subject===after.subject&&fact.predicate===after.predicate&&fact.validFromChapter===after.validFromChapter),
      after,
    })),
    ...proposed.hooks.hooks.map((after,index)=>({id:`hook-${index}`,kind:'hook',
      before:previous.hooks.hooks.find(hook=>hook.hookId===after.hookId),after,
    })),
  ];
}

/**
 * What the validator reads: changed or new targets in full, unchanged active
 * facts as an id list. Unchanged expired facts and unchanged hooks are left
 * out; corrections may still name any target id.
 */
function promptTargets(targets:ReturnType<typeof projectionTargets>) {
  const unchanged=(target:(typeof targets)[number])=>target.before!==undefined&&isDeepStrictEqual(target.before,target.after);
  return {
    targets:targets.filter(target=>!unchanged(target)),
    unchangedActive:targets.filter(target=>target.kind==='state'&&'active' in target&&target.active&&unchanged(target)).map(target=>{
      const fact=target.after as { subject:string; predicate:string; object:string };
      return {id:target.id,subject:fact.subject,predicate:fact.predicate,object:fact.object};
    }),
  };
}

/** A note-level correction, saved as a scoped `state-projection-review` observation (it starts no repair). */
function stateNoteFrom(correction:Observation):Observation {
  const identity=correctionIdentity(correction);
  return {code:'state-projection-review',category:'execution',assessment:'observation',
    scope:identity===undefined||typeof identity==='string'?'chapter':identityLabel(identity),
    summary:correction.summary,evidence:[],...(correction.sourceRefs?{sourceRefs:correction.sourceRefs}:{})};
}

/** Blocking corrections stay corrections; notes become scoped observations; the free-text report follows. */
function projectionResult(corrections:ReadonlyArray<Observation>,notes:WeakSet<Observation>,report:string):ValidationResult {
  const blocking=corrections.filter(correction=>!notes.has(correction));
  const observations:Observation[]=[...blocking,...corrections.filter(correction=>notes.has(correction)).map(stateNoteFrom),...(report.trim()?[{
    code:'state-projection-review',category:'execution' as const,assessment:'observation' as const,summary:report,evidence:[],
  }]:[])];
  return {observations,consistent:blocking.length===0,reconciliationRequired:blocking.length>0};
}

export interface ValidationResult {
  readonly failureCode?: string;
  readonly observations: ReadonlyArray<Observation>;
  readonly consistent: boolean;
  readonly reconciliationRequired: boolean;
}

export interface StateValidationAuthorityContext {
  readonly storyFrame?: string;
  readonly bookRules?: string;
  readonly chapterSummaries?: string;
  readonly projection?: {
    readonly previous: Pick<RuntimeStateSnapshot,'currentState'|'hooks'>;
    readonly proposed: Pick<RuntimeStateSnapshot,'currentState'|'hooks'>;
    /** A re-check after a repair: the rejected projection and the corrections the repair answered. */
    readonly repair?: {
      readonly rejected: Pick<RuntimeStateSnapshot,'currentState'|'hooks'>;
      readonly corrections: ReadonlyArray<Observation>;
    };
  };
}

const REPAIR_RECHECK = 'This is a re-check after a repair. targets lists only the records the repair changed and the records the corrections named; originalCorrections are the corrections it answered. Record an original correction again only if the repaired records still do not settle it.';

type Target = ReturnType<typeof projectionTargets>[number];

function targetIdentity(target:Target):RecordIdentity {
  return target.kind==='hook'?identityOfHook(target.after as {hookId:string}):identityOfFact(target.after as CurrentStateFact);
}

/**
 * What the validator reads on a re-check after a repair: the targets the
 * repair changed or added, plus each corrected record as now proposed, so an
 * unchanged corrected record can be named again (ids still index the full
 * proposed list); the records it removed; and the corrections it answered,
 * each with the id of its record when the proposal still holds it.
 */
function repairTargets(targets:ReadonlyArray<Target>,repair:NonNullable<NonNullable<StateValidationAuthorityContext['projection']>['repair']>) {
  const rejected=projectionTargets(repair.rejected,repair.rejected);
  const same=(a:Target,b:Target)=>sameIdentity(targetIdentity(a),targetIdentity(b));
  const corrected=repair.corrections.map(correction=>{
    const identity=correctionIdentity(correction);
    const known=identity===undefined||typeof identity==='string'?undefined:identity;
    return {correction,identity:known,target:known&&targets.find(target=>sameIdentity(targetIdentity(target),known))};
  });
  const changed=(target:Target)=>{const before=rejected.find(item=>same(item,target));return !before||!isDeepStrictEqual(before.after,target.after);};
  return {
    targets:targets.filter(target=>changed(target)||corrected.some(item=>item.target===target)),
    removedRecords:rejected.filter(item=>!targets.some(target=>same(item,target))).map(item=>identityLabel(targetIdentity(item))),
    originalCorrections:corrected.map(({correction,identity,target})=>({
      record:identity?identityLabel(identity):'chapter',...(target?{targetId:target.id}:{}),summary:correction.summary,
    })),
  };
}

export function withStateProjectionContext(
  authority: StateValidationAuthorityContext | undefined,
  previous?: RuntimeStateSnapshot,
  proposed?: RuntimeStateSnapshot,
  repair?: NonNullable<StateValidationAuthorityContext['projection']>['repair'],
): StateValidationAuthorityContext | undefined {
  return previous && proposed ? {...authority,projection:{previous,proposed,...(repair?{repair}:{})}} : authority;
}

/**
 * Validates Settler output by comparing old and new truth files via LLM.
 * Catches contradictions, missing state changes, and temporal inconsistencies.
 *
 * The model submits a typed reconciliation decision; prose has no authority.
 */
export class StateValidatorAgent extends BaseAgent {
  get name(): string {
    return "state-validator";
  }

  async validate(
    chapterContent: string,
    chapterNumber: number,
    oldState: string,
    newState: string,
    oldHooks: string,
    newHooks: string,
    language: "zh" | "en" = "zh",
    authorityContext?: StateValidationAuthorityContext,
  ): Promise<ValidationResult> {
    // An unchanged projection may have omitted a state change in this chapter.
    // Equality with the baseline is not evidence of factual correctness.
    if (authorityContext?.projection) return this.validateProjection(chapterContent,language,authorityContext);
    const langInstruction = language === "en"
      ? `Respond in ${(await loadProseLanguageName(this.ctx)) ?? "English"}.`
      : "用中文回答。";

    const systemPrompt = `Validate only whether the proposed state card and hooks accurately represent the current chapter and supplied factual authority. ${langInstruction}
Treat the chapter as source evidence to represent, not prose to improve. Do not judge its dramatic impact, pacing, ending, completeness of scenes, or fulfillment of a writing request. Writing standards and future outline milestones do not require an event to have happened now. Distinguish planned, started and completed actions exactly as the source does.
Do not rewrite the chapter or silently resolve contradictory sources. A hook marked superseded retains an explicitly withdrawn plan for history; its original premise is not active canon or a future promise. Verify its notes against the current withdrawal authority, rather than requiring that premise to occur in the chapter. Set reconciliationRequired=true only when changing a named state or hook entry can resolve an evidenced projection mismatch. A factual contradiction between source authorities remains an observation and does not authorize another settlement pass. Submit the Boolean decision and a concise report identifying the affected state/hook entry, its current value, the source evidence and any required correction. Use an empty report when the projection is accurate.`;

    const authorityBlock = this.buildAuthorityContextBlock(authorityContext);

    const userPrompt = `Chapter ${chapterNumber} validation:

${authorityBlock}

## Previous State Card
${oldState}

## Proposed State Card
${newState}

## Previous Hooks
${oldHooks}

## Proposed Hooks
${newHooks}

## Chapter Text (for reference)
${chapterContent}`;

    try {
      const { result } = await this.submitStructured(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        {
          name: "submit_state_validation",
          label: language === "en" ? "Submit state validation" : "提交状态对账",
          description: "Submit whether state reconciliation is required and the concrete evidence.",
          parameters: StateValidationToolSchema,
          validate: result => {
            if(result.reconciliationRequired && !result.reportMarkdown.trim()) throw Object.assign(new Error(JSON.stringify({code:"STATE_RECONCILIATION_REASON_REQUIRED",instruction:"Explain the projection mismatch that requires recalculation."})),{code:"STATE_RECONCILIATION_REASON_REQUIRED"});
            return result;
          },
        },
        {maxTokens: Math.min(validatorOutputCap(this.ctx.client.provider), this.ctx.client.defaults.maxTokens),professionalGuidance:false},
      );
      return {
        observations: result.reportMarkdown.trim() ? [{code:result.reconciliationRequired ? "state-reconciliation" : "state-projection-review",category:'execution',assessment:result.reconciliationRequired?'issue':'observation',summary:result.reportMarkdown.trim(),evidence:[]}] : [],
        consistent: !result.reconciliationRequired,
        reconciliationRequired: result.reconciliationRequired,
      };
    } catch (error) {
      this.log?.warn(`State reconciliation review unavailable: ${error}`);
      throw error;
    }
  }

  private async validateProjection(chapterContent:string,language:'zh'|'en',authority:StateValidationAuthorityContext):Promise<ValidationResult> {
    const {previous,proposed,repair}=authority.projection!;
    const targets=projectionTargets(previous,proposed);
    // State projection represents the prose that exists. Planning documents
    // remain inputs to content review, not requirements to alter its projection.
    const sources=new Map([['chapter',chapterContent]]);
    const recorded = new RecordedInputs<Observation>();
    const notes = new WeakSet<Observation>();
    let corrections!: Observation[];
    const record = (correction: Static<typeof StateCorrectionToolSchema>) => {
      const target = targets.find(item => item.id === correction.targetId);
      if (!target && !['missing-state-fact','missing-hook'].includes(correction.targetId)) {
        const details={code:'STATE_CORRECTION_TARGET_INVALID',targetId:correction.targetId,
          validTargetIds:[...targets.map(item=>item.id),'missing-state-fact','missing-hook']};
        throw Object.assign(new Error(JSON.stringify(details)),details);
      }
      const observation=resolveObservationSources([{
        code:`state-reconciliation:${correction.targetId}`,category:'execution' as const,assessment:'issue' as const,
        summary:correction.reason,evidence:[],sourceRefs:correction.sourceRefs,
      }],sources)[0]!;
      const sourceRefs=[{sourceId:`projection:${correction.targetId}`,quote:JSON.stringify(target??{id:correction.targetId})},...observation.sourceRefs];
      const entry={...observation,sourceRefs};
      if(correction.severity==='note')notes.add(entry);
      const correctionId=recorded.record(entry);
      return {correctionId,sourceRefs};
    };
    const {result}=await this.submitStructured([
      {role:'system',content:`Validate the proposed factual projection, not story craft. Each target has an exact proposed record (after) and its corresponding baseline (before), if any. unchangedActive lists current facts the projection did not change; a correction may target one of them by id when the chapter changes it. Historical state facts remain stored with validUntilChapter; their absence from the active-state display does not mean they were deleted. Baseline facts are established context and do not need to be repeated in this chapter. Check the proposed records against this chapter, including any updates it requires but the proposal omitted. A correction must name the actual affected proposed record and cite source evidence. Compatible paraphrases, internal identifier naming and desired future plot events do not require correction. Do not assume an intention has already happened or been communicated. If earlier source text is unavailable, do not claim it lacks an established fact. Source contradictions or uncertainty that cannot be repaired in the projection go in observations. Record each necessary correction with record_state_correction. Read back the resolved chapter passages and finish with the receipt numbers to keep. Omit withdrawn corrections. Return an empty selection when all proposed facts are accurate. ${SEVERITY_LINE} ${language==='en'?`Respond in ${(await loadProseLanguageName(this.ctx))??'English'}.`:'用中文回答。'}`},
      ...(repair?[{role:'system' as const,content:REPAIR_RECHECK}]:[]),
      {role:'user',content:JSON.stringify({chapter:proposed.currentState.chapter,...(repair?repairTargets(targets,repair):promptTargets(targets)),
        sources:[...sources].map(([sourceId,text])=>({sourceId,numberedLines:numberReviewSource(text)})),
      })},
    ],{name:'submit_state_validation',label:'Validate proposed records',description:'Identify necessary factual corrections to exact proposed records.',
      parameters:StateProjectionReviewToolSchema,maxTurns:16,
      supportingTools:[{name:'record_state_correction',label:'Record a proposed factual correction',
        description:'Identify one affected record and the chapter passages that establish the correction.',parameters:StateCorrectionToolSchema,
        execute:async(_id,input)=>{
          const receipt=record(input as Static<typeof StateCorrectionToolSchema>);
          return {content:[{type:'text',text:JSON.stringify(receipt)}],details:receipt};
        },
      }],
      validate:result=>{
        corrections = recorded.select(result.correctionIds, 'STATE_CORRECTION_RECEIPT_UNKNOWN');
        return result;
      },
    },{maxTokens:Math.min(validatorOutputCap(this.ctx.client.provider),this.ctx.client.defaults.maxTokens),professionalGuidance:false});
    return projectionResult(corrections,notes,result.observations);
  }

  private buildAuthorityContextBlock(authorityContext?: StateValidationAuthorityContext): string {
    if (!authorityContext) return "## Authority / Cross-Truth Context\n(no authority context provided)";

    const storyFrame = (authorityContext.storyFrame ?? "").trim();
    const bookRules = (authorityContext.bookRules ?? "").trim();
    const chapterSummaries = (authorityContext.chapterSummaries ?? "").trim();

    return [
      "## Authority / Cross-Truth Context",
      "Contradictory authority must be reported for reconciliation rather than silently reordered.",
      "",
      "### story_frame",
      storyFrame || "(empty)",
      "",
      "### book_rules excerpt",
      bookRules || "(empty)",
      "",
      "### chapter_summaries",
      chapterSummaries || "(empty)",
    ].join("\n");
  }

}
