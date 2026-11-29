import {it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({draftFromLink:vi.fn()}));
vi.mock('../src/engine/teach/teach.js',()=>({recover:()=>{},videos:()=>[],draftFromLink:mocks.draftFromLink}));
import {serve} from '../src/teach/server.js';

it('accepts reference learning through uploads only',async()=>{
 const server=await serve({port:0});
 try{
  const response=await fetch('http://127.0.0.1:'+server.port+'/api/link',{
   method:'POST',headers:{'x-teach-key':server.key,'content-type':'application/json'},
   body:JSON.stringify({url:'https://www.instagram.com/p/Example/',confirm:false}),
  });
  expect(response.status).toBe(404);
  expect(mocks.draftFromLink).not.toHaveBeenCalled();
 }finally{await server.close();}
});
