import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {expect,it} from 'vitest';

// The editor and its shared copy stay one project: new shared revisions come in while the timeline is clean,
// your edits are saved a moment after you stop, and when both changed you choose which to keep.
it('keeps a linked timeline and its shared copy in step both ways',async()=>{
 const timers=new Map<number,()=>Promise<void>>();
 const storage=new Map<string,unknown>();
 const requests:string[]=[],saved:{base:number;name:string}[]=[];
 const root=Object.assign(new EventTarget(),{isConnected:true});
 const browserEvents=new EventTarget();
 const status={hidden:true,innerHTML:'',dataset:{} as Record<string,string>,addEventListener(){}};
 let nextTimer=0,revision=1,now=0,installs=0;
 const editor={
  p:{id:'local',name:'Original',updated:'day 1',clips:[] as unknown[]},stack:[],media:[] as unknown[],luts:new Set(),lutText:new Map(),lutList:[],
  readProject(){return JSON.parse(JSON.stringify(editor.p));},
  async flush(){},async loadLuts(){},list:()=>[],migrate:<T>(p:T)=>p,
  async installSharedTimeline(id:string,{project}:{project:{name:string}}){
   installs++;editor.p={id,name:project.name,updated:'synced',clips:[]};
   return JSON.stringify({id,name:project.name,clips:[]});
  },
 };
 const context=vm.createContext({
  Ed:editor,root,status,window:browserEvents,crypto:webcrypto,TextEncoder,AbortController,Blob,
  document:{hidden:false,activeElement:null,querySelector:()=>null},
  Date:{now:()=>now},esc:(s:string)=>s,toast(){},edAll:<T>(clips:T)=>clips,App:{route:'editor',arg:'local'},
  store:{get:(key:string,fallback:unknown)=>storage.get(key)??fallback,set:(key:string,value:unknown)=>storage.set(key,value)},
  async api(path:string){
   requests.push(path);
   if(path.endsWith('/head'))return {id:'shared',revision};
   return {id:'shared',revision,project:{id:'current',name:'Shared '+revision,clips:[]},media:[],luts:[]};
  },
  async fetch(path:string,init:{body:string}){
   requests.push(path);
   const body=JSON.parse(init.body) as {base:number;manifest:{project:{name:string}}};
   saved.push({base:body.base,name:body.manifest.project.name});
   if(body.base!==revision)return {ok:false,status:409,json:async()=>({error:`Project is now at revision ${revision}.`})};
   return {ok:true,status:201,json:async()=>({id:'shared',revision:++revision})};
  },
  withKey:(path:string)=>path,
  setTimeout(fn:()=>Promise<void>){timers.set(++nextTimer,fn);return nextTimer;},
  clearTimeout(id:number){timers.delete(id);},
 });
 const mockedInstall=editor.installSharedTimeline;
 vm.runInContext(fs.readFileSync('src/teach/ui/editor-files.js','utf8'),context);
 editor.installSharedTimeline=mockedInstall;// the file adds the real one to Ed
 const run=(source:string)=>vm.runInContext(source,context);
 const tick=async()=>{
  const first=timers.entries().next().value;
  if(!first)throw new Error('No sync check was scheduled');
  timers.delete(first[0]);
  await first[1]();
 };
 await run("edRememberShared('local',{id:'shared',revision:0},edSharedSnapshot(Ed.p))");
 run("edWatchShared(root,'local',status)");

 // A new shared revision comes in while the timeline is clean.
 await tick();
 expect(editor.p.name).toBe('Shared 1');
 expect(installs).toBe(1);
 expect(status.innerHTML).toBe('Synced · revision 1');

 // Your edit is saved once you have stopped for a moment, on top of the revision you had.
 editor.p.name='Local edit';editor.p.updated='autosave';
 await tick();
 expect(saved).toEqual([]);
 expect(status.innerHTML).toBe('Saving soon');
 now+=2000;
 await tick();
 expect(saved).toEqual([{base:1,name:'Local edit'}]);
 expect(status.innerHTML).toBe('Synced · revision 2');
 expect(installs).toBe(1);

 // Nothing is saved or loaded while you hold the mouse button.
 const checked=requests.length;
 root.dispatchEvent(new Event('pointerdown'));
 await tick();
 expect(requests).toHaveLength(checked);
 browserEvents.dispatchEvent(new Event('pointerup'));

 // Both changed: the editor asks instead of overwriting either side.
 editor.p.name='Another edit';revision=5;
 await tick();
 await tick();
 expect(status.innerHTML).toContain('Keep mine');
 expect(status.innerHTML).toContain('Take the new version');
 expect(editor.p.name).toBe('Another edit');

 // Opening another project stops the sync; a sheet over this one (Brain, Settings) would not.
 context.App.arg='another';
 browserEvents.dispatchEvent(new Event('hashchange'));
 expect(timers.size).toBe(0);
});
