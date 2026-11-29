'use strict';
// Library content, import controls, and media processing status.
const ED_LIB=[['media','Media','film'],['audio','Audio','music'],['text','Text','text'],['stickers','Stickers','shapes'],['effects','Effects','spark'],['trans','Transitions','trans'],['captions','Captions','captions'],['filters','Filters','filter'],['adjustment','Adjustment','sliders'],['templates','Templates','layers']];
const ED_MEDIA_CATEGORIES=[['Media','all'],['Timeline','used'],['Subprojects','nested'],['Video','video'],['Photos','image'],['Audio files','audio']];
const ED_CAPTION_LANGUAGE_OPTIONS=[['auto','Auto detect'],['ar','Arabic'],['bn','Bengali'],['my','Burmese'],['zh','Chinese'],['nl','Dutch']];
const edCaptionLanguageOptions=selected=>[
 ...ED_CAPTION_LANGUAGE_OPTIONS,
 ...ED_CAP_LANGS.filter(code=>!ED_CAPTION_LANGUAGE_OPTIONS.some(([id])=>id===code)).map(code=>[code,edLangName(code)]),
].map(([code,label])=>`<option value="${code}" ${code===selected?'selected':''} dir="auto">${esc(label)}</option>`).join('');
function edLibraryCategories(editor,el){
 const panel=el.querySelector('.ed-lib-body'),nav=el.querySelector('.ed-library-categories');
 const sections=[...panel.querySelectorAll(':scope > .ed-lib-group, :scope > .ed-caption-section, :scope > .ed-audio-files, .ed-sfx-group')];
 const sectionNames=sections.map(section=>section.querySelector('h3').textContent);
 const audio=editor.tab==='audio',media=editor.tab==='media';
 const categories=media?ED_MEDIA_CATEGORIES.map(([label])=>label):audio?
  [sectionNames[0],'Sound effects',...sectionNames.slice(1)]:['text','captions'].includes(editor.tab)?sectionNames:['All',...sectionNames];
 editor.libraryCategories??={};
 const active=categories.includes(editor.libraryCategories[editor.tab])?editor.libraryCategories[editor.tab]:categories[0];
 const button=label=>`<button type="button" data-library-category="${esc(label)}" aria-pressed="${active===label}">${esc(label)}</button>`;
 if(media){
  editor.libraryMediaGroups??={Import:true,Yours:false};
  nav.innerHTML=[['Import',categories.slice(0,3)],['Yours',categories.slice(3)]].map(([label,children])=>
   `<details data-media-group="${label}" ${editor.libraryMediaGroups[label]?'open':''}><summary>${label}${I.chevron}</summary>${children.map(button).join('')}</details>`).join('');
  nav.querySelectorAll('[data-media-group]').forEach(group=>group.ontoggle=()=>{
   if(group.isConnected)editor.libraryMediaGroups[group.dataset.mediaGroup]=group.open;
  });
 }else nav.innerHTML=categories.map(button).join('');
 sections.forEach((section,index)=>{
  section.hidden=active!=='All'&&sectionNames[index]!==active&&!(audio&&index>0&&active==='Sound effects');
 });
 const apply=panel.querySelector('[data-cap-library-apply]');
 if(apply)apply.hidden=active!=='Caption styles';
 nav.querySelectorAll('button').forEach(button=>button.onclick=()=>{
  if(editor.tab==='audio')editor.stopLibrarySound();
  editor.libraryCategories[editor.tab]=button.dataset.libraryCategory;
  editor.drawLib();
  el.querySelector('.ed-lib-body').scrollTop=0;
 });
}
const ED_LIBRARY_ADJUSTMENTS={
 clean:['Clean plate','Empty layer',{}],
 interview:['Interview lift','Brighter faces and softer contrast',{adj:{brightness:10,contrast:-8,temperature:7}}],
 product:['Product detail','Crisp edges and fuller colour',{adj:{contrast:13,saturation:12},fx:{sharpen:24}}],
 film:['Film texture','Fine grain and softened colour',{adj:{saturation:-15,contrast:9},fx:{grain:22}}],
 focus:['Focus vignette','Darkens the outer frame',{adj:{vignette:48}}],
 blur:['Background blur','Softens all clips underneath',{adj:{blur:12}}],
 night:['Cool night','Cooler shadows and tighter contrast',{adj:{temperature:-30,contrast:20,brightness:-7}}],
};
const ED_LIBRARY_FILTERS=[['Everyday',['none','daylight','interview','product','vivid']],['Travel & outdoor',['warm','cool','golden','urban','night']],['Editorial',['bw','mono','punchmono','vintage','faded','drama']]];
const ED_LIBRARY_TRANSITIONS=[['Everyday',['dissolve','fade','white','wipe','wipeup','iris']],['Motion',['slide','push','pushright','zoom','zoomblur','whip','spin']],['Stylised',['dipwarm','blur','flash','glitch','shake']]];
const edLibraryGroup=(label,cards)=>`<section class="ed-lib-group" aria-label="${esc(label)}"><h3>${esc(label)}</h3><div class="ed-lib-presets">${cards}</div></section>`;
const edLibraryCard=(name,attributes,preview,note='')=>`<button type="button" class="ed-lib-preset" ${attributes}><span class="ed-lib-preset-art" aria-hidden="true">${preview}</span><span class="ed-lib-preset-name" dir="auto">${esc(name)}</span>${note?`<small>${esc(note)}</small>`:''}</button>`;
const edLibraryButton=(label,attributes,{icon='',primary=false,content=''}={})=>
 `<button type="button" class="btn ed-library-control${label?'':' ed-library-icon-control'}${primary?' primary':''}" ${attributes}>${icon}${label?`<span>${esc(label)}</span>`:''}${content}</button>`;
/** The library's add-media actions (Import, Generate, Record): the shared pill button (pillButton in core.js). */
const edLibraryImport=(label,attributes)=>pillButton(label,`data-library-import ${attributes}`,{icon:I.add,accent:true});
const edLibraryRecord=()=>pillButton('Record','data-screen-record aria-label="Record screen"',{icon:I.monitor,content:'<span data-rec-time aria-hidden="true" hidden></span>'});
function edMediaPanel(){return '<section class="ed-panel ed-lib ed-compact-controls" aria-label="Media library"></section>';}

function edFitLibraryTabs(library,reveal=false){
 const bar=library.querySelector('.ed-library-tab-bar');if(!bar)return;
 const strip=bar.querySelector('.ed-cats'),earlier=bar.querySelector('[data-tabs-earlier]'),later=bar.querySelector('[data-tabs-later]');
 // Compare to the whole bar so the arrows disappear as soon as every tab fits without them.
 const overflow=strip.scrollWidth>bar.clientWidth+1;
 if(reveal&&overflow){
  const selected=strip.querySelector('[aria-selected=true]');
  if(selected===strip.firstElementChild)strip.scrollLeft=0;
  else if(selected===strip.lastElementChild){
   earlier.hidden=false;later.hidden=true;
   const direction=getComputedStyle(strip).direction==='rtl'?-1:1;
   strip.scrollLeft=direction*(strip.scrollWidth-strip.clientWidth);
  }else if(selected){
   earlier.hidden=later.hidden=false;
   const visible=strip.getBoundingClientRect(),tab=selected.getBoundingClientRect();
   if(tab.left<visible.left)strip.scrollLeft+=tab.left-visible.left;
   else if(tab.right>visible.right)strip.scrollLeft+=tab.right-visible.right;
  }
 }
 const offset=Math.abs(strip.scrollLeft);
 earlier.hidden=!overflow||offset<=1;
 // Use the width available without the later arrow so removing it leaves the last tab in view.
 later.hidden=!overflow||offset>=strip.scrollWidth-bar.clientWidth+earlier.offsetWidth-1;
}

function edWireMediaBrowser(editor,el){
 const grid=el.querySelector('[data-media-browser]');if(!grid)return;
 const search=el.querySelector('[data-media-search]'),sort=el.querySelector('[data-media-sort]');
 const category=el.querySelector('[data-media-filter]');
 const view=el.querySelector('[data-media-view]'),empty=el.querySelector('[data-media-no-match]');
 const cards=[...grid.querySelectorAll('[data-mid]')],names=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
 const normalize=value=>value.normalize('NFKC').toLocaleLowerCase();
 const entries=cards.map(card=>{
  const name=card.querySelector('.ed-media-name').textContent;
  return {card,name,key:normalize(name)};
 });
 const filter=()=>{
  const query=normalize(search.value.trim());let visible=0;
  for(const {card,key} of entries){card.hidden=!key.includes(query);if(!card.hidden)visible++;}
  empty.hidden=visible>0||!entries.length;
 };
 const order=()=>{
  const sorted=sort.value==='name'?[...entries].sort((a,b)=>names.compare(a.name,b.name)):
   sort.value==='reverse'?[...entries].reverse():entries;
  grid.append(...sorted.map(entry=>entry.card));
 };
 const layout=()=>{
  const list=editor.libraryMediaList===true;
  grid.classList.toggle('ed-media-list-view',list);
  view.setAttribute('aria-pressed',String(list));
 };
 search.oninput=()=>{editor.libraryMediaQuery=search.value;filter();};
 sort.onchange=()=>{editor.libraryMediaSort=sort.value;order();};
 category.onchange=()=>{
  const label=ED_MEDIA_CATEGORIES.find(([,id])=>id===category.value)?.[0];if(!label)return;
  const group=ED_MEDIA_CATEGORIES.findIndex(([name])=>name===label)<3?'Import':'Yours';
  editor.libraryMediaGroups[group]=true;
  editor.libraryCategories.media=label;
  editor.drawLib();
  requestAnimationFrame(()=>el.querySelector('.ed-media-menu-filter .select-trigger')?.focus({preventScroll:true}));
 };
 view.onclick=()=>{editor.libraryMediaList=!editor.libraryMediaList;layout();};
 order();filter();layout();
}

Object.assign(Ed,{
 showLibraryClip(clip,{editText=false,intro=0}={}){
  if(!clip)return;
  this.revealTimeline(clip.start,clip.track);
  if(this.playing)return;
  const outside=this.time<clip.start||this.time>=clip.start+clip.dur;
  if(intro>0||(outside&&this.kindOf(clip)!=='audio'))this.seek(clip.start+Math.min(intro,clip.dur/2));
  if(editText){
   this.ptab='text';this.drawProps();
   const input=this.dom.props.querySelector('textarea[data-k="text"]');
   input?.focus({preventScroll:true});input?.select();
  }
 },
 updateLibrarySoundButtons(){
  this.dom.lib?.querySelectorAll('[data-sfx-preview]').forEach(button=>{
   const playing=this.librarySample?.key===button.dataset.sfxPreview,pressed=String(playing);
   if(button.getAttribute('aria-pressed')!==pressed){button.setAttribute('aria-pressed',pressed);button.innerHTML=playing?I.pause:I.play;}
  });
 },
 stopLibrarySound(){
  this.librarySoundRequest=(this.librarySoundRequest||0)+1;
  const sample=this.librarySample;this.librarySample=null;
  if(sample){sample.stop();sample.disconnect();this.updateLibrarySoundButtons();}
 },
 async previewLibrarySound(key){
  const same=this.librarySample?.key===key;
  this.stopLibrarySound();if(same)return;
  const request=this.librarySoundRequest,project=this.p;
  try{
   this.audio();if(!this.ac||!this.monitorGain)throw new Error('Audio preview unavailable');
   const ready=this.ac.resume();
   const [buffer]=await Promise.all([edMakeSfx(key),ready]);
   if(request!==this.librarySoundRequest||project!==this.p||this.tab!=='audio'||!this.dom.root?.isConnected)return;
   const source=this.ac.createBufferSource(),gain=this.ac.createGain();gain.gain.value=.45;
   source.key=key;source.buffer=buffer;source.connect(gain).connect(this.monitorGain);
   source.onended=()=>{source.disconnect();gain.disconnect();if(this.librarySample===source){this.librarySample=null;this.updateLibrarySoundButtons();}};
   this.librarySample=source;source.start();this.updateLibrarySoundButtons();
  }catch{if(request===this.librarySoundRequest)toast('Could not play the sound preview.',true);}
 },
 drawLib(){
  window.edTopName?.();// the bar names the main video, which changes as files come and go
  const el=this.dom.lib;if(!el)return;
  const previousBody=el.querySelector('.ed-lib-body');
  const sameTab=previousBody?.dataset.libraryTab===this.tab;
  const libraryScroll=sameTab?previousBody.scrollTop:0;
  const previousCategories=el.querySelector('.ed-library-categories');
  const categoryScroll=sameTab?(previousCategories?.scrollTop??0):0;
  const previousTabs=el.querySelector('.ed-cats');
  const restoreSearch=el.querySelector('[data-media-search]')===document.activeElement;
  const tabScroll=previousTabs?.scrollLeft??0;
  const restoreTabFocus=previousTabs?.contains(document.activeElement);
  const items=this.media;
  const libraryType=ED_MEDIA_CATEGORIES.find(([label])=>label===this.libraryCategories?.media)?.[1]||'all';
  const restoreCategory=previousCategories?.contains(document.activeElement);
  const used=new Set(edAll(this.p.clips).map(clip=>clip.media));
  const tile=m=>`<div class="ed-media${used.has(m.id)?' ed-media-in':''}${this.libSel?.has(m.id)?' ed-media-sel':''}" draggable="true" data-mid="${m.id}" title="${esc(m.name)}" aria-selected="${!!this.libSel?.has(m.id)}">
    <div class="ed-media-thumb">${m.type==='audio'?`<span class="ed-media-wave">${I.music}</span>`:m.thumbs?.[0]?`<img src="${m.thumbs[Math.min(2,m.thumbs.length-1)]}" alt="">`:`<span class="ed-media-wave">${I[m.type==='image'?'image':'film']}</span>`}
     ${m.type!=='image'&&m.dur?`<span class="ed-media-dur">${edFmt(m.dur).slice(0,5)}</span>`:''}
     ${used.has(m.id)?'<span class="ed-media-used">Added</span>':''}
     <button type="button" class="ed-media-add" data-add="${m.id}" aria-label="Add ${esc(m.name)} to the timeline" data-tooltip="Add to the timeline">${I.add}</button></div>
    <span class="ed-media-name" dir="auto">${esc(m.name)}</span></div>`;
  const media=()=>{
   if(!items.length&&libraryType==='all')return `<div class="ed-media-welcome">
    <div class="ed-media-dropzone" data-import>
     ${edLibraryImport('Import','aria-label="Import media" aria-describedby="ed-media-drop-hint"')}
     <span id="ed-media-drop-hint">Drag and drop videos, photos, and audio files here</span>
    </div>
    <div class="ed-media-welcome-divider">No media? Create with these tools</div>
    <div class="ed-media-welcome-tools">
     ${pillButton('Generate','data-media-generate',{icon:I.spark})}
     ${edLibraryRecord()}
    </div>
   </div>`;
   const current=libraryType==='all'?'All':ED_MEDIA_CATEGORIES.find(([,type])=>type===libraryType)[0];
   const visible=items.filter(m=>libraryType==='all'||(libraryType==='used'?used.has(m.id):m.type===libraryType));
   const nested=libraryType==='nested';
   const cards=nested?this.p.clips.filter(clip=>clip.nest).map(clip=>{
    const name=clip.nest.name||'Compound clip';
    return `<button type="button" class="ed-media ed-media-project" title="${esc(name)}" data-mid="${esc(clip.id)}" data-library-nest="${esc(clip.id)}">
     <span class="ed-media-thumb">${I.layers}</span><span class="ed-media-name" dir="auto">${esc(name)}</span></button>`;
   }):visible.map(tile);
   const sorting=[['original','Import order'],['reverse','Newest first'],['name','Name A–Z']];
   return `<div class="ed-media-toolbar">
    <div class="ed-media-actions">
     ${edLibraryImport('Import','data-import aria-label="Import media"')}
     ${edLibraryRecord()}
    </div>
    <label class="ed-media-search">${I.search}<input type="search" maxlength="160" placeholder="Search media" aria-label="Search media" dir="auto" value="${esc(this.libraryMediaQuery||'')}" data-media-search></label>
    <div class="ed-media-view-tools">
     ${edLibraryButton('','data-media-view aria-label="List view" title="Toggle list view" aria-pressed="false"',{icon:I.pattern})}
     <div class="ed-media-menu" title="Sort media">${I.rules}${I.chevron}<select data-media-sort aria-label="Sort media">${sorting.map(([id,label])=>`<option value="${id}" ${(this.libraryMediaSort||'original')===id?'selected':''}>${label}</option>`).join('')}</select></div>
     <div class="ed-media-menu ed-media-menu-filter" title="Filter media">${I.filter}${I.chevron}<select data-media-filter aria-label="Filter media">${ED_MEDIA_CATEGORIES.map(([label,id])=>`<option value="${id}" ${libraryType===id?'selected':''}>${label}</option>`).join('')}</select></div>
    </div>
   </div>
   <h3 class="ed-media-category-title">${esc(current)}</h3>
   <div class="ed-media-grid" data-media-browser>${cards.join('')}</div>
   ${cards.length?'':`<p class="ed-media-empty">${nested?'No compound clips in this timeline.':items.length?'No media in this category.':'Drop videos, photos or audio here to import.'}</p>`}
   <p class="ed-media-empty" data-media-no-match role="status" hidden>No matching media.</p>`;
  };
  const sel=this.sel&&this.clip(this.sel),visual=sel&&this.kindOf(sel)==='video'&&!this.trackOf(sel)?.locked&&this.mediaOf(sel);
  const junction=this.junction&&this.clip(this.junction),cut=junction&&this.prevOf(junction)&&!this.trackOf(junction)?.locked?junction:null;
  const cutKind=cut&&this.kindOf(cut)==='audio'?'audio':'video';
  const allCuts=this.libraryTransitionScope==='all';
  let body='';
  if(this.tab==='captions'){
   const caps=this.p.clips.some(c=>c.cap||c.words);
   const editableCaps=this.p.clips.some(c=>(c.cap||c.words)&&!this.trackOf(c)?.locked);
   const engine=this.capEngine();
   body=`<section class="ed-caption-section ed-auto-captions" aria-label="Auto captions">
    <h3 hidden>Auto captions</h3>
    <div class="ed-caption-settings">
    <label class="ed-caption-field"><span>Spoken language</span><select data-cap-lang aria-label="Spoken language">${edCaptionLanguageOptions(this.p.capLang||'auto')}</select></label>
    <label class="ed-caption-field"><span>Speech recognition</span><select data-cap-engine aria-label="Speech recognition"><option value="local" ${engine==='local'?'selected':''}>On this computer</option>${this.stt?.sorani?`<option value="whisper" ${engine==='whisper'?'selected':''}>Kurdish Sorani model</option>`:''}<option value="elevenlabs" ${engine==='elevenlabs'?'selected':''}>ElevenLabs (online)</option></select></label>
    <div class="ed-caption-status" data-stt-note role="status"></div>
    ${this.stt?.sorani&&engine==='local'?`<label class="ed-caption-toggle"><span>Check Sorani words</span><input type="checkbox" role="switch" data-cap-sorani ${this.p.capSorani===false?'':'checked'}></label>`:''}
    ${this.stt?.learning?edLibraryButton('Manage corrections','data-fixes',{icon:I.brain}):''}
    </div>
    <footer class="ed-caption-footer">
     <label><input type="checkbox" data-cap-replace ${this.p.capReplace?'checked':''} ${editableCaps?'':'disabled'}> Replace existing captions</label>
     ${edLibraryButton(this.captioning?'Generating…':'Generate',`data-captions aria-label="Generate captions" ${this.captioning?'disabled':''}`,{primary:true})}
    </footer>
   </section>
   ${edLibraryGroup('Caption styles',ED_CAPS.map(([id,label])=>edLibraryCard(label,`data-caption-style="${id}" aria-pressed="${(this.p.capLook||'clean')===id}"`,`<b class="ed-cap-example ed-cap-example-${id}">Read <em>along</em></b>`)).join(''))}
   ${editableCaps?edLibraryButton('Apply style to all captions','data-cap-library-apply',{icon:I.layers}):''}
   <section class="ed-caption-section" aria-label="Subtitle files">
    <h3>Subtitle files</h3>
    <div class="ed-caption-actions">${edLibraryButton('Import SRT or VTT','data-srt-in',{icon:I.upload,primary:true})}${edLibraryButton('Export SRT',`data-srt-out ${caps?'':'disabled'}`,{icon:I.down})}</div>
    <input type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" data-srt-file hidden>
   </section>`;
  }
  else if(this.tab==='text'){
   const types=ED_TEXTS.map(([label,size,weight,box],i)=>edLibraryCard(label,`data-text="${i}"`,`<b class="ed-lib-type${box?' boxed':''}" style="font-size:${Math.round(size/2.6)}px;font-weight:${weight}">Aa</b>`)).join('');
   const styles=ED_TTPL.map((t,i)=>edLibraryCard(t.name,`data-tpl="builtin:${i}"`,`<b class="ed-lib-type${t.style.box?' boxed':''}" style="color:${esc(t.style.color||'#fff')};background:${t.style.box?esc(t.style.boxColor):'none'};font-size:${Math.min(20,Math.round(t.style.size/3.6))}px;font-weight:${t.style.weight||600}">${esc(t.text)}</b>`)).join('');
   body=edLibraryGroup('Add text',types)+edLibraryGroup('Saved styles',(this.tpls||[]).map(t=>edLibraryCard(t.name,`data-tpl="${esc(t.id)}"`,I.text)).join('')||
    '<p class="ed-lib-instruction">Save a text style from the Details panel.</p>')+edLibraryGroup('Text styles',styles);
  }else if(this.tab==='templates'){
   const groups=[['Lower thirds',['Lower third','Interview ID','Name tag']],['Openers & tutorials',['Headline card','Chapter opener','Tutorial step','Location opener']],['Promos & end cards',['Product spotlight','Quote card','Subscribe button','End card']]];
   body=`<div class="ed-lib-bar">${edLibraryButton('New title','data-title="new"',{icon:I.add,primary:true})}</div>`+
    groups.map(([label,names])=>edLibraryGroup(label,names.map(name=>{const index=ED_TITLES.findIndex(t=>t.name===name);return edLibraryCard(name,`data-title="${index}"`,`<canvas width="240" height="135" data-title-art="${index}"></canvas>`);}).join(''))).join('')+
    edLibraryGroup('Saved text templates',(this.tpls||[]).map(t=>edLibraryCard(t.name,`data-tpl="${esc(t.id)}" title="Right-click to manage"`,I.text)).join('')||'<p class="ed-audio-empty">Save a style from a text clip’s Details panel.</p>');
  }else if(this.tab==='stickers'){
   body=['Callouts','Social','Accents'].map(group=>edLibraryGroup(group,Object.entries(ED_GRAPHICS).filter(([,art])=>art[1]===group).map(([id,art])=>edLibraryCard(art[0],`data-graphic="${id}"`,`<canvas width="120" height="84" data-graphic-art="${id}"></canvas>`)).join(''))).join('')+
    edLibraryGroup('Shapes',ED_SHAPES.map(([id,label])=>edLibraryCard(label,`data-shape="${id}"`,`<svg class="ed-lib-shape" viewBox="0 0 40 40">${edShapeSvg(id)}</svg>`)).join(''))+
    edLibraryGroup('3D models',`${edLibraryButton('Import OBJ','data-import-obj',{icon:I.upload,primary:true})}<input type="file" accept=".obj" data-obj-file hidden>`);
  }else if(this.tab==='adjustment'){
   body=[['New layer',['clean']],['Color & tone',['interview','product','night']],['Finishing',['film','focus','blur']]].map(([label,ids])=>edLibraryGroup(label,
    ids.map(id=>{const [name,note]=ED_LIBRARY_ADJUSTMENTS[id];return edLibraryCard(name,`data-adjlayer="${id}"`,I.sliders,note);}).join(''))).join('');
  }else if(this.tab==='effects'){
   body=(visual?'':'<p class="ed-lib-instruction">Select an unlocked video or photo to apply an effect.</p>')+
    edLibraryGroup('Video effects',ED_STYLES.map(([id,label],index)=>edLibraryCard(label,
     `data-library-effect="${id}" aria-pressed="${!!visual&&(sel.fx?.style||'none')===id}" ${visual?'':'disabled'}`,
     `<span class="ed-style-swatch s-${id}" style="filter:hue-rotate(${index*29}deg)"></span>`)).join(''))+
    edLibraryGroup('Detail & motion',[['sharpen','Sharpen',24],['glow','Glow',35],['grain','Film grain',30],['shake','Camera shake',24]].map(([id,label,value])=>edLibraryCard(label,
     `data-library-look="${id}" data-effect-value="${value}" aria-pressed="${!!visual&&!!sel.fx?.[id]}" ${visual?'':'disabled'}`,I.spark)).join(''));
  }else if(this.tab==='filters'){
   const thumbnail=visual&&(visual.thumbs?.[1]||visual.thumbs?.[0]);
   body=`${visual?'':'<p class="ed-lib-instruction">Select an unlocked video or photo to apply a filter.</p>'}`+
    ED_LIBRARY_FILTERS.map(([label,ids])=>edLibraryGroup(label,ids.map(id=>{
     const [,name,adjustments]=ED_FILTERS.find(f=>f[0]===id);
     return edLibraryCard(name,`data-filter="${id}" aria-pressed="${!!visual&&JSON.stringify(sel.adj||{})===JSON.stringify(adjustments)}" ${visual?'':'disabled'}`,`<span class="ed-lib-filter-art" style="filter:${edCssFilter(adjustments)}">${thumbnail?`<img src="${esc(thumbnail)}" alt="" loading="lazy">`:''}</span>`);
    }).join(''))).join('');
  }else if(this.tab==='trans'){
   const groups=cutKind==='audio'?[['Audio cuts',ED_ATRANS.map(([id])=>id)]]:ED_LIBRARY_TRANSITIONS;
   const cards=ids=>ids.map(id=>{const [,name]=[...ED_TRANS,...ED_ATRANS].find(t=>t[0]===id);
    return edLibraryCard(name,`data-lib-transition="${id}" ${cut||allCuts?'':'disabled'} aria-pressed="${!allCuts&&cut?.trans?.type===id}"`,`<span class="ed-trans-swatch t-${id}"></span>`);}).join('');
   body=`<div class="ed-lib-media-types" role="group" aria-label="Transition scope">${edLibraryButton('Selected cut',`data-transition-scope="cut" aria-pressed="${!allCuts}"`)}${edLibraryButton(`All ${cutKind} cuts`,`data-transition-scope="all" aria-pressed="${allCuts}"`)}</div>
    ${!allCuts&&!cut?'<p class="ed-lib-instruction">Select the join between two clips to add a transition.</p>':''}`+
    groups.map(([label,ids])=>edLibraryGroup(label,cards(ids))).join('')+
    edLibraryButton(allCuts?'Remove all transitions':'Remove transition',`data-lib-transition="none" ${cut||allCuts?'':'disabled'}`,{icon:I.x});
  }
  else if(this.tab==='audio'){
   const files=items.filter(m=>m.type==='audio');
   body=`<div class="ed-audio-tools">
    ${edLibraryImport('Import audio','data-import')}
    ${edLibraryRecord()}
    </div>
    <section class="ed-audio-files" aria-labelledby="ed-audio-files-title">
     <h3 id="ed-audio-files-title">Imported audio</h3>
     ${files.length?`<div class="ed-audio-list">${files.map(m=>`<div class="ed-media ed-audio-file${this.libSel?.has(m.id)?' ed-media-sel':''}" draggable="true" data-mid="${m.id}" title="${esc(m.name)}" aria-selected="${!!this.libSel?.has(m.id)}">
      <span class="ed-audio-icon">${I.music}</span><span class="ed-media-name" dir="auto">${esc(m.name)}</span>
      <span class="ed-audio-duration">${m.dur?edFmt(m.dur).slice(0,5):''}</span>
      ${edLibraryButton('',`data-source-audio="${m.id}" aria-label="Preview ${esc(m.name)}"`,{icon:I.play})}
      ${edLibraryButton('',`data-add="${m.id}" aria-label="Add ${esc(m.name)} to the timeline"`,{icon:I.add})}</div>`).join('')}</div>`:
      '<p class="ed-audio-empty">Drop an audio file here to import it.</p>'}
    </section>
     <div class="ed-sfx-groups">${ED_SFX_GROUPS.map(([label,effects])=>`<section class="ed-sfx-group">
      <h3>${esc(label)}</h3>
      <ul>${effects.map(([key,name])=>`<li>${edLibraryButton(name,`data-sfx="${key}" aria-label="Add ${esc(name)}" title="Add ${esc(name)} at the playhead"`,{content:I.add})}${edLibraryButton('',`data-sfx-preview="${key}" aria-label="Preview ${esc(name)}" aria-pressed="${this.librarySample?.key===key}"`,{icon:this.librarySample?.key===key?I.pause:I.play})}</li>`).join('')}</ul>
     </section>`).join('')}</div>`;}
  else body=media();
  el.innerHTML=`<div class="ed-library-content"><div class="ed-library-tab-bar">
    <button type="button" class="ed-library-tab-arrow" data-tabs-earlier aria-label="Show earlier Library tabs" hidden>${I.chevron}</button>
    <nav class="ed-cats" role="tablist" aria-label="Library tools" aria-orientation="horizontal">${ED_LIB.map(([id,l,ic])=>`<button type="button" role="tab" id="ed-library-${id}" aria-controls="ed-library-content" aria-selected="${this.tab===id}" tabindex="${this.tab===id?0:-1}" data-tab="${id}">${I[ic]}<span>${l}</span></button>`).join('')}</nav>
    <button type="button" class="ed-library-tab-arrow" data-tabs-later aria-label="Show more Library tabs" hidden>${I.chevron}</button>
   </div>
   <div class="ed-library-split" id="ed-library-content" role="tabpanel" aria-labelledby="ed-library-${this.tab}">
    <nav class="ed-library-categories" aria-label="Library categories"></nav>
    <div class="ed-lib-body" data-library-tab="${this.tab}">${body}</div></div></div>`;
  edLibraryCategories(this,el);
  edWireMediaBrowser(this,el);
  if(restoreSearch)el.querySelector('[data-media-search]')?.focus({preventScroll:true});
  el.querySelector('.ed-library-categories').scrollTop=categoryScroll;
  if(restoreCategory)el.querySelector('[data-library-category][aria-pressed=true]')?.focus({preventScroll:true});
  el.querySelector('.ed-lib-body').scrollTop=libraryScroll;
  el.querySelectorAll('[data-graphic-art]').forEach(cv=>edPaintGraphic(cv.getContext('2d'),cv.dataset.graphicArt,28,10,64));
  el.querySelectorAll('[data-title-art]').forEach(cv=>edDrawTitle(cv.getContext('2d'),ED_TITLES[+cv.dataset.titleArt],cv.width,cv.height,cv.height/720));
  const tabBar=el.querySelector('.ed-cats');
  const tabs=[...tabBar.querySelectorAll('[data-tab]')];
  const selectedTab=tabs.find(button=>button.dataset.tab===this.tab);
  edFitLibraryTabs(el);
  tabBar.scrollLeft=tabScroll;
  edFitLibraryTabs(el,!previousTabs||restoreTabFocus||!sameTab);
  if(restoreTabFocus)selectedTab?.focus({preventScroll:true});
  const direction=getComputedStyle(tabBar).direction==='rtl'?-1:1;
  const scrollTabs=(event,step)=>{
   tabBar.scrollBy({left:step*direction*(tabBar.clientWidth-tabs[0].offsetWidth)});
   edFitLibraryTabs(el);
   if(event.detail===0&&event.currentTarget.hidden)(step<0?tabs[0]:tabs.at(-1)).focus({preventScroll:true});
  };
  el.querySelector('[data-tabs-earlier]').onclick=event=>scrollTabs(event,-1);
  el.querySelector('[data-tabs-later]').onclick=event=>scrollTabs(event,1);
  tabBar.onscroll=()=>edFitLibraryTabs(el);
  const activate=tab=>{if(tab!=='audio')this.stopLibrarySound();this.tab=tab;this.drawLib();};
  tabs.forEach((b,i)=>{
   b.onclick=()=>activate(b.dataset.tab);
   b.onkeydown=e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const next={ArrowRight:(i+direction+tabs.length)%tabs.length,ArrowLeft:(i-direction+tabs.length)%tabs.length,Home:0,End:tabs.length-1}[e.key];
    if(!Number.isInteger(next))return;
    e.preventDefault();activate(tabs[next].dataset.tab);
    e.stopPropagation();
   };
  });
  el.querySelectorAll('[data-import]').forEach(b=>b.onclick=e=>{e.preventDefault();this.dom.file.click();});
  const generate=el.querySelector('[data-media-generate]');if(generate)generate.onclick=()=>edAiDrawer(true);
  el.querySelectorAll('[data-library-nest]').forEach(button=>button.onclick=()=>this.enterNest(this.clip(button.dataset.libraryNest)));
  el.querySelectorAll('[data-add]').forEach(b=>b.onclick=e=>{e.stopPropagation();this.showLibraryClip(this.add(b.dataset.add));if(this.tab==='media')this.drawLib();});
  el.querySelectorAll('[data-source-audio]').forEach(b=>b.onclick=()=>{this.stopLibrarySound();const media=this.media.find(item=>item.id===b.dataset.sourceAudio);if(media)edSource(media);});
  el.querySelectorAll('[data-text]').forEach(b=>b.onclick=()=>this.showLibraryClip(this.addText(+b.dataset.text),{editText:true}));
  el.querySelectorAll('[data-title]').forEach(b=>b.onclick=()=>{
   const clip=this.addTitle(b.dataset.title==='new'?null:ED_TITLES[+b.dataset.title],false);
   const intro=Math.max(0,...clip.title.layers.filter(layer=>layer.anim&&layer.anim!=='none').map(layer=>(layer.delay||0)+.45));
   this.showLibraryClip(clip,{intro});edTitleEditor(clip);
  });
  el.querySelectorAll('[data-tpl]').forEach(b=>{const id=b.dataset.tpl,t=id.startsWith('builtin:')?ED_TTPL[+id.slice(8)]:this.tpls?.find(x=>x.id===id);if(!t)return;b.onclick=()=>{
   const clip=this.addTemplate(t),intro=clip.animIn&&clip.animIn!=='none'?(clip.animDur||.5):0;
   this.showLibraryClip(clip,{editText:true,intro});
  };
   if(!id.startsWith('builtin:'))b.oncontextmenu=e=>{e.preventDefault();edMenu(e.clientX,e.clientY,[['Delete template','trash',async()=>{if(!await ask(`Delete the template “${t.name}”?`,'Text already made with it stays.','Delete',true))return;await this.dropTemplate(id);this.drawLib();},false,true]]);};});
  const addSticker=sticker=>{const clip=this.addSticker(sticker);this.showLibraryClip(clip,{intro:clip.animDur});};
  const objFile=el.querySelector('[data-obj-file]');
  if(objFile){
   el.querySelector('[data-import-obj]').onclick=()=>objFile.click();
   objFile.onchange=async()=>{
    const file=objFile.files?.[0],project=this.p;objFile.value='';
    if(!file)return;
    try{
     if(!/\.obj$/i.test(file.name)||file.size>750_000)throw new Error('Choose an OBJ file up to 750 KB');
     const name=file.name.replace(/\.obj$/i,'').slice(0,80)||'3D model';
     const mesh=await api('/api/editor/obj',{method:'POST',body:JSON.stringify({name,obj:await file.text()})});
     if(this.p===project)addSticker(mesh);
    }catch(error){toast(error.message,true);}
   };
  }
  el.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>addSticker({type:'shape',shape:b.dataset.shape}));
  el.querySelectorAll('[data-graphic]').forEach(b=>b.onclick=()=>addSticker({type:'graphic',id:b.dataset.graphic}));
  el.querySelectorAll('[data-library-effect],[data-library-look]').forEach(button=>button.onclick=()=>{
   if(!visual||this.clip(sel.id)!==sel||this.trackOf(sel)?.locked)return;
   this.snapshot();
   const effects={...sel.fx},style=button.dataset.libraryEffect,look=button.dataset.libraryLook;
   if(style==='none'){delete effects.style;delete effects.amount;}
   else if(style)effects.style=style;
   if(look){if(effects[look])delete effects[look];else effects[look]=Number(button.dataset.effectValue);}
   if(Object.values(effects).some(Boolean))sel.fx=effects;else delete sel.fx;
   this.after(true);
  });
  el.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{if(!visual||this.clip(sel.id)!==sel||this.trackOf(sel)?.locked)return;this.snapshot();const a=ED_FILTERS.find(f=>f[0]===b.dataset.filter)[2];if(Object.keys(a).length)sel.adj={...a};else delete sel.adj;this.after(true);});
  el.querySelectorAll('[data-transition-scope]').forEach(b=>b.onclick=()=>{this.libraryTransitionScope=b.dataset.transitionScope;this.drawLib();});
  el.querySelectorAll('[data-lib-transition]').forEach(b=>b.onclick=()=>{
   const type=b.dataset.libTransition,duration=type==='flash'?.25:type==='dissolve'||type==='crossfade'?.45:.6;
   if(allCuts)edTransitionFeedback(type,this.transAll(type,duration,cutKind));
   else if(cut&&this.junction===cut.id&&!this.trackOf(cut)?.locked)this.setTrans(cut,type,duration);
  });
  el.querySelectorAll('[data-adjlayer]').forEach(b=>b.onclick=()=>{const [name,,preset]=ED_LIBRARY_ADJUSTMENTS[b.dataset.adjlayer];this.showLibraryClip(this.addAdjustment({...preset,adjustmentName:name}));});
  const replace=$('[data-cap-replace]',el);if(replace)replace.onchange=()=>{this.p.capReplace=replace.checked;this.save();};
  const cap=$('[data-captions]',el);if(cap)cap.onclick=()=>this.captions({replace:!replace.disabled&&replace.checked});
  const cl=$('[data-cap-lang]',el);if(cl)cl.onchange=()=>{this.p.capLang=cl.value;this.save();};
  el.querySelectorAll('[data-caption-style]').forEach(b=>b.onclick=()=>{this.p.capLook=b.dataset.captionStyle;this.save();for(const card of el.querySelectorAll('[data-caption-style]'))card.setAttribute('aria-pressed',String(card===b));});
  const applyCaption=$('[data-cap-library-apply]',el);
  if(applyCaption)applyCaption.onclick=()=>{
   this.snapshot();
   for(const clip of this.p.clips)if((clip.cap||clip.words)&&!this.trackOf(clip)?.locked)this.capLook(clip,this.p.capLook||'clean');
   this.after(true);toast('Caption style applied');
  };
  const ce=$('[data-cap-engine]',el);if(ce){ce.onchange=()=>{this.p.capEngine=ce.value;this.save();this.drawLib();};this.drawStt();
   // what is installed can change (a model set up, the server restarted): ask again, and redraw the box if anything differs
   if(!this._sttAsking){const key=s=>JSON.stringify(s&&[s.sorani,s.elevenlabs,s.local?.models?.map(m=>m.installed),s.learning]),before=key(this.stt);this._sttAsking=true;
    this.loadStt().then(()=>{this._sttAsking=false;if((this.tab==='captions'||this.tab==='text')&&key(this.stt)!==before)this.drawLib();});}}
  const cs=$('[data-cap-sorani]',el);if(cs)cs.onchange=()=>{this.p.capSorani=cs.checked;this.save();};
  const fx=$('[data-fixes]',el);if(fx)fx.onclick=()=>edFixesDialog();
  const so=$('[data-srt-out]',el);if(so)so.onclick=()=>{const list=this.p.clips.filter(c=>c.text!==undefined&&(c.cap||c.words)).sort((a,b)=>a.start-b.start);if(!list.length)return toast('There are no captions yet.');
   edSaveFile(new Blob(['\uFEFF'+edSrt(list)],{type:'application/x-subrip;charset=utf-8'}),this.p.name+'.srt');toast(`Saved ${list.length} caption${list.length>1?'s':''} as .srt`);};
  const sf=$('[data-srt-file]',el),si=$('[data-srt-in]',el);if(si&&sf){si.onclick=()=>sf.click();
   sf.onchange=async()=>{const file=sf.files[0];sf.value='';if(!file)return;const cues=edParseSubs(await file.text());if(!cues.length)return toast('No captions were found in that file.',true);
    const lines=cues.map(q=>{const ws=edWords(q.text),d=(q.e-q.s)/Math.max(1,ws.length);return {s:q.s,e:q.e,words:ws.map((w,i)=>({t:w,s:q.s+i*d,e:q.s+(i+1)*d}))};});
    const lang=this.p.capLang&&this.p.capLang!=='auto'?this.p.capLang:'auto',n=this.addCaptions(lines,lang,this.p.capLook||'clean');this.drawLib();toast(`Imported ${n} caption${n>1?'s':''}`);};}
  const record=$('[data-screen-record]',el);if(record)record.onclick=()=>this.recordScreen();
  this.drawRecording();
  el.querySelectorAll('[data-sfx-preview]').forEach(b=>b.onclick=()=>this.previewLibrarySound(b.dataset.sfxPreview));
  el.querySelectorAll('[data-sfx]').forEach(b=>b.onclick=async()=>{
   const key=b.dataset.sfx,hadFocus=document.activeElement===b;
   b.disabled=true;
   try{const clip=await this.addSfx(key);if(this.dom.root?.isConnected)this.showLibraryClip(clip);}catch{toast('Could not add the sound effect.',true);}finally{
    b.disabled=false;
    if(hadFocus&&document.activeElement===document.body)el.querySelector(`[data-sfx="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
   }
  });
  el.querySelectorAll('.ed-media[draggable=true]').forEach(t=>t.oncontextmenu=e=>{e.preventDefault();const m=this.media.find(x=>x.id===t.dataset.mid);if(!m)return;
   const many=this.libSel?.has(m.id)&&this.libSel.size>1?[...this.libSel]:[m.id];
   edMenu(e.clientX,e.clientY,[['Add to the timeline','add',()=>this.showLibraryClip(this.add(m.id))],
    ...(m.type!=='audio'?[['Add as overlay at the playhead','layers',()=>{const clip=this.add(m.id,this.time,undefined,{overlay:true});if(clip)this.revealTimeline(clip.start,clip.track);}]]:[]),
    '-',[many.length>1?`Remove ${many.length} files from Media`:'Remove from Media','trash',()=>this.removeMedia(many),false,true,'Delete']]);});
  this.wireLibrarySelection(el);
  el.querySelectorAll('.ed-media[draggable=true]').forEach(t=>{t.ondragstart=e=>{e.dataTransfer.setData('text/x-ed-media',t.dataset.mid);e.dataTransfer.effectAllowed='copy';};t.ondblclick=()=>{const m=this.media.find(x=>x.id===t.dataset.mid);m&&(m.type==='video'||m.type==='audio')?edSource(m):this.add(t.dataset.mid);};});
 },
 /** Library files: click selects one, Ctrl or Cmd adds or takes one away, Shift selects a run, and dragging over empty
  *  space draws a box that selects every file it touches (with Ctrl, Cmd or Shift, it adds to what is selected).
  *  Delete removes them (after asking); Escape or a click on empty space clears it. The keys act on the library only
  *  after you click in it. */
 wireLibrarySelection(el){
  this.libSel??=new Set();
  for(const id of [...this.libSel])if(!this.media.some(m=>m.id===id))this.libSel.delete(id);
  const tiles=()=>[...el.querySelectorAll('.ed-media[data-mid][draggable=true]')];
  const mark=()=>tiles().forEach(t=>{const on=this.libSel.has(t.dataset.mid);t.classList.toggle('ed-media-sel',on);t.setAttribute('aria-selected',String(on));});
  tiles().forEach(t=>t.addEventListener('click',e=>{
   if(e.target.closest('button'))return;
   const id=t.dataset.mid,list=tiles().map(x=>x.dataset.mid);
   if(e.shiftKey&&this.libAnchor&&list.includes(this.libAnchor)){
    const [a,b]=[list.indexOf(this.libAnchor),list.indexOf(id)].sort((x,y)=>x-y);
    if(!(e.ctrlKey||e.metaKey))this.libSel.clear();
    list.slice(a,b+1).forEach(x=>this.libSel.add(x));
   }else if(e.ctrlKey||e.metaKey){this.libSel.has(id)?this.libSel.delete(id):this.libSel.add(id);this.libAnchor=id;}
   else{this.libSel=new Set([id]);this.libAnchor=id;}
   this.libActive=true;mark();
  }));
  // A box dragged over empty space (a plain click there clears the selection).
  el.querySelectorAll('[data-media-browser], .ed-audio-list').forEach(grid=>{
   const area=grid.closest('.ed-lib-body')||grid.parentElement;if(!area||area.dataset.marquee)return;area.dataset.marquee='1';
   area.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('.ed-media, button, input, select, a, label, [role=tab]'))return;
    this.libActive=true;
    const start={x:e.clientX,y:e.clientY},keep=e.ctrlKey||e.metaKey||e.shiftKey?new Set(this.libSel):new Set();
    let box=null,moved=false;
    const move=ev=>{
     if(!moved&&Math.hypot(ev.clientX-start.x,ev.clientY-start.y)<4)return;
     if(!moved){moved=true;box=document.createElement('div');box.className='ed-lib-marquee';document.body.append(box);}
     const r={left:Math.min(start.x,ev.clientX),top:Math.min(start.y,ev.clientY),right:Math.max(start.x,ev.clientX),bottom:Math.max(start.y,ev.clientY)};
     Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.right-r.left+'px',height:r.bottom-r.top+'px'});
     this.libSel=new Set(keep);
     for(const t of tiles()){const b=(t.querySelector('.ed-media-thumb')||t).getBoundingClientRect();
      if(b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top)this.libSel.add(t.dataset.mid);}
     mark();
    };
    const up=()=>{
     removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
     box?.remove();
     if(!moved){this.libSel.clear();mark();}
    };
    addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
   });
  });
  if(!this.libWatch){this.libWatch=true;document.addEventListener('pointerdown',e=>{if(!e.target.closest?.('.ed-lib, .pop, #modal'))this.libActive=false;},true);}
  mark();
 },
 async loadVideoPeaks(media){
  this.videoPeakJobs??=new WeakSet();
  if(this.videoPeakJobs.has(media))return;
  this.videoPeakJobs.add(media);
  try{const file=await this.get(media.id);media.peaks=file?await edPeaks(file):[];}
  catch{media.peaks=[];}
  finally{this.videoPeakJobs.delete(media);}
  if(!this.media.includes(media))return;
  this.write([['meta','media',this.media]]).catch(()=>{});
  if(this.dom.root?.isConnected&&!this.exporting)this.drawTimeline();
 },
 capEngine(){const st=this.stt;return this.p.capEngine||(st&&!st.local.models.some(m=>m.installed)&&st.elevenlabs?'elevenlabs':'local');},
 async loadStt(){try{const r=await fetch(withKey('/api/editor/stt'));if(r.ok)this.stt=await r.json();}catch{}return this.stt;},
 /** The line under the engine choice: ready, set up (one download), downloading %, or add a key. */
 async drawStt(fetchFirst){
  if(fetchFirst||!this.stt)await this.loadStt();const el=this.dom.lib?.querySelector('[data-stt-note]');if(!el||!this.stt)return;
  const st=this.stt,eng=this.capEngine(),lm=st.local.models,ready=lm.find(m=>m.installed),pr=st.local.progress,busy=pr&&(pr.state==='downloading'||pr.state==='unpacking');
  const sel=this.dom.lib.querySelector('[data-cap-engine]');if(sel&&sel.value!==eng)sel.value=eng;
  if(eng==='elevenlabs')el.textContent=st.elevenlabs?'Audio is sent to ElevenLabs.':'Add an ElevenLabs key in Settings.';
  else if(eng==='whisper'||ready)el.textContent='';
  else if(busy){
   const progress=pr.total>0?` ${Math.floor(pr.bytes/pr.total*100)}%`:'';
   el.innerHTML=`<span class="spin" aria-hidden="true"></span> ${pr.state==='unpacking'?'Installing speech model.':`Downloading speech model.${progress}`}`;
  }else{
   const model=lm.find(m=>m.id===st.local.default)||lm[0];
   if(!model){el.textContent='No local speech model is available.';return;}
   el.innerHTML=`${pr?.state==='error'?`<p>${esc(pr.error||'Speech model download failed.')}</p>`:''}
  <div class="ed-caption-actions">${edLibraryButton(`Install model (${model.mb} MB)`,`data-stt-setup="${model.id}"`,{icon:I.down,primary:true})}${lm.filter(m=>m.id!==model.id).map(m=>edLibraryButton(`Lighter model (${m.mb} MB)`,`data-stt-setup="${m.id}"`)).join('')}</div>`;
   el.querySelectorAll('[data-stt-setup]').forEach(b=>b.onclick=async()=>{b.disabled=true;
    try{const r=await fetch(withKey('/api/editor/stt/setup?model='+b.dataset.sttSetup),{method:'POST'});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Could not start the download');this.stt=j;}catch(e){toast(e.message,true);}
    this.drawStt();});}
  clearTimeout(this._sttT);if(busy)this._sttT=setTimeout(()=>this.drawStt(true),1500);
 },
});
