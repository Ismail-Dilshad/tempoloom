'use strict';

// ---------- A project's own page; the list of projects lives on Create ----------
(()=>{
 const scr=App.screens['studio/videos'],render=scr.render,head=scr.head;
 scr.title=a=>{const j=a&&Studio.S?.jobs.find(x=>x.job===a);return j?jobTitle(j):'Create';};
 scr.head=a=>a?head(a):null;
 scr.actions=a=>{const j=a&&Studio.S?.jobs.find(x=>x.job===a);
  return j?`<a class="btn small ghost" href="#/editor">${I.back} Back to the editor</a>`:'';};
 scr.render=function(el,arg,changed){
  if(arg)return render.call(this,el,arg,changed);
  // There is no Projects page any more: its address opens Create, where the projects are.
  location.replace('#/editor');el.innerHTML='';
 };
})();

// The prompt box inside a project: tell the studio what to change; it becomes a rule and the steps it touches are redone.
Dock.kinds.change={
 html(job){const j=Studio.S?.jobs.find(x=>x.job===job);
  return `<div class="dock" id="dock" aria-label="Change this video"><div class="dock-text"><textarea id="dock-text" rows="1" dir="auto" maxlength="800" aria-label="Change something in this video" placeholder="${j?.finished?'Change something, for example: make scene 2 shorter':'Tell the studio something about this video…'}"></textarea></div>
   <div class="dock-tools"><label class="chip" style="cursor:pointer"><input type="checkbox" id="dock-praise" style="margin:0"> This is praise</label><span class="grow"></span>
   <button type="button" class="iconbtn primary" id="dock-send" aria-label="Send to the studio">${I.send}</button></div></div>`;},
 wire(el,job){const t=$('#dock-text',el);autoGrow(t);t.oninput=()=>autoGrow(t);
  const send=async()=>{const said=t.value.trim();if(!said)return t.focus();$('#dock-send',el).disabled=true;
   try{const r=await api(`/api/studio/jobs/${job}/feedback`,{method:'POST',body:JSON.stringify({said,praise:$('#dock-praise',el).checked})});t.value='';autoGrow(t);
    toast(`Saved as a rule for ${r.goesTo.join(', ')}${r.reopened.length?`. Redoing: ${r.reopened.join(', ')}`:''}`);await App.refresh(true);}
   catch(e){toast(e.message,true);}$('#dock-send',el).disabled=false;};
  t.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}};$('#dock-send',el).onclick=send;}};

// ---------- Appearance ----------
App.register('appearance',{
 title:()=>'Settings',
 head:()=>({title:'Sidebar'}),
 render(el){
  const collapsed=$('#app').dataset.rail==='collapsed';
  el.innerHTML=`<section class="card teach-settings" style="max-width:640px"><label class="teach-setting"><span><b>Show the sidebar as icons</b><small class="muted">Shortcut: [</small></span><input type="checkbox" role="switch" ${collapsed?'checked':''} onchange="App.collapse();App.show(false)"></label></section>`;
 }});

