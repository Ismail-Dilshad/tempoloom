// Feed the brain from a link: preview the video first (title, length, size), then download it, as a job, only when
// you choose to add it. The file is a study reference: it goes onto your timeline, and you ask the AI to learn from it.
// Links go through Agent Reach (src/reach): yt-dlp for YouTube, Instagram, TikTok, X, Facebook, Pinterest, Vimeo and most
// video sites, with your saved logins, and OpenCLI through the logged-in browser when yt-dlp is blocked.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';

export const linkRequest=z.strictObject({url:z.url({protocol:/^https$/,normalize:true}).max(2000)});
export const fetchRequest=z.strictObject({url:linkRequest.shape.url,item:z.number().int().min(1).max(100).optional(),id:z.string().min(1).max(200).optional()});

type Info={id:string;item?:number;title:string;creator:string|null;page:string|null;site:string|null;duration:number|null;approxMB:number|null;thumbnail:string|null};
type Backend={
 info:(url:string,o?:{item?:number;expectedId?:string})=>Promise<Info&{choices:Info[]}>;
 download:(url:string,o:{item?:number;expectedId?:string})=>Promise<{video:string;title?:string}>;
};
type Summary={site?:string;title?:string|null;author?:string|null;duration?:unknown;approxMB?:unknown;page?:string|null};
const real:Backend={
 // yt-dlp reads the link (with a thumbnail); when it cannot, Reach's own preview, so the download can still try OpenCLI.
 info:async(url,o={})=>{
  try{return await (await import('../engine/sourcing/reference-video.js')).referenceInfo(url,o);}
  catch(error){
   const {classify}=await import('../reach/result.js');if(classify(error).code==='BAD_INPUT')throw error;
   const {download}=await import('../reach/manage.js');
   const summary=await download(url,{confirm:false}).catch(()=>{throw error;}) as Summary;
   const info={id:'',title:summary.title||`Video from ${summary.site??'this link'}`,creator:summary.author??null,page:summary.page??url,site:summary.site??null,
    duration:typeof summary.duration==='number'?summary.duration:null,approxMB:typeof summary.approxMB==='number'?summary.approxMB:null,thumbnail:null};
   return {...info,choices:[]};
  }
 },
 download:async(url,o)=>{
  const {download}=await import('../reach/manage.js');
  const result=await download(url,{confirm:true,...(o.item?{item:o.item}:{})}) as {video?:string;title?:string|null};
  if(!result.video)throw new Error('Nothing was downloaded');
  return {video:result.video,...(result.title?{title:result.title}:{})};
 },
};
let backend=real;
/** Tests swap the downloader for a stub; nothing in them reaches the network. */
export const useLinkBackend=(next?:Backend)=>{backend=next??real;};

const clean=(i:Info)=>({id:i.id,item:i.item??null,title:i.title||'Video',creator:i.creator,site:i.site,page:i.page,duration:i.duration,approxMB:i.approxMB,thumbnail:i.thumbnail});
/** What the link holds, without downloading it. A post with several videos lists them to choose from. */
export async function linkInfo(input:unknown){
 const {url}=linkRequest.parse(input);
 const info=await backend.info(url);
 return {...clean(info),choices:info.choices.length>1?info.choices.map(clean):[]};
}

type Job={id:string;state:'running'|'done'|'failed';name:string;file?:string;bytes?:number;error?:string;updated:number};
const jobs=new Map<string,Job>();
const view=({file:_file,...job}:Job)=>job;
const safeName=(title:string,ext:string)=>(title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80)||'Reference')+ext;
/** Downloads the chosen video in the background; the page asks how it is going, then takes the file. */
export function startLinkFetch(input:unknown){
 const request=fetchRequest.parse(input),now=Date.now();
 for(const [id,job] of jobs)if(now-job.updated>60*60_000)jobs.delete(id);
 const job:Job={id:randomUUID(),state:'running',name:'Reference.mp4',updated:now};
 jobs.set(job.id,job);
 backend.download(request.url,{...(request.item?{item:request.item}:{}),...(request.id?{expectedId:request.id}:{})})
  .then(result=>{
   const ext=path.extname(result.video).toLowerCase().match(/^\.[a-z0-9]{2,5}$/)?.[0]??'.mp4';
   Object.assign(job,{state:'done',file:result.video,bytes:fs.statSync(result.video).size,name:safeName(result.title??path.basename(result.video,ext),ext)});
  })
  .catch(async(error:Error)=>{Object.assign(job,{state:'failed',error:await linkError(error)});})
  .finally(()=>{job.updated=Date.now();});
 return view(job);
}
/** What went wrong, in words, with what to do next (log in once, wait, set up). */
export async function linkError(error:unknown){
 const {classify}=await import('../reach/result.js'),e=classify(error);
 const first=e.message.split('\n')[0]!.replace(/^ERROR:\s*/,'').slice(0,240);
 const said:Record<string,string>={NEED_LOGIN:'This site needs you to be logged in.',PLATFORM_BLOCKED:'The site asked for a human check.',RATE_LIMITED:'The site is limiting requests. Try again in a few minutes.',
  NOT_FOUND:'No video could be found at this link. It may be private, removed, or not a video page.',NEED_SETUP:'Links need yt-dlp on this computer.'};
 return [said[e.code]??first,e.hint].filter(Boolean).join(' ');
}
export function linkFetch(id:string){
 const job=jobs.get(z.uuid().parse(id));
 if(!job)throw Object.assign(new Error('This download is gone: Tempoloom was restarted. Add the link again.'),{status:404});
 return view(job);
}
/** The downloaded file, once the job is done. */
export function linkFetchFile(id:string){
 const job=jobs.get(z.uuid().parse(id));
 if(!job?.file||job.state!=='done')throw Object.assign(new Error('The video is not ready'),{status:409});
 return {file:job.file,name:job.name};
}
