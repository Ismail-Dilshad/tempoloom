// Agents bring a file on this computer into a shared project's Media, as the editor's Import does. The file is
// copied into the project's file store; the timeline is unchanged until an edit places it (addMedia).
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {probe} from '../renderer/ffmpeg-encoder.js';
import {commitManifest,inspectProject,prepareFile,projectId,revision} from './shared-projects.js';

export const importMediaRequest=z.strictObject({
 projectId,base:revision,
 path:z.string().min(1).max(4096),
 name:z.string().trim().min(1).max(256).optional(),
});
const TYPES:Record<string,[type:'video'|'audio'|'image',mime:string]>={
 '.mp4':['video','video/mp4'],'.m4v':['video','video/mp4'],'.mov':['video','video/quicktime'],'.webm':['video','video/webm'],'.mkv':['video','video/x-matroska'],
 '.mp3':['audio','audio/mpeg'],'.wav':['audio','audio/wav'],'.m4a':['audio','audio/mp4'],'.aac':['audio','audio/aac'],'.ogg':['audio','audio/ogg'],
 '.png':['image','image/png'],'.jpg':['image','image/jpeg'],'.jpeg':['image','image/jpeg'],'.webp':['image','image/webp'],'.gif':['image','image/gif'],
};

export async function importSharedMedia(input:unknown){
 const request=importMediaRequest.parse(input),file=path.resolve(request.path);
 if(!fs.statSync(file,{throwIfNoEntry:false})?.isFile())throw new Error('No file at '+request.path);
 const ext=path.extname(file).toLowerCase(),kind=TYPES[ext];
 if(!kind)throw new Error('Choose a video, audio or image file ('+Object.keys(TYPES).join(' ')+')');
 const [type,mime]=kind;
 let dur=5,w=0,h=0;
 if(type!=='image'){
  const info=await probe(file) as {format?:{duration?:string};streams?:{codec_type:string;width?:number;height?:number;duration?:string}[]};
  dur=Number(info.format?.duration??info.streams?.[0]?.duration);
  const video=info.streams?.find(s=>s.codec_type==='video');w=video?.width??0;h=video?.height??0;
  if(!(dur>0))throw new Error('Could not read how long '+path.basename(file)+' is');
 }
 const {id:_id,revision:current,...data}=inspectProject(request.projectId);
 if(current!==request.base)throw new Error(`Project is now at revision ${current}. Read it again before importing.`);
 const mediaId=randomUUID().replace(/-/g,'').slice(0,8),target=prepareFile(request.projectId,'media',mediaId,ext);
 try{fs.copyFileSync(file,target.temp);target.commit();}catch(error){target.discard();throw error;}
 const asset={id:mediaId,name:request.name??path.basename(file),type,mime,dur,w,h};
 const result=commitManifest(request.projectId,request.base,{...data,media:[asset,...data.media]});
 return {...result,mediaId,media:asset};
}
