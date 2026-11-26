import { createContext, runInContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { DOM_STABILITY_SOURCE } from '../core/dom_stability';

afterEach(()=>vi.useRealTimers());
function fixture(fail: 'observe' | 'disconnect' | undefined = undefined) {
  vi.useFakeTimers();let now=0;
  const observers: Array<{ callback:()=>void; disconnect:ReturnType<typeof vi.fn> }> = [];
  const context=createContext({performance:{now:()=>now},setTimeout,clearTimeout,document:{documentElement:{}},
    MutationObserver:class {
      disconnect=vi.fn(()=>{if(fail==='disconnect')throw new Error('controlled cleanup failure');});
      constructor(public callback:()=>void){observers.push(this);}
      observe(){if(fail==='observe')throw new Error('controlled observer failure');}
    }});
  const api=runInContext(DOM_STABILITY_SOURCE,context) as {
    begin(generation:number,silence:number,timeout:number):Promise<boolean>;retire(generation:number):boolean;pending():number;
  };
  return {api,observers,advance:async(ms:number)=>{now+=ms;await vi.advanceTimersByTimeAsync(ms);},setNow:(value:number)=>{now=value;}};
}
it('removes the observer and both timers after real silence',async()=>{
  const {api,observers,advance}=fixture();const result=api.begin(1,20,100);expect(api.pending()).toBe(1);
  await advance(10);observers[0].callback();await advance(10);expect(api.pending()).toBe(1);
  await advance(10);expect(await result).toBe(true);expect(api.pending()).toBe(0);expect(observers[0].disconnect).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
});
it.each(['deadline','retire','observe','disconnect'])('cleans and declines the DOM sample on %s',async cause=>{
  const {api,observers,advance}=fixture(cause==='observe'||cause==='disconnect'?cause:undefined);
  const result=api.begin(1,cause==='disconnect'?10:80,50);
  if(cause==='retire')api.retire(1);else await advance(cause==='disconnect'?10:50);
  expect(await result).toBe(false);expect(api.pending()).toBe(0);expect(observers[0].disconnect).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
  observers[0].callback();expect(vi.getTimerCount()).toBe(0);
});
it('retirement before delayed begin prevents any observer from starting',async()=>{
  const {api,observers}=fixture();expect(api.retire(2)).toBe(true);expect(await api.begin(2,10,100)).toBe(false);expect(await api.begin(1,10,100)).toBe(false);expect(observers).toHaveLength(0);expect(vi.getTimerCount()).toBe(0);
});
it('an old cleanup cannot retire a newer owned generation',async()=>{
  const {api,observers,advance}=fixture();const old=api.begin(1,20,100);api.retire(1);expect(await old).toBe(false);
  const fresh=api.begin(2,20,100);api.retire(1);expect(api.pending()).toBe(1);expect(observers[1].disconnect).not.toHaveBeenCalled();
  await advance(20);expect(await fresh).toBe(true);expect(api.pending()).toBe(0);
});
it('declines silence after the monotonic deadline even before its timer callback',async()=>{
  const {api,advance,setNow}=fixture();const result=api.begin(1,10,100);setNow(100);await advance(10);expect(await result).toBe(false);expect(vi.getTimerCount()).toBe(0);
});
it('bounds simultaneous renderer observations and retires the entire owned prefix',async()=>{
  const {api,observers}=fixture();const active=[1,2,3,4].map(id=>api.begin(id,10,100));expect(await api.begin(5,10,100)).toBe(false);expect(observers).toHaveLength(4);
  api.retire(4);expect(await Promise.all(active)).toEqual([false,false,false,false]);expect(api.pending()).toBe(0);expect(vi.getTimerCount()).toBe(0);
});
