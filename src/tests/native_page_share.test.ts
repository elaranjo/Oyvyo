import {expect,it,vi} from 'vitest';
import {nativePageShareAvailable,openNativePageShare,type NativePageShareMenu} from '../tools/native_page_share';
import {NativeExportCapture} from '../tools/native_export_capture';
import {AgentShutdownBarrier} from '../main/agent_shutdown_barrier';
const url='https://public.test/article',owner={},scope={profileId:'share-profile',partition:'persist:profile-share-profile',windowId:'share-window'};
function setup(){
 const barrier=new AgentShutdownBarrier(),capture=new NativeExportCapture(barrier),target={};let live=true,callback:(()=>void)|undefined;
 const menu={popup:vi.fn((options:{window:object;callback:()=>void})=>{expect(options.window).toBe(owner);callback=options.callback;}),closePopup:vi.fn((window:object)=>{expect(window).toBe(owner);})};
 const create=vi.fn((selectedUrl:string)=>{expect(selectedUrl).toBe(url);return menu;});
 const run=()=>capture.run(target,scope,lease=>openNativePageShare(url,owner,create,lease),()=>live);
 return {barrier,capture,target,menu,create,run,retire:()=>{live=false;},dismiss:()=>{expect(callback).toBeTypeOf('function');callback!();}};
}
it.each(['win32','linux','freebsd'])('withholds native share on %s without pretending platform delivery',platform=>{expect(nativePageShareAvailable(platform,()=>{})).toBe(false);});
it('requires an actual macOS constructor',()=>{expect(nativePageShareAvailable('darwin',undefined)).toBe(false);expect(nativePageShareAvailable('darwin',()=>{})).toBe(true);});
it('shares only the exact source URL through the owner menu and never confirms delivery on closure',async()=>{
 const f=setup();const pending=f.run();await vi.waitFor(()=>expect(f.menu.popup).toHaveBeenCalledOnce());expect(f.create).toHaveBeenCalledExactlyOnceWith(url);f.dismiss();
 expect(await pending).toEqual({status:'completed',value:{state:'closed_unconfirmed',menuOpened:true,menuClosed:true,deliveryConfirmed:false}});expect(f.menu.closePopup).not.toHaveBeenCalled();await f.capture.whenIdle(f.target);
});
it('does not time a human menu interaction as native work',async()=>{
 let dismiss!:()=>void;const beginNative=vi.fn(),controller=new AbortController();const lease={signal:controller.signal,current:async()=>true,assertCurrent:()=>{},onRetire:vi.fn(),beginNative};
 const menu={popup:(o:{callback:()=>void})=>{dismiss=o.callback;},closePopup:()=>{}};
 const pending=openNativePageShare(url,owner,()=>menu,lease);await vi.waitFor(()=>expect(dismiss).toBeTypeOf('function'));expect(beginNative).not.toHaveBeenCalled();dismiss();expect((await pending).deliveryConfirmed).toBe(false);
});
it.each(['file:///private/page','data:text/plain,private','', 'https://public.test/\nprivate','https://public.test/'+'x'.repeat(8192),
 'https://user:password@private.test/article','https://private.test/article?access_token=SYNTHETIC_SHARE_TOKEN_488','https://redacted.invalid/private'])('does not construct a menu for unsupported source %s',async invalid=>{
 const f=setup();const result=await f.capture.run(f.target,scope,lease=>openNativePageShare(invalid,owner,f.create,lease),()=>true);expect(result).toMatchObject({status:'completed',value:{state:'context_changed',menuOpened:false,deliveryConfirmed:false}});expect(f.create).not.toHaveBeenCalled();
});
it('keeps native ownership after source invalidation until the menu callback settles',async()=>{
 const f=setup();const pending=f.run();try{
  await vi.waitFor(()=>expect(f.menu.popup).toHaveBeenCalledOnce());f.retire();await vi.waitFor(()=>expect(f.menu.closePopup).toHaveBeenCalledOnce());expect(await pending).toEqual({status:'retired',pending:true});
  expect(await f.run()).toEqual({status:'unavailable'});expect(f.menu.popup).toHaveBeenCalledOnce();expect(f.capture.isPending(f.target)).toBe(true);
 }finally{f.dismiss();await f.capture.whenIdle(f.target);}
 expect(f.capture.isPending(f.target)).toBe(false);
});
it('scoped shutdown waits for actual menu closure and refuses teardown on a failed drain',async()=>{
 const f=setup();const pending=f.run();await vi.waitFor(()=>expect(f.menu.popup).toHaveBeenCalledOnce());let destroyed=false;
 try{
  await expect(f.barrier.runAfterScopeDrain(scope,async()=>{destroyed=true;},5)).rejects.toThrow();expect(destroyed).toBe(false);expect(await pending).toEqual({status:'retired',pending:true});expect(f.menu.closePopup).toHaveBeenCalledOnce();
 }finally{f.dismiss();await f.capture.whenIdle(f.target);}
 await f.barrier.runAfterScopeDrain(scope,async()=>{destroyed=true;},100);expect(destroyed).toBe(true);
});
it('contains constructor errors without leaking raw source or native details',async()=>{
 const f=setup();const result=await f.capture.run(f.target,scope,lease=>openNativePageShare(url,owner,()=>{throw new Error('PRIVATE NATIVE FAILURE');},lease),()=>true);
 expect(result).toEqual({status:'completed',value:{state:'unavailable',menuOpened:false,menuClosed:false,deliveryConfirmed:false}});
});
it('does not consider popup/close exceptions proof of closure or release its owner',async()=>{
 const f=setup();f.menu.popup.mockImplementation(options=>{f.dismiss=options.callback;throw new Error('PRIVATE');});f.menu.closePopup.mockImplementation(()=>{throw new Error('PRIVATE');});
 const pending=f.run();try{
  await vi.waitFor(()=>expect(f.menu.popup).toHaveBeenCalledOnce());expect(f.capture.isPending(f.target)).toBe(true);f.retire();await vi.waitFor(()=>expect(f.menu.closePopup).toHaveBeenCalledOnce());expect(await pending).toEqual({status:'retired',pending:true});expect(f.capture.isPending(f.target)).toBe(true);
 }finally{f.dismiss();await f.capture.whenIdle(f.target);}
});
it('rejects malformed adapters before opening any popup',async()=>{
 const f=setup();expect(await f.capture.run(f.target,scope,lease=>openNativePageShare(url,owner,()=>({popup:()=>{}}as unknown as NativePageShareMenu),lease),()=>true)).toMatchObject({status:'completed',value:{state:'unavailable',deliveryConfirmed:false}});
});
it.each(['construct','popup','receipt'] as const)('rechecks native share %s after the asynchronous source read yields',async phase=>{
 for(const reason of ['retired','aborted','source']as const){
  let reads=0,retired=false,source=true;const abort=new AbortController(),boundary={construct:1,popup:2,receipt:3}[phase];
  const assertBeforeDispatch=()=>{if(!source)throw new Error('PRIVATE SOURCE CHANGED');};
  const lease={signal:abort.signal,current:async()=>{if(++reads===boundary)queueMicrotask(()=>{if(reason==='retired')retired=true;if(reason==='aborted')abort.abort();if(reason==='source')source=false;});return true;},assertCurrent:()=>{if(retired)throw new Error('PRIVATE LEASE RETIRED');},onRetire:vi.fn(),beginNative:vi.fn()};
  const menu={popup:vi.fn((o:{callback:()=>void})=>o.callback()),closePopup:vi.fn()},create=vi.fn(()=>menu);
  const observed=await openNativePageShare(url,owner,create,lease,assertBeforeDispatch);
  expect(observed).toEqual({state:'context_changed',menuOpened:phase==='receipt',menuClosed:phase==='receipt',deliveryConfirmed:false});
  expect(create).toHaveBeenCalledTimes(phase==='construct'?0:1);expect(menu.popup).toHaveBeenCalledTimes(phase==='receipt'?1:0);expect(menu.closePopup).not.toHaveBeenCalled();
 }
});
it('preserves exact public source and normal closure through synchronous dispatch guards',async()=>{
 const abort=new AbortController(),guard=vi.fn(),assertCurrent=vi.fn();const lease={signal:abort.signal,current:async()=>true,assertCurrent,onRetire:vi.fn(),beginNative:vi.fn()};const create=vi.fn(()=>({popup:(o:{callback:()=>void})=>o.callback(),closePopup:vi.fn()}));
 expect(await openNativePageShare(url,owner,create,lease,guard)).toEqual({state:'closed_unconfirmed',menuOpened:true,menuClosed:true,deliveryConfirmed:false});expect(create).toHaveBeenCalledExactlyOnceWith(url);expect(guard).toHaveBeenCalledTimes(3);expect(assertCurrent).toHaveBeenCalledTimes(3);
});
