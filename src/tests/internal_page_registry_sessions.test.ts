import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => { const defaultHandle = vi.fn(); return { defaultHandle, defaultSession: { protocol: { handle: defaultHandle } } }; });
vi.mock('electron', () => ({ protocol: { handle: mocks.defaultHandle }, session: { defaultSession: mocks.defaultSession } }));
import { internalPageRegistry } from '../security/internal_page_registry';

describe('internal protocol registration ownership', () => {
  beforeEach(() => { internalPageRegistry.reset(); mocks.defaultHandle.mockReset(); });
  it('registers the default handler after a profile handler and only once per owner', () => {
    const profileHandle = vi.fn();
    const profile = { protocol: { handle: profileHandle } } as any;
    internalPageRegistry.initializeProtocolHandler(profile);
    internalPageRegistry.initializeProtocolHandler();
    internalPageRegistry.initializeProtocolHandler(profile);
    internalPageRegistry.initializeProtocolHandler();
    expect(profileHandle).toHaveBeenCalledOnce();
    expect(mocks.defaultHandle).toHaveBeenCalledOnce();
  });
  it('retries a failed default registration while retaining a successful profile handler', () => {
    const profileHandle = vi.fn(); const profile = { protocol: { handle: profileHandle } } as any;
    mocks.defaultHandle.mockImplementationOnce(() => { throw new Error('synthetic failure'); });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      internalPageRegistry.initializeProtocolHandler(profile);
      internalPageRegistry.initializeProtocolHandler();
      internalPageRegistry.initializeProtocolHandler();
      internalPageRegistry.initializeProtocolHandler(profile);
      expect(mocks.defaultHandle).toHaveBeenCalledTimes(2);
      expect(profileHandle).toHaveBeenCalledOnce();
    } finally { log.mockRestore(); }
  });
  it('does not fall back to the default protocol or mark a profile initialized when its handler is missing', () => {
    const profile: any = {};
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      internalPageRegistry.initializeProtocolHandler(profile);
      expect(mocks.defaultHandle).not.toHaveBeenCalled();
      internalPageRegistry.registerPage({ id: 'fixture', route: 'fixture', csp: '', renderHtml: () => 'ok' });
      profile.protocol = { handle: vi.fn() };
      internalPageRegistry.initializeProtocolHandler(profile);
      expect(profile.protocol.handle).toHaveBeenCalledOnce();
      internalPageRegistry.initializeProtocolHandler();
      expect(mocks.defaultHandle).toHaveBeenCalledOnce();
    } finally { log.mockRestore(); }
  });
  it.each(['explicit-first', 'global-first'])('registers the default session only once via %s', order => {
    if (order === 'explicit-first') {
      internalPageRegistry.initializeProtocolHandler(mocks.defaultSession as any);
      internalPageRegistry.initializeProtocolHandler();
    } else {
      internalPageRegistry.initializeProtocolHandler();
      internalPageRegistry.initializeProtocolHandler(mocks.defaultSession as any);
    }
    expect(mocks.defaultHandle).toHaveBeenCalledOnce();
  });
});
