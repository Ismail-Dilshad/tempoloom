'use strict';
// Editor, AI: the Ask AI button opens a drawer on the right. Say what you want: with video in the project the AI
// edits it, with none it makes one from scratch. Everything in Media (footage, pictures, logos, references) is
// there for it to use, as it is for you. What it does arrives as ordinary clips and layers beside anything you made
// by hand, so you change it by hand or with Undo, never by asking again. Every project is shared with the AI and
// with agents over MCP automatically (editor-files.js keeps the editor and the shared copy in step).
// Loaded after editor-files.js (see index.html).
let edAiBusy=null,edAiPending=null;// the project the AI is working on, and the request it is doing
const edAiDraftKey=id=>'ed-ai-draft:'+id,edAiLogKey=id=>'ed-ai-chat:'+id;

/** Shares a project with the AI and agents as soon as it opens: no switch, no copy to make. */
async function edAutoShare(localId){
 try{await edLinkShared(localId);}
 catch(error){const status=Ed.dom.sharedSync;if(status&&Ed.p?.id===localId){status.hidden=false;status.textContent='Not shared yet · '+error.message;}}
}

function edAiLog(id){
 const log=store.get(edAiLogKey(id),[]);
 const bubbles=log.map(entry=>`<div class="ai-msg you" dir="auto">${esc(entry.you)}</div>
  <div class="ai-msg ${entry.error?'error':'ai'}" dir="auto">${esc(entry.ai)}</div>`).join('');
 const busy=edAiBusy===id?`${edAiPending?`<div class="ai-msg you" dir="auto">${esc(edAiPending)}</div>`:''}<div class="ai-msg ai working"><span class="spin"></span> Working on it…</div>`:'';
 return bubbles||busy?bubbles+busy:`<div class="ai-empty">
  <h3>${Ed.p?.clips.some(c=>c.media)?'How should we edit it?':'What should we make?'}</h3>
  <p>It can use your timeline and everything in Media.</p></div>`;
}
/** The Ask AI drawer keeps its conversation with the current project. */
function edAiDrawer(keepOpen=false){
 const id=Ed.p?.id,host=Ed.dom.root?.querySelector('.ed-editor-body');if(!id||!host?.isConnected)return;
 if(Panel.id==='ai-drawer'){if(!keepOpen)Panel.close();return;}
 const button=Ed.dom.root.querySelector('[data-editor-ai]');
 store.set(edAiOpenKey,true);
 const el=Panel.open({id:'ai-drawer',title:'Ask AI',host,focus:!keepOpen,
  // Closed by you (not by leaving the project): it stays closed next time.
  onclose:()=>{if(App.route==='editor'&&App.arg===id)store.set(edAiOpenKey,false);},
  body:`<div class="ai-chat" data-ai-log aria-live="polite">${edAiLog(id)}</div>`,
  foot:`<form class="ai-compose" data-ai-form>
   <textarea data-ai-prompt rows="1" maxlength="4000" dir="auto" aria-label="Tell the AI what to do" placeholder="${Ed.p.clips.some(c=>c.media)?'Say how to edit this video…':'Describe the video to make…'}" ${edAiBusy===id?'disabled':''}>${esc(store.get(edAiDraftKey(id),''))}</textarea>
   <button type="submit" class="iconbtn sm" data-ai-go aria-label="Send to the AI" ${edAiBusy===id?'disabled':''}>${I.send}</button>
  </form>`});
 button.setAttribute('aria-expanded','true');
 document.addEventListener('panel',()=>button.setAttribute('aria-expanded','false'),{once:true});
 const form=el.querySelector('[data-ai-form]'),input=form.querySelector('[data-ai-prompt]');
 autoGrow(input);input.oninput=()=>{store.set(edAiDraftKey(id),input.value);autoGrow(input);};
 input.addEventListener('keydown',e=>{if(e.key==='Escape')return;e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}});
 form.onsubmit=e=>{e.preventDefault();const prompt=input.value.trim();
  if(prompt.length<3){input.focus();return toast('Say what the AI should do.',true);}edRunAi(prompt);};
 edAiScroll();
}
/** Back from a sheet to the same project: the drawer as you left it. */
window.edAfterSheet=()=>{if(Ed.p&&store.get(edAiOpenKey,false)&&Panel.id!=='ai-drawer')edAiDrawer(true);};
function edAiRefresh(id){
 if(Panel.id!=='ai-drawer'||Ed.p?.id!==id)return;
 const panel=$('#panel'),log=panel.querySelector('[data-ai-log]');if(log)log.innerHTML=edAiLog(id);
 const busy=edAiBusy===id;panel.querySelectorAll('[data-ai-prompt],[data-ai-go]').forEach(x=>x.disabled=busy);
 edAiScroll();
}
const edAiScroll=()=>{const body=$('#panel-body');if(body)body.scrollTop=body.scrollHeight;};

// ---------- a request outlives the page: it runs as a job on the server, and the page picks it up again ----------
const edAiOpenKey='ed-ai-open',edAiJobKey=id=>'ed-ai-job:'+id;
/** Sends a request: the project's shared copy first takes what is on screen and in Media, then the AI starts. */
async function edRunAi(prompt){
 const localId=Ed.p?.id;if(!localId||edAiBusy)return;
 edAiBusy=localId;edAiPending=prompt;store.set(edAiDraftKey(localId),'');
 const input=$('#panel [data-ai-prompt]');if(input){input.value='';autoGrow(input);}
 edAiRefresh(localId);// your request shows right away, above the working note
 try{
  let link=await edLinkShared(localId);
  await edPushShared(localId,link);link=edSharedLink(localId);
  const job=await api('/api/editor/ai/jobs',{method:'POST',body:JSON.stringify({projectId:link.id,base:link.revision,prompt})});
  store.set(edAiJobKey(localId),{id:job.id,prompt});
 }catch(error){edAiFinish(localId,prompt,error.message,true);return;}
 await edAwaitAiJob(localId);
}
/** Waits for the project's request (also one sent before a reload) and brings its result into the timeline. */
async function edAwaitAiJob(localId){
 const pending=store.get(edAiJobKey(localId),null);if(!pending)return;
 edAiBusy=localId;edAiPending=pending.prompt;edAiRefresh(localId);
 try{
  let job;
  for(;;){job=await api('/api/editor/ai/jobs/'+pending.id);if(job.state!=='running')break;await new Promise(r=>setTimeout(r,1200));}
  if(job.state==='failed')throw new Error(job.error||'The AI could not do that');
  // In now when the timeline has no unsaved edits; otherwise the sync asks which version to keep.
  const link=edSharedLink(localId);
  if(link&&Ed.p?.id===localId&&await edSharedHash(edSharedSnapshot(Ed.p))===link.hash)await edPullShared(localId,link);
  edAiFinish(localId,pending.prompt,`${job.result.summary}. Change anything by hand; Undo takes it back.`);
 }catch(error){edAiFinish(localId,pending.prompt,error.message,true);}
}
function edAiFinish(localId,prompt,ai,error=false){
 store.set(edAiJobKey(localId),null);
 store.set(edAiLogKey(localId),[...store.get(edAiLogKey(localId),[]),{you:prompt,ai,error,at:new Date().toISOString()}].slice(-40));
 if(edAiBusy===localId){edAiBusy=null;edAiPending=null;}
 edAiRefresh(localId);
}
/** When a project opens: the drawer as you left it, and any request still running. */
function edAiResume(localId){
 if(store.get(edAiOpenKey,false))edAiDrawer(true);
 if(store.get(edAiJobKey(localId),null)&&edAiBusy!==localId)edAwaitAiJob(localId);
}

// ---------- the editor as you left it: where the playhead was, the open tabs and the selected clip ----------
// (The zoom is not kept: opening a project fits the timeline to what is in it now.)
const edViewKey=id=>'ed-view:'+id;
function edRestoreView(localId){
 const v=store.get(edViewKey(localId),null);if(!v||Ed.p?.id!==localId)return;
 if(v.tab&&ED_LIB.some(([tab])=>tab===v.tab))Ed.tab=v.tab;
 if(typeof v.ptab==='string')Ed.ptab=v.ptab;
 Ed.drawLib();
 if(v.sel&&Ed.clip(v.sel))Ed.select(v.sel);
 Ed.seek(Math.max(0,Number(v.time)||0));Ed.drawTimeline();
}
function edKeepView(root,localId){
 let last='';
 const save=()=>{if(Ed.p?.id!==localId||Ed.stack.length)return;const view=JSON.stringify({time:Ed.time,tab:Ed.tab,ptab:Ed.ptab,sel:Ed.sel});
  if(view!==last){last=view;store.set(edViewKey(localId),JSON.parse(view));}};
 const timer=setInterval(()=>{if(!root.isConnected){clearInterval(timer);removeEventListener('pagehide',save);return;}save();},1000);
 addEventListener('pagehide',save);
 addEventListener('hashchange',save,{once:true});
}
