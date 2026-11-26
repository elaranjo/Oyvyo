import { createContext, runInContext, runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { LAYOUT_STABILITY_SOURCE } from '../core/layout_stability';

it.each([0, -1, 1.5, Infinity, NaN, 30001])('rejects an invalid layout deadline: %s', async value => {
  const api = runInNewContext(LAYOUT_STABILITY_SOURCE);
  expect(await api.begin(1, value)).toBe(false);
});
it.each(['stable', 'moving', 'finite', 'scrolling', 'replacement', 'limit', 'late-sample', 'no-frames', 'shadow'])(
  'measures %s within the bounded animation window and cleans scheduled work', async mode => {
    let now = 0, frameNumber = 0, timer: (() => void) | undefined, frame: (() => void) | undefined;
    const box = (shadow = false): Record<string, unknown> => ({
      scrollLeft: 0, scrollTop: 0, scrollWidth: 20, scrollHeight: 20,
      getBoundingClientRect: () => {
        if (mode === 'late-sample') now = 100;
        return { x: (mode === 'moving' || (mode === 'finite' && frameNumber < 6) || (mode === 'shadow' && shadow)) ? frameNumber : 0,
          y: 0, width: 20, height: 20 };
      }
    });
    const node = box(), shadowNode = box(true), shadowRoot = {};
    if (mode === 'shadow') node.shadowRoot = shadowRoot;
    const result = runInNewContext(`${LAYOUT_STABILITY_SOURCE}.begin(1,100)`, {
      innerWidth: 320, innerHeight: 240, scrollX: 0, scrollY: 0,
      performance: { now: () => now }, NodeFilter: { SHOW_ELEMENT: 1 },
      document: { createTreeWalker: (root: unknown) => {
        let index = 0;
        const nodes = mode === 'limit' ? Array.from({ length: 2049 }, () => node) :
          root === shadowRoot ? [shadowNode] : [mode === 'replacement' ? box() : node];
        return { nextNode: () => nodes[index++] };
      } },
      requestAnimationFrame: (callback: () => void) => { frame = callback; return 1; },
      cancelAnimationFrame: () => { frame = undefined; },
      setTimeout: (callback: () => void) => { timer = callback; return 2; },
      clearTimeout: () => { timer = undefined; }
    }) as Promise<boolean>;
    for (let i = 0; i < 12 && timer; i++) {
      now += 10; frameNumber++;
      if (mode === 'scrolling') node.scrollTop = frameNumber;
      const callback = frame; frame = undefined;
      if (mode !== 'no-frames') callback?.();
      if (now >= 100) timer?.();
    }
    expect(await result).toBe(['stable', 'finite'].includes(mode));
    expect(timer).toBeUndefined(); expect(frame).toBeUndefined();
    if (mode === 'finite') expect(frameNumber).toBeGreaterThanOrEqual(9);
  }
);

function ownerFixture(failStart=false) {
  let id=0;const frames=new Map<number,()=>void>(),timers=new Map<number,()=>void>();
  const context=createContext({performance:{now:()=>0},document:{createTreeWalker:()=>({nextNode:()=>null})},NodeFilter:{SHOW_ELEMENT:1},innerWidth:320,innerHeight:240,scrollX:0,scrollY:0,
    requestAnimationFrame:(callback:()=>void)=>{if(failStart)throw new Error('controlled RAF failure');frames.set(++id,callback);return id;},
    cancelAnimationFrame:(key:number)=>frames.delete(key),setTimeout:(callback:()=>void)=>{timers.set(++id,callback);return id;},clearTimeout:(key:number)=>timers.delete(key)});
  const api=runInContext(LAYOUT_STABILITY_SOURCE,context)as{begin(generation:number,timeout:number):Promise<boolean>;retire(generation:number):boolean;pending():number};
  return {api,frames,timers};
}
it('retires a pending RAF and timer without allowing its already queued callback to revive',async()=>{
  const {api,frames,timers}=ownerFixture();const result=api.begin(1,100),late=[...frames.values()][0];
  expect(api.pending()).toBe(1);api.retire(1);expect(await result).toBe(false);expect(frames.size).toBe(0);expect(timers.size).toBe(0);late();expect(frames.size).toBe(0);expect(api.pending()).toBe(0);
});
it('does not start a delayed retired layout generation',async()=>{
  const {api,frames,timers}=ownerFixture();api.retire(3);expect(await api.begin(3,100)).toBe(false);expect(await api.begin(2,100)).toBe(false);expect(frames.size+timers.size).toBe(0);
});
it('preserves a newer layout wait when an old cleanup arrives',async()=>{
  const {api,frames,timers}=ownerFixture();const first=api.begin(1,100);api.retire(1);expect(await first).toBe(false);
  const second=api.begin(2,100);api.retire(1);expect(api.pending()).toBe(1);expect(frames.size).toBe(1);api.retire(2);expect(await second).toBe(false);expect(frames.size+timers.size).toBe(0);
});
it('bounds renderer layout ownership and releases a retired prefix',async()=>{
  const {api,frames,timers}=ownerFixture();const active=[1,2,3,4].map(id=>api.begin(id,100));expect(await api.begin(5,100)).toBe(false);expect(frames.size).toBe(4);api.retire(4);expect(await Promise.all(active)).toEqual([false,false,false,false]);expect(frames.size+timers.size).toBe(0);
});
it('cleans the timer and registration if initial RAF admission fails',async()=>{
  const {api,frames,timers}=ownerFixture(true);expect(await api.begin(1,100)).toBe(false);expect(api.pending()).toBe(0);expect(frames.size+timers.size).toBe(0);
});
