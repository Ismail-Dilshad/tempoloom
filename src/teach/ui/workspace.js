'use strict';
const Workspace={
 menuButton(){return `<button type="button" class="btn small ws-menu" data-ws-menu aria-label="Main menu" aria-haspopup="menu" aria-expanded="false">${I.menu}<span>Menu</span></button>`;},
 /** What your agent is doing now, in the main menu. */
 statusPill(){return `<div class="ws-status" data-ws-status><span class="ws-status-dot" aria-hidden="true"></span><span class="ws-status-text">Your agent</span></div>`;},
 wireBar(root){
  root.querySelector('[data-ws-menu]')?.addEventListener('click',e=>this.menu(e.currentTarget));
 },
 /** The status pill follows the home summary (called on every refresh). */
 update(h){
  if(!h)return;
  const m=h.mascot,text=m?`${m.who||'Your agent'} · ${m.detail||FACE_LABEL[m.face]||'Ready'}`:'Your agent · Ready';
  const busy=m&&!/sleep|idle|asleep/i.test(m.face||'')&&!/asleep|ready/i.test(m.detail||FACE_LABEL[m.face]||'');
  document.querySelectorAll('[data-ws-status]').forEach(b=>{const t=b.querySelector('.ws-status-text');if(t.textContent!==text)t.textContent=text;b.classList.toggle('busy',!!busy);b.title=text;});
 },
 /** The main menu: everything the sidebar and its pages used to hold. */
 menu(btn){
  const item=(act,icon,label,key='')=>`<button type="button" class="pop-item" role="menuitem" ${['recent','rename'].includes(act)?'':'data-close'} data-ws="${act}">${I[icon]||''}<span>${label}</span>${key?`<kbd>${key}</kbd>`:''}</button>`;
  const project=Ed.p,sync=Ed.dom.sharedSync,syncHome=sync?.parentElement;
  const pop=Pop.open(btn,`<div class="pop-head">Projects</div>
   ${project?`<button type="button" class="pop-item ws-menu-project" role="menuitem" data-ws="rename" aria-label="Project name">${I.edit||I.text}<span>Project name<small dir="auto">${esc(project.name)}</small></span></button>`: ''}
   ${item('new','add','New project')}${item('recent','history','Recent projects')}${item('all','cut','All projects','Ctrl O')}${item('file','upload','Open project file…')}
   <hr><div class="pop-head">Studio</div>
   ${item('feed','lesson','Feed the brain')}${item('mcp','link','Connect an AI agent')}
   <hr>${item('settings','gear','Settings','Ctrl ,')}${item('commands','search','Command menu','Ctrl K')}${item('news','spark',`What's new · v${esc(App.home?.version||'')}`)}<hr>${this.statusPill()}<div class="ws-menu-sync" data-ws-sync-slot></div>`,{label:'Main menu',onclose:()=>syncHome?.append(sync)});
  if(!pop)return;
  if(sync)pop.querySelector('[data-ws-sync-slot]').append(sync);
  this.update(App.home);
  pop.querySelectorAll('[data-ws]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.ws==='recent'){Pop.close();this.switcher(btn);}
   else if(b.dataset.ws==='rename'){
    Pop.close();
    renamePop(btn,{value:project.name,label:'Project name',max:80,save:name=>{
     if(Ed.p!==project)throw Error('Open the project again to rename it.');
     project.name=name;Ed.save();document.title=`${name} · Tempoloom`;
     if(Ed.dom.root?.querySelector('[data-props-view="project"]'))Ed.drawProps();
    }});
   }else this.run(b.dataset.ws);
  }));
 },
 run(act){
  const go=hash=>{location.hash=hash;};
  if(act==='new')return Ed.load().then(()=>App.go('editor',Ed.create()));
  if(act==='all')return this.projects();
  if(act==='file')return this.openFile();
  if(act==='feed')return FeedVideo.open();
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
 /** The project switcher in the main menu: your recent projects, and a new one. */
 switcher(btn){
  const list=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated))).slice(0,8);
  const pop=Pop.open(btn,`<div class="pop-head">Recent projects</div>
   ${list.map(x=>`<button type="button" class="pop-item" role="menuitemradio" aria-checked="${x.id===Ed.p?.id}" data-close data-open-project="${esc(x.id)}"><span dir="auto">${esc(x.name)}</span>${I.cut}</button>`).join('')}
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
   <p class="ws-projects-foot"><button type="button" class="btn small ghost" data-ws-file>${I.upload} Open project file</button></p>`;
  if($('#ws-projects'))$('#ws-projects').innerHTML=html;else dialog(`<div class="ws-projects-dialog" id="ws-projects">${html}</div>`,{wide:true});
  const box=$('#ws-projects');
  // Opening a project closes the window; deleting the open one moves to another.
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
