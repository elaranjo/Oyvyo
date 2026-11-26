import type { CaptureLease } from './bounded_capture';

export interface NetworkIdleClient {
  on(event: string, listener: (params?: { requestId?: string }) => void): unknown;
  off?(event: string, listener: (params?: { requestId?: string }) => void): unknown;
  removeListener?(event: string, listener: (params?: { requestId?: string }) => void): unknown;
  Network: { enable(): Promise<unknown> };
}

/** Only requests observed in this window contribute to this advisory signal.
 * No domain disable: Network may be shared with other browser consumers. */
export async function observeNetworkIdle(client: NetworkIdleClient, idleTimeMs: number,
  lease: CaptureLease, current: () => boolean): Promise<boolean> {
  const remove = client.off ?? client.removeListener;
  if (typeof client.on !== 'function' || typeof remove !== 'function') return false;
  const pending = new Set<string>();
  const listeners: Array<[string, (params?: { requestId?: string }) => void]> = [];
  let idle: ReturnType<typeof setTimeout> | undefined;
  let closed = false, enabled = false;
  let resolve!: (value: boolean) => void;
  const result = new Promise<boolean>(done => { resolve = done; });
  const finish = (value: boolean) => {
    if (closed) return;
    closed = true;
    if (idle) clearTimeout(idle);
    lease.signal.removeEventListener('abort', abort);
    let removed = true;
    for (const [event, listener] of listeners) {
      try { remove.call(client, event, listener); } catch { removed = false; }
    }
    pending.clear();
    resolve(value && removed);
  };
  const abort = () => finish(false);
  const checkIdle = () => {
    if (idle) clearTimeout(idle);
    if (closed) return;
    if (!current() || lease.signal.aborted) { finish(false); return; }
    if (enabled && pending.size === 0) idle = setTimeout(() => {
      finish(current() && !lease.signal.aborted && pending.size === 0);
    }, idleTimeMs);
  };
  const request = (params?: { requestId?: string }) => {
    if (closed) return;
    if (typeof params?.requestId !== 'string' || !params.requestId || params.requestId.length > 1024 ||
        (!pending.has(params.requestId) && pending.size >= 4096)) { finish(false); return; }
    pending.add(params.requestId); checkIdle();
  };
  const finished = (params?: { requestId?: string }) => {
    if (closed || !params?.requestId || !pending.delete(params.requestId)) return;
    checkIdle();
  };
  try {
    lease.assertCurrent();
    lease.signal.addEventListener('abort', abort, { once: true });
    for (const [event, listener] of [
      ['Network.requestWillBeSent', request], ['Network.loadingFinished', finished],
      ['Network.loadingFailed', finished], ['disconnect', abort],
      ['Page.frameNavigated', abort], ['Page.frameDetached', abort],
    ] as Array<[string, (params?: { requestId?: string }) => void]>) {
      lease.assertCurrent();
      listeners.push([event, listener]); client.on(event, listener);
    }
    await client.Network.enable();
    lease.assertCurrent();
    if (closed || !current()) return false;
    enabled = true; checkIdle();
    return await result;
  } catch { return false; }
  finally { finish(false); }
}
