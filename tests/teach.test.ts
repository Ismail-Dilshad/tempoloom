// Teaching the brain with videos: measuring, the noise filters, patterns, deletion and the page's server.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ffmpeg,run} from '../src/renderer/ffmpeg-encoder.js';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tl-teach-'));
const env={VIDEO_WORKSPACE:path.join(tmp,'ws'),TEMPOLOOM_BRAIN_DIR:path.join(tmp,'brain'),TEMPOLOOM_BRAIN_DB:path.join(tmp,'brain.db'),TEMPOLOOM_KNOWLEDGE_DIR:path.join(tmp,'know'),TEMPOLOOM_SETTINGS_DIR:path.join(tmp,'settings')},before={...process.env};
/** A test video: six shots of `shot` seconds, with a click every `beat` seconds. */
async function clip(name:string,shot:number,beat:number){
 const out=path.join(tmp,name+'.mp4'),c=(col:string)=>['-f','lavfi','-i',`color=c=${col}:s=180x320:d=${shot}:r=25`];
 await run(ffmpeg,['-v','error','-y',...c('0x0B3B3C'),'-f','lavfi','-i',`testsrc2=s=180x320:d=${shot}:r=25`,...c('0xFF6B4A'),...c('0x334455'),...c('0xFFF1D6'),'-f','lavfi','-i',`testsrc=s=180x320:d=${shot}:r=25`,
  '-f','lavfi','-i',`aevalsrc='0.6*sin(2*PI*880*t)*exp(-30*mod(t,${beat}))':d=40:s=22050`,'-filter_complex','[0][1][2][3][4][5]concat=n=6:v=1:a=0[v]','-map','[v]','-map','6:a','-shortest','-pix_fmt','yuv420p','-c:v','libx264','-preset','ultrafast','-c:a','aac',out]);
 return out;
}
type TT=typeof import('../src/engine/teach/teach.js');
let T:TT,closeDb:()=>void,files:Record<string,string>={};
beforeAll(async()=>{
 Object.assign(process.env,env);
 T=await import('../src/engine/teach/teach.js');closeDb=(await import('../src/engine/brain/db.js')).closeDb;
 (await import('../src/engine/brain/brain.js')).sync();
 for(const [n,s,b] of [['a',1,.5],['b',1.2,.6],['c',.96,.48],['far',4,.5],['bad1',3,.5],['bad2',3.4,.5]] as const)files[n]=await clip(n,s,b);
},180000);
afterAll(()=>{closeDb();for(const k of Object.keys(env))before[k]===undefined?delete process.env[k]:process.env[k]=before[k];fs.rmSync(tmp,{recursive:true,force:true});});
const teachFile=async(name:string,o:Partial<import('../src/engine/teach/teach.js').TeachInput>={})=>{const d=await T.draftFromFile(files[name]!);return T.teach(d.id,{title:name,verdict:'good',topics:['pacing','audio','transitions'],...o});};

describe('teach',()=>{
 let first='';
 it('measures a video, prepares frame sheets and keeps the original file',async()=>{
  const v=await teachFile('a',{prompt:'learn the cut rhythm',marks:[{t:2,note:'the cut'}]});first=v.id;
  expect(v.status).toBe('waiting');
  const m=v.measured!;
  expect(m.pacing.cuts).toBe(5);expect(m.pacing.shotMedian).toBeCloseTo(1,1);expect(m.pacing.firstCut).toBeCloseTo(1,1);
  expect(m.sound!.bpm).toBeGreaterThan(110);expect(m.sound!.bpm).toBeLessThan(130);expect(m.sound!.cutsOnBeat).toBeGreaterThan(.7);
  expect(m.color.brightness).toBeGreaterThan(.2);expect(v.fingerprint).toHaveLength(83);
  const dir=T.studyDir(v.id);
  expect(fs.readdirSync(dir).sort()).toEqual(['sheets','study.mp4']); // the upload copy and its preview are gone
  expect(v.sheets.map(s=>path.basename(s.file))).toEqual(expect.arrayContaining(['overview.jpg','opening.jpg','cuts.jpg','mark-1.jpg']));
  expect(fs.existsSync(files.a!)).toBe(true);
  const n=T.next() as {video:{id:string;learnOnly:string[]};look:unknown[];how:string[]};
  expect(n.video.id).toBe(v.id);expect(n.look.length).toBeGreaterThan(3);expect(n.how.join(' ')).toContain('teach finish');
 },120000);

 it('trims and crops the part to study',async()=>{
  const d=await T.draftFromFile(files.a!);
  const v=await T.teach(d.id,{title:'part',verdict:'good',topics:['pacing'],segment:{start:1,end:4},crop:{x:0,y:.3,w:1,h:.4},marks:[{t:2,note:'in'},{t:5,note:'outside'}],sound:false});
  expect(v.measured!.media.seconds).toBeCloseTo(3,0);expect(v.measured!.media.shape).toBe('horizontal');expect(v.measured!.sound).toBeNull();
  expect(v.marks).toEqual([{t:1,note:'in'}]); // relative to the part; the mark outside it is dropped
  await T.discard(v.id);expect(fs.existsSync(T.studyDir(v.id))).toBe(false);
 },120000);

 it('filters lessons: vague, off-topic, repeated and opposite ones',()=>{
  expect(T.learn(first,{text:'The video looks nice.',topics:['pacing']}).action).toBe('dropped');
  expect(T.learn(first,{text:'Use a dark teal background with one coral accent on every scene.',topics:['color']}).reason).toContain('Not asked for');
  const a=T.learn(first,{text:'Cut every 1 second and land each cut on a beat of the music at about 120 BPM.',topics:['pacing']});
  expect(a).toMatchObject({action:'added',status:'trial'});
  expect(T.learn(first,{text:'Land every cut on a beat of the music, cutting about once a second at 120 BPM.',topics:['audio']})).toMatchObject({action:'merged',id:a.id});
  const c=T.learn(first,{text:'Use plain cross-fades as the only transition between every scene, they look smooth.',topics:['transitions']});
  expect(c.action).toBe('conflict');expect(c.with!.id).toBe('av-default-fades');
  expect(()=>T.learn(first,{text:'A lesson that names a topic that does not exist at all.',topics:['nonsense']})).toThrow(/Unknown topic/);
  const o=T.overview();expect(o.conflicts).toHaveLength(1);expect(o.videos.find(v=>v.id===first)!.dropped).toHaveLength(2);
  // Everything is sorted by itself: lessons and videos into motion design or footage editing.
  expect(o.groups.map(g=>g.id)).toEqual(['motion','edit']);expect(o.lessons.find(l=>l.id===a.id)!.group).toBe('edit');
  const fv=o.videos.find(v=>v.id===first)!;expect(['motion','edit']).toContain(fv.group);expect(Array.isArray(fv.style)).toBe(true);
 });

 it('deletes the video when learning is finished and commits numbers only',async()=>{
  const r=await T.finish(first);expect(r.kept.lessons).toBe(2);
  expect(fs.existsSync(T.studyDir(first))).toBe(false);
  const line=fs.readFileSync(path.join(env.TEMPOLOOM_BRAIN_DIR,'videos.jsonl'),'utf8').trim().split('\n');
  expect(line).toHaveLength(1);expect(JSON.parse(line[0]!)).toMatchObject({id:first,status:'learned',sheets:[]});
  await expect(T.finish(first)).rejects.toThrow(/learned/);
  // Refine works without the video: it waits for the agent with the user's direction and its lessons.
  expect(T.refine(first,'Focus on how the text enters')).toMatchObject({id:first,status:'waiting'});
  const rn=T.next(first) as {refine?:{lessons:unknown[]};video:{prompt:string};how:string[]};
  expect(rn.video.prompt).toBe('Focus on how the text enters');expect(rn.refine?.lessons.length).toBe(2);expect(rn.how[0]).toContain('refine');
  await T.finish(first);expect(T.video(first)).toMatchObject({status:'learned',refine:false});
  expect(()=>T.refine(first,'')).toThrow(/Say what to refine/);
 });

 it('finds what the good examples share, leaves the outlier out and contrasts the bad ones',async()=>{
  for(const n of ['b','c','far'])await T.finish((await teachFile(n)).id);
  for(const n of ['bad1','bad2'])await T.finish((await teachFile(n,{verdict:'bad',topics:['pacing']})).id);
  const p=T.patterns(),shot=p.found.find(x=>x.id==='teach-pattern-shot-length')!;
  expect(shot.videos).toHaveLength(3);expect(shot.leftOut).toBe(1);expect(shot.body).toMatch(/bad examples sit at 3\.\d s/);
  const {getKnowledge}=await import('../src/engine/brain/db.js');
  expect(getKnowledge('teach-pattern-shot-length')).toMatchObject({status:'approved',kind:'principle'});
  // A lesson seen again in another good video gains evidence instead of a copy.
  const again=await teachFile('c');
  const m=T.learn(again.id,{text:'Cut about once every second and land each cut on a beat of the music near 120 BPM.',topics:['pacing']});
  expect(m.action).toBe('merged');expect(getKnowledge(m.id!)!.wins).toBe(1);
  // Similar videos: the fast beat-cut ones are nearer to each other than to the slow one.
  const s=T.similar(first,10),at=(t:string)=>s.find(x=>x.title===t)!.likeness.overall;
  expect(at('b')).toBeGreaterThan(at('far'));expect(at('c')).toBeGreaterThan(at('bad1'));
  await T.finish(again.id);
 },240000);

 it('keeps, removes and never relearns a removed lesson; forgetting a video removes what only it taught',async()=>{
  const o=T.overview(),conflict=o.conflicts[0]!.lesson.id;
  T.review(conflict,'remove');
  const v=await teachFile('a',{topics:['transitions'],keepPlayback:true});
  expect(T.learn(v.id,{text:'Use plain cross-fades as the only transition between every scene because they look smooth.',topics:['transitions']}).reason).toContain('removed this lesson before');
  const fresh=T.learn(v.id,{text:'Hard cuts only between scenes when the music is fast and percussive: no wipes, no zooms.',topics:['transitions']});
  expect(fresh.action).toBe('added');
  expect(T.review(fresh.id!,'keep').status).toBe('approved');
  await T.finish(v.id);
  const clip=T.playbackFile(v.id);
  expect(fs.statSync(clip).size).toBeGreaterThan(100);
  T.renameVideo(v.id,'Editing reference');
  expect(T.overview().videos.find(item=>item.id===v.id)).toMatchObject({title:'Editing reference',hasPlayback:true});
  const {getKnowledge}=await import('../src/engine/brain/db.js');
  T.review(fresh.id!,'edit',{body:'Between scenes use hard cuts only when the music is fast: no wipes and no zooms.'});
  expect(getKnowledge(fresh.id!)!.body).toContain('hard cuts only');
  const f=await T.forget(v.id);expect(fs.existsSync(clip)).toBe(false);expect(f.lessonsRemoved).toContain(fresh.id);expect(getKnowledge(fresh.id!)).toBeNull();
 },120000);

 it('a running process picks up lessons saved in the committed files by another one',async()=>{
  const {getKnowledge,exportCommitted}=await import('../src/engine/brain/db.js');exportCommitted();
  const f=path.join(env.TEMPOLOOM_BRAIN_DIR,'knowledge.jsonl'),k={id:'tec-from-elsewhere',domain:'both',kind:'technique',title:'Saved by another process',body:'Saved by another process while this one ran.',tags:['pacing'],source:'teach:x',status:'trial',wins:0,losses:0,uses:0,created:'2030-01-01T00:00:00.000Z',updated:'2030-01-01T00:00:00.000Z',evidence:[]};
  fs.appendFileSync(f,JSON.stringify(k)+'\n');
  await new Promise(r=>setTimeout(r,1100));
  expect(getKnowledge('tec-from-elsewhere')?.title).toBe('Saved by another process');
  exportCommitted();expect(fs.readFileSync(f,'utf8')).toContain('tec-from-elsewhere'); // and a later save keeps it
 });

 it('learns from a video in an editor project (the AI drawer, after Feed the brain)',async()=>{
  const Editor=await import('../src/editor/shared-projects.js');
  const made=Editor.createSharedProject({name:'Feed test'});
  const {id:_id,revision:_revision,...data}=Editor.inspectProject(made.id);
  const target=Editor.prepareFile(made.id,'media','ref0001','.mp4');
  fs.copyFileSync(files.c!,target.temp);target.commit();
  Editor.commitManifest(made.id,0,{...data,media:[{id:'ref0001',name:'reference clip.mp4',type:'video',mime:'video/mp4',dur:6}]});
  const {serve}=await import('../src/teach/server.js'),s=await serve({port:0});
  try{
   const base=`http://127.0.0.1:${s.port}`,h={'x-teach-key':s.key,'content-type':'application/json'};
   const post=(b:unknown)=>fetch(base+'/api/learn/project',{method:'POST',headers:h,body:JSON.stringify(b)});
   expect((await post({projectId:made.id,mediaId:'nope',prompt:'Learn the motion and music'})).status).toBe(404);
   expect((await post({projectId:made.id,mediaId:'ref0001',prompt:'x'})).status).toBe(400);
   const response=await post({projectId:made.id,mediaId:'ref0001',prompt:'Learn the motion and music, ignore colors.'});
   expect(response.status).toBe(202);
   const {id,name}=await response.json() as {id:string;name:string};
   expect(name).toBe('reference clip.mp4');
   await s.idle();
   const status=await (await fetch(base+'/api/learn/'+id,{headers:h})).json();
   expect(status).toEqual({status:'learned',error:null,missing:[]});
   expect(fs.readFileSync(T.originalFile(id)!)).toEqual(fs.readFileSync(files.c!));
  }finally{await s.close();}
 },120000);

 it('learns only the requested topics in the background and recalls them',async()=>{
  const {serve}=await import('../src/teach/server.js'),s=await serve({port:0});
  try{
   const base=`http://127.0.0.1:${s.port}`,h={'x-teach-key':s.key};
   const headers={...h,'x-learning-prompt':Buffer.from('Learn the motion and music, ignore colors.').toString('base64')};
   const route=base+'/api/learn?name=learning-example.mp4';
   expect((await fetch(route,{method:'POST',body:'blocked'})).status).toBe(403);
   expect((await fetch(route,{method:'POST',headers:{...headers,origin:'https://example.com'},body:'blocked'})).status).toBe(403);
   expect((await fetch(route,{method:'POST',headers,body:'not a video'})).status).toBe(400);
   const response=await fetch(route,{method:'POST',headers,body:fs.readFileSync(files.b!)});
   expect(response.status).toBe(202);
   const {id}=await response.json() as {id:string};
   await s.idle();
   const status=await (await fetch(base+'/api/learn/'+id,{headers:h})).json();
   expect(status).toEqual({status:'learned',error:null,missing:[]});
   const learned=T.video(id);
   expect(learned.topics).toEqual(['motion','audio']);
   expect(Object.keys(learned.referenceMeasurements??{})).toEqual(['motion','sound']);
   expect(learned.lessons).toHaveLength(2);
   expect(fs.readFileSync(T.originalFile(id)!)).toEqual(fs.readFileSync(files.b!));
   const {recall}=await import('../src/engine/brain/brain.js');
   expect(recall('motion and music from learning example').items.map(l=>l.id)).toEqual(expect.arrayContaining(learned.lessons));
   expect((await fetch(base+'/api/state',{headers:h})).status).toBe(404);
   const settings=env.TEMPOLOOM_SETTINGS_DIR;
   fs.mkdirSync(settings,{recursive:true});
   fs.writeFileSync(path.join(settings,'settings.json'),JSON.stringify({
    model:{provider:'local-test',model:'test'},local:[{id:'local-test',name:'Test',baseURL:'http://127.0.0.1:1'}],share:'local',
   }));
   const {createSharedProject}=await import('../src/editor/shared-projects.js');
   const {runEditorAi}=await import('../src/editor/editor-ai.js');
   const project=createSharedProject({name:'A new project'});
   let context:{referenceLessons:{title:string}[]}|undefined;
   const result=await runEditorAi({projectId:project.id,base:0,prompt:'Use what you learned about motion and music from learning example.'},{
    fetch:async(_url,init)=>{
     const {messages}=JSON.parse(String(init?.body)) as {messages:{role:string;content:string}[]};
     const first=messages.find(m=>m.role==='user')!;
     context=JSON.parse(first.content) as typeof context;
     const motion={tool_calls:[{id:'motion',function:{name:'plan_motion',arguments:JSON.stringify({title:'Welcome',script:'Welcome to the show.',motion:'subtle'})}}]};
     return Response.json({choices:[{message:messages.some(m=>m.role==='tool')?{content:'Made a subtle title'}:motion}]});
    },
   });
   expect(result.revision).toBe(1);
   expect(context?.referenceLessons.map(l=>l.title)).toEqual(expect.arrayContaining(['Motion energy and rest','Sound levels and music tempo']));
  }finally{await s.close();}
 },120000);

 it('feeds the brain from a link: reads it, downloads it as a job and hands over the file (stubbed, no network)',async()=>{
  const links=await import('../src/teach/learn-links.js');
  const downloaded=path.join(tmp,'link-download.mp4');fs.copyFileSync(files.b!,downloaded);
  const asked:string[]=[];
  links.useLinkBackend({
   info:async url=>{asked.push(url);return {id:'v1',title:'A reference',creator:'Someone',page:url,site:'Example',duration:7.2,approxMB:3,thumbnail:null,choices:[]};},
   download:async(url,o)=>{asked.push(url+'#'+(o.expectedId??''));return {video:downloaded,title:'A reference'};},
  });
  const {serve}=await import('../src/teach/server.js'),s=await serve({port:0});
  try{
   const base=`http://127.0.0.1:${s.port}`,h={'x-teach-key':s.key,'content-type':'application/json'};
   const post=(p:string,b:unknown)=>fetch(base+p,{method:'POST',headers:h,body:JSON.stringify(b)});
   expect((await post('/api/learn/link',{url:'http://example.com/v'})).status).toBe(400);// https only
   const info=await (await post('/api/learn/link',{url:'https://example.com/watch?v=1'})).json();
   expect(info).toMatchObject({id:'v1',title:'A reference',duration:7.2,approxMB:3,choices:[]});
   const start=await post('/api/learn/link/fetch',{url:'https://example.com/watch?v=1',id:'v1'});
   expect(start.status).toBe(202);
   let job=await start.json() as {id:string;state:string;name:string;bytes?:number};
   for(let i=0;i<50&&job.state==='running';i++){await new Promise(r=>setTimeout(r,20));job=await (await fetch(base+'/api/learn/link/fetch/'+job.id,{headers:h})).json();}
   expect(job).toMatchObject({state:'done',name:'A reference.mp4',bytes:fs.statSync(downloaded).size});
   const got=await fetch(base+`/api/learn/link/fetch/${job.id}/file`,{headers:h});
   expect(got.status).toBe(200);
   expect(Buffer.from(await got.arrayBuffer())).toEqual(fs.readFileSync(downloaded));
   expect(asked).toEqual(['https://example.com/watch?v=1','https://example.com/watch?v=1#v1']);
   expect((await post('/api/learn/project',{projectId:'00000000-0000-4000-8000-000000000000',mediaId:'m1',prompt:'Learn the cuts'})).status).toBeGreaterThanOrEqual(400);
  }finally{links.useLinkBackend();await s.close();}
 });
});
