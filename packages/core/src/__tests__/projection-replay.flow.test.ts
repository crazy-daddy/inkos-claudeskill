import {mkdtemp, mkdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {withExecutionEvidence} from '../harness/execution-evidence.js';
import {retrieveMemorySelection} from '../utils/memory-retrieval.js';
import type {ChapterMeta} from '../models/chapter.js';
import type {RuntimeStateSnapshot} from '../state/state-reducer.js';
import {applyRuntimeStateDelta} from '../state/state-reducer.js';
import {StateManager} from '../state/manager.js';
import {createWorkManifest,loadWorkManifest,saveWorkManifest} from '../harness/work-store.js';
import {syncWorkSourceArtifacts} from '../harness/source-sync.js';
import {PipelineRunner} from '../pipeline/runner.js';
import {firstPendingChapterProjection,replayChapterProjections} from '../pipeline/chapter-projection-replay.js';
import {buildRuntimeStateArtifactsFromSnapshot,createInitialRuntimeState,loadRuntimeStateSnapshot,loadRuntimeStateSnapshotAtChapter,runtimeProjectionWrites} from '../state/runtime-state-store.js';
import {commitAtomicFileSet} from '../utils/atomic-file-set.js';

it('recovers an unprojected middle chapter and its descendants from the last sound checkpoint in one state-only commit',async()=>{
  const root=await mkdtemp(join(tmpdir(),'inkos-projection-replay-')),bookId='marsh',state=new StateManager(root),bookDir=state.bookDir(bookId);
  try {
    await saveWorkManifest(root,createWorkManifest({id:bookId,title:'Tide watch',profileId:'longform-novel',language:'en'}));
    const now=new Date().toISOString();
    await state.saveBookConfig(bookId,{id:bookId,title:'Tide watch',genre:'general',platform:'other',status:'active',language:'en',
      targetChapters:4,chapterWordCount:1000,createdAt:now,updatedAt:now});
    await mkdir(join(bookDir,'chapters'),{recursive:true});
    const initial=await createInitialRuntimeState({bookDir,language:'en'});
    await state.snapshotState(bookId,0);
    const delta=(n:number,body:string)=>({chapter:n,factOps:{upsert:[],expire:[]},hookOps:{upsert:[],mention:[],resolve:[],defer:[]},newHookCandidates:[],
      chapterSummary:{chapter:n,title:'Log '+n,characters:'Ada',events:body,stateChanges:'',hookActivity:'',mood:'calm',chapterType:'log'}});
    const next=(snapshot:RuntimeStateSnapshot,n:number,body:string)=>buildRuntimeStateArtifactsFromSnapshot({snapshot,delta:delta(n,body),language:'en'});
    const bodies=['The reed bends.','The marker floats.','The tide turns.'];
    const paths=bodies.map((_,i)=>'chapters/'+String(i+1).padStart(4,'0')+'_Log.md');
    const index:ChapterMeta[]=bodies.map((_,i)=>({number:i+1,title:'Log '+(i+1),wordCount:3,createdAt:now,updatedAt:now,provenance:'generated',
      observations:[{code:'writer-choice',assessment:'observation',category:'quality',summary:'A scene decision.',evidence:[]}]}));
    const first=next(initial,1,bodies[0]!);
    // Previous releases could jump from one to three, leaving the second checkpoint at one.
    const legacy={...next({...first.snapshot,manifest:{...first.snapshot.manifest,lastAppliedChapter:2}},3,bodies[2]!)};
    await commitAtomicFileSet({rootDir:bookDir,writes:[
      ...paths.map((relativePath,i)=>({relativePath,content:bodies[i]+'\n\n'})),
      {relativePath:'chapters/index.json',content:JSON.stringify(index)},
      ...['story/book_rules.md','story/outline/story_frame.md','story/outline/volume_map.md'].map(relativePath=>({relativePath,content:'Tide watch.'})),
      ...runtimeProjectionWrites('story/snapshots/1',first),...runtimeProjectionWrites('story/snapshots/2',first),
      ...runtimeProjectionWrites('story/snapshots/3',legacy),...runtimeProjectionWrites('story',legacy),
    ]});
    const before=await syncWorkSourceArtifacts({projectRoot:root,workId:bookId,accept:true});
    expect(await firstPendingChapterProjection(bookDir,index,await loadRuntimeStateSnapshot(bookDir))).toBe(2);
    expect(()=>applyRuntimeStateDelta({snapshot:first.snapshot,delta:delta(3,bodies[2]!)})).toThrow(expect.objectContaining({code:'STATE_PROJECTION_GAP',firstPendingChapter:2}));
    const runner=new PipelineRunner({projectRoot:root,model:'unused',client:{} as never});
    await expect(runner.writeNextChapter(bookId)).rejects.toMatchObject({code:'STATE_PROJECTION_GAP',recovery:{action:'longform__resync_chapter_state',parameters:{chapterNumber:2}}});
    let interrupt=true;const calls:number[]=[];
    const records: Array<{type:string;payload:Record<string,unknown>}> = [];
    const inEpisode = <T>(task:()=>T)=>withExecutionEvidence((type,payload)=>records.push({type,payload}),task,undefined,undefined,undefined,undefined,
      type=>records.filter(event=>event.type===type).map(event=>event.payload));
    const repair=(start=2)=>replayChapterProjections({projectRoot:root,bookDir,bookId,chapters:index,first:start,language:'en',project:async(c,baseline)=>{
      calls.push(c.number);expect(baseline.manifest.lastAppliedChapter).toBe(c.number-1);
      if(interrupt&&c.number===3)throw Object.assign(new Error('validator interrupted'),{code:'MODEL_EMPTY_RESPONSE'});
      const body=(await readFile(join(bookDir,paths[c.number-1]!),'utf8')).trimEnd();
      return next(baseline,c.number,body);
    }});
    await expect(repair()).rejects.toMatchObject({code:'MODEL_EMPTY_RESPONSE'});
    expect(await loadWorkManifest(root,bookId)).toEqual(before);
    expect((await loadRuntimeStateSnapshotAtChapter({bookDir,chapterNumber:2,language:'en'})).manifest.lastAppliedChapter).toBe(1);
    interrupt=false;expect(await inEpisode(()=>repair())).toEqual({rebuiltChapters:[2,3],reusedChapters:[]});expect(calls).toEqual([2,3,2,3]);
    const after=await loadWorkManifest(root,bookId);
    const authored=(m:typeof before)=>m.artifacts.filter(a=>a.revisions.some(r=>paths.some(path=>'source/'+path===r.path)));
    expect(authored(after)).toEqual(authored(before));
    const live=await loadRuntimeStateSnapshot(bookDir);
    expect(live.chapterSummaries.rows.map(r=>r.events)).toEqual(bodies);
    expect(await firstPendingChapterProjection(bookDir,index,live)).toBeUndefined();
    expect((await loadRuntimeStateSnapshotAtChapter({bookDir,chapterNumber:2,language:'en'})).manifest.lastAppliedChapter).toBe(2);
    expect((await state.loadChapterIndex(bookId)).map(c=>c.observations)).toEqual(index.map(c=>c.observations));
    const earlier=await retrieveMemorySelection({bookDir,chapterNumber:2,checkpointChapter:2,goal:'the tide',semanticSelector:async r=>r.candidates.map(c=>c.id)});
    expect(earlier.lookupSummaries.map(row=>row.chapter)).toEqual([1,2]);
    expect(await inEpisode(()=>repair(3))).toEqual({rebuiltChapters:[],reusedChapters:[3]});
    expect(calls).toEqual([2,3,2,3]);
    expect(await loadWorkManifest(root,bookId)).toEqual(after);
    await syncWorkSourceArtifacts({projectRoot:root,workId:bookId,accept:true,writes:[{relativePath:'works/'+bookId+'/source/'+paths[2],content:'The tide recedes.'}]});
    expect(await inEpisode(()=>repair(3))).toEqual({rebuiltChapters:[3],reusedChapters:[]});
    expect((await loadRuntimeStateSnapshot(bookDir)).chapterSummaries.rows.at(-1)?.events).toBe('The tide recedes.');
    expect(await repair(3)).toEqual({rebuiltChapters:[3],reusedChapters:[]});
  } finally {await rm(root,{recursive:true,force:true});}
});

it('a sync replay replaces a chapter\'s old state notes with its new ones, and the follow-up review keeps them',async()=>{
  const {seedBookAtChapter3,startModelStub,gateRunner,BOOK_ID}=await import('./helpers/state-flag-book.js');
  const root=await mkdtemp(join(tmpdir(),'inkos-replay-notes-'));
  const stub=await startModelStub();
  try{
    const {state}=await seedBookAtChapter3(root,{pendingChapter4:true});
    const runner=gateRunner(root,stub);
    stub.scriptValidations([[{targetId:'fact-0',severity:'note'}]]);
    await runner.resyncChapterStateAndAudit(BOOK_ID,4);
    stub.scriptValidations([[{targetId:'fact-0',severity:'note'}]]);
    await runner.resyncChapterStateAndAudit(BOOK_ID,4);
    const entry4=(await state.loadChapterIndex(BOOK_ID)).find(c=>c.number===4)!;
    expect(entry4.observations.filter(o=>o.code==='state-projection-review').map(o=>o.summary))
      .toEqual(['Gate reason 2: the record contradicts line 1.']);
  }finally{
    await stub.close();
    await rm(root,{recursive:true,force:true});
  }
},120_000);
