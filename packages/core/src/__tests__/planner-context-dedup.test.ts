import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it,vi} from 'vitest';
import {PlannerAgent} from '../agents/planner.js';
import {ComposerAgent} from '../agents/composer.js';
import {buildPlannerUserMessage} from '../agents/planner-prompts.js';
import {createInitialRuntimeState} from '../state/runtime-state-store.js';
import type {LLMClient} from '../llm/provider.js';
import type {ChapterMemo,ContextPackage} from '../models/input-governance.js';

// A client whose context window holds everything, so selection runs in
// "complete" mode and never calls a model.
const client={_piModel:{contextWindow:200_000},defaults:{maxTokens:1000}} as unknown as LLMClient;
const book={id:'story',title:'Story',genre:'general',platform:'other' as const,status:'active' as const,targetChapters:3,chapterWordCount:1000,language:'en' as const,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
const BRIEF='BRIEF-MARKER: a lighthouse keeper finds a letter addressed to her future self.';
const FOCUS='FOCUS-MARKER: keep the next chapters on the storm night.';
const count=(text:string,needle:string)=>text.split(needle).length-1;

const roots:string[]=[];
afterEach(async()=>{vi.restoreAllMocks();await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})));});

async function bookWith(files:Record<string,string>):Promise<{root:string,bookDir:string}>{
  const root=await mkdtemp(join(tmpdir(),'inkos-planner-dedup-'));
  roots.push(root);
  const bookDir=join(root,'works/story/source');
  await createInitialRuntimeState({bookDir,language:'en'});
  for(const [path,content] of Object.entries(files))await writeFile(join(bookDir,'story',path),content);
  await mkdir(join(bookDir,'story/outline'),{recursive:true});
  return {root,bookDir};
}

async function plannerPrompt(bookDir:string,root:string,externalContext?:string):Promise<{message:string,context:ContextPackage}>{
  let captured:{contextPackage:ContextPackage,currentInstruction?:string}|undefined;
  vi.spyOn(PlannerAgent.prototype,'planChapterMemo').mockImplementation(async(input)=>{
    captured=input;
    return {chapter:2,goal:'Plan chapter 2.',body:'Plan body.',threadRefs:[]} as ChapterMemo;
  });
  await new PlannerAgent({client,model:'fixture',projectRoot:root}).planChapter({book,bookDir,chapterNumber:2,externalContext});
  if(!captured)throw new Error('planner was not called');
  return {
    context:captured.contextPackage,
    message:buildPlannerUserMessage({chapterNumber:2,contextPackage:captured.contextPackage,currentInstruction:captured.currentInstruction,lengthBudget:{target:1000,unit:'words'},language:'en'}),
  };
}

it('shows the book brief and current focus to the planner once each when brief.md repeats author_intent.md',async()=>{
  // `book create --brief` writes the same text to brief.md and author_intent.md.
  const {root,bookDir}=await bookWith({'brief.md':BRIEF,'author_intent.md':BRIEF,'current_focus.md':FOCUS});
  const {message}=await plannerPrompt(bookDir,root);
  expect(count(message,'BRIEF-MARKER')).toBe(1);
  expect(count(message,'FOCUS-MARKER')).toBe(1);
});

it('keeps a brief.md that differs from author_intent.md and a one-off instruction, each once',async()=>{
  const {root,bookDir}=await bookWith({'brief.md':'ORIGINAL-BRIEF-MARKER','author_intent.md':BRIEF,'current_focus.md':FOCUS});
  const {message}=await plannerPrompt(bookDir,root,'INSTRUCTION-MARKER: open on the beach.');
  expect(count(message,'ORIGINAL-BRIEF-MARKER')).toBe(1);
  expect(count(message,'BRIEF-MARKER: a lighthouse')).toBe(1);
  expect(count(message,'FOCUS-MARKER')).toBe(1);
  expect(count(message,'INSTRUCTION-MARKER')).toBe(1);
});

it('still gives the planner a goal when the book has no seed files',async()=>{
  const {root,bookDir}=await bookWith({});
  const {context}=await plannerPrompt(bookDir,root);
  expect(context.selectedContext.find(entry=>entry.source==='runtime/chapter_memo')?.excerpt).toContain('Continue chapter 2');
});

it('does not repeat a task goal in the synthesized memo excerpt',async()=>{
  const {root,bookDir}=await bookWith({});
  const goal='GOAL-MARKER: revise the storm scene.';
  const selected=await new ComposerAgent({client,model:'fixture',projectRoot:root}).selectTaskContext({bookDir,chapterNumber:2,goal,language:'en'});
  const memo=selected.selectedContext.find(entry=>entry.source==='runtime/chapter_memo');
  expect(count(memo?.excerpt??'','GOAL-MARKER')).toBe(1);
});

it('gives the planner room to think on claude-code and keeps the 8192 cap elsewhere',async()=>{
  const caps:Record<string,number|undefined>={};
  for(const provider of ['claude-code','openai']){
    const providerClient={...client,provider,defaults:{maxTokens:64_000}} as unknown as LLMClient;
    const planner=new PlannerAgent({client:providerClient,model:'fixture',projectRoot:'.'});
    vi.spyOn(planner as unknown as {submitStructured:(...args:unknown[])=>unknown},'submitStructured').mockImplementation(async(...args:unknown[])=>{
      caps[provider]=(args[2] as {maxTokens?:number}).maxTokens;
      return {result:{goal:'g',body:'b',threadRefs:[]}};
    });
    await planner.planChapterMemo({chapterNumber:2,contextPackage:{chapter:2,selectedContext:[]},language:'en',lengthSpec:{target:1000,countingMode:'en_words'} as never});
  }
  expect(caps).toEqual({'claude-code':32_768,openai:8192});
});
