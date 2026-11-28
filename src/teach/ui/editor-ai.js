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
 catch(error){const status=Ed.dom.root?.querySelector('[data-shared-sync]');if(status&&Ed.p?.id===localId){status.hidden=false;status.textContent='Not shared yet · '+error.message;}}
}

function edAiLog(id){
 const log=store.get(edAiLogKey(id),[]);
 const bubbles=log.map(entry=>`<div class="ai-msg you" dir="auto">${esc(entry.you)}</div>
  <div class="ai-msg ${entry.error?'error':'ai'}" dir="auto">${esc(entry.ai)}</div>`).join('');
 const busy=edAiBusy===id?`${edAiPending?`<div class="ai-msg you" dir="auto">${esc(edAiPending)}</div>`:''}<div class="ai-msg ai working"><span class="spin"></span> Working on it…</div>`:'';
 return bubbles||busy?bubbles+busy:`<div class="ai-empty">
  <span class="ai-empty-icon" aria-hidden="true">${I.spark}</span>
  <h3>${Ed.p?.clips.some(c=>c.media)?'How should we edit it?':'What should we make?'}</h3>
  <p>It can use your timeline and everything in Media.</p></div>`;
}
/** The assist drawer beside the editor: Ask AI (the conversation for this project) and Brain (what it knows, to
    search and feed while you edit). It stays open, on its tab, across reloads and sheets. */
const edAssistTabKey='ed-assist-tab';
function edAiDrawer(keepOpen=false,tab=store.get(edAssistTabKey,'ai')){
 const id=Ed.p?.id;if(!id)return;
 tab=tab==='brain'?'brain':'ai';
 if(Panel.id==='ai-drawer'&&!keepOpen&&store.get(edAssistTabKey,'ai')===tab){Panel.close();return;}
 store.set(edAiOpenKey,true);store.set(edAssistTabKey,tab);
 const tabs=`<div class="assist-tabs" role="tablist" aria-label="Assist">${[['ai','Ask AI','spark'],['brain','Brain','brain']].map(([t,l,icon])=>`<button type="button" role="tab" data-assist="${t}" aria-selected="${tab===t}">${I[icon]}<span>${l}</span></button>`).join('')}</div>`;
 const ai=tab==='ai';
 const el=Panel.open({id:'ai-drawer',title:ai?'Ask AI':'Brain',focus:!keepOpen&&ai,tabs,
  // Closed by you (not by leaving the project): it stays closed next time.
  onclose:()=>{if(App.route==='editor'&&App.arg===id)store.set(edAiOpenKey,false);},
  body:ai?`<div class="ai-chat" data-ai-log aria-live="polite">${edAiLog(id)}</div>`:`<div class="assist-brain" data-assist-brain><div class="assist-wait"><span class="spin"></span></div></div>`,
  foot:ai?`<form class="dock ai-compose" data-ai-form>
   <div class="dock-text"><textarea data-ai-prompt rows="1" maxlength="4000" dir="auto" aria-label="Tell the AI what to do" placeholder="${Ed.p.clips.some(c=>c.media)?'Say how to edit this video…':'Describe the video to make…'}" ${edAiBusy===id?'disabled':''}>${esc(store.get(edAiDraftKey(id),''))}</textarea></div>
   <div class="dock-tools"><span class="grow"></span><button type="submit" class="iconbtn primary" data-ai-go aria-label="Send to the AI" ${edAiBusy===id?'disabled':''}>${I.send}</button></div>
  </form>`:`<div class="assist-brain-foot"><button type="button" class="btn ghost" data-brain-full>Open full Brain</button><span class="grow"></span><button type="button" class="btn primary" data-brain-feed>${I.upload} Feed the brain</button></div>`});
 el.querySelectorAll('[data-assist]').forEach(b=>b.onclick=()=>edAiDrawer(true,b.dataset.assist));
 if(!ai){edAssistBrain(el);return;}
 const form=el.querySelector('[data-ai-form]'),input=form.querySelector('[data-ai-prompt]');
 autoGrow(input);input.oninput=()=>{store.set(edAiDraftKey(id),input.value);autoGrow(input);};
 input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}});
 form.onsubmit=e=>{e.preventDefault();const prompt=input.value.trim();
  if(prompt.length<3){input.focus();return toast('Say what the AI should do.',true);}edRunAi(prompt);};
 edAiScroll();
}
/** The Brain tab: how much it knows, its rules to search, and the way to teach it more. The full view is a sheet. */
async function edAssistBrain(el){
 const box=el.querySelector('[data-assist-brain]');
 el.querySelector('[data-brain-full]').onclick=()=>{location.hash='#/brain';};
 el.querySelector('[data-brain-feed]').onclick=()=>{Brain.feedOnOpen=true;location.hash='#/brain';};
 let S;try{S=await api('/api/state');}catch(error){if(box.isConnected)box.innerHTML=`<p class="assist-note">${esc(error.message)}</p>`;return;}
 if(!box.isConnected)return;
 const label=id=>S.topics.find(t=>t.id===id)?.label||id;
 const lessons=(S.lessons||[]).filter(l=>brainState(l)!=='removed');
 const review=lessons.filter(l=>brainState(l)==='trial').length,sources=(S.videos||[]).filter(v=>v.status==='learned').length;
 box.innerHTML=`<div class="assist-stats"><span><b>${lessons.length}</b> rules</span><span><b>${sources}</b> videos learned</span>${review?`<span class="assist-review"><b>${review}</b> to review</span>`:''}</div>
  <label class="create-find-box assist-search">${I.search}<input type="search" data-brain-q placeholder="Search what it knows" aria-label="Search the rules" autocomplete="off"></label>
  <ul class="assist-rules">${lessons.map(l=>`<li data-find="${esc((l.body+' '+l.topics.map(label).join(' ')).toLowerCase())}"><p dir="auto">${esc(l.body)}</p>
   <span class="assist-meta">${brainState(l)==='trial'?'<span class="tag-review">Needs review</span>':''}${l.topics.slice(0,2).map(t=>`<span>${esc(label(t))}</span>`).join('')}</span></li>`).join('')}</ul>
  <p class="assist-note" data-brain-none hidden>No rule matches.</p>
  ${lessons.length?'':'<p class="assist-note">No rules yet. Feed it a video to start.</p>'}`;
 const q=box.querySelector('[data-brain-q]'),none=box.querySelector('[data-brain-none]');
 q.addEventListener('keydown',e=>e.stopPropagation());
 q.oninput=()=>{const t=q.value.trim().toLowerCase();let shown=0;box.querySelectorAll('.assist-rules li').forEach(li=>{const ok=!t||li.dataset.find.includes(t);li.hidden=!ok;if(ok)shown++;});none.hidden=!!shown||!lessons.length;};
}
/** Back from a sheet to the same project: the drawer as you left it. */
window.edAfterSheet=()=>{if(Ed.p&&store.get(edAiOpenKey,false)&&Panel.id!=='ai-drawer')edAiDrawer(true);};
function edAiRefresh(id){
 if(Panel.id!=='ai-drawer'||Ed.p?.id!==id||store.get(edAssistTabKey,'ai')!=='ai')return;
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
