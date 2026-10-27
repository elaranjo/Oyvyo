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
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { clipboard, dialog } from 'electron';

describe('Copy URL, Save Page and Share (Task 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('6.1: copies URL exclusively from committed navigation snapshot of active tab', async () => {
    const mockTab: any = {
      id: 'tab-c1',
      profileId: 'default',
      url: 'https://example.com/draft',
      snapshot: { committedUrl: 'https://example.com/committed-page' },
      view: { webContents: { isDestroyed: () => false } },
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);

    const result = await pageToolsDispatcher.executeCommand('copy-url', mockTab.view.webContents);
    expect(result.status).toBe('success');
    expect(result.data?.url).toBe('https://example.com/committed-page');
    expect(clipboard.writeText).toHaveBeenCalledWith('https://example.com/committed-page');
  });

  it('6.2: saves page via dialog with HTML/MHTML support', async () => {
    const mockWebContents = {
      isDestroyed: () => false,
      savePage: vi.fn().mockResolvedValue(undefined),
    };

    const mockTab: any = {
      id: 'tab-s1',
      profileId: 'default',
      title: 'Saved Page',
      url: 'https://example.com',
      snapshot: { committedUrl: 'https://example.com' },
      view: { webContents: mockWebContents },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/path/to/page.html' });

    const result = await pageToolsDispatcher.executeCommand('save-page', mockWebContents as any);
    expect(result.status).toBe('success');
    expect(result.data?.filePath).toBe('/path/to/page.html');
    expect(mockWebContents.savePage).toHaveBeenCalledWith('/path/to/page.html', 'HTMLComplete');
  });

  it('6.3: returns clean error/status for share when unsupported rather than crashing', async () => {
    const mockTab: any = {
      id: 'tab-share',
      profileId: 'default',
      url: 'https://example.com',
      snapshot: { committedUrl: 'https://example.com' },
      view: { webContents: { isDestroyed: () => false } },
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);

    const result = await pageToolsDispatcher.executeCommand('share-page', mockTab.view.webContents);
    expect(result.status === 'success' || result.status === 'error').toBe(true);
    if (result.status === 'success') {
      expect(result.data?.url).toBe('https://example.com');
    }
  });
});
