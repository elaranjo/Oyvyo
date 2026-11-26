import { describe, expect, it, vi } from 'vitest';
import { guardedImageRequest } from '../security/guarded_image_request';

describe('image inference provenance boundary', () => {
  it('does not dispatch when provenance has already changed', async () => {
    const request = vi.fn();
    await expect(guardedImageRequest({ signal: new AbortController().signal,
      isCurrent: async () => false, request, timeoutMs: 1000 })).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).not.toHaveBeenCalled();
  });

  it('cancels a stalled transport on revocation', async () => {
    const owner = new AbortController();
    let signal: AbortSignal | undefined;
    const result = guardedImageRequest({ signal: owner.signal, isCurrent: async () => true,
      request: async current => { signal = current; owner.abort(); return new Promise<never>(() => {}); }, timeoutMs: 1000 });
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(signal?.aborted).toBe(true);
  });

  it('polls page/provider provenance and cancels an unresponsive transport', async () => {
    let current = true;
    let signal: AbortSignal | undefined;
    await expect(guardedImageRequest({ signal: new AbortController().signal,
      isCurrent: async () => current, request: async value => {
        signal = value; current = false; return new Promise<never>(() => {});
      }, timeoutMs: 2000 })).rejects.toMatchObject({ name: 'AbortError' });
    expect(signal?.aborted).toBe(true);
  });

  it('rejects late success when the observation changed before the polling interval', async () => {
    let current = true;
    await expect(guardedImageRequest({ signal: new AbortController().signal,
      isCurrent: async () => current, request: async () => { current = false; return 'complete'; },
      timeoutMs: 1000 })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('aborts on the deadline and releases listeners after a valid response', async () => {
    let signal: AbortSignal | undefined;
    await expect(guardedImageRequest({ signal: new AbortController().signal,
      isCurrent: async () => true, request: async value => { signal = value; return new Promise<never>(() => {}); },
      timeoutMs: 10 })).rejects.toMatchObject({ name: 'AbortError' });
    expect(signal?.aborted).toBe(true);
    const owner = new AbortController();
    const remove = vi.spyOn(owner.signal, 'removeEventListener');
    expect(await guardedImageRequest({ signal: owner.signal, isCurrent: async () => true,
      request: async () => 'valid', timeoutMs: 1000 })).toBe('valid');
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});

describe('monotonic image request time budget',()=>{
 it.each(['admission','transport','final-check'])('rejects an expired %s even before the timer callback runs',async phase=>{
  let now=0,checks=0;const clock=vi.spyOn(performance,'now').mockImplementation(()=>now),request=vi.fn(async()=>{if(phase==='transport')now=1001;return 'late';});
  try{await expect(guardedImageRequest({signal:new AbortController().signal,timeoutMs:1000,isCurrent:async()=>{checks++;if(phase==='admission'||phase==='final-check'&&checks===2)now=1001;return true;},request})).rejects.toMatchObject({name:'AbortError'});expect(request).toHaveBeenCalledTimes(phase==='admission'?0:1);}finally{clock.mockRestore();}
 });
 it.each([0,-1,NaN,Infinity,1.5,2147483648])('refuses invalid timeout %s before provenance or dispatch',async timeoutMs=>{const request=vi.fn(async()=> 'invalid'),isCurrent=vi.fn(async()=>true);await expect(guardedImageRequest({signal:new AbortController().signal,timeoutMs,isCurrent,request})).rejects.toMatchObject({name:'AbortError'});expect(request).not.toHaveBeenCalled();expect(isCurrent).not.toHaveBeenCalled();});
 it('preserves a response before the absolute deadline',async()=>{let now=0;const clock=vi.spyOn(performance,'now').mockImplementation(()=>now);try{expect(await guardedImageRequest({signal:new AbortController().signal,timeoutMs:1000,isCurrent:async()=>true,request:async()=>{now=999;return 'on-time';}})).toBe('on-time');}finally{clock.mockRestore();}});
});
