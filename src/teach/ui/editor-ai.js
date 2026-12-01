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

const edAiTime=at=>{const d=new Date(at);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});};
const edAiReply=(text,kind,at='')=>`<div class="ai-reply"><span class="ai-avatar" aria-hidden="true">${I.spark}</span>
  <div class="ai-reply-body"><span class="ai-meta">AI${at?` · <time>${esc(edAiTime(at))}</time>`:''}</span><div class="ai-msg ${kind}" dir="auto">${text}</div></div></div>`;
function edAiLog(id){
 const log=store.get(edAiLogKey(id),[]);
 const turns=log.map(entry=>`<div class="ai-turn">${entry.you?`<div class="ai-msg you" dir="auto">${esc(entry.you)}</div>`:''}
  ${edAiReply(esc(entry.ai),entry.error?'error':'ai',entry.at)}</div>`).join('');
 const busy=edAiBusy===id?`<div class="ai-turn">${edAiPending?`<div class="ai-msg you" dir="auto">${esc(edAiPending)}</div>`:''}
  ${edAiReply('<span class="spin"></span> Working on it…','ai working')}</div>`:'';
 if(turns||busy)return turns+edAiReviewHtml(id)+busy;
 const editing=Ed.p?.clips.some(c=>c.media);
 const ideas=editing
  ?['Cut the pauses and silences','Add captions to the speech','Reframe it to 9:16 for Shorts','Add a title at the start']
  :['A 30-second product intro','A vertical quote video for Reels','An animated title card with my brand'];
 return `<div class="ai-empty">
  <span class="ai-empty-icon" aria-hidden="true">${I.spark}</span>
  <h3>${editing?'How should we edit it?':'What should we make?'}</h3>
  <p>It can use your timeline and everything in Media.</p>
  <div class="ai-ideas" role="group" aria-label="Ideas to start with">${ideas.map(idea=>`<button type="button" class="ai-idea" data-ai-idea>${esc(idea)}</button>`).join('')}</div></div>`;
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
   <div class="ai-ref-slot" data-ai-ref-slot></div>
   <textarea data-ai-prompt rows="2" maxlength="4000" dir="auto" aria-label="Tell the AI what to do" placeholder="${edAiPlaceholder(id)}" ${edAiBusy===id?'disabled':''}>${esc(store.get(edAiDraftKey(id),''))}</textarea>
   <div class="ai-compose-bar"><span class="ai-hint">Enter to send · Shift+Enter for a new line</span>
    <button type="submit" class="iconbtn sm" data-ai-go aria-label="Send to the AI" ${edAiBusy===id?'disabled':''}>${I.send}</button></div>
  </form>`});
 edAiResizer(el,host);
 button.setAttribute('aria-expanded','true');
 document.addEventListener('panel',()=>button.setAttribute('aria-expanded','false'),{once:true});
 const form=el.querySelector('[data-ai-form]'),input=form.querySelector('[data-ai-prompt]');
 autoGrow(input);input.oninput=()=>{store.set(edAiDraftKey(id),input.value);autoGrow(input);};
 input.addEventListener('keydown',e=>{if(e.key==='Escape')return;e.stopPropagation();if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}});
 el.querySelector('[data-ai-log]').addEventListener('click',e=>{
  const item=e.target.closest('[data-ai-item]')?.dataset.aiItem,all=()=>store.get(edAiReviewKey(id),null)?.pending||[];
  if(e.target.closest('[data-ai-keep-all]'))return edAiDecide(id,all(),true);
  if(e.target.closest('[data-ai-undo-all]'))return edAiDecide(id,all(),false);
  if(item&&e.target.closest('[data-ai-keep]'))return edAiDecide(id,[item],true);
  if(item&&e.target.closest('[data-ai-undo]'))return edAiDecide(id,[item],false);
  if(item&&e.target.closest('[data-ai-show]'))return edAiShow(id,item);
  const idea=e.target.closest('[data-ai-idea]');if(!idea||input.disabled)return;
  input.value=idea.textContent;store.set(edAiDraftKey(id),input.value);autoGrow(input);input.focus();});
 form.onsubmit=e=>{e.preventDefault();const prompt=input.value.trim();
  if(prompt.length<3){input.focus();return toast('Say what the AI should do.',true);}
  const reference=edAiReference(id);reference?edLearnReference(prompt,reference):edRunAi(prompt);};
 edAiDrawReference(id);
 edAiScroll();
}
// ---------- learning from a reference video (Feed the brain puts it on the timeline; you say what to learn here) ----------
const edAiRefKey=id=>'ed-ai-reference:'+id,edAiLearnKey=id=>'ed-ai-learning:'+id;
/** The video the next request learns from, while it is still in the project. */
function edAiReference(id){
 const ref=store.get(edAiRefKey(id),null);
 if(ref&&Ed.p?.id===id&&!Ed.media.some(m=>m.id===ref.mediaId)){store.set(edAiRefKey(id),null);return null;}
 return ref;
}
const edAiPlaceholder=id=>edAiReference(id)?'Say what to learn from it, like the cuts, the pacing or the music…':Ed.p?.clips.some(c=>c.media)?'Say how to edit this video…':'Describe the video to make…';
function edAiSetReference(id,ref){store.set(edAiRefKey(id),ref);if(Panel.id==='ai-drawer'&&Ed.p?.id===id)edAiDrawReference(id);}
/** After Feed the brain: the drawer open, the video named above the box, the box ready for your words. */
function edAiOpenForReference(){
 if(Panel.id!=='ai-drawer')edAiDrawer();else edAiDrawReference(Ed.p?.id);
 requestAnimationFrame(()=>$('#panel [data-ai-prompt]')?.focus());
}
function edAiDrawReference(id){
 const slot=$('#panel [data-ai-ref-slot]'),input=$('#panel [data-ai-prompt]');if(!slot||!id)return;
 const ref=edAiReference(id);
 slot.innerHTML=ref?`<div class="ai-ref">${I.film}<span>Learn from <b dir="auto">${esc(ref.name)}</b></span>
  <button type="button" class="iconbtn sm" data-ai-ref-clear aria-label="Don't learn from this video" data-tooltip="Don't learn from it">${I.x}</button></div>`:'';
 slot.querySelector('[data-ai-ref-clear]')?.addEventListener('click',()=>{store.set(edAiRefKey(id),null);edAiDrawReference(id);input?.focus();});
 if(input)input.placeholder=edAiPlaceholder(id);
}
/** Your words become what the brain learns from the video: the project is shared first, so the server has the file. */
async function edLearnReference(prompt,ref){
 const localId=Ed.p?.id;if(!localId||edAiBusy)return;
 edAiBusy=localId;edAiPending=prompt;store.set(edAiDraftKey(localId),'');
 const input=$('#panel [data-ai-prompt]');if(input){input.value='';autoGrow(input);}
 edAiRefresh(localId);
 try{
  let link=await edLinkShared(localId);
  await edPushShared(localId,link);link=edSharedLink(localId);
  const job=await api('/api/learn/project',{method:'POST',body:JSON.stringify({projectId:link.id,mediaId:ref.mediaId,prompt})});
  store.set(edAiRefKey(localId),null);
  store.set(edAiLearnKey(localId),{id:job.id,name:ref.name});
  edAiFinish(localId,prompt,`Learning from “${ref.name}” in the background. I'll say here when it's done; you can keep working.`);
  edAiDrawReference(localId);
  edFollowLearning(localId);
 }catch(error){edAiFinish(localId,prompt,error.message,true);}
}
/** Follows a learning request (also one started before a reload) and says how it went. */
const edAiFollowing=new Set();
async function edFollowLearning(localId){
 const pending=store.get(edAiLearnKey(localId),null);if(!pending||edAiFollowing.has(pending.id))return;
 edAiFollowing.add(pending.id);
 try{
  for(;;){
   let result;
   try{result=await api('/api/learn/'+encodeURIComponent(pending.id));}
   catch(error){if(error.status===404){edAiNote(localId,'That learning request is gone. Feed the brain again.',true);return;}await new Promise(r=>setTimeout(r,4000));continue;}
   if(result.status==='learned'){edAiNote(localId,result.missing?.length?`Learned from “${pending.name}”. There wasn't enough in it for ${result.missing.join(', ')}.`:`Learned from “${pending.name}”. Ask for an edit and I'll use what I learned.`);return;}
   if(result.status==='failed'){edAiNote(localId,result.error||'Learning failed.',true);return;}
   await new Promise(r=>setTimeout(r,2000));
  }
 }finally{edAiFollowing.delete(pending.id);}
}
/** A message from the AI on its own (no request above it), kept with the project's conversation. */
function edAiNote(localId,ai,error=false){
 store.set(edAiLearnKey(localId),null);
 store.set(edAiLogKey(localId),[...store.get(edAiLogKey(localId),[]),{you:'',ai,error,at:new Date().toISOString()}].slice(-40));
 edAiRefresh(localId);
}
// ---------- the drawer's width: drag its edge (or use the arrow keys on it) between a minimum and a maximum ----------
const ED_AI_WIDTH={min:320,initial:400,max:720,maxShare:.55,key:'ed-ai-width'};
/** The widest the drawer may be in this editor: 720px, and never more than 55% of the editor. */
const edAiMaxWidth=host=>Math.max(ED_AI_WIDTH.min,Math.min(ED_AI_WIDTH.max,Math.floor(host.clientWidth*ED_AI_WIDTH.maxShare)));
function edAiResizer(panel,host){
 const handle=document.createElement('div');
 handle.className='ai-resize';handle.tabIndex=0;
 Object.entries({role:'separator','aria-orientation':'vertical','aria-label':'Resize Ask AI','aria-controls':'panel','aria-valuemin':ED_AI_WIDTH.min,'data-tooltip':'Drag to resize · double-click to reset'}).forEach(([k,v])=>handle.setAttribute(k,v));
 panel.append(handle);
 let current=ED_AI_WIDTH.initial;// the column's width (the drawer is this minus its outer margin)
 const set=(width,keep=false)=>{
  const max=edAiMaxWidth(host),next=current=Math.round(Math.min(max,Math.max(ED_AI_WIDTH.min,width)));
  host.style.setProperty('--ed-ai-w',next+'px');
  handle.setAttribute('aria-valuemax',max);handle.setAttribute('aria-valuenow',next);handle.setAttribute('aria-valuetext',next+' pixels wide');
  if(keep)store.set(ED_AI_WIDTH.key,next);
  return next;
 };
 set(store.get(ED_AI_WIDTH.key,ED_AI_WIDTH.initial));
 // Toward the editor makes it wider: left in a left-to-right layout, right in a right-to-left one.
 const sign=()=>getComputedStyle(host).direction==='rtl'?-1:1;
 handle.onpointerdown=e=>{
  if(e.button!==0)return;e.preventDefault();
  handle.setPointerCapture(e.pointerId);handle.classList.add('on');
  const start=e.clientX,width=current,direction=sign();
  handle.onpointermove=event=>set(width+(start-event.clientX)*direction);
  handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=()=>{
   handle.onpointermove=handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=null;
   handle.classList.remove('on');set(current,true);
  };
 };
 handle.ondblclick=()=>set(ED_AI_WIDTH.initial,true);
 handle.onkeydown=e=>{
  const step=e.shiftKey?64:16,now=current,toward={ArrowLeft:sign(),ArrowRight:-sign()}[e.key];
  const next=toward?now+toward*step:e.key==='Home'?ED_AI_WIDTH.min:e.key==='End'?edAiMaxWidth(host):e.key==='Enter'?ED_AI_WIDTH.initial:null;
  if(next===null)return;e.preventDefault();e.stopPropagation();set(next,true);
 };
 // A smaller window lowers the maximum: the drawer narrows with it, and widens again up to what you chose.
 const fit=new ResizeObserver(()=>{if(!handle.isConnected){fit.disconnect();return;}set(store.get(ED_AI_WIDTH.key,ED_AI_WIDTH.initial));});
 fit.observe(host);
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
  const link=edSharedLink(localId);let review=0;
  if(link&&Ed.p?.id===localId&&!Ed.stack?.length&&await edSharedHash(edSharedSnapshot(Ed.p))===link.hash){
   const before=JSON.parse(JSON.stringify(Ed.p));await edPullShared(localId,link);
   if(Ed.p?.id===localId)review=edAiStartReview(localId,pending.prompt,before);}
  edAiFinish(localId,pending.prompt,`${job.result.summary}. ${review?`Keep or undo each change below (${review}), or change anything by hand.`:'Change anything by hand; Undo takes it back.'}`);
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
 edAiMarks(localId);Ed.drawTimeline();// changes still waiting for review, outlined again after a reload
 if(store.get(edAiOpenKey,false))edAiDrawer(true);
 edFollowLearning(localId);
 if(store.get(edAiJobKey(localId),null)&&edAiBusy!==localId)edAwaitAiJob(localId);
}

// ---------- reviewing what the AI did: each clip it added, removed or changed, kept or undone on its own ----------
// The timeline before the request is kept; the AI's result goes in whole (as before), then each difference waits
// in the drawer for Keep or Undo. Undo puts back only that clip (or the project settings), so whatever you changed
// by hand since stays. Clips waiting for a decision are outlined on the timeline.
const edAiReviewKey=id=>'ed-ai-review:'+id;
/** JSON with sorted keys, so two copies of the same clip compare equal whatever order their fields were written in. */
const edAiSame=(a,b)=>{const s=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(key=>[key,x[key]])):x);return s(a)===s(b);};
/** What changed in a clip, in a few words. */
const ED_AI_WHAT={start:'moved',track:'moved',dur:'trimmed',in:'trimmed',text:'text',words:'captions',cap:'captions',title:'title',kf:'animation',animIn:'animation',animOut:'animation',
 x:'position',y:'position',scale:'size',rotate:'rotation',opacity:'opacity',fx:'effects',grade:'colour',adj:'colour',trans:'transition',speed:'speed',ramp:'speed',
 volume:'sound',muted:'sound',gainDb:'sound',mask:'mask',key:'green screen',crop:'crop',blend:'blend',media:'replaced'};
function edAiWhat(b,a){const keys=[...new Set([...Object.keys(b),...Object.keys(a)])].filter(k=>!edAiSame(b[k],a[k]));
 const words=[...new Set(keys.map(k=>ED_AI_WHAT[k]||'settings'))];return words.slice(0,3).join(', ')+(words.length>3?'…':'');}
/** The differences between two timelines, in time order: clips added, removed and changed, then project settings. */
function edAiDiff(before,after){
 const items=[],B=new Map((before.clips||[]).map(c=>[c.id,c])),A=new Map((after.clips||[]).map(c=>[c.id,c])),trackOf=c=>(before.tracks||[]).find(t=>t.id===c.track)||null;
 for(const c of after.clips||[]){const b=B.get(c.id);
  if(!b)items.push({key:'a:'+c.id,kind:'added',id:c.id,after:c});
  else if(!edAiSame(b,c))items.push({key:'c:'+c.id,kind:'changed',id:c.id,before:b,after:c,track:trackOf(b),what:edAiWhat(b,c)});}
 for(const b of before.clips||[])if(!A.has(b.id))items.push({key:'r:'+b.id,kind:'removed',id:b.id,before:b,track:trackOf(b)});
 items.sort((x,y)=>(x.after||x.before).start-(y.after||y.before).start);
 const skip=new Set(['clips','tracks','id','updated']),fields=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>!skip.has(k)&&!edAiSame(before[k],after[k]));
 if(fields.length)items.push({key:'p',kind:'project',fields,before:Object.fromEntries(fields.map(k=>[k,before[k]]))});
 return items;
}
/** Puts back one difference in project p as it was before the request. */
function edAiRevert(p,item){
 const copy=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
 // a clip coming back needs its track: the old one where it was, if the AI took it away
 const home=c=>{if(p.tracks.some(t=>t.id===c.track)||!item.track)return;p.tracks.push(copy(item.track));};
 if(item.kind==='added')p.clips=p.clips.filter(c=>c.id!==item.id);
 else if(item.kind==='changed'||item.kind==='removed'){const c=copy(item.before),i=p.clips.findIndex(x=>x.id===item.id);if(i>=0)p.clips[i]=c;else p.clips.push(c);home(c);}
 else if(item.kind==='project')for(const k of item.fields){if(item.before[k]===undefined)delete p[k];else p[k]=copy(item.before[k]);}
}
/** The clips outlined on the timeline: those still waiting, in the open project. */
function edAiMarks(localId){const r=store.get(edAiReviewKey(localId),null);
 Ed.aiMarks=new Set(r&&Ed.p?.id===localId?r.items.filter(x=>r.pending.includes(x.key)&&x.kind!=='removed'&&x.id).map(x=>x.id):[]);}
function edAiStartReview(localId,prompt,before){
 const items=edAiDiff(before,Ed.p);
 store.set(edAiReviewKey(localId),items.length?{prompt,items,pending:items.map(x=>x.key)}:null);
 edAiMarks(localId);Ed.drawTimeline();return items.length;
}
const edAiItemName=x=>x.kind==='project'?'Project settings':Ed.timelineClipName(x.after||x.before);
const edAiItemNote=x=>x.kind==='added'?'Added':x.kind==='removed'?'Removed':'Changed: '+(x.kind==='project'?x.fields.join(', '):x.what);
function edAiReviewHtml(localId){
 const r=store.get(edAiReviewKey(localId),null);if(!r)return '';
 const left=r.items.filter(x=>r.pending.includes(x.key));if(!left.length)return '';
 return `<section class="ai-review" data-ai-review aria-label="The AI's changes to review">
  <header><b>Review the changes</b><span>${left.length} left</span></header>
  <ul>${left.map(x=>`<li class="ai-change ${x.kind}" data-ai-item="${esc(x.key)}">
   <button type="button" class="ai-change-show" data-ai-show ${x.kind==='project'||x.kind==='removed'?'disabled':''} title="${x.kind==='project'||x.kind==='removed'?'':'Show it on the timeline'}">
    <span class="ai-change-name" dir="auto">${esc(edAiItemName(x))}</span><span class="ai-change-note">${esc(edAiItemNote(x))}</span></button>
   <button type="button" class="iconbtn sm" data-ai-keep aria-label="Keep: ${esc(edAiItemName(x))}" data-tooltip="Keep">${I.check}</button>
   <button type="button" class="iconbtn sm" data-ai-undo aria-label="Undo: ${esc(edAiItemName(x))}" data-tooltip="Undo this one">${I.undo}</button></li>`).join('')}</ul>
  <footer><button type="button" class="btn small" data-ai-keep-all>Keep all</button><button type="button" class="btn small ghost" data-ai-undo-all>Undo all</button></footer></section>`;
}
/** Keep or undo some of the differences (by key). Undo is one step, so Ctrl+Z brings them back. */
function edAiDecide(localId,keys,keep){
 const r=store.get(edAiReviewKey(localId),null);if(!r||Ed.p?.id!==localId)return;
 if(!keep&&Ed.stack?.length)return toast('Go back to the main timeline to undo the AI’s changes.',true);
 const todo=r.items.filter(x=>keys.includes(x.key)&&r.pending.includes(x.key));if(!todo.length)return;
 if(!keep){Ed.snapshot();for(const x of todo)edAiRevert(Ed.p,x);for(const x of todo)if(x.kind==='added')Ed.sels.delete(x.id);}
 r.pending=r.pending.filter(k=>!todo.some(x=>x.key===k));store.set(edAiReviewKey(localId),r.pending.length?r:null);
 edAiMarks(localId);
 if(keep)Ed.drawTimeline();else Ed.after(true);
 edAiRefresh(localId);
 if(!r.pending.length)toast(keep?'Kept the AI’s changes':'Done reviewing');
}
function edAiShow(localId,key){
 const r=store.get(edAiReviewKey(localId),null),x=r?.items.find(i=>i.key===key),c=x&&Ed.clip(x.id);if(!c)return;
 Ed.seek(c.start);Ed.select(c.id);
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
