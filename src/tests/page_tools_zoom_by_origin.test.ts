import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import { ZoomStore, zoomStore } from '../tools/zoom_store';
import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';

describe('Zoom by Origin and Profile (Task 3)', () => {
  it('does not disclose private profile IDs or error text when zoom storage fails', () => {
    const privateMarker = 'SYNTHETIC_PRIVATE_ZOOM_947';
    const store = new ZoomStore({ getProfileDirectory: () => '/synthetic-fixture' } as any);
    const exists = vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    const read = vi.spyOn(fs, 'readFileSync').mockImplementation(() => { throw new Error(privateMarker); });
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error(privateMarker); });
    const unlink = vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(store.load(privateMarker)).toEqual({});
      store.save(privateMarker);
      expect(warn).toHaveBeenCalledOnce(); expect(error).toHaveBeenCalledOnce();
      expect(JSON.stringify([warn.mock.calls, error.mock.calls])).not.toContain(privateMarker);
      expect(warn.mock.calls[0][1]).toMatchObject({ code: 'operation_failed', name: 'Error', profileId: expect.stringMatching(/^[a-f0-9]{32}$/) });
    } finally { exists.mockRestore(); read.mockRestore(); write.mockRestore(); unlink.mockRestore(); warn.mockRestore(); error.mockRestore(); }
  });

  it('does not disclose an untrusted zoom exception to application logs', () => {
    const privateMarker = 'SYNTHETIC_PRIVATE_ZOOM_ERROR_947';
    const zoom = vi.spyOn(zoomStore, 'resolveEffectiveZoom').mockReturnValue({ zoomLevel: 1, hasOverride: false, isDefault: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tab: any = { url: 'https://public.test/', view: { webContents: { isDestroyed: () => false, setZoomFactor: () => { throw new Error(privateMarker); } } } };
    try {
      pageToolsDispatcher.applyEffectiveZoom(tab, 'profile');
      expect(warn).toHaveBeenCalledOnce();
      expect(JSON.stringify(warn.mock.calls)).not.toContain(privateMarker);
      expect(warn.mock.calls[0][1]).toMatchObject({ code: 'operation_failed', name: 'Error' });
    } finally { zoom.mockRestore(); warn.mockRestore(); }
  });
  let profileId1: string;
  let profileIdAlpha: string;
  let profileIdBeta: string;
  let profileIdX: string;

  beforeEach(() => {
    vi.clearAllMocks();
    const idSuffix = Math.random().toString(36).substring(2, 9);
    profileId1 = `test-profile-1-${idSuffix}`;
    profileIdAlpha = `test-profile-alpha-${idSuffix}`;
    profileIdBeta = `test-profile-beta-${idSuffix}`;
    profileIdX = `test-profile-x-${idSuffix}`;
    zoomStore.clearCache();
  });

  it('3.1: resolves zoom in layers: origin override -> profile default -> fallback', () => {
    // No override -> profile default (e.g. 1.25)
    const resolvedDefault = zoomStore.resolveEffectiveZoom(profileId1, 'https://example.com', 1.25);
    expect(resolvedDefault.zoomLevel).toBe(1.25);
    expect(resolvedDefault.hasOverride).toBe(false);
    expect(resolvedDefault.isDefault).toBe(true);

    // Set override to 1.50
    zoomStore.setOriginZoom(profileId1, 'https://example.com/subpage', 1.5);
    const resolvedOverride = zoomStore.resolveEffectiveZoom(profileId1, 'https://example.com/another', 1.25);
    expect(resolvedOverride.zoomLevel).toBe(1.5);
    expect(resolvedOverride.hasOverride).toBe(true);
    expect(resolvedOverride.isDefault).toBe(false);
  });

  it('3.2: isolates zoom overrides between different ProfileContexts for the same origin', () => {
    zoomStore.setOriginZoom(profileIdAlpha, 'https://github.com', 1.75);

    // profile-alpha gets 1.75
    expect(zoomStore.getOriginZoom(profileIdAlpha, 'https://github.com')).toBe(1.75);

    // profile-beta gets undefined (no override) and falls back to its profile default (e.g. 0.9)
    expect(zoomStore.getOriginZoom(profileIdBeta, 'https://github.com')).toBeUndefined();
    const betaResolved = zoomStore.resolveEffectiveZoom(profileIdBeta, 'https://github.com', 0.9);
    expect(betaResolved.zoomLevel).toBe(0.9);
    expect(betaResolved.hasOverride).toBe(false);
  });

  it('3.3: resetting zoom (Ctrl+0) removes origin override and restores effective profile default', async () => {
    const mockWebContents = {
      isDestroyed: () => false,
      getZoomFactor: vi.fn().mockReturnValue(1.5),
      setZoomFactor: vi.fn(),
    };

    const mockTab: any = {
      id: 'tab-1',
      profileId: profileIdX,
      url: 'https://mysite.org/dashboard',
      view: { webContents: mockWebContents },
      snapshot: { committedUrl: 'https://mysite.org/dashboard' },
    };

    const mockContext = {
      id: profileIdX,
      name: 'Profile X',
      isDefault: false,
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue(mockContext as any);
    vi.spyOn(windowContextRegistry, 'getContextForWindow').mockReturnValue(mockContext as any);

    // First, set an override of 1.5
    zoomStore.setOriginZoom(profileIdX, 'https://mysite.org', 1.5);
    expect(zoomStore.getOriginZoom(profileIdX, 'https://mysite.org')).toBe(1.5);

    // Execute zoom-reset
    const resetResult = await pageToolsDispatcher.executeCommand('zoom-reset', mockWebContents as any);
    expect(resetResult.status).toBe('success');
    expect(mockWebContents.setZoomFactor).toHaveBeenCalledWith(1.0); // profile default

    // Verify override was removed
    expect(zoomStore.getOriginZoom(profileIdX, 'https://mysite.org')).toBeUndefined();
  });

  it('3.4: does not persist zoom overrides for non-web origins (oyvyo://, about:blank)', () => {
    zoomStore.setOriginZoom(profileId1, 'oyvyo://newtab', 1.5);
    expect(zoomStore.getOriginZoom(profileId1, 'oyvyo://newtab')).toBeUndefined();

    zoomStore.setOriginZoom(profileId1, 'about:blank', 1.5);
    expect(zoomStore.getOriginZoom(profileId1, 'about:blank')).toBeUndefined();
  });
});
