'use strict';
// Editor, the properties panel: every tab of the selected clip (basic, adjust, colour, effects, mask, animation, audio, speed, text), a transition, or the project.
function edDetailsPanel(){return '<section class="ed-panel ed-props ed-compact-controls" aria-label="Details and clip properties"></section>';}

const ED_PROP_ICONS={
 basic:'crop',adjust:'sliders',colour:'palette',effects:'spark',mask:'shapes',anim:'live',audio:'sound',speed:'trend',
 caption:'captions',text:'text',title:'text',sticker:'shapes',
 Transform:'crop',Blend:'trans',Stabilise:'wand','Remove background':'image',Crop:'crop','Smart tools':'wand','Motion tracking':'flag',Fade:'wave',
 Filter:'filter',Adjust:'sliders','Green screen':'key',Effects:'spark',Look:'eye',Frame:'safe',
 'Colour wheels':'palette',Curves:'live','HSL: one colour':'sliders','Look (LUT)':'image',Shape:'shapes',Mask:'shapes',
 Caption:'captions',Text:'text',Style:'brush','Text effects':'spark','Outline and shadow':'box',Title:'text',Emoji:'heart',
 In:'play',Out:'back',Speed:'trend','Speed curve':'live','Smooth slow motion':'film',Sound:'sound',Volume:'sound',
 Loudness:'wave','Equaliser and effects':'sliders',Ducking:'mix',Multicam:'film','Keyframe at the playhead':'diamond','Keyframe graph':'chart',
 Canvas:'monitor',Background:'image',Playback:'film',Markers:'flag',Transition:'trans',Timing:'history',Video:'film',Tracks:'layers',
 'Caption settings':'captions','Type and alignment':'brush',
};
const edPropsIcon=key=>`<span class="ed-prop-icon" aria-hidden="true">${I[ED_PROP_ICONS[key]]||I.gear}</span>`;
const edPropsHead=(label,actions='')=>`<header class="ed-ph ed-props-head"><h2 dir="auto" title="${esc(label)}">${esc(label)}</h2>${actions}</header>`;
const ED_VIDEO_OPTIONAL_SETTINGS={
 flipH:false,flipV:false,blend:'normal',animIn:'none',animOut:'none',animDur:.5,muted:false,gainDb:0,frameBlend:false,
 crop:undefined,adj:undefined,grade:undefined,key:undefined,mask:undefined,fx:undefined,afx:undefined,duck:undefined,
 ramp:undefined,rampName:undefined,kf:undefined,
};

Object.assign(Ed,{
 resetVideoSettings(c){
  const media=this.mediaOf(c);
  if(media?.type!=='video'||c.asAudio||c.positionLocked||this.trackOf(c)?.locked||this.exporting||this.toolJobs[c.id])return;
  const defaults={...ED_MEDIA_DEFAULTS,scale:c.initialScale??1};
  const changed=entries=>entries.some(([key,value])=>(c[key]??value)!==value);
  if(!changed(Object.entries(defaults))&&!changed(Object.entries(ED_VIDEO_OPTIONAL_SETTINGS)))return;
  this.snapshot();
  if((c.speed??1)!==1||c.ramp){
   const available=media.dur-(c.in||0);
   if(available>0)c.dur=Math.min(c.dur,available);
  }
  Object.assign(c,defaults);
  for(const key of Object.keys(ED_VIDEO_OPTIONAL_SETTINGS))delete c[key];
  const blendPlayer=(this._nk||'')+c.id+'#b';
  this.els[blendPlayer]?.pause();delete this.els[blendPlayer];
  if(this.picking===c.id){this.picking=null;this.dom.frame?.classList.remove('picking');}
  this.after(true);toast('Video settings reset');
 },
 drawProps(projectView){
  const el=this.dom.props;if(!el)return;const [W,H]=this.base(),n=this.sels.size;
  const c=this.sel&&this.clip(this.sel),m=c&&this.mediaOf(c);
  const kind=!c?'':c.title?'title':c.nest?'nest':c.adjustment?'adjustment':c.text!==undefined?'text':c.sticker?'sticker':this.kindOf(c)==='audio'?'audio':m?.type||'video';
  const video=kind==='video'&&m?.type==='video'?m:null;
  const transition=this.junction&&this.clip(this.junction);
  if(transition||n>1)this.drawPreviewSelection();else this.drawPreviewSelection(c,kind,video);
  // A transition between two clips.
  if(transition){const c=transition,tr=c.trans;
   el.innerHTML=`${edPropsHead('Transition',tr?`<button type="button" class="iconbtn sm" data-remove aria-label="Remove transition" data-tooltip="Remove transition">${I.trash}</button>`:'')}
    <div class="ed-pbody"><section class="ed-sec"><header><h3>${edPropsIcon('Transition')}<span>Transition</span></h3></header><div class="ed-filters trans">${[['none','None'],...(this.kindOf(c)==='audio'?ED_ATRANS:ED_TRANS)].map(([id,l])=>`<button type="button" class="ed-filter" data-tr="${id}" aria-pressed="${(tr?.type||'none')===id}"><span class="ed-trans-swatch t-${id}"></span><span>${l}</span></button>`).join('')}</div></section>
    ${tr?`<section class="ed-sec"><div class="ed-row"><label for="ed-trd">Length</label><div class="ed-ctl"><input type="range" id="ed-trd" min=".2" max="2" step=".1" value="${tr.dur}"><span class="ed-num"><b data-trd>${tr.dur.toFixed(1)}</b><i>s</i></span></div></div>
     <div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-tool" data-tr-all>${I.layers} Use on every cut</button></div></div></section>`:''}</div>`;
   el.querySelectorAll('[data-tr]').forEach(b=>b.onclick=()=>{this.setTrans(c,b.dataset.tr);this.selectJoin(c.id);});
   const d=$('#ed-trd',el);if(d){d.onpointerdown=d.onfocus=()=>{if(!d._s){this.snapshot();d._s=true;}};d.oninput=()=>{c.trans.dur=Number(d.value);$('[data-trd]',el).textContent=c.trans.dur.toFixed(1);this.draw();};d.onchange=()=>{d._s=false;this.save();};}
   const all=$('[data-tr-all]',el);if(all)all.onclick=()=>{const count=this.transAll(tr.type,tr.dur,this.kindOf(c));edTransitionFeedback(tr.type,count);if(count)this.selectJoin(c.id);};
   const rm=$('[data-remove]',el);if(rm)rm.onclick=()=>{this.setTrans(c,'none');this.selectJoin(c.id);};return;}
  if(n>1){el.innerHTML=`${edPropsHead(`${n} clips selected`)}
   <div class="ed-pbody"><section class="ed-sec"><header><h3>${I.layers}<span>Selection</span></h3></header><div class="ed-tools-row"><button type="button" class="ed-tool" data-act="copy">${I.copy} Copy</button><button type="button" class="ed-tool" data-act="dup">${I.layers} Duplicate</button><button type="button" class="ed-tool danger-text" data-act="del">${I.trash} Delete</button></div></section></div>`;
   el.querySelector('[data-act=del]').onclick=()=>this.remove();el.querySelector('[data-act=dup]').onclick=()=>this.duplicate();el.querySelector('[data-act=copy]').onclick=()=>this.copy();return;}
  const conv={pct:[v=>Math.round(v*100),v=>v/100],pxx:[v=>Math.round(v*W),v=>v/W],pxy:[v=>Math.round(v*H),v=>v/H],raw:[v=>Math.round(v*100)/100,v=>v]};
  const kfBtn=(key,label)=>c&&ED_KFKEYS.has(key)?`<button type="button" class="ed-kfbtn${this.kfAt(c,key)>=0?' on':''}${c.kf?.[key]?.length?' has':''}" data-kf="${key}" aria-label="${label} keyframe" data-tooltip="${label} keyframe" aria-pressed="${this.kfAt(c,key)>=0}">${I.diamond}</button>`:'';
  const cur=(key,def)=>c?(ED_KFKEYS.has(key)?this.val(c,key):(c[key]??def)):def;
  const row=(key,label,val,{min,max,step=1,unit='raw',suffix='',slider=true}={})=>{const [show]=conv[unit];
   return `<div class="ed-row"><label for="ed-${key}">${label}</label><div class="ed-ctl">${slider?`<input type="range" data-k="${key}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${show(val)}" aria-label="${label}">`:''}
    <span class="ed-num"><input type="number" id="ed-${key}" data-k="${key}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${show(val)}">${suffix?`<i>${suffix}</i>`:''}</span>${kfBtn(key,label)}</div></div>`;};
  const sec=(title,body,reset)=>`<section class="ed-sec"><header><h3>${edPropsIcon(title)}<span>${title}</span></h3>${reset?`<button type="button" class="iconbtn sm" data-reset="${reset}" aria-label="Reset ${title}" data-tooltip="Reset ${title}">${I.refresh}</button>`:''}</header>${body}</section>`;
  const edFold=(label,body,{open=false,busy=false}={})=>`<details class="ed-fold" data-fold="${label}" ${busy||(this.foldState?.[label]??open)?'open':''}><summary>${edPropsIcon(label)}<span>${label}</span>${I.chevron}</summary>${body}</details>`;
  const pair=(...rows)=>`<div class="ed-prop-pair">${rows.join('')}</div>`;
  const alignments=[['left','Left',I.alignStart],['center','Center',I.alignCenter],['right','Right',I.alignEnd],['top','Top',I.alignStart],['middle','Middle',I.alignCenter],['bottom','Bottom',I.alignEnd]];
  const visualClipAlignment=media=>media?`<div class="ed-row"><label>Align</label><div class="ed-ctl ed-seg ed-prop-icons" role="group" aria-label="Align to canvas">${alignments.map(([key,label,icon],i)=>`<button type="button" data-frame-align="${key}" ${i>=3?'class="ed-align-vertical"':''} aria-label="Align ${label.toLowerCase()}" data-tooltip="Align ${label.toLowerCase()}">${icon}</button>`).join('')}</div></div>`:'';
  const seg=(attr,list,val)=>`<div class="ed-seg">${list.map(([v,l])=>`<button type="button" data-${attr}="${v}" aria-pressed="${val===v}">${l}</button>`).join('')}</div>`;
  const tabs=!c?[['details','Details']]:kind==='title'?[['title','Title'],['anim','Animation'],['basic','Basic']]:(c?.words||c?.cap)?[['caption','Caption'],['text','Style'],['anim','Animation'],['basic','Basic']]:kind==='text'?[['text','Text'],['anim','Animation'],['basic','Basic']]:kind==='sticker'?[['sticker','Sticker'],['anim','Animation'],['basic','Basic']]:kind==='audio'?[['audio','Audio'],['speed','Speed']]:kind==='adjustment'?[['adjust','Adjust'],['colour','Colour'],['effects','Effects'],['mask','Mask'],['basic','Basic']]:kind==='nest'?[...(c.nest.multi?[]:[['scenes','Scenes']]),['basic','Basic'],['adjust','Adjust'],['colour','Colour'],['effects','Effects'],['mask','Mask']]:kind==='image'?[['basic','Basic'],['adjust','Adjust'],['colour','Colour'],['effects','Effects'],['mask','Mask'],['anim','Animation']]:[['basic','Basic'],['audio','Audio'],['speed','Speed'],['anim','Animation'],['adjust','Adjust'],['colour','Colour'],['effects','Effects'],['mask','Mask']];
  if(video)tabs.push(['cutout','Remove background']);
  // A different kind of clip opens on its own first tab (a title on Title, a composition on Scenes).
  if(c&&this.propsKind!==kind)this.ptab=tabs[0][0];this.propsKind=c?kind:'';
  if(!tabs.some(([id])=>id===this.ptab))this.ptab=tabs[0][0];
  const t=this.ptab,locked=c&&this.trackOf(c)?.locked;let body='';
  const job=c&&this.toolJobs[c.id];
  const toolStatus=job?`<div class="ed-note"><span class="spin"></span> ${esc(job.label)}.${job.progress!=null?` ${Math.round(job.progress*100)}%`:''}${job.note?`<br><small>${esc(job.note)}</small>`:''}</div>`:'';
  const videoSections=[['basic','Basic'],['cutout','Remove background'],['mask','Mask']];
  const adjustSections=[['adjust','Basic'],['colour','Colour']];
  const primaryTab=video?(videoSections.some(([id])=>id===t)?'basic':t==='colour'?'adjust':t):t;
  const subtabs=video&&(primaryTab==='basic'?videoSections:primaryTab==='adjust'?adjustSections:null);
  const previous=el.querySelector('.ed-pbody');
  const ratioFocused=previous?.contains(document.activeElement)&&document.activeElement.id==='ed-project-ratio';
  const settingsKey=`project-settings:${this.p.id}`;
  const editingProject=!c&&(projectView??previous?.dataset.propsView)===settingsKey;
  const fades=()=>sec('Fade',`${row('fadeIn','Fade in',c.fadeIn||0,{min:0,max:Math.min(5,+(c.dur/2).toFixed(1)),step:.1,suffix:'s'})}${row('fadeOut','Fade out',c.fadeOut||0,{min:0,max:Math.min(5,+(c.dur/2).toFixed(1)),step:.1,suffix:'s'})}`);
  if(!c&&!editingProject){
   const group=rows=>`<dl class="ed-project-stats">${rows.map(([label,value])=>`<div><dt>${label}</dt><dd dir="auto">${esc(String(value))}</dd></div>`).join('')}</dl>`;
   const proxy=this.media.some(media=>media.proxy)&&this.p.useProxy!==false;
   body=group([['Name',this.p.name],['Media library',this.media.length],['Clips',this.p.clips.length],['Tracks',this.p.tracks.length],['Proxy playback',proxy?'On':'Off']])+
    group([['Aspect ratio',edRatioLabel(this.p.ratio)],['Resolution',`${W} × ${H}`],['Frame rate',`${this.fps()} fps`],['Duration',edTimecode(this.end(),this.fps())]]);
  }
  else if(!c){
   const hasProxy=this.media.some(media=>media.proxy);
   const canMakeProxy=this.p.clips.some(clip=>{const media=this.mediaOf(clip);return media?.type==='video'&&!media.proxy&&Math.max(media.w||0,media.h||0)>1280;});
   const field=(id,label,controls)=>`<div class="ed-project-field">${id?`<label for="${id}">${label}</label>`:`<span>${label}</span>`}<div class="ed-project-controls">${controls}</div></div>`;
   const mode=this.p.bgMode||'color';
   const modes=[['color','Colour'],['gradient','Gradient'],['image','Picture'],['blur','Blur']];
   const ratioLabel=esc(edRatioLabel(this.p.ratio));
   const colour=`<input type="color" id="ed-bg" data-bg value="${esc(this.p.bg||'#000000')}" aria-label="${mode==='gradient'?'Start colour':'Background colour'}">`;
   body=sec('Canvas',
    field('ed-project-ratio','Aspect ratio',`<button type="button" id="ed-project-ratio" class="select-trigger" aria-haspopup="menu" aria-label="Aspect ratio: ${ratioLabel}"><span>${ratioLabel}</span>${I.chevron}</button>`)+
    field('ed-fps','Frame rate',`<select id="ed-fps">${[24,25,30,60].map(fps=>`<option value="${fps}" ${fps===this.fps()?'selected':''}>${fps} fps</option>`).join('')}</select>`))+
    sec('Background',
     field('ed-bgmode','Fill type',`<select id="ed-bgmode">${modes.map(([id,label])=>`<option value="${id}" ${mode===id?'selected':''}>${label}</option>`).join('')}</select>`)+
     (mode==='color'?field('ed-bg','Colour',colour):'')+
     (mode==='gradient'?field('','Colours',colour+`<input type="color" data-bg2 value="${esc(this.p.bg2||'#3a1c71')}" aria-label="End colour">`):'')+
     (mode==='image'?field('ed-bgimg','Background picture',`<select id="ed-bgimg" data-bgimg><option value="">Choose from Media</option>${this.media.filter(media=>media.type==='image').map(media=>`<option value="${esc(media.id)}" ${this.p.bgImage===media.id?'selected':''}>${esc(media.name)}</option>`).join('')}</select>`):''))+
    ((hasProxy||canMakeProxy)?sec('Playback',field(hasProxy?'ed-project-proxy':'',hasProxy?'Play with proxies':'Proxies',
     (hasProxy?`<input type="checkbox" id="ed-project-proxy" role="switch" data-useproxy ${this.p.useProxy===false?'':'checked'}>`:'')+
     (canMakeProxy?edLibraryButton('Make proxies','data-proxies',{icon:I.film}):''))):'')+
    (this.p.markers.length?sec('Markers',`<div class="ed-mlist">${this.p.markers.map((marker,i)=>`<button type="button" class="ed-mrow" data-mgo="${i}"><i class="ed-swatch" style="background:${marker.color?edLabel(marker.color):'var(--warn)'}"></i><span>${edFmt(edMt(marker))}</span><b dir="auto">${esc(marker.name||'Marker')}</b>${marker.note?`<small dir="auto">${esc(marker.note)}</small>`:''}</button>`).join('')}</div>${edLibraryButton('Clear markers','data-clear-markers',{icon:I.trash})}`):'');
  }
  else if(t==='caption'||t==='text'){
   const caption=t==='caption'?sec('Caption settings',`<div class="ed-seg wrap">${ED_CAPS.map(([v,l])=>`<button type="button" data-caplook="${v}" aria-pressed="${(c.capLook||'clean')===v}">${l}</button>`).join('')}</div>
     ${c.capStyle==='karaoke'||c.capStyle==='build'?`<div class="ed-row"><label>Highlight</label><div class="ed-ctl"><input type="color" data-k="hl" value="${esc(c.hl||'#FFD400')}" aria-label="Highlight colour"></div></div>`:''}
     ${c.words?.some(w=>w.alt)?`<div class="ed-checks"><b>${I.flag} Check these words</b>${c.words.map((w,i)=>w.alt?`<div class="ed-check"><span class="ed-check-words"><bdi>${esc(c.words.slice(i,i+(w.altSpan||1)).map(x=>x.t).join(' '))}</bdi><i>other model heard</i><bdi>${esc(w.alt)}</bdi></span><span class="ed-check-btns"><button type="button" class="btn small" data-alt="${i}">Use</button><button type="button" class="btn small ghost" data-keep="${i}">Keep</button></span></div>`:'').join('')}</div>`:''}
     <div class="ed-row"><label>Capitals</label><div class="ed-ctl"><input type="checkbox" role="switch" data-k="upper" ${c.upper?'checked':''} aria-label="Capitals"></div></div>
     <div class="ed-row"><label>Language</label><div class="ed-ctl"><span class="ed-val" dir="auto">${esc(edLangName(c.lang||'auto'))}</span></div></div>
     <div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-tool" data-cap-all>${I.layers} Use this look on every caption</button></div></div>`):'';
   const effects=c.words?'':sec('Text effects',`<div class="ed-row"><label for="ed-grad">Gradient</label><div class="ed-ctl"><input type="checkbox" id="ed-grad" data-k="grad" ${c.grad?'checked':''}><input type="color" data-k="color2" value="${esc(c.color2||'#ffb000')}" aria-label="Second colour"></div></div>
     ${row('glow','Glow',c.glow||0,{min:0,max:100})}<div class="ed-row"><label>Glow colour</label><div class="ed-ctl"><input type="color" data-k="glowColor" value="${esc(c.glowColor||c.color||'#ffffff')}" aria-label="Glow colour"></div></div>
     ${row('depth','3D depth',c.depth||0,{min:0,max:20,suffix:'px'})}<div class="ed-row"><label>Depth colour</label><div class="ed-ctl"><input type="color" data-k="depthColor" value="${esc(c.depthColor||'#000000')}" aria-label="Depth colour"></div></div>
     ${row('curve','Curve',c.curve||0,{min:-100,max:100})}<div class="ed-row"><label for="ed-bubble">Speech bubble</label><div class="ed-ctl"><input type="checkbox" id="ed-bubble" data-k="bubble" ${c.bubble?'checked':''}></div></div>`,'textfx');
   const content=sec('Text',`<textarea data-k="text" rows="3" dir="auto" aria-label="Text">${esc(c.text||'')}</textarea>${c.words?'':`<div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-tool" data-tpl-save>${I.add} Save style as a template</button></div></div>`}`);
   const style=sec('Type and alignment',`<div class="ed-row"><label>Font</label><div class="ed-ctl"><select data-k="font" aria-label="Font">${ED_FONTS.map(([f,l])=>`<option value="${esc(f)}" ${c.font===f?'selected':''}>${l}</option>`).join('')}</select></div></div>
     ${row('size','Size',c.size||40,{min:12,max:200})}${row('weight','Weight',c.weight||600,{min:300,max:900,step:100})}${row('spacing','Letter spacing',c.spacing||0,{min:-5,max:30})}${row('lineH','Line spacing',c.lineH||1.25,{min:80,max:250,step:5,unit:'pct',suffix:'%'})}
     <div class="ed-row"><label>Colour</label><div class="ed-ctl"><input type="color" data-k="color" value="${esc(c.color||'#ffffff')}" aria-label="Colour"></div></div>
     <div class="ed-row"><label>Align</label><div class="ed-ctl ed-seg ed-prop-icons" role="group" aria-label="Text alignment">${[['left','Left',I.text],['center','Center',I.alignCenter],['right','Right',I.text]].map(([key,label,icon])=>`<button type="button" data-align="${key}" aria-pressed="${(c.align||'center')===key}" aria-label="Align ${label.toLowerCase()}" data-tooltip="Align ${label.toLowerCase()}">${icon}</button>`).join('')}</div></div>`);
   const outline=sec('Outline and shadow',`${row('stroke','Outline',c.stroke||0,{min:0,max:12})}<div class="ed-row"><label>Outline colour</label><div class="ed-ctl"><input type="color" data-k="strokeColor" value="${esc(c.strokeColor||'#000000')}" aria-label="Outline colour"></div></div>
     <div class="ed-row"><label>Shadow</label><div class="ed-ctl"><input type="checkbox" role="switch" data-k="shadow" ${c.shadow?'checked':''} aria-label="Shadow"></div></div>
     <div class="ed-row"><label>Background</label><div class="ed-ctl"><input type="checkbox" role="switch" data-k="box" ${c.box?'checked':''} aria-label="Background box">${c.box?`<input type="color" data-k="boxColor" value="${esc(c.boxColor||'#000000')}" aria-label="Box colour">`:''}</div></div>`);
   body=t==='caption'?content+caption:((c.words||c.cap)?'':content)+style+edFold('Outline and shadow',outline)+(effects?edFold('Text effects',effects):'');
  }
  else if(t==='sticker'){
   const shape=c.sticker.shape??c.sticker.id;
   body=c.sticker.type==='shape'?sec('Colour',`<div class="ed-row"><label>Fill</label><div class="ed-ctl"><input type="color" data-k="color" value="${esc(c.color||'#ffd23f')}" aria-label="Fill colour"></div></div>`)+sec('Shape',`<div class="ed-stickers small">${ED_SHAPES.map(([s,l])=>`<button type="button" class="ed-sticker" data-reshape="${s}" aria-pressed="${shape===s}" title="${l}"><svg viewBox="0 0 40 40">${edShapeSvg(s)}</svg></button>`).join('')}</div>`)
    :c.sticker.type==='graphic'?sec('Sticker',`<div class="ed-row"><label for="ed-sticker-colour">Accent colour</label><div class="ed-ctl"><input type="color" id="ed-sticker-colour" data-k="color" value="${esc(c.color||ED_GRAPHICS[c.sticker.id]?.[2]||'#ffffff')}"></div></div>`):sec('Sticker',`<span class="ed-val">${esc(c.sticker.emoji||'Sticker')}</span>`);
   if(c.sticker.type==='mesh')body=sec('Model',`<p class="ed-val">${esc(c.sticker.name)}</p><div class="ed-row"><label for="ed-mesh-colour">Fill</label><div class="ed-ctl"><input type="color" id="ed-mesh-colour" data-k="color" value="${esc(c.color||'#71A7F4')}"></div></div>`);
   if(c.sticker.type==='mesh'||c.sticker.type==='shape'&&shape==='cuboid')body+=sec('3D geometry',
    row('tiltX','Tilt X',cur('tiltX'),{min:-180,max:180,suffix:'°'})+
    row('tiltY','Tilt Y',cur('tiltY'),{min:-180,max:180,suffix:'°'})+
    row('depth3d','Depth',cur('depth3d'),{min:10,max:100,unit:'pct',suffix:'%'}));
  }
  else if(t==='anim'){const AN=c.text!==undefined?ED_ANIMS:ED_CLIP_ANIMS;body=pair(sec('In',seg('animIn',AN,c.animIn||'none')),sec('Out',seg('animOut',AN.filter(a=>a[0]!=='type'&&a[0]!=='words'),c.animOut||'none')))+sec('Timing',row('animDur','Duration',c.animDur||.5,{min:.1,max:2,step:.1,suffix:'s'}));}
  else if(t==='cutout'){
   body=sec('Remove background',toolStatus||`<button type="button" class="ed-tool" data-tool="cutout">${I.image} Remove background</button>`);
  }
  else if(t==='basic'){const cr=c.crop||{},media=kind!=='text'&&kind!=='sticker';
   body=edFold('Transform',sec('Transform',`${row('scale','Scale',cur('scale'),{min:1,max:500,unit:'pct',suffix:'%'})}
     <div class="ed-row"><label>Position</label><div class="ed-ctl two"><span class="ed-num"><b>X</b><input type="number" data-k="x" data-u="pxx" step="1" value="${Math.round(cur('x')*W)}" aria-label="Position X"></span><span class="ed-num"><b>Y</b><input type="number" data-k="y" data-u="pxy" step="1" value="${Math.round(cur('y')*H)}" aria-label="Position Y"></span>${kfBtn('x','Position')}</div></div>
     ${row('rotate','Rotate',cur('rotate'),{min:-180,max:180,suffix:'°',slider:false})}
     ${visualClipAlignment(media)}
     ${media?`<div class="ed-row"><label>Flip</label><div class="ed-ctl ed-seg ed-prop-icons" role="group" aria-label="Flip clip">${[['flipH','Flip horizontally'],['flipV','Flip vertically']].map(([key,label])=>`<button type="button" data-flip="${key}" aria-pressed="${!!c[key]}" aria-label="${label}" data-tooltip="${label}">${I[key]}</button>`).join('')}</div></div>`:''}`,'transform'),{open:true})+
    edFold('Blend',sec('Blend',row('opacity','Opacity',cur('opacity'),{min:0,max:100,unit:'pct',suffix:'%'})+`<div class="ed-row"><label for="ed-blend">Blend</label><div class="ed-ctl"><select id="ed-blend" data-k="blend" aria-label="Blend mode">${ED_BLENDS.map(([v,l])=>`<option value="${v}" ${(c.blend||'normal')===v?'selected':''}>${l}</option>`).join('')}</select></div></div>`))+
    (video?edFold('Stabilise',sec('Stabilise',job?.kind==='stabilize'?toolStatus:`<button type="button" class="ed-tool" data-tool="stabilize" ${job?'disabled':''}>${I.wand} Stabilise clip</button>`),{busy:job?.kind==='stabilize'}):'')+
    (media?edFold('Crop',sec('Crop',`${['l','t','r','b'].map(s=>row('crop'+s,{l:'Left',t:'Top',r:'Right',b:'Bottom'}[s],cr[s]||0,{min:0,max:45,unit:'pct',suffix:'%'})).join('')}`,'crop')):'')+
    (media&&c.media?edFold('Smart tools',sec('Smart tools',toolStatus||
     `<div class="ed-tools-row">${video?'':`<button type="button" class="ed-tool" data-tool="cutout">${I.image} Remove background</button>`}${m?.type==='video'?`<button type="button" class="ed-tool" data-reverse>${I.undo} Reverse</button>`:''}${this.trackOf(c)&&!this.trackOf(c).main?`<button type="button" class="ed-tool" data-trackmo>${I.flag} Track motion</button>`:''}${m?.type==='video'?`<button type="button" class="ed-tool" data-tool="reframe">${I.crop} Auto reframe</button>`:''}</div>`),{busy:!!job&&job.kind!=='stabilize'}):'')+
    (!c.media&&!c.adjustment?sec('Motion tracking',this.toolJobs[c.id]?`<div class="ed-note"><span class="spin"></span> ${esc(this.toolJobs[c.id].label)}…</div>`:`<div class="ed-tools-row"><button type="button" class="ed-tool" data-trackmo>${I.flag} Track motion</button></div><p class="ed-hint">Place this over the thing to follow at the clip's start, then press: it moves with it in the video below.</p>`):'')+
    (media?fades():'')+
    `<p class="ed-hint">${I.diamond} Keyframes: move the playhead, press the diamond, change the value. It animates between them.</p>`;}
  else if(t==='adjust'){const a=c.adj||{};body=sec('Filter',`<div class="ed-filters small">${ED_FILTERS.map(([id,l,f])=>`<button type="button" class="ed-filter" data-filter="${id}" aria-pressed="${JSON.stringify(a)===JSON.stringify(f)}"><span class="ed-filter-swatch" style="filter:${edCssFilter(f)}"></span><span>${l}</span></button>`).join('')}</div>`)+
    sec('Adjust',ED_ADJ.map(([k,l,mn,mx])=>row('adj_'+k,l,a[k]||0,{min:mn,max:mx})).join(''),'adjust')+
    sec('Green screen',`<div class="ed-row"><label>Remove a colour</label><div class="ed-ctl"><input type="checkbox" role="switch" data-k="key_on" ${c.key?.on?'checked':''} aria-label="Green screen"><button type="button" class="ed-tool" data-key-pick aria-pressed="${this.picking===c.id}">${I.wand} ${this.picking===c.id?'Click the picture…':'Pick from picture'}</button></div></div>
     ${c.key?.on?`<div class="ed-row"><label>Colour</label><div class="ed-ctl"><input type="color" data-k="key_color" value="${esc(c.key.color||'#00b140')}" aria-label="Key colour"></div></div>
      ${row('key_sim','Similarity',c.key.sim??25,{min:0,max:100})}${row('key_smooth','Smoothness',c.key.smooth??10,{min:0,max:100})}${row('key_spill','Spill',c.key.spill??50,{min:0,max:100})}`:''}`);}
  else if(t==='effects'){const fx=c.fx||{};
   body=sec('Effects',`<div class="ed-filters">${ED_STYLES.map(([v,l],i)=>`<button type="button" class="ed-filter" data-style="${v}" aria-pressed="${(fx.style||'none')===v}"><span class="ed-style-swatch s-${v}" style="filter:hue-rotate(${i*29}deg)"></span><span>${l}</span></button>`).join('')}</div>
     ${fx.style&&fx.style!=='none'?row('fx_amount','Amount',fx.amount??60,{min:0,max:100}):''}`)+sec('Look',`${row('fx_sharpen','Sharpen',fx.sharpen||0,{min:0,max:100})}${row('fx_glow','Glow',fx.glow||0,{min:0,max:100})}${row('fx_grain','Film grain',fx.grain||0,{min:0,max:100})}${row('fx_shake','Camera shake',fx.shake||0,{min:0,max:100})}`,'fx')+
    (kind!=='adjustment'?sec('Frame',`${row('fx_radius','Round corners',fx.radius||0,{min:0,max:100,suffix:'%'})}${row('fx_border','Border',fx.border||0,{min:0,max:20,suffix:'px'})}
     <div class="ed-row"><label>Border colour</label><div class="ed-ctl"><input type="color" data-k="fx_borderColor" value="${esc(fx.borderColor||'#ffffff')}" aria-label="Border colour"></div></div>${row('fx_shadow','Shadow',fx.shadow||0,{min:0,max:100})}
     <p class="ed-hint">Without rounded corners, the shadow follows the picture's own outline (good on cut-outs).</p>`):'');}
  else if(t==='colour'){const g=c.grade||{},ch=this.curveCh||'m',luts=this.lutList||[];
   body=sec('Colour wheels',`<div class="ed-wheels">${[['lift','Shadows'],['gamma','Midtones'],['gain','Highlights']].map(([k,l])=>`<div class="ed-wheel" data-wheel="${k}"><b>${l}</b>${edWheelSvg(g[k])}
     <input type="range" min="-100" max="100" step="1" value="${Math.round((g[k]?.l||0)*100)}" data-wl="${k}" aria-label="${l} brightness"><button type="button" class="ed-link" data-wreset="${k}">Reset</button></div>`).join('')}</div>
     <p class="ed-hint">Drag the dot towards a colour to tint that range; the slider makes it lighter or darker. Double-click a wheel to reset it.</p>`,'grade')+
    sec('Curves',`${'<div class="ed-seg">'+[['m','All'],['r','Red'],['g','Green'],['b','Blue']].map(([v,l])=>`<button type="button" data-curvech="${v}" aria-pressed="${ch===v}">${l}</button>`).join('')+'</div>'}
     <div class="ed-curve ed-gcurve">${edGradeCurveSvg(g.curves?.[ch],ch)}</div><p class="ed-hint">Click the line to add a point, drag it, double-click to remove it.</p>`)+
    (()=>{const bd=this.hslBand||'red',x=g.hsl?.[bd]||{};return sec('HSL: one colour',`<div class="ed-hsl">${ED_HSL.map(([k,l,h])=>`<button type="button" data-hsl="${k}" aria-pressed="${bd===k}" aria-label="${l}" title="${l}" style="--hc:hsl(${h} 85% 55%)"></button>`).join('')}</div>
     ${row('hsl_h','Hue',x.h||0,{min:-30,max:30,suffix:'°'})}${row('hsl_s','Saturation',x.s||0,{min:-100,max:100})}${row('hsl_l','Lightness',x.l||0,{min:-100,max:100})}
     <p class="ed-hint">Pick a colour, then shift only it: turn the sky bluer, calm a red shirt, warm the skin.</p>`,'hsl');})()+
    sec('Look (LUT)',`<div class="ed-row"><label>Look</label><div class="ed-ctl"><select data-lut aria-label="Look"><option value="">None</option>${luts.map(l=>`<option value="${l.id}" ${g.lut?.id===l.id?'selected':''}>${esc(l.name)}</option>`).join('')}</select></div></div>
     ${g.lut?.id?row('lutmix','Intensity',g.lut.mix??1,{min:0,max:100,unit:'pct',suffix:'%'}):''}
     <div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-tool" data-lut-import>${I.upload} Import .cube</button><input type="file" accept=".cube" data-lut-file hidden></div></div>`);}
  else if(t==='scenes'){
   // A motion composition (the AI makes these): change each scene's words here; open it for layout and timing.
   const scenes=(c.nest.clips||[]).filter(x=>x.title).sort((x,y)=>x.start-y.start);
   body=sec('Scenes',`<div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="btn small" data-nest-open>${I.layers||''} Open to change layout and timing</button></div></div>
    ${scenes.map((x,i)=>x.title.layers.map((l,j)=>l.type==='text'?`<div class="ed-row"><label for="ed-ns${i}-${j}">Scene ${i+1}</label><div class="ed-ctl"><textarea id="ed-ns${i}-${j}" data-nest-text="${esc(x.id)}:${j}" rows="2" dir="auto">${esc(l.text||'')}</textarea></div></div>`:'').join('')).join('')||'<p class="ed-hint">This composition has no words to change here. Open it to edit its layers.</p>'}
    <p class="ed-hint">Change the words here. Double-click the clip, or open it, to move, restyle or retime its layers.</p>`);}
  else if(t==='title'){body=sec('Title',`<div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="btn small primary" data-title-ed>${I.text} Open the title editor</button></div></div>
     ${c.title.layers.map((l,i)=>l.type==='text'?`<div class="ed-row"><label for="ed-tl${i}">Text ${i+1}</label><div class="ed-ctl"><textarea id="ed-tl${i}" data-title-text="${i}" rows="1" dir="auto">${esc(l.text||'')}</textarea></div></div>`:'').join('')}
     <p class="ed-hint">Change the words here; move, size and add layers in the title editor (or double-click the clip).</p>`);}
  else if(t==='mask'){const mk=c.mask||{shape:'none'},sh=mk.shape||'none';
   body=sec('Shape',`<div class="ed-seg wrap">${ED_MASKS.map(([v,l])=>`<button type="button" data-mask="${v}" aria-pressed="${sh===v}">${l}</button>`).join('')}</div>`,sh!=='none'?'mask':'')+
    (sh==='none'?`<p class="ed-hint">A mask shows only part of the clip: a box, an ellipse, or one side of a line. Feather softens its edge.</p>`:
     sec('Mask',`${sh!=='linear'?row('mask_w','Width',mk.w??.8,{min:1,max:200,unit:'pct',suffix:'%'})+row('mask_h','Height',mk.h??.8,{min:1,max:200,unit:'pct',suffix:'%'}):''}
      ${row('mask_x','Position X',mk.x||0,{min:-100,max:100,unit:'pct',suffix:'%'})}${row('mask_y','Position Y',mk.y||0,{min:-100,max:100,unit:'pct',suffix:'%'})}
      ${sh==='linear'||sh==='band'?row('mask_angle','Angle',mk.angle||0,{min:-180,max:180,suffix:'°'}):''}${sh==='rect'?row('mask_round','Round corners',mk.round||0,{min:0,max:100,unit:'pct',suffix:'%'}):''}
      ${row('mask_feather','Feather',mk.feather||0,{min:0,max:200,suffix:'px'})}
      <div class="ed-row"><label>Invert</label><div class="ed-ctl"><input type="checkbox" role="switch" data-k="mask_invert" ${mk.invert?'checked':''} aria-label="Invert mask"></div></div>`));}
  else if(t==='audio'){const snd=!(kind==='video'&&c.detached),g=c.gainDb||0,lu=m?.lufs;
   const loud=sec('Loudness',`<div class="ed-row"><label>Match</label><div class="ed-ctl"><button type="button" class="ed-tool" data-loud>${I.wave} Even loudness (−14 LUFS)</button></div></div>
     <div class="ed-row"><label>Gain</label><div class="ed-ctl"><span class="ed-val">${g>0?'+':''}${g.toFixed(1)} dB${typeof lu==='number'?` · file ${lu} LUFS`:''}</span>${g?`<button type="button" class="ed-link" data-loud-reset>Reset</button>`:''}</div></div>
     <div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-link" data-loud-all>Match every clip with sound</button></div></div>`);
   const duck=snd?sec('Ducking',`<div class="ed-row"><label>Lower under speech</label><div class="ed-ctl"><input type="checkbox" role="switch" data-duck ${c.duck?'checked':''} aria-label="Lower under speech"></div></div>
     ${c.duck?row('duckdb','Lower by',-(c.duck.db??-12),{min:3,max:30,suffix:'dB'}):''}<p class="ed-hint">${I.music} The sound goes down while someone speaks in the other clips and comes back after. Use it on music.</p>`):'';
   const af=c.afx||{};const sfx=snd?sec('Equaliser and effects',`${row('afx_low','Low (bass)',af.low||0,{min:-18,max:18,suffix:'dB'})}${row('afx_mid','Mid (voice)',af.mid||0,{min:-18,max:18,suffix:'dB'})}${row('afx_high','High (air)',af.high||0,{min:-18,max:18,suffix:'dB'})}
     ${row('afx_comp','Compressor',af.comp||0,{min:0,max:100,suffix:'%'})}${row('afx_reverb','Reverb',af.reverb||0,{min:0,max:100,suffix:'%'})}
     <div class="ed-row"><label>Voice</label><div class="ed-ctl"><div class="ed-chips">${ED_VOICES.map(([v,l])=>`<button type="button" data-voice="${v}" aria-pressed="${(af.voice||'')===v}">${l}</button>`).join('')}</div></div></div>
     ${row('afx_pitch','Pitch',af.pitch||0,{min:-12,max:12,suffix:'st'})}
     <div class="ed-row"><label>Presets</label><div class="ed-ctl"><div class="ed-chips">${[['voice','Clear voice'],['radio','Radio'],['warm','Warm'],['podcast','Podcast'],['hall','Hall'],['flat','Flat']].map(([v,l])=>`<button type="button" data-afx="${v}">${l}</button>`).join('')}</div></div></div>
     <div class="ed-row"><label></label><div class="ed-ctl"><div class="ed-tools-row"><button type="button" class="ed-tool" data-tool="voice">${I.mic} Clean voice (noise, hum)</button><button type="button" class="ed-tool" data-tool="beats">${I.flag} Beat markers</button></div></div></div>
     ${this.toolJobs[c.id]?`<div class="ed-note"><span class="spin"></span> ${esc(this.toolJobs[c.id].label)}…</div>`:''}`,'afx'):'';
   body=(kind==='video'?sec('Sound',c.detached?`<div class="ed-note">${I.detach} The sound is on its own audio track.</div>`:`${row('volume','Volume',cur('volume'),{min:0,max:200,unit:'pct',suffix:'%'})}<div class="ed-row"><label></label><div class="ed-ctl"><button type="button" class="ed-tool" data-detach>${I.detach} Detach audio</button></div></div>`)
    :sec('Volume',row('volume','Volume',cur('volume'),{min:0,max:200,unit:'pct',suffix:'%'})))+(kind==='audio'?fades():'')+(snd?edFold('Loudness',loud)+edFold('Ducking',duck)+edFold('Equaliser and effects',sfx):'');}
  else if(t==='speed')body=sec('Speed',`${row('speed','Speed',c.speed||1,{min:.25,max:4,step:.05,suffix:'×'})}<div class="ed-chips">${[.5,1,1.5,2,3].map(s=>`<button type="button" data-speed="${s}" aria-pressed="${(c.speed||1)===s}">${s}×</button>`).join('')}</div>
     <div class="ed-row"><label>Length</label><div class="ed-ctl"><span class="ed-val">${edFmt(c.dur)}</span></div></div>`,'speed')+
    sec('Smooth slow motion',`<div class="ed-row"><label for="ed-fb">Frame blending</label><div class="ed-ctl"><input type="checkbox" id="ed-fb" data-k="frameBlend" ${c.frameBlend?'checked':''}></div></div><p class="ed-hint">Below 1×, mixes each frame into the next so slow motion glides instead of stepping. No AI: two frames, blended.</p>`)+
    sec('Speed curve',`<div class="ed-seg wrap">${[['none','None'],...ED_RAMPS.map(r=>[r[0],r[1]]),...(c.rampName==='custom'?[['custom','Custom']]:[])].map(([id,l])=>`<button type="button" data-ramp="${id}" aria-pressed="${(c.ramp?(c.rampName||'custom'):'none')===id}">${l}</button>`).join('')}</div>
     ${c.ramp?`<div class="ed-curve">${edCurveSvg(c.ramp)}</div><p class="ed-hint">Drag a point up for faster, down for slower. Click the line to add a point; double-click one to remove it.</p>`:'<p class="ed-hint">A curve changes the speed within the clip: fast, then slow motion, then fast. The sound keeps its pitch.</p>'}`);
  const ke=c&&(t==='basic'||t==='audio')&&c.kf?this.kfEaseAt(c):null;
  if(c?.nest?.multi&&t==='basic'){const vt=c.nest.tracks.filter(x=>x.kind==='video'),on=this.time>=c.start&&this.time<c.start+c.dur,cur=this.angleAt(c,this.time-c.start+(c.in||0));
   body=sec('Multicam',`<div class="ed-angles">${vt.map((x,i)=>`<button type="button" class="ed-angle${on&&cur===i?' on':''}" data-angle="${i}" aria-label="Angle ${i+1}${x.name?': '+esc(x.name):''}"><canvas data-angle-cv="${i}" width="192" height="108"></canvas><span>${i+1}${x.name?' · '+esc(x.name):''}</span></button>`).join('')}</div>
    <div class="ed-row"><label>Angle</label><div class="ed-ctl"><div class="ed-seg wrap">${vt.map((x,i)=>`<button type="button" data-angle="${i}" aria-pressed="${on&&cur===i}" title="${esc(x.name||'')} (key ${i+1})">${i+1}${x.name?` · ${esc(x.name)}`:''}</button>`).join('')}</div></div></div>
    <div class="ed-row"><label for="ed-mca">Sound from</label><div class="ed-ctl"><select id="ed-mca" data-mc-audio>${c.nest.tracks.map(x=>`<option value="${esc(x.id)}" ${c.nest.audio===x.id?'selected':''}>${esc(x.name||x.id)}</option>`).join('')}</select></div></div>
    <p class="ed-hint">Play and press 1–9 to cut between angles as it plays; each press is a cut from the playhead on. Double-click the clip to move an angle by hand; Break apart turns it into ordinary clips.</p>`)+body;}
  if(ke)body=sec('Keyframe at the playhead',`<div class="ed-row"><label>To the next</label><div class="ed-ctl"><div class="ed-seg wrap">${[...ED_EASES,...(Array.isArray(ke)?[['custom','Custom']]:[])].map(([v,l])=>`<button type="button" data-ease="${v}" aria-pressed="${Array.isArray(ke)?v==='custom':ke===v}">${l}</button>`).join('')}</div></div></div>
   ${ke!=='hold'?`<div class="ed-ecurve">${edEaseSvg(Array.isArray(ke)?ke:ED_EASE_BZ[ke]||ED_EASE_BZ.smooth)}</div><p class="ed-hint">Drag the two handles to shape the move to the next keyframe: steep is fast, flat is slow.</p>`:''}`)+body;
  // The keyframe graph: each animated property of this tab (volume on Audio, the picture's on Basic) over the clip.
  const gks=c&&(t==='basic'||t==='audio')?Object.keys(c.kf||{}).filter(k=>ED_KFKEYS.has(k)&&c.kf[k]?.length&&(k==='volume')===(t==='audio')):[];
  const gk=gks.includes(this.kfGraphKey)?this.kfGraphKey:gks[0];
  if(gk)body=sec('Keyframe graph',`${gks.length>1?`<div class="ed-seg wrap">${gks.map(k=>`<button type="button" data-kfg="${k}" aria-pressed="${k===gk}">${esc(ED_KF_NAMES[k]||k)}</button>`).join('')}</div>`:''}
   <div class="ed-kfgraph" data-kfgraph="${gk}">${edKfGraphSvg(c,gk,edKfRange(c,gk))}</div>
   <p class="ed-hint">Click a keyframe to go to it; drag it to change its time and value (Shift: the value only). Double-click the line to add a keyframe, a keyframe to remove it.</p>`)+body;
  const clipName=m?.name||c?.title?.name||c?.nest?.name||c?.adjustmentName||(c?.sticker&&this.timelineClipName(c))||(c?.text!==undefined?c.text:'')||{adjustment:'Adjustment layer',sticker:'Sticker',caption:'Caption',audio:'Audio clip'}[kind]||'Clip';
  const propsTabs=tabs.filter(([id])=>!video||!['cutout','mask','colour'].includes(id)).map(([id,label])=>[id,id==='basic'&&kind==='video'?'Video':id==='basic'&&kind==='image'?'Image':label]);
  const viewKey=c?`${c.id}:${t}`:editingProject?settingsKey:'project';
  const scrollTop=previous?.dataset.propsView===viewKey?previous.scrollTop:0;
  el.innerHTML=`${c?`<nav class="ed-ptabs" role="tablist" aria-label="Clip properties">${propsTabs.map(([id,label])=>`<button type="button" role="tab" id="ed-prop-tab-${id}" aria-controls="ed-prop-panel" aria-selected="${primaryTab===id}" tabindex="${primaryTab===id?0:-1}" data-ptab="${id}">${label}</button>`).join('')}</nav>`:''}
   ${video?'':edPropsHead(c?clipName:editingProject?'Project settings':'Details')}
   <div class="ed-pbody${locked?' locked':''}${editingProject?' ed-project-settings':''}" data-props-view="${esc(viewKey)}" ${c?`id="ed-prop-panel" role="tabpanel" aria-labelledby="ed-prop-tab-${primaryTab}"`:''}>${subtabs?`<div class="ed-seg ed-prop-subtabs" role="group" aria-label="Property sections">${subtabs.map(([id,label])=>`<button type="button" data-prop-section="${id}" aria-pressed="${t===id}">${label}</button>`).join('')}</div>`:''}${locked?`<div class="ed-note">${I.lock} This track is locked.</div>`:''}${body}</div>
   ${c?'':`<footer class="ed-props-footer">${pillButton(editingProject?'Done':'Modify','data-project-view',{icon:editingProject?I.check:I.sliders})}</footer>`}`;
  el.querySelector('.ed-pbody').scrollTop=scrollTop;
  if(c?.positionLocked){
   for(const control of el.querySelectorAll('[data-k],[data-kf]'))if(ED_POSITION_KEYS.has(control.dataset.k||control.dataset.kf))control.disabled=true;
   for(const button of el.querySelectorAll('[data-frame-align],[data-reset="transform"],[data-trackmo],[data-tool="reframe"]'))button.disabled=true;
  }
  const selectTab=id=>{this.ptab=id;this.drawProps();el.querySelector(`[data-ptab="${id}"]`)?.focus({preventScroll:true});};
  el.querySelectorAll('[data-prop-section]').forEach(button=>button.onclick=()=>{
   const id=button.dataset.propSection;
   if(id===t)return;
   this.ptab=id;this.drawProps();
   el.querySelector(`[data-prop-section="${id}"]`)?.focus({preventScroll:true});
  });
  el.querySelectorAll('[data-ptab]').forEach((button,index)=>{
   button.onclick=()=>selectTab(button.dataset.ptab);
   button.onkeydown=e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const count=propsTabs.length,next={ArrowLeft:(index+count-1)%count,ArrowRight:(index+1)%count,Home:0,End:count-1}[e.key];
    if(!Number.isInteger(next))return;
    e.preventDefault();e.stopPropagation();selectTab(propsTabs[next][0]);
   };
  });
  el.querySelectorAll('details.ed-fold').forEach(details=>details.ontoggle=()=>{this.foldState??={};this.foldState[details.dataset.fold]=details.open;});
  if(!c){
   const projectButton=el.querySelector('[data-project-view]');
   projectButton.onclick=()=>{
    this.drawProps(editingProject?'project':settingsKey);
    el.querySelector(editingProject?'[data-project-view]':'#ed-project-ratio').focus({preventScroll:true});
   };
   if(!editingProject)return;
   el.querySelector('#ed-fps').onchange=e=>{this.root().fps=Number(e.target.value);this.save();this.drawTimeline();this.drawTime();};
   const ratio=$('#ed-project-ratio',el);ratio.onclick=()=>edOpenRatios(ratio);
   if(ratioFocused)ratio.focus({preventScroll:true});
   $('#ed-bgmode',el).onchange=e=>{
    this.snapshot();this.p.bgMode=e.target.value;this.save();this.drawProps();this.draw();
    queueMicrotask(()=>$('#ed-bgmode',el)?.closest('.select-control')?.querySelector('.select-trigger')?.focus({preventScroll:true}));
   };
   const bg=$('[data-bg]',el);if(bg){bg.onfocus=()=>this.snapshot();bg.oninput=()=>{this.p.bg=bg.value;this.save();this.draw();};}
   const bg2=$('[data-bg2]',el);if(bg2){bg2.onfocus=()=>this.snapshot();bg2.oninput=()=>{this.p.bg2=bg2.value;this.save();this.draw();};}
   const bgi=$('[data-bgimg]',el);if(bgi)bgi.onchange=()=>{this.snapshot();this.p.bgImage=bgi.value||undefined;this.save();this.draw();};
   el.querySelectorAll('[data-mgo]').forEach(b=>{b.onclick=()=>this.seek(edMt(this.p.markers[Number(b.dataset.mgo)]));b.ondblclick=()=>edMarkerEdit(b,Number(b.dataset.mgo));});
   const mp=$('[data-proxies]',el);if(mp)mp.onclick=()=>{mp.disabled=true;this.makeProxies();};const up=$('[data-useproxy]',el);if(up)up.onchange=()=>{this.p.useProxy=up.checked;this.resetElements();this.save();this.sync();this.draw();};
   const cm=$('[data-clear-markers]',el);if(cm)cm.onclick=()=>{this.snapshot();this.p.markers=[];this.after(true);};return;
  }
  const setSpeed=v=>{const mm=this.mediaOf(c),max=mm?.dur&&mm.type!=='image'?((mm.dur-(c.in||0))/(v*(c.ramp?edRampAvg(c.ramp):1))):Infinity;c.dur=Math.max(.1,Math.min(c.dur*(c.speed||1)/v,max));c.speed=v;};
  el.querySelectorAll('[data-k]').forEach(inp=>{
   const k=inp.dataset.k,u=inp.dataset.u||'raw';
   const snap=()=>{if(!inp._snap){this.snapshot();inp._snap=true;}};
   const finish=()=>{inp._snap=false;this.save();if(k==='text'&&c?.words?.length)this.learnFix(c);if(['speed','text','box','font'].includes(k))this.drawTimeline();if(k==='box'||k==='key_on'||k==='upper')this.drawProps();if(k==='font')document.fonts?.load(`40px "${c.font}"`).then(()=>this.draw()).catch(()=>{});this.drawTime();if(k==='speed')this.after(false);};
   const apply=()=>{
    snap();
    let v=inp.type==='checkbox'?inp.checked:inp.type==='range'||inp.type==='number'?Number(inp.value):inp.value;
    if(inp.type==='number'&&!Number.isFinite(v))return;
    if(u!=='raw')v=conv[u][1](v);
    if(k.startsWith('fx_')){c.fx={...(c.fx||{}),[k.slice(3)]:v};if(!Object.entries(c.fx).some(([kk,vv])=>kk!=='borderColor'&&vv))delete c.fx;}
    else if(k.startsWith('afx_')){c.afx={...(c.afx||{}),[k.slice(4)]:v};if(!Object.values(c.afx).some(Boolean))delete c.afx;}
    else if(k==='lutmix'){c.grade={...(c.grade||{}),lut:{...(c.grade?.lut||{}),mix:v}};}
    else if(k.startsWith('hsl_')){const bd=this.hslBand||'red',hs={...(c.grade?.hsl||{})};hs[bd]={...(hs[bd]||{}),[k.slice(4)]:v};if(!Object.values(hs[bd]).some(Boolean))delete hs[bd];c.grade={...(c.grade||{}),hsl:hs};if(!Object.keys(hs).length)delete c.grade.hsl;if(!edGraded(c.grade))delete c.grade;}
    else if(k==='text'&&c.words?.length){c.text=v;this.retime(c,v);}else if(k==='speed')setSpeed(v);else if(k==='duckdb'){c.duck={db:-edClamp(v,3,30)};this._dk=null;}
    else if(k.startsWith('key_'))c.key={color:'#00b140',sim:25,smooth:10,spill:50,...(c.key||{}),[k.slice(4)]:v};
    else if(k.startsWith('mask_'))c.mask={...(c.mask||{shape:'rect'}),[k.slice(5)]:v};else if(k.startsWith('crop'))c.crop={...(c.crop||{}),[k.slice(4)]:edClamp(v,0,.45)};else if(k.startsWith('adj_'))c.adj={...(c.adj||{}),[k.slice(4)]:v};
    else if(ED_KFKEYS.has(k))this.setVal(c,k,v);else c[k]=v;
    el.querySelectorAll(`[data-k="${k}"]`).forEach(o=>{if(o!==inp&&o.type!=='checkbox'){o.value=conv[u][0](v);Controls.syncValue(o);}});
    if(k==='speed'||k==='text'){this.drawTimeline();this.drawTime();}
    this.sync();this.draw();};
   if(inp.type!=='number'){
    inp.addEventListener('input',apply);
    inp.addEventListener('change',finish);
    inp.addEventListener('blur',()=>{inp._snap=false;});
    return;
   }
   inp.addEventListener('focus',()=>{inp.dataset.committed=inp.value;});
   inp.addEventListener('change',()=>{
    const previous=inp.dataset.committed??inp.defaultValue;
    if(!Number.isFinite(inp.valueAsNumber)){inp.value=previous;return;}
    const min=inp.min===''?-Infinity:Number(inp.min),max=inp.max===''?Infinity:Number(inp.max);
    inp.value=String(edClamp(inp.valueAsNumber,min,max));
    if(inp.value===previous)return;
    inp.dataset.committed=inp.value;
    apply();
    finish();
   });
   inp.addEventListener('keydown',e=>{
    if(e.key==='Escape')inp.value=inp.dataset.committed??inp.defaultValue;
    else if(e.key!=='Enter')return;
    e.preventDefault();
    e.stopPropagation();
    inp.blur();
   });
  });
  const segs={align:'align',animIn:'animIn',animOut:'animOut'};
  for(const [attr,key] of Object.entries(segs))el.querySelectorAll(`[data-${attr}]`).forEach(b=>b.onclick=()=>{this.snapshot();c[key]=b.dataset[attr];this.save();this.drawProps();this.draw();});
  el.querySelectorAll('[data-afx]').forEach(b=>b.onclick=()=>{this.snapshot();const p={voice:{low:-4,mid:3,high:4,comp:45},radio:{low:-14,mid:6,high:-10,comp:70},warm:{low:4,mid:-1,high:-3,comp:20},podcast:{low:2,mid:2,high:3,comp:60},hall:{reverb:45},flat:null}[b.dataset.afx];if(p)c.afx={...p,...(c.afx?.voice?{voice:c.afx.voice}:{}),...(c.afx?.pitch?{pitch:c.afx.pitch}:{})};else delete c.afx;this.after(true);});
  el.querySelectorAll('[data-voice]').forEach(b=>b.onclick=()=>{this.snapshot();const v=b.dataset.voice;c.afx={...(c.afx||{})};if(v)c.afx.voice=v;else delete c.afx.voice;if(!Object.values(c.afx).some(Boolean))delete c.afx;this.after(true);});
  const rv=$('[data-reverse]',el);if(rv)rv.onclick=()=>this.reverseClip(c);el.querySelectorAll('[data-trackmo]').forEach(b=>b.onclick=()=>this.trackMotion(c));
  el.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>this.runTool(c,b.dataset.tool));
  el.querySelectorAll('[data-frame-align]').forEach(button=>button.onclick=()=>{
   if(locked)return;
   const [width,height]=this.size();
   const box=this.box(this.dom.canvas.getContext('2d'),c,width,height);
   const angle=this.val(c,'rotate')*Math.PI/180;
   const halfWidth=(Math.abs(box.w*Math.cos(angle))+Math.abs(box.h*Math.sin(angle)))/2;
   const halfHeight=(Math.abs(box.w*Math.sin(angle))+Math.abs(box.h*Math.cos(angle)))/2;
   const align=button.dataset.frameAlign,targets={left:halfWidth,center:width/2,right:width-halfWidth,top:halfHeight,middle:height/2,bottom:height-halfHeight};
   const horizontal=['left','center','right'].includes(align),axis=horizontal?'x':'y';
   const delta=horizontal?(targets[align]-box.cx)/width:(targets[align]-box.cy)/height;
   this.snapshot();this.setVal(c,axis,this.val(c,axis)+delta);this.after(true);
  });
  el.querySelectorAll('[data-flip]').forEach(b=>b.onclick=()=>{this.snapshot();c[b.dataset.flip]=!c[b.dataset.flip];this.save();this.drawProps();this.draw();});
  el.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>{this.snapshot();setSpeed(Number(b.dataset.speed));this.after(true);});
  el.querySelectorAll('[data-ramp]').forEach(b=>b.onclick=()=>{const id=b.dataset.ramp;if(id==='custom')return;const r=ED_RAMPS.find(x=>x[0]===id);this.setRamp(c,r?r[2].map(x=>[...x]):null);if(r)c.rampName=id;else delete c.rampName;this.save();this.drawProps();});
  const cs=$('.ed-curve svg',el);if(cs)edCurveWire(cs,c);
  el.querySelectorAll('[data-kf]').forEach(b=>b.onclick=()=>{const k=b.dataset.kf;if(k==='x'){this.toggleKf(c,'x');this.toggleKf(c,'y');this.past.splice(-1,1);}else this.toggleKf(c,k);});
  el.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{this.snapshot();const a=ED_FILTERS.find(f=>f[0]===b.dataset.filter)[2];if(Object.keys(a).length)c.adj={...a};else delete c.adj;this.after(true);});
  el.querySelectorAll('[data-reshape]').forEach(b=>b.onclick=()=>{this.snapshot();c.sticker={...c.sticker,shape:b.dataset.reshape};this.after(true);});
  el.querySelectorAll('[data-reset]').forEach(b=>b.onclick=()=>{this.snapshot();const r=b.dataset.reset;
   if(r==='transform'){Object.assign(c,{scale:c.initialScale??1,x:0,y:0,rotate:0,flipH:false,flipV:false});if(c.kf){for(const k of ED_POSITION_KEYS)delete c.kf[k];}}
   else if(r==='textfx'){for(const key of ['grad','color2','glow','glowColor','depth','depthColor','curve','bubble'])delete c[key];}
   else if(r==='hsl'){if(c.grade?.hsl)delete c.grade.hsl[this.hslBand||'red'];}
   else if(r==='speed')setSpeed(1);
   else delete c[r==='adjust'?'adj':r];
   this.after(true);
  });
  const det=$('[data-detach]',el);if(det)det.onclick=()=>this.detach(c);
  const busy=b=>{b.disabled=true;b.innerHTML='<span class="spin"></span> Measuring…';};
  const ld=$('[data-loud]',el);if(ld)ld.onclick=()=>{busy(ld);this.matchLoudness([c]).finally(()=>this.drawProps());};
  const la=$('[data-loud-all]',el);if(la)la.onclick=()=>{busy(la);this.matchLoudness(this.p.clips.filter(x=>x.media&&!(x.detached&&!x.asAudio)&&this.mediaOf(x)?.type!=='image')).finally(()=>this.drawProps());};
  const lr=$('[data-loud-reset]',el);if(lr)lr.onclick=()=>{this.snapshot();delete c.gainDb;this.after(true);};
  const dk=$('[data-duck]',el);if(dk)dk.onchange=()=>this.setDuck(c,dk.checked);
  el.querySelectorAll('[data-caplook]').forEach(b=>b.onclick=()=>{this.snapshot();this.capLook(c,b.dataset.caplook);this.after(true);});
  el.querySelectorAll('[data-alt]').forEach(b=>b.onclick=()=>this.useAlt(c,Number(b.dataset.alt)));
  el.querySelectorAll('[data-keep]').forEach(b=>b.onclick=()=>this.keepFlag(c,Number(b.dataset.keep)));
  const ca=$('[data-cap-all]',el);if(ca)ca.onclick=()=>{this.snapshot();const keys=['capLook','capStyle','font','size','weight','color','hl','stroke','strokeColor','shadow','box','boxColor','upper','align','y','animIn','animOut','animDur','spacing'];
   const all=this.p.clips.filter(x=>x!==c&&x.words?.length);for(const x of all)for(const k of keys){if(c[k]===undefined)delete x[k];else x[k]=c[k];}
   // Arabic-script captions keep a font that has every letter
   for(const x of all)if(edArabicScript(x.text)&&!edArabicScript(c.text))x.font='Vazirmatn';this.after(true);toast(`Used on ${all.length} caption${all.length===1?'':'s'}`);};
  // colour grading
  const setG=(f,snap=true)=>{if(snap)this.snapshot();c.grade={...(c.grade||{})};f(c.grade);if(!edGraded(c.grade))delete c.grade;this.save();this.draw();};
  el.querySelectorAll('[data-wheel]').forEach(w=>{const k=w.dataset.wheel,svg=w.querySelector('svg');
   const at=e=>{const r=svg.getBoundingClientRect();let x=((e.clientX-r.left)/r.width-.5)*2,y=-((e.clientY-r.top)/r.height-.5)*2;const d=Math.hypot(x,y);if(d>1){x/=d;y/=d;}return [Math.round(x*100)/100,Math.round(y*100)/100];};
   svg.onpointerdown=e=>{e.preventDefault();this.snapshot();const mv=ev=>{const [x,y]=at(ev);setG(g=>{g[k]={...(g[k]||{}),x,y};},false);svg.outerHTML;w.querySelector('svg').innerHTML=edWheelSvg(c.grade?.[k]).replace(/^<svg[^>]*>|<\/svg>$/g,'');};
    const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);this.drawProps();};mv(e);window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
   svg.ondblclick=()=>setG(g=>{delete g[k];});});
  el.querySelectorAll('[data-wl]').forEach(r=>{r.onpointerdown=r.onfocus=()=>{if(!r._s){this.snapshot();r._s=true;}};r.oninput=()=>setG(g=>{g[r.dataset.wl]={...(g[r.dataset.wl]||{}),l:Number(r.value)/100};},false);r.onchange=()=>{r._s=false;};});
  el.querySelectorAll('[data-wreset]').forEach(b=>b.onclick=()=>{setG(g=>{delete g[b.dataset.wreset];});this.drawProps();});
  const tle=$('[data-title-ed]',el);if(tle)tle.onclick=()=>edTitleEditor(c);
  el.querySelectorAll('[data-nest-text]').forEach(x=>{const [id,j]=x.dataset.nestText.split(':'),l=()=>c.nest.clips.find(n=>n.id===id)?.title?.layers[+j];
   x.onfocus=()=>this.snapshot();x.oninput=()=>{const layer=l();if(layer){layer.text=x.value;this.draw();}};x.onchange=()=>{this.save();this.drawTimeline();};});
  const nestOpen=el.querySelector('[data-nest-open]');if(nestOpen)nestOpen.onclick=()=>this.enterNest(c);
  el.querySelectorAll('[data-title-text]').forEach(x=>{x.onfocus=()=>this.snapshot();x.oninput=()=>{const l=c.title.layers[+x.dataset.titleText];if(l){l.text=x.value;this.draw();}};x.onchange=()=>{this.save();this.drawTimeline();};});
  el.querySelectorAll('[data-hsl]').forEach(b=>b.onclick=()=>{this.hslBand=b.dataset.hsl;this.drawProps();});
  el.querySelectorAll('[data-style]').forEach(b=>b.onclick=()=>{this.snapshot();const v=b.dataset.style;c.fx={...(c.fx||{})};if(v==='none'){delete c.fx.style;delete c.fx.amount;}else c.fx.style=v;if(!Object.values(c.fx).some(Boolean))delete c.fx;this.after(true);});
  el.querySelectorAll('[data-curvech]').forEach(b=>b.onclick=()=>{this.curveCh=b.dataset.curvech;this.drawProps();});
  const gc=$('.ed-gcurve svg',el);if(gc)edGradeCurveWire(gc,c,this.curveCh||'m');
  const ls=$('[data-lut]',el);if(ls){if(!this.lutList)this.loadLuts().then(()=>{if(this.ptab==='colour')this.drawProps();});
   ls.onchange=()=>{setG(g=>{if(ls.value)g.lut={id:ls.value,mix:g.lut?.mix??1};else delete g.lut;});this.drawProps();};}
  const li=$('[data-lut-import]',el),lf=$('[data-lut-file]',el);if(li&&lf){li.onclick=()=>lf.click();
   lf.onchange=async()=>{const f=lf.files[0];lf.value='';if(!f)return;try{const id=await this.importLut(f);setG(g=>{g.lut={id,mix:1};});toast('Look imported');this.drawProps();}catch(e){toast(e.message,true);}};}
  el.querySelectorAll('[data-mask]').forEach(b=>b.onclick=()=>{this.snapshot();const v=b.dataset.mask;if(v==='none')delete c.mask;else c.mask={w:.8,h:.8,x:0,y:0,feather:0,...(c.mask||{}),shape:v};this.after(true);});
  el.querySelectorAll('[data-ease]').forEach(b=>b.onclick=()=>{if(b.dataset.ease!=='custom')this.setKfEase(c,b.dataset.ease);});
  const ec=el.querySelector('.ed-ecurve');if(ec)edEaseWire(ec,c);
  const kg=el.querySelector('[data-kfgraph]');if(kg){const k=kg.dataset.kfgraph;edKfGraphWire(kg,c,k,!!locked||!!(c.positionLocked&&ED_POSITION_KEYS.has(k)));}
  el.querySelectorAll('[data-kfg]').forEach(b=>b.onclick=()=>{this.kfGraphKey=b.dataset.kfg;this.drawProps();});
  el.querySelectorAll('[data-angle]').forEach(b=>b.onclick=()=>{if(this.time<c.start||this.time>=c.start+c.dur)this.seek(c.start);this.switchAngle(+b.dataset.angle);});
  const mca=el.querySelector('[data-mc-audio]');if(mca)mca.onchange=()=>{this.snapshot();c.nest.audio=mca.value;this.after(true);};
  const ts=$('[data-tpl-save]',el);if(ts)ts.onclick=async()=>{const n=prompt('Template name',String(c.text||'Text').slice(0,30));if(!n?.trim())return;await this.saveTemplate(c,n.trim().slice(0,40));if(this.tab==='text')this.drawLib();};
  const kp=$('[data-key-pick]',el);if(kp)kp.onclick=()=>{this.picking=this.picking===c.id?null:c.id;this.dom.frame?.classList.toggle('picking',!!this.picking);this.drawProps();this.draw();};
  },
});
