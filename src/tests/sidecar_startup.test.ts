import { describe, expect, it, vi } from 'vitest';
import { startSidecarAndDeferCredentialSync } from '../main/sidecar_startup';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('sidecar startup composition', () => {
  it('continues startup while sidecar is pending and syncs after credentials load', async () => {
    const sidecarStartup = deferred<void>();
    const credentialRead = deferred<void>();
    let loadedCredential: string | undefined;
    let browserWindowCanContinue = false;
    const start = vi.fn(() => sidecarStartup.promise);
    const sync = vi.fn(() => { expect(loadedCredential).toBe('credential-ready'); });
    const onFailure = vi.fn();

    startSidecarAndDeferCredentialSync(start, credentialRead.promise, sync, onFailure);
    browserWindowCanContinue = true;

    expect(start).toHaveBeenCalledOnce();
    expect(browserWindowCanContinue).toBe(true);
    expect(sync).not.toHaveBeenCalled();

    loadedCredential = 'credential-ready';
    credentialRead.resolve();
    await Promise.resolve();

    expect(sync).toHaveBeenCalledOnce();
    expect(onFailure).not.toHaveBeenCalled();
    sidecarStartup.resolve();
  });

  it('reports credential-read failure without awaiting or restarting the sidecar', async () => {
    const sidecarStartup = deferred<void>();
    const credentialRead = deferred<void>();
    const start = vi.fn(() => sidecarStartup.promise);
    const sync = vi.fn();
    const onFailure = vi.fn();
    startSidecarAndDeferCredentialSync(start, credentialRead.promise, sync, onFailure);

    const failure = new Error('credential read failed');
    credentialRead.reject(failure);
    await Promise.resolve();
    await Promise.resolve();

    expect(start).toHaveBeenCalledOnce();
    expect(sync).not.toHaveBeenCalled();
    expect(onFailure).toHaveBeenCalledWith(failure);
    sidecarStartup.resolve();
  });
});
