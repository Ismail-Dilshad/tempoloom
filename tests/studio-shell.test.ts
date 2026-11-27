// The redesigned Studio page: its places and old addresses, one registry for its tools, your library and
// scenes over the server, dark design tokens, and a blue brand everywhere.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tl-shell-'));
const env={VIDEO_WORKSPACE:path.join(tmp,'ws'),TEMPOLOOM_BRAIN_DIR:path.join(tmp,'brain'),TEMPOLOOM_BRAIN_DB:path.join(tmp,'brain.db'),TEMPOLOOM_KNOWLEDGE_DIR:path.join(tmp,'know'),
 TEMPOLOOM_SETTINGS_DIR:path.join(tmp,'local'),TEMPOLOOM_STATE_FILE:path.join(tmp,'state.json'),VIDEO_OUTPUT:path.join(tmp,'out')},before={...process.env};
let closeDb:()=>void;
beforeAll(async()=>{Object.assign(process.env,env);fs.mkdirSync(env.TEMPOLOOM_KNOWLEDGE_DIR,{recursive:true});closeDb=(await import('../src/engine/brain/db.js')).closeDb;(await import('../src/engine/brain/brain.js')).sync();});
afterAll(()=>{closeDb();for(const k of Object.keys(env))before[k]===undefined?delete process.env[k]:process.env[k]=before[k];fs.rmSync(tmp,{recursive:true,force:true});});

const UI='src/teach/ui';
function tokens(){
 const css=fs.readFileSync(path.join(UI,'tokens.css'),'utf8');
 const start=css.indexOf(':root{');
 const block=css.slice(start,css.indexOf('}',start));
 const values=new Map([...block.matchAll(/--([\w-]+):\s*(#[\da-f]{6}|var\(--[\w-]+\))(?=\s*;)/gi)].map(match=>[match[1]!,match[2]!]));
 return function color(name:string,visited=new Set<string>()):string {
  const value=values.get(name);
  if(!value||visited.has(name))throw new Error(`Could not resolve color token --${name}`);
  if(value.startsWith('#'))return value;
  visited.add(name);
  return color(value.slice(6,-1),visited);
 };
}
const lum=(h:string)=>{const [r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.03928?c/12.92:((c+.055)/1.055)**2.4);return .2126*r!+.7152*g!+.0722*b!;};
const contrast=(a:string,b:string)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x!+.05)/(y!+.05);};

describe('design tokens',()=>{
 it('read well on dark surfaces',()=>{
  const color=tokens();
  for(const bg of ['bg','surface-1','surface-2','surface-3','surface-inset']){
   for(const fg of ['text','text-2','text-3','accent','bad'])expect(contrast(color(fg),color(bg)),`${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
   for(const fg of ['good','warn'])expect(contrast(color(fg),color(bg)),`${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(color('on-accent'),color('accent-fill')),'label on a filled blue button').toBeGreaterThanOrEqual(4.5);
  expect(contrast(color('on-bad'),color('bad')),'label on the destructive button').toBeGreaterThanOrEqual(4.5);
 });
 it('are the only place the new shell names colours',()=>{
  for(const f of ['shell.css','shell.js','create.js','learn.js','places.js'])expect(fs.readFileSync(path.join(UI,f),'utf8'),f).not.toMatch(/#[0-9a-fA-F]{6}\b|coral/);
  for(const f of fs.readdirSync(UI))expect(fs.readFileSync(path.join(UI,f),'utf8'),f).not.toMatch(/--coral|#f27542|#FF6B4A/i);
 });
});

describe('the icons',()=>{
 it('uses licensed Lucide icons for shared controls',()=>{
  const js=fs.readFileSync(path.join(UI,'icons.js'),'utf8');
  const icons=new Map([...js.matchAll(/^ (\w+):\["([^"]+)"/gm)].map(m=>[m[1],m[2]]));
  expect(icons.size).toBeGreaterThan(60);
  expect(icons.get('menu')).toBe('menu');
  expect(icons.get('refresh')).toBe('refresh-cw');
  expect(fs.readFileSync('assets/icons/lucide/LICENSE','utf8')).toContain('ISC');
 });
});

describe('the brand',()=>{
 it('is blue in every logo, mascot, icon and the brand profile',()=>{
  const old=/#0B3B3C|#FF6B4A|#FFF1D6|#F2DDB3|#E6CE9C|#082D2E/i;
  const walk=(d:string):string[]=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
  for(const f of [...['logo','expressions','icons','social','web'].flatMap(d=>walk(path.join('assets/brand',d))),'agent/status/states.json','config/brand.json'].filter(f=>/\.(svg|css|json|html|webmanifest)$/.test(f)))
   expect(fs.readFileSync(f,'utf8'),f).not.toMatch(old);
  const brand=JSON.parse(fs.readFileSync('config/brand.json','utf8')) as {colors:Record<string,string>};
  expect(brand.colors).toMatchObject({primary:'#0B1F4A',accent:'#4C8DFF',background:'#EAF1FF'});
 });
});

describe('the page server',()=>{
 it('serves the new files, the tools from the registry, your library and every project\'s scenes',async()=>{
  const {serve}=await import('../src/teach/server.js'),s=await serve({port:4830});
  try{
   const base=`http://127.0.0.1:${s.port}`,h={'x-teach-key':s.key};
   for(const f of ['font-ui.ttf','font-ui-ar.ttf','favicon.svg','mark.svg','tokens.css','shell.css','shell.js','create.js','places.js','icons.js'])expect((await fetch(base+'/'+f)).status,f).toBe(200);
   const page=await (await fetch(base+'/?k='+s.key)).text();
   for(const f of ['/tokens.css','/shell.css','/shell.js','/create.js','/places.js','/icons.js'])expect(page).toContain(f);
   expect(page.indexOf('/icons.js')).toBeGreaterThan(page.indexOf('/places.js')); // the icon set is drawn last, over every screen's own
   expect((await fetch(base+'/logo.svg')).headers.get('cache-control')).toBe('no-cache'); // a recoloured logo shows at once
   const {tools}=await (await fetch(base+'/api/tools',{headers:h})).json() as {tools:{id:string;name:string;group:string;icon:string;command:string;open?:string}[]};
   expect(tools.map(t=>t.id)).toEqual(expect.arrayContaining(['media-voice','media-speakers','media-match','edit-by-text','look-channel','paint-from','edit-export-timeline']));
   expect(tools.find(t=>t.id==='edit-by-text')).toMatchObject({name:'Edit by text',open:'#/tools/text'});
   expect(tools.every(t=>t.name&&t.group&&t.icon&&t.command.startsWith('pnpm'))).toBe(true);
   // Your library: added by upload, listed, served, removed.
   const {ffmpeg,run}=await import('../src/renderer/ffmpeg-encoder.js'),png=path.join(tmp,'mark.png');
   await run(ffmpeg,['-v','error','-y','-f','lavfi','-i','color=c=0x4C8DFF:s=200x120','-frames:v','1',png]);
   const up=await fetch(base+'/api/library/upload?name=storefront.png',{method:'POST',headers:h,body:fs.readFileSync(png)});
   expect(up.status).toBe(200);const {added}=await up.json() as {added:string[]};expect(added).toHaveLength(1);
   const lib=await (await fetch(base+'/api/library',{headers:h})).json() as {entries:{id:string;kind:string;name:string}[];kinds:string[]};
   expect(lib.entries[0]).toMatchObject({id:added[0],kind:'image',name:'storefront.png'});expect(lib.kinds).toContain('logo');
   const file=await fetch(base+`/api/library/${added[0]}/file`,{headers:h});expect(file.status).toBe(200);expect(file.headers.get('content-type')).toContain('image/png');
   expect((await fetch(base+'/api/library/upload?name=empty.png',{method:'POST',headers:h,body:''})).status).toBe(400);
   expect((await fetch(base+`/api/library/${added[0]}`,{method:'DELETE',headers:h})).status).toBe(200);
   expect(((await (await fetch(base+'/api/library',{headers:h})).json()) as {entries:unknown[]}).entries).toHaveLength(0);
   expect((await fetch(base+'/api/library/nope/file',{headers:h})).status).toBe(404);
   expect((await (await fetch(base+'/api/scenes',{headers:h})).json())).toEqual({scenes:[]});
   expect((await fetch(base+'/api/library',{headers:{}})).status).toBe(403);
  }finally{await s.close();}
 },60000);
});

describe('places and old addresses',()=>{
 it.skipIf(process.env.RUN_BROWSER_TESTS!=='1')('opens each old address in its new place, with the right tabs',async()=>{
  const {chromium}=await import('playwright'),{chromiumExecutable}=await import('../src/renderer/browser-path.js');
  const {serve}=await import('../src/teach/server.js'),s=await serve({port:4831});
  const browser=await chromium.launch({executablePath:chromiumExecutable(),headless:true});
  try{
   const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
   const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
   await page.goto(s.url);await page.locator('#dock-text').waitFor();
   expect(new URL(page.url()).hash).toBe('');
   expect(await page.title()).toMatch(/Make with AI · Tempoloom$/);
   const moves:[string,string,string][]=[['home','editor/make','Editor'],['studio/new','editor/make','Editor'],['studio/videos','editor/make','Editor'],['studio/gallery','editor/make','Editor'],
    ['studio/scores','brain/worked','Brain'],['studio/ideas','editor/make','Editor'],['studio/text','editor/make','Editor'],['taste','brain/taste','Brain'],['teach/add','brain/feed','Brain'],
    ['teach/library','brain/feed','Brain'],['library/references','brain/feed','Brain'],['teach/lessons','brain','Brain'],['teach/patterns','brain','Brain'],['looks','editor/make','Editor'],['scenes','editor/make','Editor'],['brain/teach','brain/feed','Brain'],['find','editor/make','Editor'],
    ['history','settings/history','Settings'],['backup','settings/backup','Settings'],['settings','settings','Settings']];
   for(const [old,now,place] of moves){
    await page.evaluate(h=>{location.hash='/'+h;},old);
    await expect.poll(()=>new URL(page.url()).hash,{message:old}).toBe('#/'+now);
    await page.waitForFunction(p=>document.title.endsWith(p+' · Tempoloom')||p==='Settings'||location.hash.startsWith('#/brain/feed')||location.hash.startsWith('#/editor/make'),place);
    const current=page.locator('.rail .navlink[aria-current=page] .lbl');
    if(place!=='Settings')expect(await current.innerText(),old).toBe(place);
    if(now.includes('/')&&!now.startsWith('learn')&&!now.startsWith('tools')&&!now.startsWith('brain'))await expect.poll(()=>page.locator('.tabs [aria-current=page]').count(),{message:old}).toBe(1);
   }
   // Tools are gone: the old address opens Make with AI, and the sidebar has no Tools.
   await page.evaluate(()=>{location.hash='/tools';});await expect.poll(()=>new URL(page.url()).hash).toBe('#/editor/make');
   expect(await page.locator('.rail .navlink .lbl').allInnerTexts()).not.toContain('Tools');
   expect(errors).toEqual([]);
  }finally{await browser.close();await s.close();}
 },60000);
});
