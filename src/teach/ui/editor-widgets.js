'use strict';
// Editor, widgets: the speed curve editor, colour wheels and grading curves (drawn as SVG, dragged with the pointer).
// Loaded after editor-ui.js (see index.html).
const ED_COLOUR_SWATCHES=[
 '#ffffff','#b4b4b4','#727272','#383838','#000000','#ffcf34','#ff8736','#ec4856','#9658d6',
 '#2995ea','#29a570','#f6d4e5','#f59abe','#e862ab','#bb277b','#80285e','#652f53','#f5b199',
 '#ffc8c6','#fa9895','#f16e6a','#dd403c','#b63b3b','#8c2929','#63212c','#421b28','#f59a72',
 '#ff7620','#d96025','#8f4526','#ffd19c','#fdebba','#ffe571','#dfb929','#a99b23','#95cc54',
];
const edColourHex=value=>typeof value==='string'&&/^#?[0-9a-f]{6}$/i.test(value)?'#'+value.replace(/^#/,'').toLowerCase():null;
function edColourHSV(hex,fallbackHue=0){
 const [r,g,b]=hex.slice(1).match(/../g).map(channel=>parseInt(channel,16)/255);
 const value=Math.max(r,g,b),delta=value-Math.min(r,g,b);
 const sector=delta===0?0:value===r?(g-b)/delta:value===g?(b-r)/delta+2:(r-g)/delta+4;
 return {h:delta?(sector*60+360)%360:fallbackHue,s:value?delta/value:0,v:value};
}
function edColourFromHSV({h,s,v}){
 const channel=n=>{
  const k=(n+h/60)%6;
  return Math.round(255*(v-v*s*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0');
 };
 return '#'+channel(5)+channel(3)+channel(1);
}
function edMountColours(root){
 if(Pop.anchor?.matches('.ed-colour-trigger')&&!Pop.anchor.isConnected)Pop.close();
 eachMatching(root,'input[type=color]:not([data-colour-enhanced])',input=>{
  if(!input.closest('.editor'))return;
  const labels=[...input.labels];
  const name=input.getAttribute('aria-label')||labels.map(label=>label.textContent.trim()).join(' ')||'Colour';
  input.dataset.colourEnhanced='true';
  const button=document.createElement('button');button.type='button';button.className='ed-colour-trigger';
  button.id='colour-control-'+(++Controls.serial);
  button.setAttribute('aria-label',name);button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-expanded','false');button.disabled=input.disabled||!!input.closest('.ed-pbody.locked');
  button.innerHTML=`<span aria-hidden="true"></span>${I.chevron}`;
  const sync=()=>button.style.setProperty('--swatch',input.value);
  input.before(button);input.hidden=true;labels.forEach(label=>label.htmlFor=button.id);
  sync();input.addEventListener('input',sync);input.addEventListener('change',sync);
  button.onclick=()=>{if(!input.disabled)edOpenColour(button,input,name);};
 });
}
function edOpenColour(button,input,name){
 let hsv=edColourHSV(input.value),pending=false;
 let saved=store.get('editor-colour-swatches',[]);
 saved=Array.isArray(saved)?saved.map(edColourHex).filter(Boolean).slice(0,18):[];
 const commit=()=>{if(!pending)return;pending=false;input.dispatchEvent(new Event('change',{bubbles:true}));};
 const pop=Pop.open(button,`<div class="ed-colour-plane" aria-hidden="true"><i></i></div>
  <div class="ed-colour-hue-row"><button type="button" class="ed-colour-action" data-colour-sample aria-label="Sample screen colour" ${typeof EyeDropper==='undefined'?'hidden':''}>${ICON('<path d="m14 7 3-3a2 2 0 0 1 3 3l-3 3m-6-2 5 5m-2-2-7 7-4 2 2-4 7-7"/>')}</button>
   <input class="ed-colour-hue" type="range" min="0" max="359" step="1" aria-label="Hue"></div>
  <label class="ed-colour-hex"><span>Hex</span><input type="text" aria-label="Hex colour" maxlength="7" spellcheck="false" autocomplete="off"></label>
  <div class="ed-colour-palette"><div class="ed-colour-palette-title">Swatches</div><div class="ed-colour-swatches"></div></div>`,
  {role:'dialog',label:name,className:'ed-colour-pop',focus:false,onclose:commit});
 if(!pop)return;
 const plane=$('.ed-colour-plane',pop),hue=$('.ed-colour-hue',pop),hex=$('.ed-colour-hex input',pop),swatches=$('.ed-colour-swatches',pop);
 const draw=()=>{
  plane.style.setProperty('--hue',hsv.h);
  plane.style.setProperty('--saturation',hsv.s*100+'%');
  plane.style.setProperty('--brightness',(1-hsv.v)*100+'%');
  hue.value=String(Math.floor(hsv.h));
  hex.value=input.value.slice(1).toUpperCase();
 };
 const set=value=>{
  if(value===input.value||!input.isConnected||input.disabled)return;
  if(!pending){pending=true;input.dispatchEvent(new FocusEvent('focus'));}
  input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
 };
 const choose=value=>{hsv=edColourHSV(value,hsv.h);set(value);draw();commit();};
 const drawSwatches=()=>{
  swatches.innerHTML=`<button type="button" class="ed-colour-action" data-save-colour aria-label="Save current colour">${I.add}</button>`+
   [...new Set([...saved,...ED_COLOUR_SWATCHES])].map(value=>`<button type="button" class="ed-colour-swatch" data-colour="${value}" style="--swatch:${value}" aria-label="${value.toUpperCase()}" title="${value.toUpperCase()}"></button>`).join('');
 };
 swatches.onclick=e=>{
  const choice=e.target.closest('button');if(!choice)return;
  if(choice.dataset.colour){choose(choice.dataset.colour);return;}
  saved=[input.value,...saved.filter(value=>value!==input.value)].slice(0,18);
  store.set('editor-colour-swatches',saved);drawSwatches();
  $('[data-save-colour]',swatches).focus({preventScroll:true});
 };
 const pickPoint=e=>{
  const bounds=plane.getBoundingClientRect();
  hsv.s=edClamp((e.clientX-bounds.left)/bounds.width,0,1);
  hsv.v=1-edClamp((e.clientY-bounds.top)/bounds.height,0,1);
  set(edColourFromHSV(hsv));draw();
 };
 plane.onpointerdown=e=>{
  if(e.button!==0)return;e.preventDefault();plane.setPointerCapture(e.pointerId);pickPoint(e);
 };
 plane.onpointermove=e=>{if(plane.hasPointerCapture(e.pointerId))pickPoint(e);};
 plane.onlostpointercapture=commit;
 hue.oninput=()=>{hsv.h=Number(hue.value);set(edColourFromHSV(hsv));draw();};
 hue.onchange=commit;
 const applyHex=()=>{
  const value=edColourHex(hex.value.trim());
  if(value)choose(value);else draw();
 };
 hex.onchange=applyHex;
 const sample=$('[data-colour-sample]',pop);
 if(!sample.hidden)sample.onclick=async()=>{
  try{
   const {sRGBHex}=await new EyeDropper().open();
   if(Pop.el===pop)choose(sRGBHex.toLowerCase());
  }catch(error){if(error.name!=='AbortError'&&Pop.el===pop)toast('Could not sample a screen colour.',true);}
 };
 pop.onkeydown=e=>{
  e.stopPropagation();
  if(e.key==='Escape'){e.preventDefault();Pop.close(true);}
  if(e.key==='Enter'&&e.target===hex){e.preventDefault();applyHex();hex.select();}
 };
 pop.onfocusout=e=>{if(e.relatedTarget&&!pop.contains(e.relatedTarget)&&e.relatedTarget!==button)Pop.close();};
 drawSwatches();draw();hex.focus({preventScroll:true});
}

// ---------- the speed curve editor: position across, speed up and down (0.1x to 10x, log scale) ----------
const ED_CW=260,ED_CH=120,edCy=v=>6+(1-(Math.log10(v)+1)/2)*(ED_CH-12),edCv=y=>Math.pow(10,(1-(y-6)/(ED_CH-12))*2-1);
function edCurveSvg(r){
 const grid=[.25,.5,1,2,4,8].map(v=>`<line x1="0" x2="${ED_CW}" y1="${edCy(v)}" y2="${edCy(v)}" class="${v===1?'one':''}"/><text x="3" y="${edCy(v)-2}">${v}×</text>`).join('');
 const pts=r.map(([p,v])=>`${p*ED_CW},${edCy(v)}`).join(' ');
 return `<svg viewBox="0 0 ${ED_CW} ${ED_CH}" class="ed-curve-svg" role="img" aria-label="Speed curve">${grid}<polyline points="${pts}"/>${r.map(([p,v],i)=>`<circle data-pt="${i}" cx="${p*ED_CW}" cy="${edCy(v)}" r="5"><title>${v.toFixed(2)}×</title></circle>`).join('')}</svg>`;
}
function edCurveWire(svg,c){
 const at=e=>{const b=svg.getBoundingClientRect();return [edClamp((e.clientX-b.left)/b.width,0,1),edClamp(edCv((e.clientY-b.top)/b.height*ED_CH),.1,10)];};
 const redraw=()=>{svg.outerHTML=edCurveSvg(c.ramp);const n=Ed.dom.props?.querySelector('.ed-curve svg');if(n)edCurveWire(n,c);Ed.drawTimeline();Ed.sync();Ed.draw();};
 svg.onpointerdown=e=>{e.preventDefault();const pt=e.target.closest('[data-pt]');Ed.snapshot();
  let i=pt?Number(pt.dataset.pt):-1;const pts=c.ramp.map(x=>[...x]);
  if(i<0){const [p,v]=at(e);i=pts.findIndex(x=>x[0]>p);if(i<=0)return;pts.splice(i,0,[p,v]);}
  c.rampName='custom';
  const mv=ev=>{const [p,v]=at(ev);const lo=i>0?pts[i-1][0]+.02:0,hi=i<pts.length-1?pts[i+1][0]-.02:1;pts[i]=[i===0?0:i===pts.length-1?1:edClamp(p,lo,hi),Math.round(v*100)/100];Ed.setRamp(c,pts,true);redraw();};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);Ed.setRamp(c,pts,true);Ed.after(true);};
  if(!pt){Ed.setRamp(c,pts,true);redraw();}
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
 svg.ondblclick=e=>{const pt=e.target.closest('[data-pt]');if(!pt)return;const i=Number(pt.dataset.pt);if(i===0||i===c.ramp.length-1)return;
  const pts=c.ramp.filter((_,j)=>j!==i);c.rampName='custom';Ed.setRamp(c,pts);};
}
// ---------- the keyframe curve editor: how a value moves to the next keyframe (a cubic Bézier, as in CSS) ----------
const edEx=x=>20+x*160,edEy=y=>110-y*80;
function edEaseSvg(bz){const [x1,y1,x2,y2]=bz,f=edBezier(...bz),line=Array.from({length:41},(_,i)=>`${edEx(i/40)},${edEy(f(i/40))}`).join(' ');
 return `<svg viewBox="0 0 200 140" class="ed-curve-svg ed-ease-svg" role="img" aria-label="Keyframe curve: across is time, up is the value">${[0,.5,1].map(v=>`<line x1="${edEx(0)}" x2="${edEx(1)}" y1="${edEy(v)}" y2="${edEy(v)}"/><line x1="${edEx(v)}" x2="${edEx(v)}" y1="${edEy(0)}" y2="${edEy(1)}"/>`).join('')}
  <line x1="${edEx(0)}" y1="${edEy(0)}" x2="${edEx(1)}" y2="${edEy(1)}" class="one"/><line x1="${edEx(0)}" y1="${edEy(0)}" x2="${edEx(x1)}" y2="${edEy(y1)}" class="arm"/><line x1="${edEx(1)}" y1="${edEy(1)}" x2="${edEx(x2)}" y2="${edEy(y2)}" class="arm"/>
  <polyline points="${line}"/><circle data-bz="0" cx="${edEx(x1)}" cy="${edEy(y1)}" r="5"/><circle data-bz="1" cx="${edEx(x2)}" cy="${edEy(y2)}" r="5"/></svg>`;}
function edEaseWire(box,c){
 const at=e=>{const r=box.querySelector('svg').getBoundingClientRect(),x=(e.clientX-r.left)/r.width*200,y=(e.clientY-r.top)/r.height*140;return [edClamp((x-20)/160,0,1),edClamp((110-y)/80,-.35,1.35)];};
 box.onpointerdown=e=>{const h=e.target.closest('[data-bz]');if(!h)return;e.preventDefault();const i=Number(h.dataset.bz),cur=Ed.kfEaseAt(c);Ed.snapshot();
  const bz=[...(Array.isArray(cur)?cur:ED_EASE_BZ[cur]||ED_EASE_BZ.smooth)];
  const mv=ev=>{const [x,y]=at(ev);bz[i*2]=Math.round(x*100)/100;bz[i*2+1]=Math.round(y*100)/100;Ed.setKfCurve(c,bz);box.innerHTML=edEaseSvg(bz);Ed.draw();};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);Ed.save();Ed.drawProps();};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
}
// ---------- the keyframe graph: one property over the whole clip; keyframes dragged in time and value ----------
const ED_KF_NAMES={x:'Position X',y:'Position Y',scale:'Scale',rotate:'Rotate',opacity:'Opacity',volume:'Volume',tiltX:'Tilt X',tiltY:'Tilt Y',depth3d:'Depth'};
/** What a keyframe may hold, as the panel's controls allow (positions are parts of the frame, so a little past its edges). */
const ED_KF_LIMITS={x:[-3,3],y:[-3,3],scale:[.01,5],rotate:[-3600,3600],opacity:[0,1],volume:[0,2],tiltX:[-180,180],tiltY:[-180,180],depth3d:[0,3]};
/** A value as the panel shows it: pixels for position, per cent for scale, opacity and volume, degrees for angles. */
const edKfFmt=(k,v)=>k==='x'||k==='y'?`${Math.round(v*Ed.base()[k==='x'?0:1])} px`:['scale','opacity','volume'].includes(k)?`${Math.round(v*100)}%`:k==='depth3d'?v.toFixed(2):`${Math.round(v)}°`;
const EDG={x0:44,x1:252,y0:10,y1:108,w:260,h:126};
/** The values drawn, low to high: the keyframes and the curve between them, with a margin (never a flat line). */
function edKfRange(c,k){let lo=Infinity,hi=-Infinity;const add=v=>{if(v<lo)lo=v;if(v>hi)hi=v;};
 for(let i=0;i<=60;i++)add(Ed.val(c,k,c.start+c.dur*i/60));for(const x of c.kf?.[k]||[])add(x.v);
 const span=hi-lo,pad=span>1e-6?span*.15:Math.max(Math.abs(hi)*.2,k==='rotate'||k.startsWith('tilt')?10:.1),[a,b]=ED_KF_LIMITS[k]||[-Infinity,Infinity];
 // the margin stops at what the property can hold (no volume below 0%), unless a keyframe is already past it
 const l=Math.max(lo-pad,Math.min(a,lo)),h=Math.min(hi+pad,Math.max(b,hi));return h-l>1e-6?[l,h]:[lo-pad,hi+pad];}
function edKfGraphSvg(c,k,[lo,hi]){const {x0,x1,y0,y1,w,h}=EDG,X=t=>x0+(x1-x0)*t/(c.dur||1),Y=v=>y1-(y1-y0)*(v-lo)/((hi-lo)||1),f=c.kf?.[k]||[],lt=Ed.time-c.start;
 const line=Array.from({length:121},(_,i)=>{const t=c.dur*i/120;return `${X(t).toFixed(1)},${Y(Ed.val(c,k,c.start+t)).toFixed(1)}`;}).join(' ');
 const grid=[0,.5,1].map(p=>{const v=lo+(hi-lo)*p,y=Y(v).toFixed(1);return `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/><text x="${x0-4}" y="${+y+3}" text-anchor="end">${esc(edKfFmt(k,v))}</text>`;}).join('');
 return `<svg viewBox="0 0 ${w} ${h}" class="ed-curve-svg ed-kfgraph-svg" role="img" aria-label="${esc(ED_KF_NAMES[k]||k)} over the clip: across is time, up is the value">${grid}
  <text x="${x0}" y="${h-3}">${esc(edFmt(0))}</text><text x="${x1}" y="${h-3}" text-anchor="end">${esc(edFmt(c.dur))}</text>
  ${lt>=0&&lt<=c.dur?`<line class="head" x1="${X(lt).toFixed(1)}" x2="${X(lt).toFixed(1)}" y1="${y0}" y2="${y1}"/>`:''}
  <polyline points="${line}"/>${f.map((x,i)=>`<circle data-kfi="${i}"${edKeyframeNear(x,c,Ed.time)?' class="on"':''} cx="${X(x.t).toFixed(1)}" cy="${Y(x.v).toFixed(1)}" r="5"><title>${esc(edFmt(x.t))} · ${esc(edKfFmt(k,x.v))}</title></circle>`).join('')}</svg>`;}
/** Click a keyframe to go to it; drag it to change its time (to the frame, never past its neighbours) and value
 *  (Shift: the value only). Double-click the graph to add a keyframe on the curve, a keyframe to remove it.
 *  One undo step per drag. The range stays as it was when the drag started, so the point stays under the pointer. */
function edKfGraphWire(box,c,k,locked){
 let range=edKfRange(c,k);const fps=Ed.fps(),snap=t=>Math.round(t*fps)/fps,lim=ED_KF_LIMITS[k]||[-Infinity,Infinity];
 const redraw=()=>{box.innerHTML=edKfGraphSvg(c,k,range);};
 const at=e=>{const r=box.querySelector('svg').getBoundingClientRect(),x=(e.clientX-r.left)/r.width*EDG.w,y=(e.clientY-r.top)/r.height*EDG.h,[lo,hi]=range;
  return [edClamp((x-EDG.x0)/(EDG.x1-EDG.x0),0,1)*c.dur,lo+(hi-lo)*(EDG.y1-y)/(EDG.y1-EDG.y0)];};
 // the playhead follows the keyframe (not seek(): that would redraw the panel under the drag)
 const show=t=>{Ed.time=c.start+t;Ed.sync();Ed.draw();Ed.drawHead();Ed.drawTime();};
 box.onpointerdown=e=>{const h=e.target.closest('[data-kfi]'),f=c.kf?.[k];if(!h||!f)return;e.preventDefault();const i=Number(h.dataset.kfi);if(!f[i])return;
  // a second press on the same keyframe soon after removes it (the panel is redrawn between the two presses, so
  // the browser's own dblclick would not reach the same element)
  const now=performance.now(),last=edKfGraphWire.last;edKfGraphWire.last={c:c.id,k,i,at:now};
  if(!locked&&last&&last.c===c.id&&last.k===k&&last.i===i&&now-last.at<400){edKfGraphWire.last=null;edKfGraphWire.removed=now;Ed.snapshot();f.splice(i,1);if(!f.length)delete c.kf[k];if(!Object.keys(c.kf).length)delete c.kf;Ed.after(true);return;}
  if(Ed.playing)Ed.pause();// (playback would move the playhead away from the keyframe)
  show(f[i].t);redraw();if(locked)return;
  const sx=e.clientX,sy=e.clientY;let moved=false;
  // a drag is not the first press of a double-click
  const mv=ev=>{if(!moved){if(Math.hypot(ev.clientX-sx,ev.clientY-sy)<3)return;moved=true;edKfGraphWire.last=null;Ed.snapshot();}
   const [t,v]=at(ev),lo=i>0?f[i-1].t+1/fps:0,hi=i<f.length-1?f[i+1].t-1/fps:c.dur;
   f[i]={...f[i],t:ev.shiftKey?f[i].t:edClamp(snap(t),Math.max(0,lo),Math.min(c.dur,hi)),v:edClamp(Math.round(v*1000)/1000,lim[0],lim[1])};
   show(f[i].t);redraw();};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);if(moved)Ed.after(true);else Ed.drawProps();};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
 // (the double-click that just removed a keyframe arrives here too, on the redrawn graph: it adds nothing)
 box.ondblclick=e=>{const f=c.kf?.[k];if(locked||!f||e.target.closest('[data-kfi]')||performance.now()-(edKfGraphWire.removed||0)<600)return;
  const t=edClamp(snap(at(e)[0]),0,c.dur);if(f.some(x=>Math.abs(x.t-t)<1/fps))return;
  Ed.snapshot();f.push({t,v:Ed.val(c,k,c.start+t)});f.sort((a,b)=>a.t-b.t);Ed.time=c.start+t;Ed.after(true);};
}
// ---------- colour widgets ----------
function edWheelSvg(w){const x=w?.x||0,y=w?.y||0;
 return `<svg viewBox="-50 -50 100 100" class="ed-wheel-svg" role="img" aria-label="Colour wheel"><defs><radialGradient id="ewf"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
  <circle r="46" fill="url(#ewc)" style="fill:conic-gradient(red,yellow,lime,cyan,blue,magenta,red)"/>${Array.from({length:36},(_,i)=>{const a=i*10*Math.PI/180;return `<path d="M0 0 L${46*Math.cos(a)} ${-46*Math.sin(a)} A46 46 0 0 0 ${46*Math.cos(a+.18)} ${-46*Math.sin(a+.18)}Z" fill="hsl(${(i*10+0)%360} 85% 55%)"/>`;}).join('')}
  <circle r="46" fill="url(#ewf)"/><circle r="46" fill="none" stroke="rgba(0,0,0,.35)"/><line x1="-4" x2="4" stroke="#0006"/><line y1="-4" y2="4" stroke="#0006"/>
  <circle cx="${x*46}" cy="${-y*46}" r="5" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>`;}
function edGradeCurveSvg(pts,ch){const P=pts||[[0,0],[1,1]],f=edCurveFn(P),col={m:'#fff',r:'#ff5a5a',g:'#4be37a',b:'#5a8cff'}[ch];
 const line=Array.from({length:65},(_,i)=>{const x=i/64;return `${x*200},${(1-f(x))*120}`;}).join(' ');
 return `<svg viewBox="0 0 200 120" class="ed-curve-svg" role="img" aria-label="Curve">${[.25,.5,.75].map(v=>`<line x1="${v*200}" x2="${v*200}" y1="0" y2="120"/><line x1="0" x2="200" y1="${v*120}" y2="${v*120}"/>`).join('')}
  <line x1="0" y1="120" x2="200" y2="0" class="one"/><polyline points="${line}" style="stroke:${col}"/>${P.map(([x,y],i)=>`<circle data-gp="${i}" cx="${x*200}" cy="${(1-y)*120}" r="4"/>`).join('')}</svg>`;}
function edGradeCurveWire(svg,c,ch){
 const at=e=>{const r=svg.getBoundingClientRect();return [edClamp((e.clientX-r.left)/r.width,0,1),edClamp(1-(e.clientY-r.top)/r.height,0,1)];};
 const get=()=>(c.grade?.curves?.[ch]||[[0,0],[1,1]]).map(p=>[...p]);
 const put=pts=>{c.grade={...(c.grade||{}),curves:{...(c.grade?.curves||{}),[ch]:pts}};if(!edGraded(c.grade))delete c.grade;Ed.draw();const n=Ed.dom.props?.querySelector('.ed-gcurve');if(n){n.innerHTML=edGradeCurveSvg(pts,ch);edGradeCurveWire(n.querySelector('svg'),c,ch);}};
 svg.onpointerdown=e=>{e.preventDefault();Ed.snapshot();const pts=get();let i=e.target.closest('[data-gp]')?Number(e.target.closest('[data-gp]').dataset.gp):-1;
  if(i<0){const [x,y]=at(e);i=pts.findIndex(p=>p[0]>x);if(i<=0)return;pts.splice(i,0,[x,y]);put(pts);}
  const mv=ev=>{const [x,y]=at(ev),lo=i>0?pts[i-1][0]+.01:0,hi=i<pts.length-1?pts[i+1][0]-.01:1;pts[i]=[i===0?0:i===pts.length-1?1:edClamp(x,lo,hi),Math.round(y*1000)/1000];put(pts);};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);Ed.save();};window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
 svg.ondblclick=e=>{const g=e.target.closest('[data-gp]');if(!g)return;const i=Number(g.dataset.gp),pts=get();if(i===0||i===pts.length-1)return;Ed.snapshot();pts.splice(i,1);put(pts);Ed.save();};
}
