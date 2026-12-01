import {it,expect,vi} from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {chromiumExecutable} from '../src/renderer/browser-path.js';
import {ffmpeg,run} from '../src/renderer/ffmpeg-encoder.js';

it.skipIf(process.env.RUN_BROWSER_TESTS!=='1')('learns from a video while the editor stays open',async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tl-learn-ui-'));
 vi.stubEnv('VIDEO_WORKSPACE',path.join(temp,'workspace'));
 vi.stubEnv('TEMPOLOOM_BRAIN_DIR',path.join(temp,'brain'));
 vi.stubEnv('TEMPOLOOM_BRAIN_DB',path.join(temp,'brain.db'));
 vi.stubEnv('TEMPOLOOM_SETTINGS_DIR',path.join(temp,'settings'));
 vi.stubEnv('TEMPOLOOM_STATE_FILE',path.join(temp,'state.json'));
 const {serve}=await import('../src/teach/server.js');
 const {closeDb}=await import('../src/engine/brain/db.js');
 const clip=path.join(temp,'reference.mp4');
 await run(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=320x180:d=2:r=24','-c:v','libx264','-pix_fmt','yuv420p',clip]);
 const server=await serve({port:0});
 const browser=await chromium.launch({executablePath:chromiumExecutable(),headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(server.url);
  await page.locator('#view .editor').waitFor();
  const project=page.url();
  const open=async()=>{
   await page.getByRole('button',{name:'Main menu'}).click();
   expect(await page.getByRole('menuitem',{name:'Trash',exact:true}).count()).toBe(0);
   await page.getByRole('menuitem',{name:/Feed the brain/}).click();
   return page.getByRole('dialog',{name:'Feed the brain'});
  };
  const dialog=await open();
  expect(await page.getByRole('button',{name:'Notifications'}).count()).toBe(0);
  expect(await page.getByRole('button',{name:'Brain',exact:true}).count()).toBe(0);
  // Feed the brain puts the video on the timeline; what to learn is said in Ask AI, which opens for it
  await dialog.locator('[data-feed-file]').setInputFiles(clip);
  await dialog.getByRole('button',{name:'Add to timeline',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  const ask=page.getByLabel('Tell the AI what to do');
  await ask.fill('Learn the motion.');
  await ask.press('Enter');
  await page.locator('#panel').getByText(/Learning from .* in the background|Learned from/).first().waitFor();
  expect(page.url()).toBe(project);
  await page.locator('#view .editor').waitFor();
  await server.idle();
  const {videos}=await import('../src/engine/teach/teach.js');
  expect(videos().find(video=>video.automatic)).toMatchObject({status:'learned',topics:['motion']});
  expect(errors).toEqual([]);
 }finally{
  await browser.close();await server.close();closeDb();vi.unstubAllEnvs();
  await fs.rm(temp,{recursive:true,force:true});
 }
},60_000);
