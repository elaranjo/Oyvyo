import { describe, expect, it, vi } from 'vitest';
import { guardedImageRequest } from '../security/guarded_image_request';

describe('image inference provenance boundary', () => {
  it.each(['admission', 'final'] as const)('bounds a stalled %s read even when periodic reads remain current', async phase => {
    vi.useFakeTimers();
    try {
      let release!: (value: boolean) => void;
      const stalled = new Promise<boolean>(resolve => { release = resolve; });
      const isCurrent = vi.fn().mockImplementationOnce(() => phase === 'admission' ? stalled : Promise.resolve(true));
      if (phase === 'final') isCurrent.mockImplementationOnce(() => stalled);
      isCurrent.mockResolvedValue(true);
      const request = vi.fn(async () => 'must not publish');
      const result = guardedImageRequest({ signal: new AbortController().signal, timeoutMs: 60_000, isCurrent, request });
      const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(999);
      expect(isCurrent.mock.calls.length).toBeGreaterThan(2);
      await vi.advanceTimersByTimeAsync(1);
      await rejected;
      expect(request).toHaveBeenCalledTimes(phase === 'admission' ? 0 : 1);
      expect(vi.getTimerCount()).toBe(0);
      release(true);
      await Promise.resolve();
    } finally { vi.useRealTimers(); }
  });
  it('fails closed when a periodic provenance read stalls while transport is pending', async () => {
    vi.useFakeTimers();
    try {
      const owner = new AbortController();
      let release!: (value: boolean) => void;
      let transportSignal: AbortSignal | undefined;
      const isCurrent = vi.fn().mockResolvedValueOnce(true).mockImplementationOnce(() => new Promise<boolean>(resolve => { release = resolve; }));
      const result = guardedImageRequest({ signal: owner.signal, timeoutMs: 10_000, isCurrent,
        request: async signal => { transportSignal = signal; return new Promise<never>(() => {}); } });
      const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(50);
      expect(isCurrent).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(999);
      expect(transportSignal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await rejected;
      expect(transportSignal?.aborted).toBe(true);
      release(true);
      await Promise.resolve();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it('clears the periodic-read watchdog after an independent final check succeeds', async () => {
    vi.useFakeTimers();
    try {
      let finish!: (value: string) => void;
      let release!: (value: boolean) => void;
      const isCurrent = vi.fn().mockResolvedValueOnce(true)
        .mockImplementationOnce(() => new Promise<boolean>(resolve => { release = resolve; }))
        .mockResolvedValueOnce(true);
      const result = guardedImageRequest({ signal: new AbortController().signal, timeoutMs: 10_000, isCurrent,
        request: () => new Promise<string>(resolve => { finish = resolve; }) });
      await vi.advanceTimersByTimeAsync(50);
      finish('valid');
      await expect(result).resolves.toBe('valid');
      expect(vi.getTimerCount()).toBe(0);
      release(true);
    } finally { vi.useRealTimers(); }
  });
  it('detects invalidation while the admission read remains stalled', async () => {
    vi.useFakeTimers();
    try {
      let release!: (value: boolean) => void;
      const pending = new Promise<boolean>(resolve => { release = resolve; });
      const isCurrent = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(false);
      const request = vi.fn(async () => 'must not dispatch');
      const result = guardedImageRequest({ signal: new AbortController().signal, timeoutMs: 1000, isCurrent, request });
      const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(50);
      expect(isCurrent).toHaveBeenCalledTimes(2);
      await rejected;
      expect(request).not.toHaveBeenCalled();
      release(true);
      await Promise.resolve();
      expect(request).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('detects invalidation while the final read is stalled and never publishes the answer', async () => {
    vi.useFakeTimers();
    try {
      let release!: (value: boolean) => void;
      const pending = new Promise<boolean>(resolve => { release = resolve; });
      const isCurrent = vi.fn().mockResolvedValueOnce(true).mockReturnValueOnce(pending).mockResolvedValue(false);
      const request = vi.fn(async () => 'must not publish');
      const result = guardedImageRequest({ signal: new AbortController().signal, timeoutMs: 1000, isCurrent, request });
      const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(50);
      expect(request).toHaveBeenCalledOnce();
      expect(isCurrent).toHaveBeenCalledTimes(3);
      await rejected;
      release(true);
      await Promise.resolve();
    } finally { vi.useRealTimers(); }
  });
  it('aborts a slow admission without dispatching after its late result', async () => {
    let release!: (value: boolean) => void;
    const owner = new AbortController();
    const request = vi.fn(async () => 'must not dispatch');
    const result = guardedImageRequest({ signal: owner.signal, timeoutMs: 1000,
      isCurrent: () => new Promise<boolean>(resolve => { release = resolve; }), request });
    owner.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    release(true);
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
  });
  it('discards a response revoked between final validation and publication', async () => {
    const owner = new AbortController(); let checks = 0;
    await expect(guardedImageRequest({ signal: owner.signal, timeoutMs: 1000,
      isCurrent: async () => { if (++checks === 2) queueMicrotask(() => queueMicrotask(() => owner.abort())); return true; },
      request: async () => 'stale response' })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('never invokes the transport with an already aborted signal between admission and dispatch', async () => {
    for (let delay = 0; delay < 12; delay++) {
      const owner = new AbortController();
      let calledAfterAbort = false;
      const tick = (remaining: number): void => { if (remaining) queueMicrotask(() => tick(remaining - 1)); else owner.abort(); };
      await guardedImageRequest({ signal: owner.signal, timeoutMs: 1000,
        isCurrent: async () => { tick(delay); return true; },
        request: async signal => { calledAfterAbort ||= signal.aborted; return 'ok'; } }).catch(() => undefined);
      expect(calledAfterAbort, `microtask delay ${delay}`).toBe(false);
    }
  });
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
 it('does not publish if the deadline expires between final validation and return', async () => {
  let now=0, checks=0; const clock=vi.spyOn(performance,'now').mockImplementation(()=>now);
  try {
   await expect(guardedImageRequest({ signal:new AbortController().signal, timeoutMs:1000,
    isCurrent:async()=>{if(++checks===2)queueMicrotask(()=>queueMicrotask(()=>{now=1001;}));return true;}, request:async()=> 'late' }))
    .rejects.toMatchObject({name:'AbortError'});
  } finally { clock.mockRestore(); }
 });
 it('does not invoke transport if the deadline expires between admission and dispatch', async () => {
  let now=0; const clock=vi.spyOn(performance,'now').mockImplementation(()=>now), request=vi.fn(async()=> 'late');
  try {
   await expect(guardedImageRequest({ signal:new AbortController().signal, timeoutMs:1000,
    isCurrent:async()=>{queueMicrotask(()=>queueMicrotask(()=>{now=1001;}));return true;}, request }))
    .rejects.toMatchObject({name:'AbortError'});
   expect(request).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); }
 });
 it.each(['admission','transport','final-check'])('rejects an expired %s even before the timer callback runs',async phase=>{
  let now=0,checks=0;const clock=vi.spyOn(performance,'now').mockImplementation(()=>now),request=vi.fn(async()=>{if(phase==='transport')now=1001;return 'late';});
  try{await expect(guardedImageRequest({signal:new AbortController().signal,timeoutMs:1000,isCurrent:async()=>{checks++;if(phase==='admission'||phase==='final-check'&&checks===2)now=1001;return true;},request})).rejects.toMatchObject({name:'AbortError'});expect(request).toHaveBeenCalledTimes(phase==='admission'?0:1);}finally{clock.mockRestore();}
 });
 it.each([0,-1,NaN,Infinity,1.5,2147483648])('refuses invalid timeout %s before provenance or dispatch',async timeoutMs=>{const request=vi.fn(async()=> 'invalid'),isCurrent=vi.fn(async()=>true);await expect(guardedImageRequest({signal:new AbortController().signal,timeoutMs,isCurrent,request})).rejects.toMatchObject({name:'AbortError'});expect(request).not.toHaveBeenCalled();expect(isCurrent).not.toHaveBeenCalled();});
 it('preserves a response before the absolute deadline',async()=>{let now=0;const clock=vi.spyOn(performance,'now').mockImplementation(()=>now);try{expect(await guardedImageRequest({signal:new AbortController().signal,timeoutMs:1000,isCurrent:async()=>true,request:async()=>{now=999;return 'on-time';}})).toBe('on-time');}finally{clock.mockRestore();}});
});
