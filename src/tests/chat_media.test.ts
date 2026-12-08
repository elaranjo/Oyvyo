import {createServer} from 'node:http';
import {expect,it} from 'vitest';
import {ChatMediaRegistry} from '../main/chat_media';

it('loads only observed same-origin media and rejects redirects, foreign conversations and revoked access',async()=>{
  const paths:string[] = [];
  const server = createServer((req,res) => {
    paths.push(req.url!);
    if (req.url === '/redirect') {res.writeHead(302,{location:'/hidden'});res.end();return;}
    res.setHeader('content-type','image/png');res.end(Buffer.from([1,2,3]));
  });
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const port = (server.address() as import('net').AddressInfo).port;
    const base = 'http://127.0.0.1:'+port;
    const scope = {windowId:'window',profileId:'profile',partition:'one',conversation:[]};
    const registry = new ChatMediaRegistry();
    const refs = registry.observe(scope,base+'/course','doc',['/image','/redirect','https://other.test/foreign'].map(url =>
      ({url:new URL(url,base).href,kind:'image',description:'Timetable'})));
    expect(refs).toHaveLength(2);
    const load = (owner:typeof scope,id:string) => registry.load(owner,id,()=>true,fetch);
    expect(await load({...scope,profileId:'other'},refs[0].id)).toBeUndefined();
    expect(await load({...scope,conversation:[]},refs[0].id)).toBeUndefined();
    expect(paths).toEqual([]);
    expect((await load(scope,refs[0].id))?.bytes).toEqual(new Uint8Array([1,2,3]));
    expect(await load(scope,refs[1].id)).toBeUndefined();
    registry.revoke(scope.conversation);
    expect(await load(scope,refs[0].id)).toBeUndefined();
    expect(paths).toEqual(['/image','/redirect']);
  } finally {server.closeAllConnections();server.close();}
});
