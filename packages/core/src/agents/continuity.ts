import { BaseAgent } from "./base.js";
import type { ContextPackage } from "../models/input-governance.js";
import { renderNarrativeSelectedContext } from "../utils/narrative-control.js";
import { numberReviewSource, type Observation } from "../models/observation.js";
import {loadWorkManifest} from '../harness/work-store.js';
import {readArtifactRevision} from '../harness/artifact-reader.js';
import {currentExecutionBaselineWork} from '../harness/execution-evidence.js';
import {chapterDocumentBody} from '../utils/chapter-document.js';
import {changedSourceRegion} from '../utils/source-text.js';
import {chapterReviewContentHash} from '../utils/chapter-review-hash.js';
import {RE_REVIEW_PROMPT,RE_REVIEW_PROMPT_ZH} from '../pipeline/re-review.js';
import {reviewOutputCap} from '../llm/claude-code/output-caps.js';

export interface AuditResult {
  readonly observations: ReadonlyArray<Observation>;
  readonly summary: string;
  readonly unavailable?: boolean;
  readonly reviewedContentHash?: string;
  readonly reviewedArtifact?: {workId:string;artifactId:string;revisionId:string};
  readonly tokenUsage?: {
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
  };
}

export const VOICE_DRIFT_CODE = "voice-drift";
export const CRAFT_NOTE_CODE = "craft-note";

/** Keeps the first finding whose code starts with `code` as one observation without repair scope, renamed to exactly `code`; drops later ones. */
export function foldOnce<T extends Observation>(observations: ReadonlyArray<T>, code: string): T[] {
  const result: T[] = [];
  let seen = false;
  for (const observation of observations) {
    if (!observation.code.startsWith(code)) { result.push(observation); continue; }
    if (seen) continue;
    seen = true;
    const { repairScope: _repairScope, ...rest } = observation;
    result.push({ ...rest, code, assessment: "observation" } as unknown as T);
  }
  return result;
}

export const foldVoiceDrift = <T extends Observation>(observations: ReadonlyArray<T>): T[] => foldOnce(observations, VOICE_DRIFT_CODE);

export class ContinuityAuditor extends BaseAgent {
  get name(): string {
    return "continuity-auditor";
  }

  async auditChapter(
    _bookDir: string,
    chapterContent: string,
    chapterNumber: number,
    _genre: string | undefined,
    options: {
      readonly language: "zh" | "en";
      readonly contextPackage: ContextPackage;
      readonly temperature?: number;
      readonly priorFindings?: readonly Observation[];
      /**
       * A revise's pre-edit text, for a review that runs before the revision is
       * saved (so the saved revisions cannot supply the comparison). With
       * `changedRanges` the host applied the revise as those replacements only,
       * so the review gets the changed passages, not the whole earlier text.
       */
      readonly revision?: { readonly before: string; readonly changedRanges?: ReadonlyArray<{ readonly before: string; readonly after: string }> };
      /** Earlier observations of this chapter: listed so the re-review does not report them again as issues. */
      readonly alreadySeen?: readonly Observation[];
      /** A re-review (with `revision`) is scoped to the changed passages unless the caller asks for the whole chapter. */
      readonly wholeChapter?: boolean;
      /** The revise's request, for the re-review. */
      readonly revisionRequest?: string;
    },
  ): Promise<AuditResult> {
    const isEnglish = options.language === "en";
    const scopedReReview = options.revision !== undefined && options.wholeChapter !== true;
    const auditFormat = isEnglish
      ? " Identify each observation with a code, assessment and exact numbered source lines. Do not estimate length; the host computes it. Return a concise overall summary. An empty observations array is valid."
      : "为每条观察提交代码、判断以及所给编号原文中的确切证据行。不估算字数，字数由宿主计算。提交简短总结，observations 为空是合法结果。";
    const systemPrompt = scopedReReview
      ? (isEnglish ? RE_REVIEW_PROMPT : RE_REVIEW_PROMPT_ZH) + auditFormat
      : isEnglish
      ? "Audit this chapter against the activated review Skill and supplied governed context. Identify each observation with a code, assessment and exact numbered source lines. Do not estimate length; the host computes it. Return a concise overall summary. An empty observations array is valid. Trace the opening pressure, decisive choice and changed end state. Find the strongest passage where cutting a beat would lose nothing, a promised story line stalls, dialogue becomes interchangeable, or narration explains what the scene already showed. Report it as at most one observation with code craft-note: cite the lines, the reader consequence and the smallest edit. Return no craft note if none is supported."
      : "按已激活的审稿 Skill 和权威上下文审查本章。为每条观察提交代码、判断以及所给编号原文中的确切证据行。不估算字数，字数由宿主计算。提交简短总结，observations 为空是合法结果。梳理本章的开场压力、关键抉择和结尾状态变化。找出最明显的一处：删掉某个节拍也不损失什么、已承诺的故事线停滞、对白换人说也一样，或叙述在解释场景已经呈现的内容。最多报告一条代码为 craft-note 的观察：引用行号，说明对读者的影响和最小改法。没有证据支持时不报告 craft-note。";
    const governedContext = renderNarrativeSelectedContext(
      options.contextPackage.selectedContext,
      options.language,
    );
    const sources = new Map([["governed-context", governedContext], [`chapter-${chapterNumber}`, chapterContent]]);
    const primarySourceId=`chapter-${chapterNumber}`;
    let reviewedArtifact:AuditResult['reviewedArtifact'];
    let comparison:{scope:'episode_start'|'parent_revision';sourceId:string;before:{revisionId:string;checksum:string};after:{revisionId:string;checksum:string};changedRegion:ReturnType<typeof changedSourceRegion>}|undefined;
    if(this.ctx.bookId){
      let work;
      try{work=await loadWorkManifest(this.ctx.projectRoot,this.ctx.bookId);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
      const prefix=`source/chapters/${String(chapterNumber).padStart(4,'0')}_`;
      const artifact=work?.artifacts.find(a=>a.revisions.some(r=>r.id===a.currentRevisionId&&r.path.startsWith(prefix)&&r.path.endsWith('.md')));
      if(work&&artifact?.currentRevisionId){
        const current=await readArtifactRevision({projectRoot:this.ctx.projectRoot,workId:work.id,artifactId:artifact.id,revisionId:artifact.currentRevisionId});
        const body=(text:string)=>chapterDocumentBody(text,chapterNumber,'',options.language);
        // A draft audit must not claim the identity of a different persisted revision.
        if(body(current.bytes.toString('utf8'))===chapterContent){
          reviewedArtifact={workId:work.id,artifactId:artifact.id,revisionId:current.revision.id};
          const baseline=currentExecutionBaselineWork();
          const beforeId=baseline===undefined?current.revision.parentRevisionId:baseline?.id===work.id?baseline.artifacts.find(a=>a.id===artifact.id)?.currentRevisionId:undefined;
          if(beforeId){
            const before=await readArtifactRevision({projectRoot:this.ctx.projectRoot,workId:work.id,artifactId:artifact.id,revisionId:beforeId});
            const beforeText=body(before.bytes.toString('utf8'));
            const sourceId=beforeId===current.revision.id?primarySourceId:`${primarySourceId}@${beforeId}`;
            if(sourceId!==primarySourceId)sources.set(sourceId,beforeText);
            comparison={scope:baseline===undefined?'parent_revision':'episode_start',sourceId,before:{revisionId:beforeId,checksum:before.revision.checksum},after:{revisionId:current.revision.id,checksum:current.revision.checksum},changedRegion:changedSourceRegion(beforeText,chapterContent)};
          }
        }
      }
    }
    let hostVerifiedEdit:{scope:'host_verified_ranges';changedPassages:ReadonlyArray<{before:string;after:string}>}|undefined;
    if(!comparison&&options.revision&&options.revision.before!==chapterContent){
      const {before,changedRanges}=options.revision;
      if(changedRanges?.length){
        hostVerifiedEdit={scope:'host_verified_ranges',changedPassages:changedRanges.map(({before,after})=>({before,after}))};
      }else{
        const sourceId=`${primarySourceId}@pre-edit`;
        sources.set(sourceId,before);
        comparison={scope:'parent_revision',sourceId,
          before:{revisionId:'pre-edit',checksum:chapterReviewContentHash(before,chapterNumber)},
          after:{revisionId:'post-edit',checksum:chapterReviewContentHash(chapterContent,chapterNumber)},
          changedRegion:changedSourceRegion(before,chapterContent)};
      }
    }
    const prior = options.priorFindings ?? [];
    const requiredChecks = new Map(prior.map(finding => [finding.code, finding.reviewQuestion ?? finding.summary]));
    const alreadySeen = (options.alreadySeen ?? []).map(({code,summary})=>({code,summary}));
    const userPrompt = JSON.stringify({ chapterNumber,comparison,...(hostVerifiedEdit?{revisionEdit:hostVerifiedEdit}:{}),
      ...(options.revisionRequest?.trim() ? {revisionRequest:options.revisionRequest} : {}),
      ...(prior.length ? {previousFindings:prior.map(({code,summary,sourceRefs})=>({code,summary,sourceRefs}))} : {}),
      ...(alreadySeen.length ? {alreadySeen} : {}), sources: [...sources].map(([sourceId, content]) => ({ sourceId, numberedLines: numberReviewSource(content) })) });

    const { result, usage } = await this.submitSourcedReview(
      [
        { role: "system", content: systemPrompt },
        ...(comparison?[{role:'system' as const,content:'Separately check the actual before/current changes against the author-authorized revision region. Classify verified changes outside that region as scope and cite both versions. Classify ordinary content findings as quality and tool/external-operation claims as execution. Missing comparison evidence is unavailable, not a scope violation.'
          +(scopedReReview?'':' A narrow edit request does not narrow a separately requested whole-chapter review.')}]:[]),
        ...(hostVerifiedEdit?[{role:'system' as const,content:'revisionEdit lists the passages this revision replaced, before and after. The host applied the revision as exactly these replacements and verified that all other text is byte-identical to the pre-edit chapter, so do not report unchanged-text or scope concerns. Check that each replacement reads correctly in its surrounding text.'}]:[]),
        ...(prior.length ? [{role:"system" as const,content:"Use the supplied finding codes for the required checks. Cite the current chapter for each substantive disposition. Use unavailable when the current sources do not settle a check."}] : []),
        { role: "user", content: userPrompt },
      ],
      sources, {
        name: "submit_chapter_review",
        label: isEnglish ? "Submit chapter review" : "提交章节审稿",
        description: isEnglish
          ? "Submit evidence-backed observations only."
          : "只提交有证据的审稿观察。",
      },
      { temperature: options.temperature, maxTokens: Math.min(reviewOutputCap(this.ctx.client.provider), this.ctx.client.defaults.maxTokens),categoryRequired:!!comparison,requiredChecks,
        validateObservations:observations=>{
          for(const finding of observations){
            if(requiredChecks.has(finding.code) && (finding.category==='scope'||finding.category==='execution'||
              (finding.assessment!=='unavailable' && !finding.sourceRefs.some(ref=>ref.sourceId===primarySourceId)))){
              throw Object.assign(new Error("Reassess this content finding using evidence from the current chapter or report that the evidence is unavailable."),
                {code:"CHAPTER_RECHECK_EVIDENCE_REQUIRED",findingCode:finding.code});
            }
          }
          for(const observation of observations.filter(item=>item.category==='scope'&&item.assessment==='issue')){
            const ids=new Set(observation.sourceRefs.map(ref=>ref.sourceId));
            if(!comparison||comparison.before.revisionId===comparison.after.revisionId||!ids.has(comparison.sourceId)||!ids.has(primarySourceId))throw Object.assign(new Error('A scope violation requires distinct verified before/current sources and citations to both.'),{code:'REVIEW_SCOPE_EVIDENCE_REQUIRED'});
          }
        },
      },
    );
    const reviewedContentHash = chapterReviewContentHash(chapterContent,chapterNumber);
    return {
      observations: foldOnce(foldOnce(result.observations, VOICE_DRIFT_CODE), CRAFT_NOTE_CODE).map(observation => ({...observation,targetHash:reviewedContentHash})),
      summary: result.summary,
      tokenUsage: usage,
      reviewedContentHash,
      ...(reviewedArtifact?{reviewedArtifact}:{}),
    };
  }
}
