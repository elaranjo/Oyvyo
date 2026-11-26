import {expect,it,vi} from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {NativeExportCapture} from '../tools/native_export_capture';
import {AgentShutdownBarrier} from '../main/agent_shutdown_barrier';
import {saveVerifiedNativePage} from '../tools/native_page_delivery';
const owner={profileId:'export-profile',partition:'persist:profile-export-profile',windowId:'window-export'};
const deferred=<T=void>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};};
async function fixture(run:(root:string,dest:string)=>Promise<void>){const root=await fs.mkdtemp(path.join(os.tmpdir(),'oyvyo-owned-export-'));try{await run(root,path.join(root,'selected.html'));}finally{await fs.rm(root,{recursive:true,force:true});}}
const html=Buffer.from('<!doctype html><html><body>Public owned export 37</body></html>');

it.each(['abort','deadline','context'])('retains real staging and cleanup ownership until late native capture settles (%s)',mode=>fixture(async(root,dest)=>{
 const barrier=new AgentShutdownBarrier(),gate=new NativeExportCapture(barrier),target={},controller=new AbortController(),captured=deferred(),release=deferred();let valid=true,source='';
 await fs.writeFile(dest,'ORIGINAL');vi.useFakeTimers();
 try{
  const pending=gate.run(target,owner,async lease=>{lease.beginNative();return saveVerifiedNativePage(dest,'HTMLOnly',async file=>{source=file;captured.resolve();await release.promise;expect((await fs.stat(path.dirname(file))).isDirectory()).toBe(true);await fs.writeFile(file,html);},lease.current);},()=>valid,controller.signal,100);
  await captured.promise;
  if(mode==='abort')controller.abort();else if(mode==='deadline')await vi.advanceTimersByTimeAsync(101);else{valid=false;await vi.advanceTimersByTimeAsync(51);}
  expect(await pending).toEqual({status:'retired',pending:true});expect(gate.isPending(target)).toBe(true);expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect((await fs.stat(path.dirname(source))).isDirectory()).toBe(true);
  let successorCalls=0;expect(await gate.run(target,owner,async()=>{successorCalls++;return 'wrong';},()=>true)).toEqual({status:'unavailable'});expect(successorCalls).toBe(0);
  release.resolve();await gate.whenIdle(target);expect(gate.isPending(target)).toBe(false);expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);expect(vi.getTimerCount()).toBe(0);
 }finally{controller.abort();release.resolve();await gate.whenIdle(target);vi.useRealTimers();}
}));
it('does not charge the native deadline while the user is choosing a destination',async()=>{
 vi.useFakeTimers();const gate=new NativeExportCapture(new AgentShutdownBarrier()),target={},picker=deferred(),native=deferred(),entered=deferred();let returned=false;
 try{
  const pending=gate.run(target,owner,async lease=>{entered.resolve();await picker.promise;lease.beginNative();await native.promise;return 'bytes';},()=>true,undefined,100);void pending.then(()=>{returned=true;});await entered.promise;
  await vi.advanceTimersByTimeAsync(60001);expect(returned).toBe(false);expect(gate.isPending(target)).toBe(true);
  picker.resolve();await vi.advanceTimersByTimeAsync(101);expect(await pending).toEqual({status:'retired',pending:true});native.resolve();await gate.whenIdle(target);expect(vi.getTimerCount()).toBe(0);
 }finally{picker.resolve();native.resolve();await gate.whenIdle(target);vi.useRealTimers();}
});
it('keeps teardown and replacement behind both native work and registered cleanup',async()=>{
 vi.useFakeTimers();const barrier=new AgentShutdownBarrier(),gate=new NativeExportCapture(barrier),target={},native=deferred(),cleanup=deferred(),entered=deferred();let tornDown=false;
 try{
  const pending=gate.run(target,owner,async lease=>{lease.beginNative();lease.onRetire(()=>cleanup.promise);entered.resolve();await native.promise;return 'old';},()=>true,undefined,100);await entered.promise;await vi.advanceTimersByTimeAsync(101);expect((await pending).status).toBe('retired');
  const drain=barrier.runAfterScopeDrain(owner,async()=>{tornDown=true;},1000);native.resolve();await vi.advanceTimersByTimeAsync(1);expect(tornDown).toBe(false);expect(gate.isPending(target)).toBe(true);
  cleanup.resolve();await gate.whenIdle(target);await drain;expect(tornDown).toBe(true);expect(vi.getTimerCount()).toBe(0);
 }finally{native.resolve();cleanup.resolve();await gate.whenIdle(target);vi.useRealTimers();}
});
it('scoped teardown sees the selected file intact and the private staging already removed',()=>fixture(async(root,dest)=>{
 const barrier=new AgentShutdownBarrier(),gate=new NativeExportCapture(barrier),target={},entered=deferred(),native=deferred();let tornDown=false;
 await fs.writeFile(dest,'ORIGINAL');
 const pending=gate.run(target,owner,async lease=>{lease.beginNative();return saveVerifiedNativePage(dest,'HTMLOnly',async file=>{entered.resolve();await native.promise;await fs.writeFile(file,html);},lease.current);},()=>true);
 try{
  await entered.promise;const drain=barrier.runAfterScopeDrain(owner,async()=>{expect(await fs.readdir(root)).toEqual(['selected.html']);expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');tornDown=true;},1000);
  expect((await pending).status).toBe('retired');expect(tornDown).toBe(false);native.resolve();await drain;expect(tornDown).toBe(true);
 }finally{native.resolve();await gate.whenIdle(target);}
}));
it('a failed drain does not invoke teardown or falsely free an unresolved native owner',async()=>{
 vi.useFakeTimers();const barrier=new AgentShutdownBarrier(),gate=new NativeExportCapture(barrier),target={},entered=deferred(),native=deferred();let tornDown=0;
 try{
  const pending=gate.run(target,owner,async lease=>{lease.beginNative();entered.resolve();await native.promise;return 'old';},()=>true);await entered.promise;
  const drain=barrier.runAfterDrain(async()=>{tornDown++;},10),rejected=expect(drain).rejects.toThrow('Agent shutdown drain timed out');await vi.advanceTimersByTimeAsync(11);await rejected;
  expect((await pending).status).toBe('retired');expect(tornDown).toBe(0);expect(gate.isPending(target)).toBe(true);
  native.resolve();await gate.whenIdle(target);await barrier.runAfterDrain(async()=>{tornDown++;});expect(tornDown).toBe(1);expect(vi.getTimerCount()).toBe(0);
 }finally{native.resolve();await gate.whenIdle(target);vi.useRealTimers();}
});
it('draining one owner does not retire another owner or accept a new capture in the drained scope',async()=>{
 const barrier=new AgentShutdownBarrier(),gate=new NativeExportCapture(barrier),a={},b={},native=deferred(),entered=deferred();
 const pending=gate.run(a,owner,async lease=>{lease.beginNative();entered.resolve();await native.promise;return 'a';},()=>true);await entered.promise;
 const drain=barrier.runAfterScopeDrain(owner,async()=>undefined,1000);
 try{
  expect((await pending).status).toBe('retired');expect(await gate.run({},owner,async()=> 'forbidden',()=>true)).toEqual({status:'unavailable'});
  expect(await gate.run(b,{...owner,profileId:'other-profile',partition:'persist:profile-other-profile'},async lease=>{lease.beginNative();return 'b';},()=>true)).toEqual({status:'completed',value:'b'});
 }finally{native.resolve();await drain;}
});
it('bounds a stalled source predicate before opening any dialog or native work',async()=>{
 vi.useFakeTimers();const gate=new NativeExportCapture(new AgentShutdownBarrier()),target={},operation=vi.fn(async()=> 'wrong');
 try{const pending=gate.run(target,owner,operation,()=>new Promise(()=>undefined));await vi.advanceTimersByTimeAsync(3001);expect(await pending).toEqual({status:'retired',pending:false});expect(operation).not.toHaveBeenCalled();await gate.whenIdle(target);expect(vi.getTimerCount()).toBe(0);}finally{vi.useRealTimers();}
});
it.each(['aborted','owner','deadline'])('rejects invalid %s admission before taking native ownership',async kind=>{
 const gate=new NativeExportCapture(new AgentShutdownBarrier()),target={},controller=new AbortController(),operation=vi.fn(async()=> 'wrong');if(kind==='aborted')controller.abort();
 expect(await gate.run(target,kind==='owner'?{...owner,profileId:''}:owner,operation,()=>true,controller.signal,kind==='deadline'?30001:100)).toEqual({status:'unavailable'});expect(operation).not.toHaveBeenCalled();expect(gate.isPending(target)).toBe(false);
});

it('does not start a clipboard effect after cancellation between the async check and native dispatch', async () => {
  const { copyVerifiedNativeUrl } = await import('../tools/native_clipboard_delivery.js');
  const capture = new NativeExportCapture(new AgentShutdownBarrier()), controller = new AbortController(), target = {};
  const clipboard = { writeText: vi.fn(), readText: vi.fn(() => '') };
  await capture.run(target, owner, lease => copyVerifiedNativeUrl('https://public.test/', clipboard,
    () => { queueMicrotask(() => controller.abort()); return true; }, 'public', () => lease.assertCurrent()), () => true, controller.signal);
  await capture.whenIdle(target);
  expect(clipboard.writeText).not.toHaveBeenCalled(); expect(clipboard.readText).not.toHaveBeenCalled(); expect(capture.isPending(target)).toBe(false);
});
