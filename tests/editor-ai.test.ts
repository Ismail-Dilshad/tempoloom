import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';

let tmp='';
beforeEach(()=>{
 tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tl-editor-ai-'));
 vi.stubEnv('VIDEO_WORKSPACE',path.join(tmp,'workspace'));
 vi.stubEnv('TEMPOLOOM_SETTINGS_DIR',path.join(tmp,'settings'));
 vi.stubEnv('TEMPOLOOM_ENV_FILE',path.join(tmp,'.env'));
});
afterEach(()=>{vi.unstubAllEnvs();fs.rmSync(tmp,{recursive:true,force:true});});

// One project for the user, the editor's AI and agents: an agent starts it, brings a picture into Media,
// and one prompt makes an editable motion video that uses the picture, as one revision.
it('makes an editable video from a prompt and the pictures in Media, with no model',async()=>{
 const Editor=await import('../src/editor/shared-projects.js');
 const {importSharedMedia}=await import('../src/editor/shared-import.js');
 const {runEditorAi}=await import('../src/editor/editor-ai.js');
 const made=Editor.createSharedProject({name:'Spring sale'});
 expect(made.revision).toBe(0);
 const picture=path.join(tmp,'product.png');
 fs.writeFileSync(picture,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64'));
 const imported=await importSharedMedia({projectId:made.id,base:0,path:picture});
 expect(imported).toMatchObject({revision:1,media:{type:'image',name:'product.png'}});
 // The file lives in the project's store, so it can be read back without any project bundle.
 expect(Editor.projectFile(made.id,'media',imported.mediaId).path).toBeTruthy();

 const result=await runEditorAi({projectId:made.id,base:1,prompt:'Spring sale starts Monday. Everything is 30 percent off.'});
 expect(result.revision).toBe(2);
 expect(result.usedModel).toBeNull();
 const {project}=Editor.inspectProject(made.id);
 const composition=project.clips.find(clip=>clip.nest) as {nest:{clips:{title?:{layers:{type:string;text?:string}[]}}[]}}|undefined;
 expect(composition).toBeTruthy();
 // The words stay words: editable text layers, not pixels.
 const words=composition!.nest.clips.flatMap(clip=>clip.title?.layers??[]).filter(layer=>layer.type==='text').map(layer=>layer.text).join(' ');
 expect(words).toContain('Spring sale');
 expect(JSON.stringify(project)).toContain(imported.mediaId);

 // A stale base is refused instead of overwriting newer work.
 await expect(runEditorAi({projectId:made.id,base:1,prompt:'Make it shorter please'})).rejects.toThrow(/changed/);
});

it('commits a timeline only when every file it uses is in the store',async()=>{
 const Editor=await import('../src/editor/shared-projects.js');
 const made=Editor.createSharedProject({name:'Linked'});
 const {id:_id,revision:_revision,...data}=Editor.inspectProject(made.id);
 const withMedia={...data,media:[{id:'clip0001',name:'a.mp4',type:'video',mime:'video/mp4',dur:3}]};
 expect(()=>Editor.commitManifest(made.id,0,withMedia)).toThrow(/Upload these files first: clip0001/);
 const target=Editor.prepareFile(made.id,'media','clip0001','.mp4');
 fs.writeFileSync(target.temp,Buffer.from('not really a video'));target.commit();
 expect(Editor.commitManifest(made.id,0,withMedia).revision).toBe(1);
 expect(()=>Editor.commitManifest(made.id,0,withMedia)).toThrow(/revision 1/);
});

// A request runs as a job on the server, so a page that reloads while the AI works picks the answer up afterwards.
it('runs a request as a job that a reloaded page can read back',async()=>{
 const Editor=await import('../src/editor/shared-projects.js');
 const {startEditorAiJob,getEditorAiJob}=await import('../src/editor/editor-ai.js');
 const made=Editor.createSharedProject({name:'Reloaded'});
 const job=startEditorAiJob({projectId:made.id,base:0,prompt:'A short welcome. Thanks for watching.'});
 expect(job.state).toBe('running');
 expect(()=>startEditorAiJob({projectId:made.id,base:0,prompt:'Something else'})).toThrow(/already working/);
 await expect.poll(()=>getEditorAiJob(job.id).state).toBe('done');
 expect(getEditorAiJob(job.id).result).toMatchObject({revision:1});
 expect(Editor.inspectProject(made.id).revision).toBe(1);
 expect(()=>getEditorAiJob(crypto.randomUUID())).toThrow(/restarted/);
});
