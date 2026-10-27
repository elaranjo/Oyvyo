import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockClipboard, mockDialog } = vi.hoisted(() => ({
  mockClipboard: {
    writeText: vi.fn(),
    readText: vi.fn(() => ''),
  },
  mockDialog: {
    showSaveDialog: vi.fn(),
  },
}));

vi.mock('electron', () => ({
  clipboard: mockClipboard,
  dialog: mockDialog,
  app: {
    getPath: vi.fn(() => '/tmp/fake-user-data'),
    isReady: vi.fn(() => true),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => false),
    encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
    decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
  },
}));

import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import { zoomStore } from '../tools/zoom_store';
import {
  ZOOM_LEVELS,
  DEFAULT_ZOOM_LEVEL,
  clampZoomLevel,
  getNextZoomLevel,
  extractCanonicalOrigin,
} from '../tools/types';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';

describe('Page Tools Prerequisites and Contracts (Task 1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    zoomStore.clearCache();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('1.1: defines zoom levels correctly covering 25% to 500%', () => {
    expect(ZOOM_LEVELS).toBeDefined();
    expect(ZOOM_LEVELS[0]).toBe(0.25);
    expect(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]).toBe(5.0);
    expect(DEFAULT_ZOOM_LEVEL).toBe(1.0);
    expect(ZOOM_LEVELS).toContain(1.0);

    // Zoom-in navigation
    expect(getNextZoomLevel(1.0, 'in')).toBe(1.1);
    expect(getNextZoomLevel(5.0, 'in')).toBe(5.0); // max clamp

    // Zoom-out navigation
    expect(getNextZoomLevel(1.0, 'out')).toBe(0.9);
    expect(getNextZoomLevel(0.25, 'out')).toBe(0.25); // min clamp
  });

  it('1.2: executes safe CommandResult envelope structure', async () => {
    const mockTab: any = {
      id: 'tab-123',
      url: 'https://example.com',
      snapshot: { committedUrl: 'https://example.com' },
      view: {
        webContents: {
          isDestroyed: () => false,
          getZoomFactor: () => 1.0,
          setZoomFactor: vi.fn(),
        },
      },
    };

    vi.spyOn(tabsModule, 'getActiveTab').mockReturnValue(mockTab);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({
      id: 'profile-a',
      name: 'Profile A',
      isDefault: true,
    } as any);

    const result = await pageToolsDispatcher.executeCommand('get-zoom');
    expect(result).toBeDefined();
    expect(result.status).toBe('success');
    expect(result.data).toBeDefined();
    expect(result.data?.zoomFactor).toBe(1.0);
    expect(result.tabId).toBe('tab-123');
  });

  it('1.3: enforces agent-control blocking policy for mutating commands', async () => {
    const mockTab: any = {
      id: 'tab-123',
      url: 'https://example.com/page',
      snapshot: { committedUrl: 'https://example.com/page' },
      view: {
        webContents: {
          isDestroyed: () => false,
          getZoomFactor: () => 1.0,
          setZoomFactor: vi.fn(),
          print: vi.fn(),
        },
      },
    };

    vi.spyOn(tabsModule, 'getActiveTab').mockReturnValue(mockTab);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({
      id: 'profile-a',
      name: 'Profile A',
      isDefault: true,
    } as any);

    // Set agent control to active
    pageToolsDispatcher.setAgentStatus(true, 'AI');

    // Mutating command should be blocked
    const zoomInRes = await pageToolsDispatcher.executeCommand('zoom-in');
    expect(zoomInRes.status).toBe('error');
    expect(zoomInRes.error).toContain('bloqueado temporariamente pelo agente');

    const printRes = await pageToolsDispatcher.executeCommand('print');
    expect(printRes.status).toBe('error');
    expect(printRes.error).toContain('bloqueado temporariamente pelo agente');

    // Read-only command (copy-url, get-zoom) should succeed
    const copyRes = await pageToolsDispatcher.executeCommand('copy-url');
    expect(copyRes.status).toBe('success');
    expect(copyRes.data?.url).toBe('https://example.com/page');
  });

  it('1.4 & 1.5: canonical origin and zoom step math contracts', () => {
    expect(extractCanonicalOrigin('https://Sub.Domain.COM:8080/path?q=1#frag')).toBe('https://sub.domain.com:8080');
    expect(extractCanonicalOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(extractCanonicalOrigin('oyvyo://newtab')).toBeNull();
    expect(extractCanonicalOrigin('about:blank')).toBeNull();
    expect(extractCanonicalOrigin('javascript:alert(1)')).toBeNull();

    expect(clampZoomLevel(0.1)).toBe(0.25);
    expect(clampZoomLevel(10.0)).toBe(5.0);
  });
});
