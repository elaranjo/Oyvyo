import { describe, expect, it, vi } from 'vitest';
import { BrowserSessionRegistry } from '../security/browser_session_registry';
import type { Session } from 'electron';

describe('BrowserSessionRegistry', () => {
  it('installs every required policy once for each effective session', () => {
    const permissions = vi.fn();
    const cookies = vi.fn();
    const downloads = vi.fn();
    const teardown = vi.fn();
    const registry = new BrowserSessionRegistry({ permissions, cookies, downloads, teardown });
    const profileSession = {} as Session;

    expect(registry.register('persist:profile-a', profileSession)).toBe(profileSession);
    registry.register('persist:profile-a', profileSession);

    expect(permissions).toHaveBeenCalledTimes(1);
    expect(cookies).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveBeenCalledTimes(1);
    expect(registry.getRegisteredPartitions()).toEqual(['persist:profile-a']);
    registry.unregister('persist:profile-a', profileSession);
    registry.unregister('persist:profile-a', profileSession);
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(teardown).toHaveBeenCalledWith(profileSession, 'persist:profile-a');
    registry.register('persist:profile-a', profileSession);
    expect(permissions).toHaveBeenCalledTimes(2);
    expect(cookies).toHaveBeenCalledTimes(2);
    expect(downloads).toHaveBeenCalledTimes(2);
  });

  it('does not publish a session when a mandatory policy fails to install', () => {
    const failure = new Error('permission handlers unavailable');
    const registry = new BrowserSessionRegistry({
      permissions: () => { throw failure; },
      cookies: vi.fn(),
      downloads: vi.fn(),
      teardown: vi.fn(),
    });

    expect(() => registry.register('persist:profile-b', {} as Session)).toThrow(failure);
    expect(registry.get('persist:profile-b')).toBeUndefined();
  });

  it('rejects a partition changing its Electron Session identity', () => {
    const registry = new BrowserSessionRegistry({ permissions: vi.fn(), cookies: vi.fn(), downloads: vi.fn(), teardown: vi.fn() });
    registry.register('persist:profile-c', {} as Session);

    expect(() => registry.register('persist:profile-c', {} as Session)).toThrow(/more than one Electron session/);
  });
});
