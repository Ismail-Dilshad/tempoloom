'use strict';
const Workspace={
 menuButton(){return `<button type="button" class="btn small ws-menu" data-ws-menu aria-label="Main menu" aria-haspopup="menu" aria-expanded="false"><span>Menu</span>${I.chevron}</button>`;},
 wireBar(root){
  root.querySelector('[data-ws-menu]')?.addEventListener('click',e=>this.menu(e.currentTarget));
 },
 /** The main menu: everything the sidebar and its pages used to hold. */
 menu(btn){
  const item=(act,icon,label,key='')=>`<button type="button" class="pop-item" role="menuitem" ${['recent','rename'].includes(act)?'':'data-close'} data-ws="${act}">${I[icon]||''}<span>${label}</span>${key?`<kbd>${key}</kbd>`:''}</button>`;
  const project=Ed.p;
  const pop=Pop.open(btn,`<div class="pop-head">Projects</div>
   ${project?`<button type="button" class="pop-item ws-menu-project" role="menuitem" data-ws="rename" aria-label="Project name">${I.edit||I.text}<span>Project name<small dir="auto">${esc(project.name)}</small></span></button>`: ''}
   ${item('new','add','New project')}${item('recent','history','Recent projects')}
   <hr><div class="pop-head">Studio</div>
   ${item('feed','lesson','Feed the brain')}
   <hr>${item('settings','gear','Settings','Ctrl ,')}`,{label:'Main menu'});
  if(!pop)return;
  pop.querySelectorAll('[data-ws]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.ws==='recent'){Pop.close();this.switcher(btn);}
   else if(b.dataset.ws==='rename'){
    Pop.close();
    renamePop(btn,{value:project.name,label:'Project name',max:80,save:name=>{
     if(Ed.p!==project)throw Error('Open the project again to rename it.');
     project.name=name;Ed.save();document.title=`${name} · Tempoloom`;edTopName();
     if(Ed.dom.root?.querySelector('[data-props-view="project"]'))Ed.drawProps();
    }});
   }else this.run(b.dataset.ws);
  }));
 },
 run(act){
  const go=hash=>{location.hash=hash;};
  if(act==='new')return Ed.load().then(()=>App.go('editor',Ed.create()));
  if(act==='feed')return FeedVideo.open();
  if(act==='settings')return go('#/settings');
 },
 /** The project switcher in the main menu: your recent projects, and a new one. */
 switcher(btn){
  const list=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated))).slice(0,8);
  const pop=Pop.open(btn,`<div class="pop-head">Recent projects</div>
   ${list.map(x=>`<button type="button" class="pop-item" role="menuitemradio" aria-checked="${x.id===Ed.p?.id}" data-close data-open-project="${esc(x.id)}"><span dir="auto">${esc(x.name)}</span>${I.cut}</button>`).join('')}
   <hr><button type="button" class="pop-item" role="menuitem" data-close data-ws-new>${I.add}<span>New project</span></button>`,{label:'Switch project'});
  pop?.querySelectorAll('[data-open-project]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.openProject!==Ed.p?.id)App.go('editor',b.dataset.openProject);}));
  pop?.querySelector('[data-ws-new]')?.addEventListener('click',()=>this.run('new'));
 },
 /** The project to open when none is named: your last one, else your most recent, else a new one. */
 pickProject(){
  const last=store.get('last-project',null);if(last&&Ed.readProject(last))return last;
  const recent=Ed.list().slice().sort((a,b)=>String(b.updated).localeCompare(String(a.updated)))[0];
  return recent?.id||Ed.create();
 },
};
window.Workspace=Workspace;

// Settings from the keyboard; everything else is in the main menu.
document.addEventListener('keydown',e=>{
 if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return;
 if(e.key===','){e.preventDefault();location.hash='#/settings';}
});
