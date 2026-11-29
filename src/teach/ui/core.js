'use strict';
// The app's shell: sections, the agent's status, messages, dialogs, and one poll that
// keeps every screen fresh without re-drawing under the user's hands.
const KEY=new URLSearchParams(location.search).get('k')||'';
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const withKey=u=>u+(u.includes('?')?'&':'?')+'k='+KEY;
async function api(path,opt={}){
 const r=await fetch(path,{...opt,headers:{'x-teach-key':KEY,...(opt.body?{'content-type':'application/json'}:{}),...(opt.headers||{})}});
 const j=await r.json().catch(()=>({error:'The server did not answer'}));
 if(!r.ok)throw Object.assign(new Error(j.error||'Something went wrong'),{status:r.status});return j;
}
const fmtT=t=>{t=Math.max(0,t||0);const m=Math.floor(t/60),s=t-m*60;return m+':'+s.toFixed(2).padStart(5,'0');};
const fmtS=t=>{t=Math.max(0,t||0);const m=Math.floor(t/60),s=Math.floor(t-m*60);return m+':'+String(s).padStart(2,'0');};
const mb=b=>b>1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';
const ago=iso=>{const s=(Date.now()-new Date(iso).getTime())/1000;return s<60?'just now':s<3600?Math.floor(s/60)+' min ago':s<86400?Math.floor(s/3600)+' h ago':s<604800?Math.floor(s/86400)+' d ago':new Date(iso).toLocaleDateString();};
const store={get(k,d){try{const v=localStorage.getItem('tl-'+k);return v===null?d:JSON.parse(v);}catch{return d;}},set(k,v){try{localStorage.setItem('tl-'+k,JSON.stringify(v));}catch{/* private window */}}};
const ICON=(d,o='')=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${o}>${d}</svg>`;
const I={home:ICON('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),add:ICON('<path d="M12 5v14M5 12h14"/>'),lib:ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 9l5 3-5 3z"/>'),
 lesson:ICON('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.800 1-2.500A6 6 0 0 0 12 3z"/>'),pattern:ICON('<path d="M3 17l5-6 4 4 4-7 5 9"/>'),
 film:ICON('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4"/>'),chart:ICON('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
 sun:ICON('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400"/>'),moon:ICON('<path d="M21 12.800A9 9 0 1 1 11.200 3a7 7 0 0 0 9.800 9.800z"/>'),
 menu:ICON('<path d="M4 6h16M4 12h16M4 18h16"/>'),copy:ICON('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),search:ICON('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.300-4.300"/>'),
 heart:ICON('<path d="M12 20s-7-4.500-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.500-9 9-9 9z"/>'),eye:ICON('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
 gallery:ICON('<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>'),star:ICON('<path d="M12 3l2.700 5.600 6.100.900-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100L3.200 9.500l6.100-.900z"/>'),play:ICON('<path d="M8 5l11 7-11 7z"/>'),
 x:ICON('<path d="M6 6l12 12M18 6L6 18"/>'),down:ICON('<path d="M12 4v12M6 11l6 6 6-6M4 21h16"/>')};

/** What each of the mascot's faces means, in plain words. */
const FACE_LABEL={idle:'Waiting',listening:'Reading',thinking:'Thinking',planning:'Planning',creating:'Making',rendering:'Rendering',done:'Done',excited:'Happy',confused:'Unsure',error:'Stuck','needs-approval':'Needs you',sleeping:'Asleep'};
/** Show the complete message immediately. Pause its timer while it is being read. */
let toastDock,toastDockObserver;
function positionToasts(){
 const stack=$('#toasts'),dock=$('#dock-slot > .dock-wrap');
 if(!stack)return;
 if(dock!==toastDock){
  toastDockObserver?.disconnect();
  toastDock=dock;
  if(dock){
   toastDockObserver??=new ResizeObserver(positionToasts);
   toastDockObserver.observe(dock);
  }
 }
 stack.style.removeProperty('--toast-dock-clearance');
 if(!dock?.getClientRects().length)return;
 const area=stack.getBoundingClientRect(),prompt=dock.getBoundingClientRect();
 if(prompt.right>area.left&&prompt.left<area.right)
  stack.style.setProperty('--toast-dock-clearance',Math.ceil(innerHeight-prompt.top+8)+'px');
}
window.addEventListener('resize',positionToasts);
function toast(msg,bad){
 const stack=$('#toasts');
 if([...stack.children].some(el=>el.dataset.message===msg&&el.dataset.leaving!=='true'))return;
 const t=document.createElement('div');
 t.className='toast';
 t.dataset.state=bad?'error':'success';
 t.dataset.message=msg;
 t.title=msg;
 t.tabIndex=0;
 t.setAttribute('role',bad?'alert':'status');
 const icon=bad?I.error:I.check;
 t.innerHTML=`<span class="toast-badge" aria-hidden="true">${icon}</span>
  <p class="toast-message" dir="auto">${esc(msg)}</p>`;
 stack.prepend(t);
 positionToasts();

 let timer=null,started=0,remaining=bad?9000:6000;
 const dismiss=()=>{
  if(t.dataset.leaving==='true')return;
  clearTimeout(timer);
  timer=null;
  t.dataset.leaving='true';
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)t.remove();
  else setTimeout(()=>t.remove(),180);
 };
 const run=()=>{
  if(timer!==null||t.dataset.leaving==='true')return;
  started=performance.now();
  timer=setTimeout(dismiss,remaining);
 };
 const hold=()=>{
  if(timer===null)return;
  clearTimeout(timer);
  timer=null;
  remaining=Math.max(1500,remaining-(performance.now()-started));
 };
 const release=()=>{
  if(!t.matches(':hover')&&!t.contains(document.activeElement))run();
 };
 t.onpointerenter=e=>{if(e.pointerType!=='touch')hold();};
 t.onpointerleave=release;
 t.onfocusin=hold;
 t.onfocusout=()=>queueMicrotask(release);
 t.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();dismiss();}};
 run();
}
/** Routine changes are visible in the refreshed screen; report errors inline when an action fails. */
async function act(fn,done){try{await fn();}catch(e){toast(e.message,true);}await App.refresh(true);}
/** A question with two answers; resolves true for yes. */
function ask(title,text,yes='Yes',danger=false,{file}={}){return new Promise(res=>{
 const body=danger?`<header class="confirm-heading" data-dialog-header>
   <span class="confirm-badge" aria-hidden="true">${I.trash}</span>
   <h2 class="confirm-title">${esc(title)}</h2></header>
   <div class="confirm-body"><p class="confirm-text" id="confirm-description">${esc(text)}</p>
   ${file?`<div class="confirm-file">${file.thumb?`<img src="${esc(file.thumb)}" alt="" onerror="this.remove()">`:''}<span class="confirm-file-name" dir="auto">${esc(file.name)}</span>${file.meta?`<span class="confirm-file-meta">${esc(file.meta)}</span>`:''}</div>`:''}
   </div><footer class="confirm-actions"><button class="btn ghost" data-no>Cancel</button><button class="btn confirm-danger" data-yes>${esc(yes)}</button></footer>`
  :`<h2>${esc(title)}</h2><p class="muted">${esc(text)}</p><div class="dialog-actions"><button class="btn ghost" data-no>Cancel</button><button class="btn primary" data-yes>${esc(yes)}</button></div>`;
 dialog(body,{onclose:()=>res(false)});
 if(danger){
  $('#modal .dialog').classList.add('dialog-confirm');
  $('#modal .modal').setAttribute('aria-describedby','confirm-description');
 }
 $('#modal [data-yes]').onclick=()=>{closeDialog(true);res(true);};$('#modal [data-no]').onclick=()=>closeDialog();$('#modal [data-'+(danger?'no':'yes')+']').focus();});}
let dialogClose=null,lastFocus=null;
// A tooltip's text; a keyboard shortcut in brackets at its end ("Split (Ctrl+B)") shows as key chips.
const TOOLTIP_KEY=/^(?:Ctrl|Shift|Alt|Option|Cmd|Meta|Space|Enter|Esc|Escape|Tab|Delete|Del|Backspace|Home|End|PgUp|PgDn|F\d{1,2}|[←→↑↓]|[A-Za-z0-9]|[[\]\/\\,.;'`=\-?<>])$/;
function tooltipText(tip,text){
 const match=/^(.*\S)\s*\(([^()]+)\)$/.exec(text||'');
 const combos=match?match[2].split(/\s*(?:,|\bor\b)\s*/):[];
 const keys=combos.every(combo=>combo&&combo.split(/\s*\+\s*/).every(key=>TOOLTIP_KEY.test(key)));
 if(!match||!keys){tip.textContent=text||'';return;}
 tip.replaceChildren(document.createTextNode(match[1]));
 const shortcut=document.createElement('span');shortcut.className='tooltip-keys';
 combos.forEach((combo,i)=>{if(i)shortcut.append(document.createTextNode(' or '));const kbd=document.createElement('kbd');kbd.textContent=combo;shortcut.append(kbd);});
 tip.append(shortcut);
}
// Every dialog has one layout (the Export dialog's, .dlg in components.css): a title bar with the close button,
// a body that scrolls, and a footer with the buttons. Dialogs written in the older shape (a heading, the
// content, then a row of buttons) are put into it here, without changing what their code looks up.
const DIALOG_FOOTERS='.ed-xactions,.dialog-actions,.connect-actions,.confirm-actions,.refine-actions,footer';
const DIALOG_OWN_LAYOUT='.dlg,.ed-title-ed';
function dialogLayout(box){
 const close=box.querySelector(':scope > .dialog-close');
 let root=box.firstElementChild;
 if(root?.matches(DIALOG_OWN_LAYOUT)){if(!root.matches('.dlg'))box.classList.add('dlg-own');return;}
 // Loose content (a heading, paragraphs, buttons) goes into one element first.
 if(!root||root===close||root.nextElementSibling!==close||!['FORM','DIV','SECTION'].includes(root.tagName)){
  root=document.createElement('div');
  [...box.childNodes].filter(n=>n!==close).forEach(n=>root.append(n));
  box.prepend(root);
 }
 root.classList.add('dlg');
 const kids=()=>[...root.children];
 // The title bar: an existing header, or the first heading.
 let head=kids().find(el=>el.matches('[data-dialog-header],header'))||null;
 const heading=head?null:kids().find(el=>el.tagName==='H2');
 if(heading){head=document.createElement('header');head.setAttribute('data-dialog-header','');heading.before(head);head.append(heading);}
 head?.classList.add('dlg-head');
 // The footer: the last row of buttons (or a lone last button), kept inside the form so it still submits.
 const last=kids().at(-1);
 let foot=last&&last!==head&&(last.matches(DIALOG_FOOTERS)||last.matches('.row')&&last.querySelector('button')||last.tagName==='BUTTON')?last:null;
 if(foot?.tagName==='BUTTON'){const row=document.createElement('div');foot.before(row);row.append(foot);foot=row;}
 foot?.classList.add('dlg-foot');
 // The main button is always last (on the right; on the left in right-to-left), so it is also last to Tab to.
 foot?.querySelectorAll(':scope > :is(.btn,.dlg-btn):is(.primary,.confirm-danger)').forEach(button=>foot.append(button));
 // Everything between them is the body.
 const body=document.createElement('div');body.className='dlg-body dlg-flow';
 kids().filter(el=>el!==head&&el!==foot).forEach(el=>body.append(el));
 [...root.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()).forEach(n=>body.append(n));
 if(foot)foot.before(body);else root.append(body);
 if(head)root.prepend(head);
}
function dialog(html,o={}){lastFocus=document.activeElement;dialogClose=o.onclose||null;
 $('#modal').innerHTML=`<div class="modal" role="dialog" aria-modal="true"><div class="dialog ${o.wide?'wide':''}">${html}<button type="button" class="iconbtn dialog-close" aria-label="Close dialog">${I.x}</button></div></div>`;
 dialogLayout($('#modal .dialog'));
 const surface=$('#modal .modal'),heading=$('h2',surface);
 const closeButton=surface.querySelector('.dialog-close'),header=surface.querySelector('[data-dialog-header]');
 if(header)header.append(closeButton);
 closeButton.onclick=()=>closeDialog();
 if(heading){heading.id='dialog-title';surface.setAttribute('aria-labelledby',heading.id);}
 surface.onkeydown=e=>{
  if(e.key!=='Tab')return;
  const controls=[...surface.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),video[controls],a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length);
  const first=controls[0],last=controls.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
 };
 surface.querySelector('input:not(:disabled),textarea,button:not(.dialog-close)')?.focus();
 $('#modal .modal').onmousedown=e=>{if(e.target.classList.contains('modal'))closeDialog();};}
function closeDialog(silent){const f=dialogClose;dialogClose=null;$('#modal').innerHTML='';if(!silent&&f)f();lastFocus?.focus?.();}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#modal').innerHTML)closeDialog();});
async function copyText(t){try{await navigator.clipboard.writeText(t);}catch{toast('Copy it by hand: '+t,true);}}
function download(name,text,type='text/markdown'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}

function eachMatching(root,selector,visit){
 if(root.matches?.(selector))visit(root);
 root.querySelectorAll(selector).forEach(visit);
}
function addedSubtrees(records){
 const added=new Set();
 for(const record of records)for(const node of record.addedNodes){if(node.nodeType===1&&node.isConnected)added.add(node);}
 return [...added].filter(node=>{
  for(let parent=node.parentElement;parent;parent=parent.parentElement)if(added.has(parent))return false;
  return true;
 });
}

/** The shared pill button: a dark button with the panels' rounded corners, its icon in a small circle (cyan with accent), then the label.
 * attributes is trusted markup (data-*, aria-*); label is escaped. */
const pillButton=(label,attributes='',{icon='',accent=false,content=''}={})=>
 `<button type="button" class="pill-btn${accent?' pill-accent':''}" ${attributes}>${icon?`<span class="pill-icon" aria-hidden="true">${icon}</span>`:''}<span class="pill-label">${esc(label)}</span>${content}</button>`;

// Progressive custom select: the original select remains the form's source of truth.
const Controls={
 open:null,serial:0,numberSyncs:new WeakMap(),numberHold:null,
 syncValue(input){
  if(input.type==='range'){
   const min=Number(input.min||0),max=Number(input.max||100);
   const percent=(input.valueAsNumber-min)/Math.max(max-min,Number.EPSILON)*100;
   input.style.setProperty('--slider-fill',Math.min(100,Math.max(0,percent))+'%');
  }else this.numberSyncs.get(input)?.();
 },
 mount(root=document){
  this.mountNumbers(root);
  window.edMountColours?.(root);
  eachMatching(root,'input[type=range]:not(.studio-slider)',slider=>{
   slider.classList.add('studio-slider');
   const update=()=>this.syncValue(slider);
   slider.addEventListener('input',update);
   slider.addEventListener('change',update);
   update();
  });
  eachMatching(root,'select:not([multiple]):not([data-enhanced])',select=>{
   if(select.dataset.enhanced)return;
   select.dataset.enhanced='true';select.hidden=true;
   const wrap=document.createElement('div');wrap.className='select-control';
   select.before(wrap);wrap.append(select);
   const trigger=document.createElement('button');trigger.type='button';trigger.className='select-trigger';
   trigger.id='select-control-'+(++this.serial);trigger.setAttribute('role','combobox');trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');
   const labels=[...select.labels];labels.forEach(label=>label.htmlFor=trigger.id);
   const label=select.getAttribute('aria-label')||labels.map(l=>l.textContent.trim()).join(' ')||'Choose an option';
   const sync=()=>{trigger.innerHTML=`<span>${esc(select.selectedOptions[0]?.textContent||'Choose an option')}</span>${I.chevron||ICON('<path d="m7 10 5 5 5-5"/>')}`;trigger.disabled=select.disabled;trigger.setAttribute('aria-label',label+': '+(select.selectedOptions[0]?.textContent||''));};
   wrap.append(trigger);sync();select.addEventListener('change',sync);
   trigger.onclick=()=>this.open?.trigger===trigger?this.close():this.show(select,trigger);
   trigger.onkeydown=e=>{
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();if(this.open?.trigger!==trigger)this.show(select,trigger);else this.move(e.key);}
   };
  });
 },
 mountNumbers(root){
  eachMatching(root,'input[type=number]',input=>{
   const existing=this.numberSyncs.get(input);
   if(existing){existing();return;}
   if(!input.id)input.id='number-control-'+(++this.serial);
   const labels=[...input.labels];
   const name=input.getAttribute('aria-label')||labels.map(label=>label.textContent.trim()).join(' ')||input.placeholder||'value';
   if(!labels.length&&!input.hasAttribute('aria-label'))input.setAttribute('aria-label',name);
   const implicit=input.closest('label');
   if(implicit){
    const field=document.createElement('div');field.className='number-field';
    implicit.before(field);field.append(implicit);implicit.htmlFor=input.id;
   }
   const wrap=document.createElement('div');wrap.className='number-control';
   if(input.style.width)wrap.style.width=input.style.width;
   if(implicit)implicit.after(wrap);else input.before(wrap);
   wrap.append(input);input.style.width='100%';
   const minus=document.createElement('button'),plus=document.createElement('button');
   for(const [button,direction] of [[minus,-1],[plus,1]]){
    button.type='button';button.className='number-step '+(direction<0?'decrease':'increase');
    button.setAttribute('aria-label',(direction<0?'Decrease ':'Increase ')+name);
    button.title=(direction<0?'Decrease ':'Increase ')+name+' · Shift for 10 steps';
    button.innerHTML=(direction<0?I.remove:I.add)||ICON(direction<0?'<path d="M5 12h14"/>':'<path d="M5 12h14M12 5v14"/>');
    button.onpointerdown=e=>{
     if(e.button!==0||button.disabled)return;
     e.preventDefault();button.focus();
     this.startNumberHold(button,input,()=>step(direction*(e.shiftKey?10:1),false),e);
    };
    button.onpointerleave=()=>{if(this.numberHold?.button===button&&this.numberHold.mode==='pointer')this.numberHold.stop();};
    button.onpointermove=e=>{
     if(this.numberHold?.button!==button||this.numberHold.mode!=='pointer')return;
     const r=button.getBoundingClientRect();
     if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)this.numberHold.stop();
    };
    button.onkeydown=e=>{
     if(e.key!==' '&&e.key!=='Enter')return;
     e.preventDefault();
     if(!e.repeat)this.startNumberHold(button,input,()=>step(direction*(e.shiftKey?10:1),false),e);
    };
    button.onclick=e=>{if(e.detail===0&&!e.pointerType){this.numberHold?.stop();step(direction*(e.shiftKey?10:1));}};
    button.oncontextmenu=e=>e.preventDefault();
    wrap.append(button);
   }
   const sync=()=>{
    const value=input.valueAsNumber,blocked=input.disabled||input.readOnly;
    for(const [button,atLimit] of [[minus,input.min!==''&&value<=Number(input.min)],[plus,input.max!==''&&value>=Number(input.max)]]){
     const disabled=blocked||atLimit;
     if(button.disabled!==disabled)button.disabled=disabled;
    }
    wrap.classList.toggle('disabled',input.disabled);
   };
   const step=(amount,commit=true)=>{
    if(input.disabled||input.readOnly)return false;
    const before=input.value;
    if(input.step==='any'){
     const value=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:0;
     const next=Number((value+amount).toPrecision(15));
     const lower=Number(input.min),upper=Number(input.max);
     const min=input.min!==''&&Number.isFinite(lower)?lower:-Infinity;
     const max=input.max!==''&&Number.isFinite(upper)?upper:Infinity;
     input.value=String(Math.max(min,Math.min(max,next)));
    }else input.stepUp(amount);
    if(input.value!==before){
     input.dispatchEvent(new Event('input',{bubbles:true}));
     if(commit)input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    sync();return input.value!==before;
   };
   input.addEventListener('input',sync);input.addEventListener('change',sync);
   input.addEventListener('keydown',e=>{
    if(e.shiftKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();step(e.key==='ArrowUp'?10:-10);}
   });
   this.numberSyncs.set(input,sync);sync();
  });
 },
 startNumberHold(button,input,change,event){
  this.numberHold?.stop();
  const controller=new AbortController(),mode=event.type==='pointerdown'?'pointer':'keyboard';
  const initial=input.value;
  let timer,stopped=false;
  const stop=()=>{
   if(stopped)return;stopped=true;
   clearTimeout(timer);controller.abort();
   if(this.numberHold===hold){button.classList.remove('holding');this.numberHold=null;}
   if(input.isConnected&&input.value!==initial)input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const repeat=()=>{
   if(this.numberHold!==hold)return;
   if(document.hidden||!button.isConnected||button.disabled||!change())return stop();
   if(this.numberHold!==hold)return;
   if(!button.isConnected||button.disabled)return stop();
   timer=setTimeout(repeat,80);
  };
  const hold={button,mode,stop};
  this.numberHold=hold;button.classList.add('holding');
  if(!change()||!button.isConnected||button.disabled){stop();return;}
  timer=setTimeout(repeat,320);
  const options={signal:controller.signal};
  button.addEventListener('blur',stop,options);
  window.addEventListener('blur',stop,options);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},options);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')stop();},{...options,capture:true});
  if(mode==='pointer'){
   const released=e=>{if(e.pointerId===event.pointerId)stop();};
   document.addEventListener('pointerup',released,options);
   document.addEventListener('pointercancel',released,options);
  }else document.addEventListener('keyup',e=>{if(e.key===event.key)stop();},options);
 },
 close(focus=false){
  const o=this.open;if(!o)return;this.open=null;
  o.trigger.setAttribute('aria-expanded','false');o.trigger.removeAttribute('aria-controls');o.trigger.removeAttribute('aria-activedescendant');
  o.menu.setAttribute('aria-hidden','true');o.menu.inert=true;o.menu.style.pointerEvents='none';
  o.menu.removeAttribute('id');o.menu.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  if(o.instant||matchMedia('(prefers-reduced-motion: reduce)').matches)o.menu.remove();
  else{
   const style=getComputedStyle(o.menu),from={opacity:style.opacity,transform:style.transform};
   o.animation?.cancel();
   const animation=o.menu.animate([from,{opacity:0,transform:'translateY('+o.direction*5+'px) scale(.98)'}],{duration:160,easing:'ease-in',fill:'forwards'});
   animation.finished.then(()=>o.menu.remove(),()=>o.menu.remove());
   setTimeout(()=>o.menu.remove(),220);
  }
  if(focus&&o.trigger.isConnected)o.trigger.focus();
 },
 show(select,trigger){
  this.close();if(select.disabled)return;
  const options=[...select.options],enabled=options.map((o,i)=>!o.disabled&&!o.parentElement.disabled?i:-1).filter(i=>i>=0);
  if(!enabled.length)return;
  const menu=document.createElement('div');menu.className='select-menu dropdown-surface';menu.id=trigger.id+'-list';menu.setAttribute('role','listbox');menu.setAttribute('aria-label',trigger.getAttribute('aria-label'));
  const compactField=trigger.closest('.ed-compact-controls');
  menu.innerHTML=options.map((o,i)=>`<div id="${menu.id}-${i}" class="select-option" role="option" aria-label="${esc(o.textContent)}" aria-selected="${o.selected}" aria-disabled="${!enabled.includes(i)}" data-index="${i}">${esc(o.textContent)}</div>`).join('');
  document.body.append(menu);const r=trigger.getBoundingClientRect();
  if(compactField)menu.dir=getComputedStyle(trigger).direction;
  menu.style.width=Math.min(compactField?r.width:Math.max(r.width,180),innerWidth-16)+'px';
  const height=Math.min(compactField?200:280,compactField?menu.offsetHeight:menu.scrollHeight,innerHeight-24),below=innerHeight-r.bottom-8;
  menu.style.left=Math.max(8,Math.min(r.left,innerWidth-menu.offsetWidth-8))+'px';
  menu.style.maxHeight=height+'px';menu.style.top=(below>=height?r.bottom+5:Math.max(8,r.top-height-5))+'px';
  this.open={select,trigger,menu,options,enabled,instant:!!compactField,direction:below>=height?-1:1,animation:null,index:enabled.includes(select.selectedIndex)?select.selectedIndex:enabled[0],query:'',typed:0};
  trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',menu.id);this.highlight();
  menu.style.transformOrigin=below>=height?'top center':'bottom center';
  if(!compactField&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   this.open.animation=menu.animate([{opacity:0,transform:'translateY('+this.open.direction*6+'px) scale(.97)'},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:240,easing:'cubic-bezier(.22,1,.36,1)'});
  }
  menu.onmousedown=e=>e.preventDefault();
  menu.onclick=e=>{const row=e.target.closest('[data-index]');if(row)this.choose(Number(row.dataset.index));};
 },
 highlight(){const o=this.open;if(!o)return;o.menu.querySelectorAll('[data-index]').forEach(row=>row.classList.toggle('active',Number(row.dataset.index)===o.index));const active=document.getElementById(o.menu.id+'-'+o.index);o.trigger.setAttribute('aria-activedescendant',active.id);active.scrollIntoView({block:'nearest'});},
 move(key){const o=this.open;if(!o)return;const p=o.enabled.indexOf(o.index);o.index=key==='Home'?o.enabled[0]:key==='End'?o.enabled.at(-1):o.enabled[(p+(key==='ArrowUp'?-1:1)+o.enabled.length)%o.enabled.length];this.highlight();},
 choose(index){const o=this.open;if(!o||!o.enabled.includes(index))return;const changed=o.select.selectedIndex!==index;o.select.selectedIndex=index;this.close(true);if(changed){o.select.dispatchEvent(new Event('input',{bubbles:true}));o.select.dispatchEvent(new Event('change',{bubbles:true}));}},
 start(){
  new MutationObserver(records=>{
   if(this.open&&!this.open.trigger.isConnected)this.close();
   if(this.numberHold&&(!this.numberHold.button.isConnected||this.numberHold.button.disabled))this.numberHold.stop();
   for(const root of addedSubtrees(records))this.mount(root);
   const changed=new Set(records.filter(record=>record.type==='attributes'&&record.target.matches('input[type=number],input[type=range]')).map(record=>record.target));
   for(const input of changed)if(input.isConnected)this.syncValue(input);
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','readonly','min','max','step']});
  document.addEventListener('pointerdown',e=>{if(this.open&&!this.open.menu.contains(e.target)&&!this.open.trigger.contains(e.target))this.close();});
  document.addEventListener('keydown',e=>{const o=this.open;if(!o)return;
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.close(true);}
   else if(e.key==='Tab')this.close();
   else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){if(e.target===o.trigger)return;e.preventDefault();this.move(e.key);}
   else if(e.key==='Enter'||e.key===' '){e.preventDefault();this.choose(o.index);}
   else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();const now=Date.now();o.query=(now-o.typed>700?'':o.query)+e.key.toLowerCase();o.typed=now;const found=o.enabled.find(i=>o.options[i].textContent.trim().toLowerCase().startsWith(o.query));if(found!==undefined){o.index=found;this.highlight();}}
  },true);
  window.addEventListener('resize',()=>this.close());document.addEventListener('scroll',e=>{if(this.open&&!this.open.menu.contains(e.target))this.close();},true);
  this.mount();
 }
};

const Tooltips={
 target:null,timer:null,tip:null,autoLabels:new WeakSet(),
 prepare(el){
  const title=el.getAttribute('title'),label=el.matches('.iconbtn')&&el.getAttribute('aria-label');
  if(title){el.dataset.tooltip=title;this.autoLabels.delete(el);}
  else if(label&&(!el.dataset.tooltip||this.autoLabels.has(el))){el.dataset.tooltip=label;this.autoLabels.add(el);}
  if(el.hasAttribute('title'))el.removeAttribute('title');
 },
 mount(root=document){eachMatching(root,'[title],.iconbtn[aria-label]',el=>this.prepare(el));},
 hide(){
  clearTimeout(this.timer);
  if(this.target){
   const ids=(this.target.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!=='dashboard-tooltip');
   if(ids.length)this.target.setAttribute('aria-describedby',ids.join(' '));else this.target.removeAttribute('aria-describedby');
  }
  this.target=null;this.tip.classList.remove('visible');
 },
 show(target,delay){
  if(target===this.target)return;
  this.hide();this.target=target;
  this.timer=setTimeout(()=>{
   if(!target.isConnected)return this.hide();
   tooltipText(this.tip,target.dataset.tooltip);
   this.tip.dir='auto';
   const rect=target.getBoundingClientRect(),width=this.tip.offsetWidth,height=this.tip.offsetHeight;
   if(target.closest('#side') && $('#app').dataset.rail==='collapsed' && matchMedia('(min-width:768px)').matches){
    const rail=$('#side').getBoundingClientRect();
    const left=rail.right+width+9<=innerWidth?rail.right+9:rail.left-width-9;
    this.tip.style.left=Math.max(8,left)+'px';
    this.tip.style.top=Math.max(8,Math.min(innerHeight-height-8,rect.top+(rect.height-height)/2))+'px';
   }else{
   const below=rect.top<height+18;
   this.tip.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left+(rect.width-width)/2))+'px';
   this.tip.style.top=Math.max(8,Math.min(innerHeight-height-8,below?rect.bottom+9:rect.top-height-9))+'px';
   }
   const ids=new Set((target.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));
   ids.add(this.tip.id);target.setAttribute('aria-describedby',[...ids].join(' '));
   this.tip.classList.add('visible');
  },delay);
 },
 start(){
  this.tip=document.createElement('div');this.tip.id='dashboard-tooltip';this.tip.className='soft-tooltip';this.tip.setAttribute('role','tooltip');document.body.append(this.tip);
  this.mount();
  new MutationObserver(records=>{
   for(const root of addedSubtrees(records))this.mount(root);
   const changed=new Set(records.filter(record=>record.type==='attributes').map(record=>record.target));
   for(const el of changed)if(el.isConnected&&el.matches('[title],.iconbtn[aria-label]'))this.prepare(el);
   if(this.target&&!this.target.isConnected)this.hide();
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['title','aria-label']});
  document.addEventListener('pointermove',e=>{
   if(e.pointerType==='touch'||e.buttons)return;
   const target=e.target.closest('[data-tooltip]');
   if(target)this.show(target,300);
   else if(this.target)this.hide();
  });
  document.addEventListener('pointerout',e=>{
   if(this.target&&!this.target.contains(e.relatedTarget))this.hide();
  });
  document.addEventListener('panel',()=>this.hide());
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.target){e.preventDefault();e.stopImmediatePropagation();this.hide();}},true);
  document.addEventListener('pointerdown',()=>this.hide());
  document.addEventListener('scroll',()=>this.hide(),true);
  window.addEventListener('resize',()=>this.hide());
 }
};

/** The three ways of teaching as tiles, the same ones the Teach page uses, with a count on each. */
function groupTiles(groups,selected,count,noun,handler){
 const icon={motion:'pattern',edit:'film',story:'lesson'};
 const tile=(id,name,about,ic)=>`<button type="button" class="teach-mode" aria-pressed="${selected===id}" onclick="${handler}('${id}')"><span class="teach-mode-icon">${I[ic]}</span><span><b>${name}</b><small>${count(id)} ${noun}${about?', '+about.toLowerCase():''}</small></span></button>`;
 return `<div class="teach-modes group-tiles" role="group" aria-label="Category">${tile('all','Everything','','gallery')}${groups.map(g=>tile(g.id,g.label,g.about,icon[g.id]||'lib')).join('')}</div>`;
}
/** A video that can show where TikTok, Reels and Shorts draw their own buttons and captions (only
 *  when it turns out to be vertical). One switch for the whole app, remembered. */
function safeVideo(videoHtml){return `<div class="safe-wrap"><div class="safe-frame">${videoHtml}<div class="safe-zones" aria-hidden="true"></div></div><button type="button" class="safe-toggle" onclick="safeToggle()" aria-pressed="false">Show the platforms' buttons</button></div>`;}
function safeApply(root=document){
 const s=App.home?.safe,mode=store.get('safe-show','');if(!s)return;
 const order=['',...s.chosen],label=mode?s.platforms[mode]?.label:'';
 root.querySelectorAll('.safe-wrap').forEach(w=>{const z=w.querySelector('.safe-zones'),b=w.querySelector('.safe-toggle'),p=mode&&s.platforms[mode];
  b.setAttribute('aria-pressed',String(!!p));const nxt=order[(order.indexOf(mode)+1)%order.length];b.textContent=p?(nxt?`Showing ${label}: show ${s.platforms[nxt].label}`:`Showing ${label}: hide`):`Show the platforms' buttons`;
  z.innerHTML=p?`<i style="top:0;left:0;right:0;height:${p.top*100}%"></i><i style="bottom:0;left:0;right:0;height:${p.bottom*100}%"><span>${esc(label)}: caption and buttons</span></i><i style="top:${p.top*100}%;bottom:${p.bottom*100}%;left:0;width:${p.left*100}%"></i><i style="top:${p.top*100}%;bottom:${p.bottom*100}%;right:0;width:${p.right*100}%"></i>`:'';});
}
window.safeToggle=()=>{const s=App.home?.safe;if(!s)return;const order=['',...s.chosen],mode=store.get('safe-show','');store.set('safe-show',order[(order.indexOf(mode)+1)%order.length]);safeApply();};
document.addEventListener('loadedmetadata',e=>{const v=e.target;if(v.tagName!=='VIDEO')return;const w=v.closest('.safe-wrap');if(w)w.classList.toggle('vertical',v.videoHeight/v.videoWidth>=1.5);},true);

// ---------- places, routes and the shell ----------
const PLACES=[{id:'editor',label:'Editor',icon:'cut'}];
/** Where a new visit lands: the Editor (your last project, or the start screen). */
const HOME='editor';
/** Public address -> the screen that draws it. Longer addresses first. */
const ROUTES=[['editor','editor'],// editor: the start screen (your projects); editor/ID: one project in the editor
 ['projects','studio/videos'],['videos','made-video'],// projects/NAME: one AI project; the list is on the Editor
 ['settings/history','history'],['settings/backup','backup'],['settings/appearance','appearance'],['settings','settings']];
/** Old addresses keep working: each opens its new place. */
const REDIRECTS=[['create',HOME],['editor/make',HOME],
 ['tools',HOME],['home',HOME],['studio/new',HOME],['studio/ideas',HOME],['studio/live',HOME],['studio/videos','projects'],['studio/gallery',HOME],['projects/finished',HOME],
 ['library/looks',HOME],['library/scenes',HOME],['library/tidy',HOME],['settings/tidy',HOME],['looks',HOME],['scenes',HOME],['find',HOME],['history','settings/history'],['backup','settings/backup']];
/** Tabs inside a place (the sheets below carry their own navigation now). */
const TABS={};
/** One workspace: the editor is the app. Everything else opens as a sheet over it (the editor stays as it was
    underneath, and closing the sheet returns to it): screen -> sheet, and each sheet's title and sections. */
const SHEETS={settings:'settings',history:'settings',backup:'settings',appearance:'settings','studio/videos':'project','made-video':'project'};
const SHEET_NAV={
 settings:{title:'Settings',items:[['settings','Models and keys','gear'],['settings/history','History','history'],['settings/backup','Backup and move','down']]},
 project:{title:'AI project'}};
const longest=list=>[...list].sort((a,b)=>b[0].length-a[0].length);
function resolveRoute(h){
 if(h==='library')return {redirect:HOME};
 for(const [old,now] of longest(REDIRECTS))if(h===old||h.startsWith(old+'/'))return {redirect:now+h.slice(old.length)};
 for(const [pub,view] of longest(ROUTES))if(h===pub||h.startsWith(pub+'/')){const rest=h.slice(pub.length+1);
  return {path:pub,view,arg:rest?decodeURIComponent(rest):null};}
 return {path:HOME,view:'editor',arg:null};
}
/** The place a path belongs to: AI projects and made videos live in the Editor. */
const placeOf=path=>{const p=path.split('/')[0];return ['projects','videos'].includes(p)?'editor':p;};
/** The public address that shows a screen (the shortest one). */
const publicOf=view=>ROUTES.filter(r=>r[1]===view).sort((a,b)=>a[0].length-b[0].length)[0]?.[0]??view;

const App={
 refreshId:0,appliedRefresh:0,home:null,route:'editor',arg:null,path:HOME,screens:{},nav:[],
 register(route,screen){this.screens[route]=screen;},
 go(route,arg){location.hash='#/'+(this.screens[route]?publicOf(route):route)+(arg?'/'+encodeURIComponent(arg):'');},
 get place(){return this.path.split('/')[0];},
 parse(){
  let h=location.hash.replace(/^#\/?/,'');
  if(!h&&location.pathname==='/studio')h=HOME;
  let r=resolveRoute(h);
  for(let hops=0;r.redirect&&hops<4;hops++){h=r.redirect;history.replaceState(null,'',location.pathname+location.search+'#/'+h);r=resolveRoute(h);}
  if(!this.screens[r.view])r={path:HOME,view:'editor',arg:null};
  this.route=r.view;this.path=r.path;this.arg=r.arg;
 },
 async start(){
  Controls.start();Tooltips.start();Shell.start();
  $('#app').dataset.rail=store.get('rail','');
  $('#menu').innerHTML=I.menu;$('#menu').onclick=()=>{if(matchMedia('(max-width:767px)').matches)$('#app').classList.toggle('open');else this.collapse();this.side();};$('#scrim').onclick=()=>{$('#app').classList.remove('open');this.side();$('#menu').focus();};
  matchMedia('(max-width:767px)').addEventListener('change',()=>this.side());
  // On a phone, tapping a place closes the sidebar, also when it is the page already open.
  $('#side').addEventListener('click',e=>{if(e.target.closest('a.navlink,a.agent-chip')&&$('#app').classList.contains('open')){$('#app').classList.remove('open');this.side();}});
  window.addEventListener('hashchange',()=>{const before=this.path,previousArg=this.arg;this.parse();$('#app').classList.remove('open');if(before!==this.path||previousArg!==this.arg)Panel.close(true);Overlay.close(true);Pop.close();this.changed=true;const s=this.screens[this.route];if(s.load&&s.loadedArg!==this.arg)s.data=null;if(!s.load||s.data)this.show();else if(SHEETS[this.route])$('#sheet-view')?.replaceChildren();else $('#view').replaceChildren();this.refresh(!!s.load&&!s.data);if(!SHEETS[this.route])window.scrollTo(0,0);this.target().focus({preventScroll:true});});
  // Escape closes a sheet (not while a dialog or a menu is open over it).
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.sheetOpen()&&!$('#modal').innerHTML&&!Pop.el&&!e.defaultPrevented){e.preventDefault();this.closeSheetNav();}});
  this.parse();await this.refresh(true);
  setInterval(()=>{if(!document.hidden)this.refresh(false);},2500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.refresh(false);});
 },
 /** Loads the home summary and the current screen's data; re-draws only when something changed and the user is not typing or watching. */
 async refresh(force){
  const s=this.screens[this.route],path=this.path,arg=this.arg,id=++this.refreshId;
  const stale=()=>path!==this.path||arg!==this.arg||id<this.appliedRefresh;
  try{
   const [h,d]=await Promise.all([api('/api/home'),s.load?s.load():null]);
   if(stale())return;
   this.appliedRefresh=id;
   s.loadedArg=arg;
   const changed=JSON.stringify(h)!==JSON.stringify(this.home)||(s.load&&JSON.stringify(d)!==JSON.stringify(s.data));
   this.home=h;if(s.load)s.data=d;this.offline=false;
   const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||''),playing=[...document.querySelectorAll('video,audio')].some(m=>!m.paused),busy=$('#modal').innerHTML||Controls.open||Shell.busy();
   this.side();
   // A screen not yet drawn for this address is drawn now (a project opened before the first load finished
   // would otherwise stay blank); after that it redraws only when something changed and you are not busy.
   if(force||this.drawn!==path+'|'+arg||(changed&&!typing&&!playing&&!busy&&!(s.hold&&s.hold())))this.show(false);
  }catch(e){if(!stale()&&!this.offline){this.offline=true;toast(e.message==='Failed to fetch'?'The page lost the server. Is the terminal still open? Start it again with: pnpm tempoloom studio open':e.message,true);}}
 },
 show(routeChanged){
  const s=this.screens[this.route];if(!s||!this.home)return;
  if(s.load&&!s.data)return;
  routeChanged=routeChanged||this.changed;this.changed=false;
  const y=window.scrollY,place=PLACES.find(p=>p.id===placeOf(this.path)),inside=!!this.arg&&['projects','videos'].includes(this.path);
  const title=inside||!place?s.title(this.arg):place.label;
  document.title=title+' · Tempoloom';
  this.side();
  // No sidebar: the editor is the whole app, and other screens are sheets over it.
  $('#app').toggleAttribute('data-focus',true);
  const sheet=SHEETS[this.route]||null;
  if(sheet){this.ensureBase();this.openSheet(sheet,s);}
  else if(this.closeSheet()&&this.route==='editor'&&this.baseKey===String(this.arg)&&$('#view').childElementCount){
   // Back from a sheet to the project that was under it: nothing to redraw.
   this.drawn=this.path+'|'+this.arg;Dock.mount(this.route,this.arg);window.edAfterSheet?.();return;}
  const view=sheet?$('#sheet-view'):$('#view');
  view.dataset.screen=this.route;this.drawn=this.path+'|'+this.arg;
  if(!sheet&&this.route==='editor'){this.baseKey=String(this.arg);this.baseArg=this.arg;}
  s.render(view,this.arg,routeChanged);
  // Every page: tabs of its place, then a title, a line of explanation and its actions.
  const lone=view.children.length===1&&view.firstElementChild.classList.contains('empty'),own=!!view.querySelector('.teach-workspace,.teach-upload,.no-head');
  const head=!lone&&!own&&s.head?s.head(this.arg):null,actions=s.actions?s.actions(this.arg):'';
  if(head){const w=document.createElement('div');w.className='teach-workspace';
   w.innerHTML=`<header class="teach-workspace-head"><div><h2 dir="auto">${esc(head.title)}</h2>${head.text?`<p class="muted">${esc(head.text)}</p>`:''}</div>${actions?`<div class="row head-actions">${actions}</div>`:''}</header>`;
   while(view.firstChild)w.append(view.firstChild);view.append(w);}
  this.tabs(view);
  // There is no top bar: a page's actions sit at the top of the page itself.
  if(!head&&!lone&&actions){const bar=document.createElement('div');bar.className='row page-actions';bar.innerHTML=actions;const tabsNav=view.querySelector(':scope>.tabs');if(tabsNav)tabsNav.after(bar);else view.prepend(bar);}
  const emptyIcon=I.film;
  view.querySelectorAll('.empty').forEach(el=>{
   if(!el.querySelector('.empty-art'))el.insertAdjacentHTML('afterbegin',`<div class="empty-art" aria-hidden="true"><div>${emptyIcon}</div></div>`);
  });
  Dock.mount(this.route,this.arg);
  safeApply(view);
  if(!routeChanged&&!sheet)window.scrollTo(0,y);
 },
 /** Where the current screen draws: the sheet when one is open, else the page. */
 target(){return SHEETS[this.route]&&$('#sheet-view')||$('#view');},
 sheetOpen(){return !!$('#sheet-host')&&!$('#sheet-host').hidden;},
 /** Under a sheet there is always the editor: the project you had open, else your last one, else the start screen. */
 ensureBase(){
  const view=$('#view'),editor=this.screens.editor;
  if(!editor||(view.childElementCount&&view.dataset.screen==='editor'))return;
  const arg=this.baseArg??store.get('last-project',null);
  view.dataset.screen='editor';this.baseKey=String(arg);this.baseArg=arg;
  editor.render(view,arg,true);
 },
 openSheet(kind,screen){
  let host=$('#sheet-host');
  if(!host){
   host=document.createElement('div');host.id='sheet-host';host.className='sheet-host';host.hidden=true;
   host.innerHTML=`<div class="sheet-scrim" data-sheet-close></div><section class="app-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <nav class="sheet-nav" aria-label="Sections"></nav>
    <div class="sheet-main"><header class="sheet-top"><h2 id="sheet-title"></h2><button type="button" class="iconbtn sheet-close" aria-label="Close" data-sheet-close>${I.x}</button></header>
     <div class="view sheet-view" id="sheet-view" tabindex="-1"></div>
     <footer class="sheet-foot" hidden><button type="button" class="btn primary" data-sheet-close>Done</button></footer></div></section>`;
   document.body.append(host);
   host.addEventListener('click',e=>{if(e.target.closest('[data-sheet-close]'))this.closeSheetNav();});
  }
  const def=SHEET_NAV[kind]||{title:''},nav=$('.sheet-nav',host),wasHidden=host.hidden;
  host.dataset.kind=kind;
  $('#sheet-title',host).textContent=kind==='project'?screen.title(this.arg):def.title;
  nav.hidden=!def.items;
  $('.sheet-foot',host).hidden=kind!=='settings';// Settings save as you change them: Done closes
  nav.innerHTML=def.items?`<b class="sheet-nav-title">${esc(def.title)}</b>`+def.items.map(([p,l,icon])=>`<a href="#/${p}" ${this.path===p?'aria-current="page"':''}>${I[icon]||''}<span>${esc(l)}</span></a>`).join(''):'';
  host.hidden=false;
  if(wasHidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches)$('.app-sheet',host).animate([{opacity:0,transform:'translateY(8px) scale(.99)'},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.22,1,.36,1)'});
 },
 /** Hides the sheet; true when one was open. */
 closeSheet(){const host=$('#sheet-host');if(!host||host.hidden)return false;host.hidden=true;$('#sheet-view',host).replaceChildren();return true;},
 /** Closing a sheet goes back to the editor as it was. */
 closeSheetNav(){location.hash='#/editor'+(this.baseArg?'/'+encodeURIComponent(this.baseArg):'');},
 /** The tabs of the current place, at the top of the page. Screens that draw late (the Editor's
     project list) call this again once they have drawn. An open timeline project shows no tabs. */
 tabs(view=$('#view')){
  const tabs=TABS[this.place];view.querySelector(':scope>nav.tabs')?.remove();
  if(!tabs||(this.arg&&['editor','projects','projects/finished'].includes(this.path)))return;
  const place=PLACES.find(p=>p.id===this.place),nav=document.createElement('nav');nav.className='tabs place-tabs';nav.setAttribute('aria-label',(place?.label||'')+' sections');
  nav.innerHTML=tabs.map(([p,l])=>`<a href="#/${p}" ${this.path===p?'aria-current="page"':''}>${esc(l)}</a>`).join('');view.prepend(nav);
 },
 /** The rail and the top bar's icons, from the home summary. */
 side(){
  const h=this.home;if(!h)return;
  const mobile=matchMedia('(max-width:767px)').matches;
  const collapsed=$('#app').dataset.rail==='collapsed';
  // The markup is the same open or collapsed (so nothing is rebuilt and the change animates);
  // what differs (tooltips, the Collapse button's name) is set in place below.
  const railTip=()=>'';
  const links=PLACES.map(p=>{if(p==='-')return '<hr>';const c=p.count?p.count(h):null,here=placeOf(this.path)===p.id;
   return `<a class="navlink" href="#/${p.id}" ${here?'aria-current="page"':''} aria-label="${esc(p.label)}" ${railTip(p.label)}>${I[p.icon]}<span class="lbl">${p.label}</span>${c&&c[1]?`<span class="n hot" title="${c[1]} waiting for you">${c[1]}</span>`:''}${p.plus?`<span class="plus" role="button" tabindex="0" aria-label="${esc(p.plus.label)}" data-tooltip="${esc(p.plus.label)}" onclick="event.preventDefault();event.stopPropagation();${p.plus.run}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();${p.plus.run}}">${I.add}</span>`:''}</a>`;}).join('');
  const navScroll=$('.rail-body')?.scrollTop||0,m=h.mascot;
  const markup=`<header class="rail-head side-header"><a class="logo" href="#/${HOME}" aria-label="Tempoloom, Editor" ${railTip('Editor')}><img class="business-mark" src="/mark.svg?v=10" alt="" width="48" height="48"><span class="brand-copy"><img class="logo-mark" src="/logo.svg?v=10" alt="Tempoloom" width="106" height="21"></span></a></header>
   <nav class="rail-body side-body" aria-label="Places">${links}</nav>
   <footer class="rail-foot side-footer">
    ${m?`<a class="agent-chip" href="${m.job?'#/projects/'+encodeURIComponent(m.job):'#/projects'}" title="${esc((m.who||'Your agent')+': '+(m.detail||FACE_LABEL[m.face]||''))}"><img src="/mascot/${esc(m.face)}.svg" alt="${esc(FACE_LABEL[m.face]||'')}" width="36" height="28"><span><b>${esc(m.who||'Your agent')}</b><small dir="auto">${esc(m.detail||FACE_LABEL[m.face]||'')}</small></span></a>`:''}
    <a class="navlink" id="rail-settings" href="#/settings" aria-label="Settings" ${railTip('Settings')} ${this.place==='settings'?'aria-current="page"':''}>${I.gear}<span class="lbl">Settings</span></a>
    <button type="button" class="navlink version-btn" id="rail-version" aria-label="v${esc(h.version||'10.5.0')} · What's new" onclick="Shell.whatsNew()">${I.spark}<span class="lbl"><b class="ver-pill">v${esc(h.version||'10.5.0')}</b>Updates</span></button>
    <button type="button" class="navlink collapse-btn" id="rail-collapse" aria-controls="side" onclick="App.collapse()">${I.collapse}<span class="lbl">Collapse</span></button>
    </footer>`;
  if(markup!==this.railMarkup){
   $('#side').innerHTML=markup;
   this.railMarkup=markup;
   $('.rail-head').insertAdjacentHTML('beforeend',`<button class="iconbtn rail-close" aria-label="Close the menu" onclick="document.querySelector('#app').classList.remove('open');App.side();document.querySelector('#menu').focus()">${I.x}</button>`);
  }
  $('#menu').setAttribute('aria-label',mobile?'Open the menu':collapsed?'Expand':'Collapse');
  $('#menu').setAttribute('aria-controls','side');
  $('#menu').setAttribute('aria-expanded',String(mobile?$('#app').classList.contains('open'):!collapsed));
  $('.rail-body').scrollTop=navScroll;
  // Collapsed on a computer: each place shows its name as a tooltip; the last button says Expand.
  const tips=collapsed&&!mobile;
  $('#side').querySelectorAll('.navlink[aria-label],.logo[aria-label]').forEach(el=>{const name=el.id==='rail-collapse'?(collapsed?'Expand':'Collapse'):el.classList.contains('logo')?'Editor':el.getAttribute('aria-label');if(tips)el.dataset.tooltip=name;else delete el.dataset.tooltip;});
  const cb=$('#rail-collapse');if(cb){cb.setAttribute('aria-label',collapsed?'Expand':'Collapse');cb.setAttribute('aria-expanded',String(!collapsed));if(tips)cb.dataset.tooltip=collapsed?'Expand':'Collapse';}
 },
 collapse(){const on=$('#app').dataset.rail!=='collapsed',focus=document.activeElement?.id==='rail-collapse';$('#app').dataset.rail=on?'collapsed':'';store.set('rail',on?'collapsed':'');this.side();if(focus)$('#rail-collapse')?.focus();},
};
