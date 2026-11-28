'use strict';
// One workspace: the editor is the whole app, with no other page. Its top bar carries what the sidebar used to: the
// main menu (projects, Trash, Brain, Settings, help), the project switcher, what your agent is doing, and notifications.
// All projects is a window over the editor; Brain, Settings and Trash open as sheets over it (core.js).
// Loaded after the editor's scripts (see index.html).
const Workspace={
 menuButton(){return `<button type="button" class="iconbtn ws-menu" data-ws-menu aria-label="Main menu" aria-haspopup="menu" aria-expanded="false">${I.menu}</button>`;},
 switcherButton(){return `<button type="button" class="iconbtn sm ws-switch" data-ws-switch aria-label="Switch project" aria-haspopup="menu" aria-expanded="false">${I.chevron}</button>`;},
 bellButton(){return `<button type="button" class="iconbtn ws-bell" data-ws-bell aria-label="Notifications" aria-haspopup="menu" aria-expanded="false">${I.bell}<span class="ws-count" hidden></span></button>`;},
 /** What your agent is doing now, in the middle of the bar. */
 statusPill(){return `<button type="button" class="ws-status" data-ws-status aria-label="Your agent" aria-haspopup="menu"><span class="ws-status-dot" aria-hidden="true"></span><span class="ws-status-text">Your agent</span></button>`;},
 wireBar(root){
  root.querySelector('[data-ws-menu]')?.addEventListener('click',e=>this.menu(e.currentTarget));
  root.querySelector('[data-ws-switch]')?.addEventListener('click',e=>this.switcher(e.currentTarget));
  root.querySelector('[data-ws-bell]')?.addEventListener('click',e=>Shell.bell(e.currentTarget));
  root.querySelector('[data-ws-status]')?.addEventListener('click',e=>Shell.bell(e.currentTarget));
  this.update(App.home);
 },
 /** The status pill and the bell follow the home summary (called on every refresh). */
 update(h){
  if(!h)return;
  const m=h.mascot,text=m?`${m.who||'Your agent'} · ${m.detail||FACE_LABEL[m.face]||'Ready'}`:'Your agent · Ready';
  const busy=m&&!/sleep|idle|asleep/i.test(m.face||'')&&!/asleep|ready/i.test(m.detail||FACE_LABEL[m.face]||'');
  document.querySelectorAll('[data-ws-status]').forEach(b=>{const t=b.querySelector('.ws-status-text');if(t.textContent!==text)t.textContent=text;b.classList.toggle('busy',!!busy);b.title=text;});
  const waiting=(h.you||[]).length;
  document.querySelectorAll('[data-ws-bell] .ws-count').forEach(n=>{n.hidden=!waiting;n.textContent=String(waiting);});
 },
 /** The main menu: everything the sidebar and its pages used to hold. */
 menu(btn){
  const item=(act,icon,label,key='')=>`<button type="button" class="pop-item" role="menuitem" data-close data-ws="${act}">${I[icon]||''}<span>${label}</span>${key?`<kbd>${key}</kbd>`:''}</button>`;
  const pop=Pop.open(btn,`<div class="pop-head">Projects</div>
   ${item('new','add','New project')}${item('all','cut','All projects','Ctrl O')}${item('file','upload','Open project file…')}${item('trash','trash','Trash')}
   <hr><div class="pop-head">Studio</div>
   ${item('brain','brain','Brain')}${item('feed','lesson','Feed the brain…')}${item('mcp','link','Connect an AI agent')}
   <hr>${item('settings','gear','Settings','Ctrl ,')}${item('commands','search','Command menu','Ctrl K')}${item('news','spark',`What's new · v${esc(App.home?.version||'')}`)}`,{label:'Main menu'});
  pop?.querySelectorAll('[data-ws]').forEach(b=>b.addEventListener('click',()=>this.run(b.dataset.ws)));
 },
 run(act){
  const go=hash=>{location.hash=hash;};
  if(act==='new')return Ed.load().then(()=>App.go('editor',Ed.create()));
  if(act==='all')return this.projects();
  if(act==='file')return this.openFile();
  if(act==='trash')return go('#/trash');
  if(act==='brain')return go('#/brain');
  if(act==='feed'){Brain.feedOnOpen=true;return go('#/brain');}
  if(act==='mcp'){go('#/settings');return this.reveal('.mcp-connect');}
  if(act==='settings')return go('#/settings');
  if(act==='commands')return Cmd.open();
  if(act==='news')return Shell.whatsNew();
 },
 /** Scrolls a part of a sheet into view once it has drawn. */
 reveal(selector,tries=20){const el=$('#sheet-view '+selector);if(el)return el.scrollIntoView({block:'start',behavior:'smooth'});if(tries)setTimeout(()=>this.reveal(selector,tries-1),120);},
 openFile(){
  const input=Object.assign(document.createElement('input'),{type:'file',accept:'.zip,application/zip'});
  input.onchange=async()=>{const file=input.files[0];if(!file)return;
   try{await Ed.load();const id=await Ed.importProjectFile(file);toast('Project opened');App.go('editor',id);}catch(e){toast(e.message,true);}};
  input.click();
 },
 /** The switcher on the project name: your recent projects, and a new one. */
 switcher(btn){
  const list=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated))).slice(0,8);
  const pop=Pop.open(btn,`<div class="pop-head">Recent projects</div>
   ${list.map(x=>`<button type="button" class="pop-item" role="menuitemradio" aria-checked="${x.id===Ed.p?.id}" data-close data-open-project="${esc(x.id)}">${I.cut}<span dir="auto">${esc(x.name)}</span></button>`).join('')}
   <hr><button type="button" class="pop-item" role="menuitem" data-close data-ws-new>${I.add}<span>New project</span></button>
   <button type="button" class="pop-item" role="menuitem" data-close data-ws-all>${I.cut}<span>All projects</span></button>`,{label:'Switch project'});
  pop?.querySelectorAll('[data-open-project]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.openProject!==Ed.p?.id)App.go('editor',b.dataset.openProject);}));
  pop?.querySelector('[data-ws-new]')?.addEventListener('click',()=>this.run('new'));
  pop?.querySelector('[data-ws-all]')?.addEventListener('click',()=>this.run('all'));
 },
 /** The project to open when none is named: your last one, else your most recent, else a new one. */
 pickProject(){
  const last=store.get('last-project',null);if(last&&Ed.readProject(last))return last;
  const recent=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated)))[0];
  return recent?.id||Ed.create();
 },
 /** All projects: a window over the editor (there is no projects page). redraw: only if it is already open. */
 projects(redraw=false){
  if(redraw&&!$('#ws-projects'))return;
  const list=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated)));
  const html=`<header class="ws-projects-head"><h2>Projects <span>${list.length}</span></h2><button type="button" class="btn small primary" data-ws-new>${I.add} New project</button></header>
   <div class="card-grid upload-grid create-uploads ws-projects">${list.map(edProjectCard).join('')}</div>
   <p class="ws-projects-foot"><button type="button" class="btn small ghost" data-ws-file>${I.upload} Open project file</button><a class="btn small ghost" href="#/trash" data-close-dialog>${I.trash} Trash</a></p>`;
  if($('#ws-projects'))$('#ws-projects').innerHTML=html;else dialog(`<div class="ws-projects-dialog" id="ws-projects">${html}</div>`,{wide:true});
  const box=$('#ws-projects');
  // Opening a project (or Trash) closes the window; deleting the open one moves to another.
  box.addEventListener('click',e=>{if(e.target.closest('[data-open]:not([data-more]),[data-open-shared],[data-close-dialog]')&&!e.target.closest('[data-more]'))closeDialog(true);});
  edWireProjectCards(box,()=>{if(Ed.p&&!Ed.readProject(Ed.p.id)){closeDialog(true);location.hash='#/editor';return;}this.projects(true);});
  box.querySelector('[data-ws-new]').onclick=()=>{closeDialog(true);this.run('new');};
  box.querySelector('[data-ws-file]').onclick=()=>{closeDialog(true);this.openFile();};
  // Projects an agent started (shared, with no copy here yet) join the list as they are found.
  api('/api/editor/shared').then(r=>{const grid=box.querySelector('.ws-projects');if(!grid?.isConnected)return;
   const cards=edUnlinkedShared(r.projects||[]).map(edSharedCard).join('');if(!cards)return;
   grid.insertAdjacentHTML('beforeend',cards);edWireProjectCards(grid,()=>this.projects(true));}).catch(()=>{});
 },
};
window.Workspace=Workspace;

// Settings and All projects from the keyboard; everything else is in Ctrl+K and the main menu.
document.addEventListener('keydown',e=>{
 if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return;
 if(e.key===','){e.preventDefault();location.hash='#/settings';}
 else if(e.key.toLowerCase()==='o'&&!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName||'')){e.preventDefault();Workspace.run('all');}
});
