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
