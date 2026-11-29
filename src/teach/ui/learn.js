'use strict';

const FeedVideo={
 key:'reference-learning-job',
 open(){
  if($('#feed-video'))return;
  const job=store.get(this.key,null);
  dialog(`<form id="feed-video" class="feed-video">
   <h2>Feed the brain</h2>
   <label for="feed-video-file">Reference video</label>
   <input id="feed-video-file" type="file" accept="video/*,.mkv,.mov,.avi,.webm,.m4v" required>
   <label for="feed-video-prompt">What should it learn?</label>
   <textarea id="feed-video-prompt" rows="3" maxlength="2000" minlength="3" dir="auto" placeholder="For example: Learn the motion and music." required></textarea>
   <p data-feed-status class="muted" role="status"></p>
   <div class="row"><button type="button" class="btn ghost" data-feed-close>Close</button><span class="grow"></span><button class="btn primary" type="submit">Learn</button></div>
  </form>`);
  const form=$('#feed-video'),status=$('[data-feed-status]',form),button=$('[type="submit"]',form);
  const file=$('#feed-video-file',form),prompt=$('#feed-video-prompt',form);
  const lock=on=>{button.disabled=file.disabled=prompt.disabled=on;};
  $('[data-feed-close]',form).onclick=()=>closeDialog(true);
  const follow=async id=>{
   lock(true);
   status.textContent='Learning in the background. You can close this window.';
   while(form.isConnected){
    try{
     const result=await api('/api/learn/'+encodeURIComponent(id));
     if(!form.isConnected)return;
     if(result.status==='learned'||result.status==='failed'){
      store.set(this.key,null);lock(false);
      status.textContent=result.status==='learned'
       ?(result.missing?.length?'Learned from the video. There wasn’t enough evidence for '+result.missing.join(', ')+'.':'Learned from the video.')
       :result.error||'Learning failed.';
      return;
     }
    }catch(error){if(form.isConnected){status.textContent=error.message;if(error.status===404){store.set(this.key,null);lock(false);return;}}}
    await new Promise(done=>setTimeout(done,1600));
   }
  };
  if(job)follow(job);
  form.onsubmit=async event=>{
   event.preventDefault();
   const video=file.files[0],text=prompt.value.trim();
   if(!video||text.length<3){status.textContent='Choose a video and say what to learn.';return;}
   lock(true);status.textContent='Uploading the video...';
   try{
    const encoded=btoa(String.fromCharCode(...new TextEncoder().encode(text)));
    const {id}=await api('/api/learn?'+new URLSearchParams({name:video.name}),{
     method:'POST',headers:{'content-type':'application/octet-stream','x-learning-prompt':encoded},body:video,
    });
    store.set(this.key,id);
    if(form.isConnected){form.reset();follow(id);}
    else if($('#feed-video')){closeDialog(true);this.open();}
   }catch(error){if(form.isConnected){status.textContent=error.message;lock(false);}}
  };
 },
};
