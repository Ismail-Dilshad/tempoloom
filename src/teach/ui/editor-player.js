'use strict';
// Preview, playback controls, and their overlays.
const ED_METER_SEGMENTS=[
 {db:-60,colour:'#35c46a'},
 {db:-32,colour:'#35c46a'},
 {db:-12,colour:'#f2c037'},
 {db:-3,colour:'#ef4444'},
];
const ED_RATIO_GROUPS=[['original','custom'],['16:9','4:3','2.35:1','2:1','1.85:1'],['9:16','3:4','5.8-inch','1:1','4:5']];
const edRatioLabel=ratio=>ratio==='original'?'Original':ratio==='custom'?'Custom':ratio;
function edRatioShape(ratio){
 const [w,h]=ED_RATIOS[ratio],scale=16/Math.max(w,h);
 return `<i class="ed-ratio-shape" aria-hidden="true" style="width:${Math.round(w*scale)}px;height:${Math.round(h*scale)}px"></i>`;
}
function edOpenRatios(anchor){
 const pop=Pop.open(anchor,ED_RATIO_GROUPS.map(group=>group.map(ratio=>
  `<button type="button" class="pop-item" role="menuitemradio" data-preview-ratio="${ratio}" aria-checked="${ratio===Ed.p.ratio}">
   <span>${edRatioLabel(ratio)}</span>${Object.hasOwn(ED_RATIOS,ratio)?edRatioShape(ratio):''}
  </button>`).join('')).join('<hr role="separator">'),{label:'Aspect ratio options',className:'ed-ratio-pop'});
 if(!pop)return;
 pop.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();Pop.close(true);}});
 pop.querySelectorAll('[data-preview-ratio]').forEach(button=>button.onclick=()=>{
  const ratio=button.dataset.previewRatio;
  Pop.close(true);
  if(ratio==='custom'){edCustomRatio();return;}
  Ed.setRatio(ratio,ratio==='original'?Ed.originalCanvasSize():undefined);
 });
}
function edCustomRatio(){
 const [width,height]=Ed.base();
 dialog(`<form class="ed-custom-ratio"><div data-dialog-header><h2>Custom aspect ratio</h2></div>
  <label for="ed-custom-width">Width (px)</label><input id="ed-custom-width" name="width" type="number" min="16" max="4096" step="1" required value="${width}">
  <label for="ed-custom-height">Height (px)</label><input id="ed-custom-height" name="height" type="number" min="16" max="4096" step="1" required value="${height}">
  <button type="submit" class="btn small primary">Apply</button>
 </form>`);
 const form=document.querySelector('#modal .ed-custom-ratio');
 form.onsubmit=event=>{event.preventDefault();const size=[form.elements.width.valueAsNumber,form.elements.height.valueAsNumber];if(edCanvasSize(size)){Ed.setRatio('custom',size);closeDialog();}};
}
function edPlayerPanel(){
 return `<section class="ed-panel ed-view" aria-label="Player">
   <header class="ed-ph"><h2>Player-Timeline 01</h2><span class="ed-crumb" data-crumb hidden></span>
    <div class="ed-preview-clip-actions" role="group" aria-label="Selected clip actions" hidden>
     <button type="button" class="ed-preview-control ed-position-lock" data-position-lock aria-label="Lock position" hidden></button>
     <button type="button" class="ed-preview-control" data-reset-video aria-label="Reset video settings" data-tooltip="Reset video settings" hidden>${I.restore}</button>
    </div>
    <details class="ed-preview-menu ed-player-menu"><summary class="ed-preview-control" aria-label="Preview options" title="Preview options">${I.menu}</summary><div class="ed-player-actions dropdown-surface" role="group" aria-label="Preview actions">
     <button type="button" class="pop-item" data-fit>${I.safe}<span>Fit preview</span></button>
     <button type="button" class="pop-item" data-scopes aria-pressed="${!!Ed.scopesOn}">${I.chart}<span>Scopes</span></button>
     <button type="button" class="pop-item" data-frame>${I.image}<span>Save frame</span></button>
     <button type="button" class="pop-item" data-guides aria-pressed="${Ed.guides}">${I.safe}<span>Safe areas</span></button>
    </div></details></header>
   <div class="ed-stage"><output class="ed-rotation-readout" hidden></output><div class="ed-frame"><canvas class="ed-preview-canvas" aria-label="Preview"></canvas><div class="ed-scopes" ${Ed.scopesOn?'':'hidden'}><canvas data-scope="wave" width="256" height="128" title="Waveform: brightness across the picture"></canvas><canvas data-scope="vector" width="128" height="128" title="Vectorscope: colour and saturation"></canvas><canvas data-scope="hist" width="256" height="128" title="Histogram: red, green, blue levels"></canvas></div><div class="ed-guides" aria-hidden="true"><i class="g-top"></i><i class="g-right"></i><i class="g-bottom"></i></div></div>
    <div class="ed-export" hidden><span class="spin"></span><b>Recording…</b><span>Keep this tab open.</span><button type="button" class="btn small" data-cancel-export>Cancel</button></div></div>
   <div class="ed-controls">
    <div class="ed-preview-info">
     <span class="ed-time" dir="ltr"><b></b><span class="ed-time-divider">/</span><span></span></span>
     <canvas class="ed-meter" width="40" height="32" role="img" aria-label="Sound level"></canvas>
     <span class="ed-rate" hidden></span>
    </div>
    <button type="button" class="ed-play ed-preview-control" data-play></button>
    <div class="ed-ctl-right">
     <button type="button" class="ed-preview-control" data-preview-audio aria-label="Preview volume" data-tooltip="Preview volume and mute" aria-haspopup="dialog" aria-expanded="false"></button>
     <button type="button" class="ed-preview-control" data-loop aria-pressed="false" aria-label="Loop" data-tooltip="Loop (Shift+L)">${I.refresh}</button>
     <button type="button" class="ed-preview-control" data-preview-fit aria-label="Fit preview" data-tooltip="Fit preview">${I.safe}</button>
     <button type="button" class="ed-preview-control ed-player-ratio" data-ratio-menu aria-label="Aspect ratio" aria-haspopup="menu" aria-expanded="false"><span>Ratio</span></button>
     <button type="button" class="ed-preview-control" data-full aria-label="Full screen" data-tooltip="Full screen">${I.expand}</button>
    </div>
   </div>
  </section>`;
}

function edBindPlayer(panel){
 const q=selector=>panel.querySelector(selector);
 q('[data-cancel-export]').onclick=()=>Ed.cancelExport();
 q('[data-play]').onclick=()=>Ed.play();q('[data-loop]').onclick=()=>Ed.toggleLoop();
 q('[data-position-lock]').onclick=()=>Ed.togglePositionLock(Ed.sel&&Ed.clip(Ed.sel));
 q('[data-reset-video]').onclick=()=>{const clip=Ed.sel&&Ed.clip(Ed.sel);if(clip)Ed.resetVideoSettings(clip);};
 const playerMenu=q('.ed-player-menu');
 const ratio=q('[data-ratio-menu]');
 const audio=q('[data-preview-audio]');
 const updateAudio=()=>{audio.innerHTML=Ed.previewLevel()?I.sound:I.mute;};
 updateAudio();
 audio.onclick=()=>{
  playerMenu.open=false;
  edAudioPopover(audio,{label:'Preview audio',max:100,live:true,volume:()=>Ed.previewVolume,muted:()=>Ed.previewMuted,
   setVolume:value=>{Ed.previewVolume=value;Ed.updatePreviewAudio();updateAudio();},
   toggleMute:()=>{Ed.previewMuted=!Ed.previewMuted;Ed.updatePreviewAudio();updateAudio();},target:'preview'});
 };
 const closeMenu=menu=>{menu.open=false;menu.querySelector('summary').focus();};
 playerMenu.ontoggle=()=>{if(playerMenu.open&&Pop.anchor===audio)Pop.close();};
 playerMenu.onkeydown=e=>{if(e.key==='Escape'&&playerMenu.open){e.stopPropagation();closeMenu(playerMenu);}};
 panel.addEventListener('click',event=>{if(!playerMenu.contains(event.target))playerMenu.open=false;});
 q('[data-fit]').onclick=()=>{Ed.fit();closeMenu(playerMenu);};
 q('[data-preview-fit]').onclick=()=>Ed.fit();
 q('[data-frame]').onclick=()=>{closeMenu(playerMenu);Ed.saveFrame();};
 ratio.onclick=()=>edOpenRatios(ratio);
 q('[data-scopes]').onclick=e=>{Ed.scopesOn=!Ed.scopesOn;e.currentTarget.setAttribute('aria-pressed',String(Ed.scopesOn));q('.ed-scopes').hidden=!Ed.scopesOn;Ed.draw();};
 q('[data-guides]').onclick=e=>{Ed.guides=!Ed.guides;e.currentTarget.setAttribute('aria-pressed',String(Ed.guides));Ed.dom.frame.classList.toggle('guides',Ed.guides);};
 Ed.dom.frame.classList.toggle('guides',Ed.guides);
 q('[data-full]').onclick=()=>{const st=Ed.dom.stage;document.fullscreenElement?document.exitFullscreen():st.requestFullscreen?.().catch(()=>{});};
 Ed.dom.canvas.addEventListener('contextmenu',e=>{e.preventDefault();const c=Ed.sel&&Ed.clip(Ed.sel);if(c)edClipMenu(e.clientX,e.clientY,c);});
 edWirePreview();
}

function edAudioPopover(anchor,{label,max,volume,muted,setVolume,toggleMute,target,live=false}){
 const pop=Pop.open(anchor,`<div class="ed-audio-pop">
  <label>Volume <output aria-hidden="true"></output><input type="range" min="0" max="${max}" aria-label="${label} volume"></label>
  <button type="button" class="pop-item" data-audio-mute></button>
 </div>`,{label,role:'dialog',align:'end',focus:false});
 if(!pop)return;
 const slider=pop.querySelector('input'),output=pop.querySelector('output'),button=pop.querySelector('[data-audio-mute]');
 const showVolume=()=>{output.textContent=`${slider.value}%`;slider.setAttribute('aria-valuetext',output.textContent);};
 const refresh=()=>{
  slider.value=Math.round(volume()*100);Controls.syncValue(slider);showVolume();
  const off=muted();button.innerHTML=`${off?I.mute:I.sound}<span>${off?'Unmute':'Mute'} ${target}</span>`;
 };
 refresh();
 slider.oninput=()=>{showVolume();if(live)setVolume(Number(slider.value)/100);};
 if(!live)slider.onchange=()=>{setVolume(Number(slider.value)/100);refresh();};
 button.onclick=()=>{toggleMute();refresh();};
 pop.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();Pop.close(true);}};
 slider.focus({preventScroll:true});
}

Object.assign(Ed,{
 drawPreviewSelection(clip,kind,video){
  const root=this.dom.root;
  if(!root)return;
  const name=root.querySelector('[data-selected-video]');
  const actions=root.querySelector('.ed-preview-clip-actions');
  const reset=root.querySelector('[data-reset-video]');
  const lock=root.querySelector('[data-position-lock]');
  const locked=!!(clip&&this.trackOf(clip)?.locked),positionLocked=!!clip?.positionLocked;
  if(name){
   const label=video?.name||'';
   if(name.textContent!==label){name.textContent=label;name.title=label;}
   name.hidden=!label;
  }
  if(reset){
   reset.hidden=!video;
   reset.disabled=!!(locked||positionLocked||this.exporting||(clip&&this.toolJobs[clip.id]));
  }
  if(lock){
   const label=positionLocked?'Unlock position':'Lock position';
   lock.hidden=!clip||kind==='audio'||!!clip.adjustment;
   lock.disabled=locked||!!this.exporting;
   if(lock.getAttribute('aria-label')!==label||!lock.firstElementChild){
    lock.setAttribute('aria-label',label);lock.dataset.tooltip=label;
    lock.setAttribute('aria-pressed',String(positionLocked));lock.innerHTML=positionLocked?I.lock:I.unlock;
   }
  }
  if(actions)actions.hidden=reset?.hidden!==false&&lock?.hidden!==false;
 },
 drawTime(){
  const {time:t,rate,play:p,loop}=this.dom;
  if(t){
   const fps=this.fps(),current=edTimecode(this.time,fps),duration=edTimecode(this.end(),fps);
   if(t.firstElementChild.textContent!==current)t.firstElementChild.textContent=current;
   if(t.lastElementChild.textContent!==duration)t.lastElementChild.textContent=duration;
  }
  if(rate){
   const speed=this.playing&&this.rate!==1?`${this.rate<0?'◀ ':''}${Math.abs(this.rate)}×`:'';
   if(rate.textContent!==speed)rate.textContent=speed;
   rate.hidden=!speed;
  }
  const label=this.playing?'Pause':'Play';
  if(p&&p.getAttribute('aria-label')!==label){p.innerHTML=this.playing?I.pause:I.play;p.setAttribute('aria-label',label);}
  loop?.setAttribute('aria-pressed',String(!!this.loop));
 },
 /** Left and right levels from -60 to 0 dBFS, with a peak line. */
 drawMeter(){const cv=this.dom.meter;if(!cv)return;const g=cv.getContext('2d'),W=cv.width,H=cv.height,live=this.playing&&this.meters;g.clearRect(0,0,W,H);
  const lv=[0,1].map(i=>{if(!live)return 0;const a=this.meters[i],d=this._mbuf||(this._mbuf=new Float32Array(a.fftSize));a.getFloatTimeDomainData(d);let p=0;for(let j=0;j<d.length;j++){const x=Math.abs(d[j]);if(x>p)p=x;}return p;});
  const pk=this._mpk||(this._mpk=[0,0]),channel=W/2,step=H/ED_METER_SEGMENTS.length;
  lv.forEach((p,i)=>{
   const db=p>0?20*Math.log10(p):-90,level=edClamp((db+60)/60,0,1);
   pk[i]=live?Math.max(level,pk[i]-.006):0;
   const peak=pk[i]>0?ED_METER_SEGMENTS.findLastIndex(segment=>segment.db<=pk[i]*60-60):-1;
   ED_METER_SEGMENTS.forEach((segment,index)=>{
    g.fillStyle=level>0&&db>=segment.db?segment.colour:index===peak?'#777777':'#3d3d3d';
    g.fillRect(i*channel+1,H-(index+1)*step+1,channel-2,step-2);
   });
  });
  const top=Math.max(...lv);cv.title=live&&top>0?`Peak ${(20*Math.log10(top)).toFixed(1)} dBFS`:'Sound level';},
 /** Scopes of the frame in the player: luma waveform, vectorscope (Cb/Cr) and RGB histogram. */
 drawScopes(){const box=this.dom.root?.querySelector('.ed-scopes');if(!box||box.hidden||!this.dom.canvas)return;
  const S=this._scope||(this._scope=document.createElement('canvas'));S.width=256;S.height=144;const sg=S.getContext('2d',{willReadFrequently:true});sg.drawImage(this.dom.canvas,0,0,256,144);const d=sg.getImageData(0,0,256,144).data;
  const wv=box.querySelector('[data-scope=wave]').getContext('2d'),vc=box.querySelector('[data-scope=vector]').getContext('2d'),hs=box.querySelector('[data-scope=hist]').getContext('2d');
  const W=new Float32Array(256*128),V=new Float32Array(128*128),Hr=new Float32Array(256),Hg=new Float32Array(256),Hb=new Float32Array(256);
  for(let y=0;y<144;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4,r=d[i],g=d[i+1],b=d[i+2],Y=.2126*r+.7152*g+.0722*b;W[(127-Math.round(Y/2))*256+x]++;
   const cb=-.1146*r-.3854*g+.5*b,cr=.5*r-.4542*g-.0458*b;V[Math.round(64-cr/2.2)*128+Math.round(64+cb/2.2)]++;Hr[r]++;Hg[g]++;Hb[b]++;}
  const paint=(ctx,w,h,A,col)=>{const im=ctx.createImageData(w,h);for(let i=0;i<w*h;i++){const v=Math.min(255,A[i]*60);im.data[i*4]=col[0]*v/255;im.data[i*4+1]=col[1]*v/255;im.data[i*4+2]=col[2]*v/255;im.data[i*4+3]=v?255:0;}ctx.clearRect(0,0,w,h);ctx.putImageData(im,0,0);};
  paint(wv,256,128,W,[120,255,160]);wv.strokeStyle='rgba(255,255,255,.18)';for(const l of [0,.25,.5,.75,1]){wv.beginPath();wv.moveTo(0,127-l*127);wv.lineTo(256,127-l*127);wv.stroke();}
  paint(vc,128,128,V,[255,255,255]);vc.strokeStyle='rgba(255,255,255,.25)';vc.beginPath();vc.arc(64,64,58,0,Math.PI*2);vc.moveTo(64,6);vc.lineTo(64,122);vc.moveTo(6,64);vc.lineTo(122,64);vc.stroke();
  // skin tone line (about 123 degrees in this view)
  vc.strokeStyle='rgba(255,180,120,.5)';vc.beginPath();vc.moveTo(64,64);vc.lineTo(64-56*Math.cos(.95),64-56*Math.sin(.95));vc.stroke();
  hs.clearRect(0,0,256,128);const mx=Math.max(1,...Hr,...Hg,...Hb);hs.globalCompositeOperation='lighter';
  for(const [A,col] of [[Hr,'rgba(255,60,60,.8)'],[Hg,'rgba(60,255,90,.8)'],[Hb,'rgba(70,120,255,.8)']]){hs.fillStyle=col;hs.beginPath();hs.moveTo(0,128);for(let i=0;i<256;i++)hs.lineTo(i,128-Math.sqrt(A[i]/mx)*126);hs.lineTo(255,128);hs.fill();}
  hs.globalCompositeOperation='source-over';},
 drawExport(msg){
  const o=this.dom.exportOverlay;if(!o)return;
  const busy=!!this.exporting;
  o.hidden=!busy;
  for(const button of [this.dom.play,this.dom.loop])if(button)button.disabled=busy;
  const b=o.querySelector('b');if(b&&msg)b.textContent=msg;
 },
 originalCanvasSize(){
  const source=edAll([...this.p.clips].sort((a,b)=>a.start-b.start)).map(clip=>this.mediaOf(clip)).find(media=>media?.w>0&&media.h>0);
  if(!source)return ED_RATIOS['16:9'];
  const scale=Math.min(1,4096/Math.max(source.w,source.h));
  return [source.w,source.h].map(value=>Math.max(16,Math.round(value*scale)));
 },
 setRatio(ratio,size){
  const custom=ratio==='original'||ratio==='custom';
  if(custom?!edCanvasSize(size):!Object.hasOwn(ED_RATIOS,ratio))return;
  if(this.p.ratio===ratio&&(!custom||size.every((value,i)=>value===this.p.canvasSize?.[i])))return;
  this.snapshot();this.p.ratio=ratio;
  if(custom)this.p.canvasSize=size;else delete this.p.canvasSize;
  this.save();this.drawProps();this.fit();this.draw();
 },
 fit(){const st=this.dom.stage,wrap=this.dom.frame;if(!st||!wrap)return;const [W,H]=this.base(),r=st.getBoundingClientRect(),s=Math.min((r.width-12)/W,(r.height-12)/H);wrap.style.width=Math.max(10,W*s)+'px';wrap.style.height=Math.max(10,H*s)+'px';
  const ratio=this.dom.root?.querySelector('[data-ratio-menu]');if(ratio)ratio.dataset.tooltip=`Aspect ratio (${edRatioLabel(this.p.ratio)})`;
 },
});
