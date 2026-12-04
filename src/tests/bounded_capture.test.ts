import { afterEach, expect, it, vi } from 'vitest';
import { BoundedCapture } from '../core/bounded_capture';
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('returns current capture and waits for registered presentation cleanup', async () => {
 const gate=new BoundedCapture(),cleanup=vi.fn(async()=>{});
 expect(await gate.run(async lease=>{lease.onRetire(cleanup);return 'current-frame';})).toBe('current-frame');
 expect(cleanup).toHaveBeenCalledOnce();
 expect(await gate.run(async()=> 'next-frame')).toBe('next-frame');
});
it('cancels promptly and admits no replacement until the native receipt settles', async () => {
 const gate=new BoundedCapture(),controller=new AbortController();let release!:(frame:string)=>void;
 const run=gate.run(async lease=>{const frame=await new Promise<string>(resolve=>{release=resolve;});lease.assertCurrent();return frame;},controller.signal);
 await vi.waitFor(()=>expect(release).toBeTypeOf('function'));controller.abort();expect(await run).toBeUndefined();
 const replacement=vi.fn(async()=> 'wrong-frame');expect(await gate.run(replacement)).toBeUndefined();expect(replacement).not.toHaveBeenCalled();
 release('private-late-frame');await new Promise(resolve=>setTimeout(resolve,0));
 expect(await gate.run(async()=> 'fresh-frame')).toBe('fresh-frame');
});
it('bounds a stalled capture and observes a late rejection without publishing it', async () => {
 vi.useFakeTimers();const gate=new BoundedCapture();let reject!:(error:Error)=>void;
 const run=gate.run(()=>new Promise<string>((_,r)=>{reject=r;}),undefined,30);
 await vi.advanceTimersByTimeAsync(30);expect(await run).toBeUndefined();expect(await gate.run(async()=> 'blocked')).toBeUndefined();
 reject(new Error('late native failure'));await vi.advanceTimersByTimeAsync(0);
 expect(await gate.run(async()=> 'fresh')).toBe('fresh');
});
it('starts restoration on cancellation and retains ownership through both receipts', async () => {
 const gate=new BoundedCapture(),controller=new AbortController();let native!:(value:string)=>void,restored!:()=>void;
 const cleanup=vi.fn(()=>new Promise<void>(resolve=>{restored=resolve;}));
 const run=gate.run(async lease=>{lease.onRetire(cleanup);return new Promise<string>(resolve=>{native=resolve;});},controller.signal);
 await vi.waitFor(()=>expect(native).toBeTypeOf('function'));controller.abort();expect(await run).toBeUndefined();
 await vi.waitFor(()=>expect(cleanup).toHaveBeenCalledOnce());native('late');await Promise.resolve();
 expect(await gate.run(async()=> 'blocked')).toBeUndefined();restored();await new Promise(resolve=>setTimeout(resolve,0));
 expect(await gate.run(async()=> 'fresh')).toBe('fresh');expect(cleanup).toHaveBeenCalledOnce();
});
it('does not begin native work with an aborted signal or invalid deadline', async () => {
 const gate=new BoundedCapture(),controller=new AbortController(),operation=vi.fn(async()=> 'frame');controller.abort();
 expect(await gate.run(operation,controller.signal)).toBeUndefined();
 for(const ms of [0,-1,Infinity,30001,1.5])expect(await gate.run(operation,undefined,ms)).toBeUndefined();
 expect(operation).not.toHaveBeenCalled();
});
it('keeps the public deadline bounded when restoration itself stalls', async()=>{
 vi.useFakeTimers();const gate=new BoundedCapture();let restored!:()=>void;
 const run=gate.run(async lease=>{lease.onRetire(()=>new Promise<void>(resolve=>{restored=resolve;}));return 'frame';},undefined,30);
 await vi.advanceTimersByTimeAsync(30);expect(await run).toBeUndefined();
 expect(await gate.run(async()=> 'blocked')).toBeUndefined();restored();await vi.advanceTimersByTimeAsync(0);
 expect(await gate.run(async()=> 'fresh')).toBe('fresh');
});

it('retains ownership for cleanup registered asynchronously by an existing cleanup', async () => {
 const gate = new BoundedCapture(); let finishChild!: () => void;
 const child = vi.fn(() => new Promise<void>(resolve => { finishChild = resolve; }));
 let published = false;
 const first = gate.run(async lease => {
  lease.onRetire(async () => { await Promise.resolve(); lease.onRetire(child); });
  return 'frame';
 }).then(value => { published = true; return value; });
 await vi.waitFor(() => expect(child).toHaveBeenCalledOnce());
 await new Promise(resolve => setTimeout(resolve, 0));
 expect(published).toBe(false);
 expect(gate.isPending).toBe(true);
 expect(await gate.run(async () => 'replacement')).toBeUndefined();
 finishChild();
 expect(await first).toBe('frame');
 expect(await gate.run(async () => 'fresh')).toBe('fresh');
});

it('honors the public deadline while retaining ownership of nested cleanup', async () => {
 vi.useFakeTimers();
 const gate = new BoundedCapture(); let finishChild!: () => void;
 const first = gate.run(async lease => {
  lease.onRetire(async () => { await Promise.resolve(); lease.onRetire(() => new Promise<void>(resolve => { finishChild = resolve; })); });
  return 'expired-frame';
 }, undefined, 30);
 await vi.advanceTimersByTimeAsync(30);
 expect(await first).toBeUndefined();
 expect(gate.isPending).toBe(true);
 expect(await gate.run(async () => 'replacement')).toBeUndefined();
 finishChild(); await gate.whenIdle();
 expect(await gate.run(async () => 'fresh')).toBe('fresh');
});

it.each(['admission', 'native-receipt', 'cleanup-receipt'] as const)(
 'refuses an expired capture at %s even when the deadline timer has not run', async stage => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const gate = new BoundedCapture();
  const cleanup = vi.fn(async () => { if (stage === 'cleanup-receipt') now = 30; });
  const operation = vi.fn(async lease => {
   lease.onRetire(cleanup);
   if (stage === 'native-receipt') now = 30;
   return 'late-frame';
  });
  const result = gate.run(operation, undefined, 30);
  if (stage === 'admission') now = 30;
  expect(await result).toBeUndefined();
  await gate.whenIdle();
  expect(operation).toHaveBeenCalledTimes(stage === 'admission' ? 0 : 1);
  expect(cleanup).toHaveBeenCalledTimes(stage === 'admission' ? 0 : 1);
  expect(gate.isPending).toBe(false);
  expect(await gate.run(async () => 'fresh-frame', undefined, 30)).toBe('fresh-frame');
 });
it('retires the signal and presentation before continuing an expired native boundary', async () => {
 let now = 0;
 vi.spyOn(performance, 'now').mockImplementation(() => now);
 const gate = new BoundedCapture(), cleanup = vi.fn(async () => {}), downstream = vi.fn();
 let observedSignal: AbortSignal | undefined;
 expect(await gate.run(async lease => {
  observedSignal = lease.signal;
  lease.onRetire(cleanup);
  now = 31;
  lease.assertCurrent();
  downstream();
  return 'late-frame';
 }, undefined, 30)).toBeUndefined();
 await gate.whenIdle();
 expect(observedSignal?.aborted).toBe(true);
 expect(cleanup).toHaveBeenCalledOnce();
 expect(downstream).not.toHaveBeenCalled();
});
it('starts a deferred native deadline after human selection, then rejects a late receipt', async () => {
 let now = 0, start!: () => void, finish!: (value: string) => void;
 vi.spyOn(performance, 'now').mockImplementation(() => now);
 const gate = new BoundedCapture(), selected = new Promise<void>(resolve => { start = resolve; });
 const result = gate.run(async lease => {
  await selected;
  lease.assertCurrent();
  return new Promise<string>(resolve => { finish = resolve; });
 }, undefined, 30, selected);
 now = 10000;
 start();
 await Promise.resolve();
 await Promise.resolve();
 now = 10030;
 finish('late-export-receipt');
 expect(await result).toBeUndefined();
 await gate.whenIdle();
 expect(gate.isPending).toBe(false);
});
