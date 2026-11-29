'use strict';
// Editor route and workspace shell. Each panel owns its content and controls.
const ED_KFKEYS=new Set(['x','y','scale','rotate','opacity','volume','tiltX','tiltY','depth3d']);
function edCssFilter(a){const f=[];if(a.brightness)f.push(`brightness(${1+a.brightness/100})`);if(a.contrast)f.push(`contrast(${1+a.contrast/100})`);if(a.saturation)f.push(`saturate(${1+a.saturation/100})`);if(a.hue)f.push(`hue-rotate(${a.hue}deg)`);
 if(a.temperature)f.push(a.temperature>0?`sepia(${a.temperature/200})`:`hue-rotate(${a.temperature/5}deg)`);return f.join(' ')||'none';}
function edShapeSvg(s){return {rect:'<rect x="8" y="8" width="24" height="24"/>',round:'<rect x="8" y="8" width="24" height="24" rx="6"/>',circle:'<circle cx="20" cy="20" r="12"/>',triangle:'<path d="M20 7 33 31H7z"/>',
 star:'<path d="m20 6 4 9 10 1-7.5 7 2 10L20 28l-8.5 5 2-10L6 16l10-1z"/>',arrow:'<path d="M6 17h16v-6l12 9-12 9v-6H6z"/>',line:'<rect x="6" y="18" width="28" height="4" rx="2"/>',heart:'<path d="M20 33C8 24 6 17 10 12s9-3 10 1c1-4 6-6 10-1s2 12-10 21z"/>',
 cuboid:'<path d="M7 13 20 6l13 7-13 7z"/><path opacity=".75" d="M7 15l12 7v12L7 27z"/><path opacity=".5" d="M33 15l-12 7v12l12-7z"/>'}[s]||'';}

App.register('editor',{
 title:arg=>arg?(Ed.p?.name||'Editor'):'Editor',
 hold:()=>true,
 render(el,arg){
  if(el.querySelector('#panel'))Panel.close(true);
  el.innerHTML=`<div class="no-head editor-wait"><span class="spin"></span></div>`;
  // The editor is also drawn under a sheet (Settings…), so it checks only that its place is still on screen.
  Ed.load().then(()=>{if(!el.isConnected)return;
   const front=App.route==='editor';
   // There is no projects page: with no project (or a gone one) the editor opens your last project, your most
   // recent one, or a new one. Recent projects in the main menu switch between them.
   if(!arg||!Ed.readProject(arg)){
    if(arg&&front)toast('That project is gone.');
    const id=Workspace.pickProject();
    if(front){location.replace('#/editor/'+encodeURIComponent(id));return;}
    arg=id;App.baseArg=id;App.baseKey=String(id);// under a sheet: open it in place
   }
   if(!Ed.open(arg))return;
   store.set('last-project',arg);
   edBuild(el);}).catch(e=>toast(e.message,true));
 }});
const edAgo=iso=>typeof ago==='function'?ago(iso):'';

// ---------- the layout: Default (library, preview, details over the timeline) or Media (the preview on the right, full
// height; details beside the library; the timeline under those two only). Kept for every project. ----------
const ED_LAYOUTS=[['default','Default'],['media','Media']];
const ED_LAYOUT_ICONS={
 default:ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M9 4v8M15 4v8"/>'),
 media:ICON('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16M3 12h11M8.5 4v8"/>'),
};
const edLayoutName=()=>ED_LAYOUTS.some(([id])=>id===store.get('editor-layout','default'))?store.get('editor-layout','default'):'default';
function edApplyLayout(root){
 const workspace=root?.querySelector('.ed-workspace');if(!workspace)return;
 const name=edLayoutName();workspace.dataset.layout=name;
 const button=root.querySelector('[data-editor-layout]');if(button)button.innerHTML=ED_LAYOUT_ICONS[name]+I.chevron;
}
function edLayoutMenu(button){
 const pop=Pop.open(button,ED_LAYOUTS.map(([id,label])=>`<button type="button" class="pop-item" role="menuitemradio" aria-checked="${edLayoutName()===id}" data-layout="${id}"><span>${label}</span>${ED_LAYOUT_ICONS[id]}</button>`).join(''),{label:'Layout',align:'end'});
 pop?.querySelectorAll('[data-layout]').forEach(item=>item.onclick=()=>{
  Pop.close(true);store.set('editor-layout',item.dataset.layout);edApplyLayout(Ed.dom.root);
  requestAnimationFrame(()=>{Ed.placePanels?.();Ed.fit();Ed.drawTimeline();});
 });
}
/** The project's name in the middle of the editor bar. */
/** The name in the middle of the editor bar: your main video's (the first on the main track, else the first video you
 *  uploaded), without its file extension; the project's name while there is no video. */
function edTopName(){
 const el=Ed.dom.root?.querySelector('[data-project-name]');if(!el||!Ed.p)return;
 const main=Ed.main?.(),video=m=>m&&m.type==='video'&&!m.proxyOf;
 const onMain=Ed.p.clips.filter(c=>c.media&&c.track===main?.id).sort((a,b)=>a.start-b.start).map(c=>Ed.mediaOf(c)).find(video);
 const media=onMain||Ed.media.filter(video).at(-1);
 const name=media?media.name.replace(/\.[a-z0-9]{2,5}$/i,''):Ed.p.name||'';
 if(el.textContent!==name){el.textContent=name;el.title=name;}
}
/** The editor bar: your logo and name, the menu and the save state; the project's name; then Ask AI and Export. */
function edWorkspaceHeader(){
 return `<header class="ed-top ws-bar"><div class="ed-top-group">
   <span class="ed-top-brand"><img class="ed-top-logo" src="/mark.svg?v=10" alt="" width="20" height="20"><span>Tempoloom</span></span>
   ${Workspace.menuButton()}
   <span class="ed-saved" role="status"><span class="ed-save-icon" aria-hidden="true">${I.check}</span><span data-save-label>Auto saved</span><time hidden></time></span></div>
   <div class="ed-top-context"><span class="ed-top-project" data-project-name dir="auto"></span></div>
   <div class="ed-top-group ed-top-actions">
   <button type="button" class="btn small ed-layout-btn" data-editor-layout aria-label="Layout" aria-haspopup="menu" aria-expanded="false" data-tooltip="Layout">${ED_LAYOUT_ICONS[edLayoutName()]}${I.chevron}</button>
   <button type="button" class="btn small ed-ai-btn" data-editor-ai aria-label="Ask AI" aria-expanded="false" aria-controls="panel">${I.spark}<span>Ask AI</span></button>
   <button type="button" class="btn small primary" data-export aria-label="Export">${I.upload}<span>Export</span></button></div></header>`;
}

function edBuild(el){
 el.innerHTML=`<div class="no-head editor">
  ${edWorkspaceHeader()}
  <div class="ed-editor-body">
   <div class="ed-workspace">
    ${edMediaPanel()}
    ${edPlayerPanel()}
    ${edDetailsPanel()}
    ${edTimelinePanel()}
    <i class="ed-rz v" data-rz="c1" aria-hidden="true"></i>
    <i class="ed-rz v" data-rz="c2" aria-hidden="true"></i>
    <i class="ed-rz h" data-rz="tl" aria-hidden="true"></i>
   </div>
  </div>
  <div hidden><span data-shared-sync role="status" hidden></span></div>
  <input type="file" accept="video/*,image/*,audio/*" multiple hidden>
 </div>`;
 const R=el.querySelector('.editor'),q=s=>R.querySelector(s);
 Object.assign(Ed.dom,{saved:q('.ed-saved'),sharedSync:q('[data-shared-sync]'),root:R,lib:q('.ed-lib'),props:q('.ed-props'),canvas:q('.ed-preview-canvas'),stage:q('.ed-stage'),frame:q('.ed-frame'),time:q('.ed-time'),play:q('[data-play]'),loop:q('[data-loop]'),
  tracks:q('.ed-lanes'),heads:q('.ed-heads'),cover:q('.ed-cover'),ruler:q('.ed-ruler'),inner:q('.ed-inner'),scroll:q('.ed-scroll'),head:q('.ed-playhead'),marquee:q('.ed-marquee'),file:q(':scope > input[type=file]'),exportOverlay:q('.ed-export'),meter:q('.ed-meter'),rate:q('.ed-rate'),selectionColor:getComputedStyle(R).getPropertyValue('--accent').trim()});
 Ed.dom.file.onchange=()=>{Ed.importFiles(Ed.dom.file.files);Ed.dom.file.value='';};
 Ed.saved(!Ed.st,Ed.root()?.updated);
 q('[data-export]').onclick=()=>edExportDialog();
 q('[data-editor-ai]').onclick=()=>edAiDrawer();
 Workspace.wireBar(R);
 edAutoShare(Ed.p.id);// every project is shared with the AI and agents, nothing to switch on
 // After a reload the project comes back as you left it: the view, the AI drawer and a request still running.
 edRestoreView(Ed.p.id);edKeepView(R,Ed.p.id);edAiResume(Ed.p.id);
 edWatchShared(R,Ed.p.id,Ed.dom.sharedSync);
 edBindPlayer(q('.ed-view'));
 edBindTimeline(q('.ed-tl'));
 edApplyLayout(R);
 const workspace=q('.ed-workspace'),placePanels=edLayout(workspace);Ed.placePanels=placePanels;
 q('[data-editor-layout]').onclick=e=>edLayoutMenu(e.currentTarget);
 let dropLane;
 const showDrop=lane=>{
  if(lane===dropLane)return;
  dropLane?.removeAttribute('data-media-drop');
  dropLane=lane;
  dropLane?.setAttribute('data-media-drop','');
 };
 R.ondragover=e=>{
  const types=[...e.dataTransfer.types],files=types.includes('Files');
  if(!files&&!types.includes('text/x-ed-media'))return;
  e.preventDefault();
  const timeline=Ed.dom.scroll.contains(e.target);
  R.classList.toggle('ed-dropping',files&&!timeline);
  showDrop(timeline?e.target.closest('.ed-lane, .ed-lane-new'):null);
 };
 R.ondragleave=e=>{if(!R.contains(e.relatedTarget)){R.classList.remove('ed-dropping');showDrop(null);}};
 R.ondrop=async e=>{e.preventDefault();R.classList.remove('ed-dropping');showDrop(null);
  const mid=e.dataTransfer.getData('text/x-ed-media');
  const files=[...e.dataTransfer.files];
  if((mid||files.length)&&Ed.dom.scroll.contains(e.target)){
   const bounds=Ed.dom.inner.getBoundingClientRect(),at=Math.max(0,(e.clientX-bounds.left)/Ed.zoom);
   const lane=e.target.closest('.ed-lane'),track=lane?.dataset.track;
   const overlay=!!e.target.closest('[data-new=top]')||!!lane&&lane.dataset.kind!=='video';
   const project=Ed.p;
   const ids=mid?[mid]:(await Ed.importFiles(files)).map(media=>media.id);
   if(Ed.p!==project||!R.isConnected)return;
   const clip=Ed.addMediaClips(ids,at,track,{overlay}).at(-1);
   if(clip)Ed.revealTimeline(clip.start,clip.track);
   return;
  }
  if(mid)return Ed.add(mid);
  if(files.length)Ed.importFiles(files);
 };
 Ed.drawLib();Ed.drawProps();Ed.drawTimeline();Ed.fit();Ed.sync();Ed.draw();Ed.drawTime();Ed.drawMeter();edTopName();
 const library=Ed.dom.lib;
 let libraryWidth;
 const observer=new ResizeObserver(entries=>{
  if(!R.isConnected){observer.disconnect();return;}
  const librarySize=entries.find(({target})=>target===library)?.contentRect.width;
  if(librarySize!==undefined&&librarySize!==libraryWidth){libraryWidth=librarySize;edFitLibraryTabs(library,true);}
  if(entries.some(({target})=>target===workspace))placePanels();
  if(entries.some(({target})=>target===Ed.dom.stage))Ed.fit();
  if(!Ed.playing&&entries.some(({target})=>target===Ed.dom.scroll))Ed.drawTimeline();
 });
 observer.observe(workspace);
 observer.observe(library);
 observer.observe(Ed.dom.stage);
 observer.observe(Ed.dom.scroll);
}
window.addEventListener('beforeunload',()=>{try{Ed.flush();}catch{}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&Ed.st)try{Ed.flush();}catch{}});
window.addEventListener('hashchange',()=>{if(Ed.p&&!(App.route==='editor'&&App.arg===Ed.p.id)){Ed.pause();Ed.flush();Ed.stopScreenRecording();}});

const edMediaLayout=workspace=>workspace.dataset.layout==='media'&&matchMedia('(min-width: 1051px)').matches;
// The two side panels and the timeline can be adjusted independently.
function edLayout(workspace){
 const storageKey='editor-workspace-layout';
 let sizes={};
 try{const saved=JSON.parse(localStorage.getItem(storageKey));if(saved&&typeof saved==='object')sizes=saved;}catch{}
 const remember=()=>{try{localStorage.setItem(storageKey,JSON.stringify(sizes));}catch{}};
 const library=workspace.querySelector('.ed-lib'),inspector=workspace.querySelector('.ed-props'),timeline=workspace.querySelector('.ed-tl');
 const panels={c1:library,c2:inspector,tl:timeline,cv:workspace.querySelector('.ed-view')};// cv: the preview's width (Media layout)
 const handles=workspace.querySelectorAll('[data-rz]');
 const place=()=>{
  const root=workspace.getBoundingClientRect(),left=library.getBoundingClientRect(),right=inspector.getBoundingClientRect(),bottom=timeline.getBoundingClientRect();
  const [leftHandle,rightHandle,timelineHandle]=handles;
  Object.assign(leftHandle.style,{left:(left.right-root.left)+'px',top:(left.top-root.top)+'px',height:left.height+'px'});
  // Media layout: the details sit beside the library, so their handle is on their right edge, and it runs on down
  // beside the timeline: the preview's whole left edge resizes it.
  const media=edMediaLayout(workspace);
  Object.assign(rightHandle.style,{left:(media?right.right-root.left:right.left-root.left-8)+'px',top:(right.top-root.top)+'px',height:(media?bottom.bottom-right.top:right.height)+'px'});
  Object.assign(timelineHandle.style,{top:(bottom.top-root.top-8)+'px',left:(bottom.left-root.left)+'px',width:bottom.width+'px'});
 };
 for(const key of Object.keys(panels))if(Number.isFinite(sizes[key]))workspace.style.setProperty('--ed-'+key,sizes[key]+'px');
 for(const handle of handles){
  // In the Media layout the edge between the details (and the timeline) and the preview sizes the preview.
  const which=()=>handle.dataset.rz==='c2'&&edMediaLayout(workspace)?'cv':handle.dataset.rz;
  handle.onpointerdown=e=>{
   e.preventDefault();
   handle.setPointerCapture(e.pointerId);
   handle.classList.add('on');
   const key=which(),vertical=key==='tl',panel=panels[key];
   const start=vertical?e.clientY:e.clientX,size=vertical?panel.offsetHeight:panel.offsetWidth;
   const scale=vertical||key==='cv'?1:Number(getComputedStyle(workspace).getPropertyValue('--ed-side-scale'))||1;
   handle.onpointermove=event=>{
    const position=vertical?event.clientY:event.clientX;
    const nextSize=size+(position-start)*(key==='c1'?1:-1);
    workspace.style.setProperty('--ed-'+key,nextSize/scale+'px');
    place();
    Ed.fit();
   };
   handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=()=>{
    handle.onpointermove=handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=null;
    handle.classList.remove('on');
    sizes[key]=(vertical?panel.offsetHeight:panel.offsetWidth)/scale;
    workspace.style.setProperty('--ed-'+key,sizes[key]+'px');
    remember();
    Ed.drawTimeline();
   };
  };
  handle.ondblclick=()=>{
   const key=which();
   delete sizes[key];
   workspace.style.removeProperty('--ed-'+key);
   remember();
   place();
   Ed.fit();
  };
 }
 place();
 return place;
}
// ---------- Studio and the editor ----------
/** Opens a video the studio made (or any file at a link on this server) in a new editor project. */
window.openInEditor=async(src,name)=>{
 try{toast('Opening in the Editor…');await Ed.load();const r=await fetch(src);if(!r.ok)throw new Error('Could not load the video');const b=await r.blob();
  const file=new File([b],(name||'Video').replace(/[\\/:*?"<>|]+/g,'')+(/\.\w{2,4}$/.test(name||'')?'':(b.type.includes('webm')?'.webm':'.mp4')),{type:b.type||'video/mp4'});
  const id=Ed.create({name:(name||'Video').replace(/\.\w{2,4}$/,'')});Ed.open(id);const [m]=await Ed.importFiles([file]);if(m)Ed.add(m.id);Ed.flush();App.go('editor',id);}
 catch(e){toast(e.message,true);}
};
/** Puts an exported video into the Studio library, so it shows on Studio with your other files. */
async function edSaveToStudio(blob,name){
 const r=await fetch(withKey('/api/library/upload?name='+encodeURIComponent(name)),{method:'POST',body:blob});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Could not save to Studio');return j;
}
