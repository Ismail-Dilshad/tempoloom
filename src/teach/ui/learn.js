'use strict';
// Feed the brain: a reference video, from a link or a file, goes onto your timeline. Then you tell the AI what to
// learn from it, in Ask AI (the drawer remembers which video it is). Links are read first (title, length, size)
// and downloaded only when you add them; they are for study and reference.

const FEED_ACCEPT='video/*,.mkv,.mov,.avi,.webm,.m4v';
const feedLength=s=>!Number.isFinite(s)||s<=0?'':s<60?`${Math.round(s)}s`:`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,'0')}`;
const feedSize=b=>!b?'':b>=1e9?`${(b/1e9).toFixed(1)} GB`:`${Math.max(1,Math.round(b/1e6))} MB`;
const feedIsLink=v=>/^https:\/\/[^\s]+\.[^\s]+/i.test(v.trim());

const FeedVideo={
 open(){
  if($('#feed-video'))return;
  if(!Ed.p)return toast('Open a project first.',true);
  dialog(`<form id="feed-video" class="dlg feed-dlg" novalidate>
   <header class="dlg-head" data-dialog-header><h2>Feed the brain</h2></header>
   <div class="dlg-body dlg-flow feed-body">
    <p class="dlg-note">Add a reference video to your timeline, then tell the AI what to learn from it in Ask AI.</p>
    <label class="feed-label" for="feed-link">Video link</label>
    <input id="feed-link" class="feed-link" type="url" inputmode="url" autocomplete="off" spellcheck="false" dir="ltr" placeholder="Paste a YouTube, TikTok, Instagram or other video link">
    <div class="feed-or" aria-hidden="true"><span>or</span></div>
    <div class="feed-drop" data-feed-drop>
     ${pillButton('Upload a video','data-feed-pick',{icon:I.add,accent:true})}
     <span>or drop a video file here</span>
     <input type="file" accept="${FEED_ACCEPT}" data-feed-file hidden>
    </div>
    <div class="feed-preview" data-feed-preview hidden>
     <div class="feed-thumb" data-feed-thumb></div>
     <div class="feed-meta"><b dir="auto" data-feed-title></b><span data-feed-facts></span><small data-feed-note></small></div>
     <button type="button" class="iconbtn sm feed-clear" data-feed-clear aria-label="Remove this video" data-tooltip="Remove">${I.x}</button>
    </div>
    <label class="dlg-row feed-choice" data-feed-choice hidden><span>Video in this post</span><select data-feed-item aria-label="Video in this post"></select></label>
    <p class="dlg-note" data-feed-status role="status"></p>
   </div>
   <footer class="dlg-foot"><button type="button" class="dlg-btn ghost" data-no>Cancel</button><button class="dlg-btn primary" type="submit" disabled>Add to timeline</button></footer>
  </form>`);
  const form=$('#feed-video'),q=s=>form.querySelector(s);
  const linkInput=q('#feed-link'),fileInput=q('[data-feed-file]'),drop=q('[data-feed-drop]'),preview=q('[data-feed-preview]');
  const status=q('[data-feed-status]'),add=q('[type=submit]'),choice=q('[data-feed-choice]'),itemSelect=q('[data-feed-item]');
  let source=null,asked=0,objectUrl=null,busy=false;
  const say=(text,bad=false)=>{status.textContent=text||'';status.classList.toggle('dlg-warn',bad);};
  const ready=()=>{add.disabled=busy||!source;};
  const clearPreview=()=>{source=null;preview.hidden=true;choice.hidden=true;q('[data-feed-thumb]').replaceChildren();if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}ready();};
  const show=({title,facts,note,thumb})=>{
   q('[data-feed-title]').textContent=title;q('[data-feed-facts]').textContent=facts.filter(Boolean).join(' · ');q('[data-feed-note]').textContent=note;
   q('[data-feed-thumb]').replaceChildren(...(thumb?[thumb]:[]));preview.hidden=false;ready();
  };
  // A link: read what it holds (no download yet). Only the latest request counts.
  const readLink=async()=>{
   const url=linkInput.value.trim();if(!feedIsLink(url)){if(source?.kind==='link')clearPreview();say(url?'Paste a full https:// link.':'');return;}
   if(source?.kind==='link'&&source.url===url)return;
   const ticket=++asked;clearPreview();say('Reading the link…');
   try{
    const info=await api('/api/learn/link',{method:'POST',body:JSON.stringify({url})});
    if(ticket!==asked||!form.isConnected)return;
    fileInput.value='';
    const pick=entry=>{
     source={kind:'link',url,item:entry.item??undefined,id:entry.id,title:entry.title};
     const img=entry.thumbnail?Object.assign(document.createElement('img'),{src:entry.thumbnail,alt:'',referrerPolicy:'no-referrer'}):null;
     show({title:entry.title,facts:[entry.creator,entry.site,feedLength(entry.duration),entry.approxMB?`about ${entry.approxMB} MB`:''],note:'For study and reference',thumb:img});
    };
    if(info.choices.length){
     itemSelect.innerHTML=info.choices.map((c,i)=>`<option value="${i}">${esc(`${i+1}. ${c.title}${c.duration?` (${feedLength(c.duration)})`:''}`)}</option>`).join('');
     itemSelect.onchange=()=>pick(info.choices[Number(itemSelect.value)]);
     choice.hidden=false;
    }
    pick(info.choices[0]??info);say('');
   }catch(error){if(ticket===asked&&form.isConnected){clearPreview();say(error.message,true);}}
  };
  let timer=0;
  linkInput.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(readLink,600);});
  linkInput.addEventListener('paste',()=>{clearTimeout(timer);setTimeout(readLink,0);});
  linkInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(timer);if(source)form.requestSubmit();else readLink();}});
  // A file: a short look at it right here (its first frame, length and size).
  const useFile=file=>{
   if(!file)return;
   if(!/^video\//.test(file.type)&&!/\.(mkv|mov|avi|webm|m4v|mp4)$/i.test(file.name)){say('Choose a video file.',true);return;}
   asked++;linkInput.value='';clearPreview();say('');
   objectUrl=URL.createObjectURL(file);
   const video=Object.assign(document.createElement('video'),{src:objectUrl,muted:true,preload:'metadata',playsInline:true});
   source={kind:'file',file,title:file.name};
   const facts=()=>[feedLength(video.duration),feedSize(file.size)];
   show({title:file.name,facts:facts(),note:'From this computer',thumb:video});
   video.addEventListener('loadedmetadata',()=>{q('[data-feed-facts]').textContent=facts().filter(Boolean).join(' · ');video.currentTime=Math.min(1,(video.duration||0)/3);},{once:true});
  };
  q('[data-feed-pick]').onclick=()=>fileInput.click();
  fileInput.onchange=()=>useFile(fileInput.files[0]);
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');useFile(e.dataTransfer.files[0]);});
  q('[data-feed-clear]').onclick=()=>{asked++;linkInput.value='';fileInput.value='';clearPreview();say('');linkInput.focus();};
  q('[data-no]').onclick=()=>closeDialog();
  form.onsubmit=async e=>{
   e.preventDefault();if(!source||busy)return;
   busy=true;ready();const label=add.textContent;
   const lock=on=>{linkInput.disabled=on;q('[data-feed-pick]').disabled=on;q('[data-feed-clear]').disabled=on;itemSelect.disabled=on;};
   lock(true);
   try{
    let file=source.file;
    if(source.kind==='link'){
     add.textContent='Downloading…';say('Downloading the video. This can take a minute.');
     let job=await api('/api/learn/link/fetch',{method:'POST',body:JSON.stringify({url:source.url,...(source.item?{item:source.item}:{}),...(source.id?{id:source.id}:{})})});
     while(job.state==='running'){await new Promise(r=>setTimeout(r,1000));if(!form.isConnected)return;job=await api('/api/learn/link/fetch/'+job.id);}
     if(job.state==='failed')throw new Error(job.error||'The video could not be downloaded');
     const r=await fetch(withKey(`/api/learn/link/fetch/${job.id}/file`));
     if(!r.ok)throw new Error('The downloaded video could not be read');
     const blob=await r.blob();file=new File([blob],job.name,{type:blob.type||'video/mp4'});
    }
    add.textContent='Adding…';say('Adding it to your timeline…');
    const project=Ed.p;if(!project)throw new Error('Open a project first.');
    const [media]=await Ed.importFiles([file]);if(!media)throw new Error('The video could not be added');
    Ed.add(media.id);Ed.flush();
    edAiSetReference(project.id,{mediaId:media.id,name:media.name,...(source.kind==='link'?{url:source.url}:{})});
    closeDialog(true);
    toast('Added to the timeline. Tell the AI what to learn from it.');
    edAiOpenForReference();
   }catch(error){if(form.isConnected){say(error.message,true);add.textContent=label;busy=false;lock(false);ready();}}
  };
  linkInput.focus();
 },
};
