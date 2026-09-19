import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockIsDestroyedWin,
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockBrowserViewCtor,
} = vi.hoisted(() => {
  function createMockWebContents() {
    return {
      id: 10,
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(async () => undefined),
      setBounds: vi.fn(),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(),
      on: vi.fn(),
      canGoBack: vi.fn(() => false),
      canGoForward: vi.fn(() => false),
      goBack: vi.fn(),
      goForward: vi.fn(),
      getURL: vi.fn(() => ''),
      reload: vi.fn(),
      stop: vi.fn(),
      openDevTools: vi.fn(),
      closeDevTools: vi.fn(),
      isDevToolsOpened: vi.fn(() => false),
    };
  }

  function createMockBrowserView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  const isDestroyedWin = vi.fn(() => false);

  return {
    mockIsDestroyedWin: isDestroyedWin,
    mockMainWindow: {
      webContents: { id: 1, send: vi.fn(), on: vi.fn(), isDestroyed: () => false },
      addBrowserView: vi.fn(),
      removeBrowserView: vi.fn(),
      setTopBrowserView: vi.fn(),
      setBrowserView: vi.fn(),
      getBrowserView: vi.fn(() => null),
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      getBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: isDestroyedWin,
    },
    mockApp: {
      getPath: vi.fn(() => '/tmp/fake-user-data'),
      isReady: vi.fn(() => true),
      commandLine: { appendSwitch: vi.fn() },
    },
    mockSafeStorage: {
      isEncryptionAvailable: vi.fn(() => false),
      encryptString: vi.fn(() => ({ toString: () => 'cipher' })),
      decryptString: vi.fn(),
      setUsePlainTextEncryption: vi.fn(),
    },
    mockBrowserViewCtor: vi.fn(() => createMockBrowserView()),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  BrowserView: mockBrowserViewCtor,
}));

import {
  createTab,
  switchToTab,
  getBrowserTabs,
  getActiveTabId,
  registerTabsRuntime,
  categorizeErrorCode,
  updateTabSnapshot,
  notifyNavigationState,
} from '../main/tabs';

describe('Navigation Snapshot and Tab Events (Tasks 2.1, 2.2, 2.3, 2.4, 2.5)', () => {
  let mockBrowserManager: any;

  beforeEach(() => {
    mockBrowserManager = {
      attachToTab: vi.fn().mockResolvedValue({}),
    };

    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
      getBrowserManager: () => mockBrowserManager,
    });

    const tabs = getBrowserTabs();
    tabs.clear();
  });

  it('maintains increasing revisions and full snapshot metadata on tab', () => {
    const tabId = createTab('https://example.com/initial');
    const tab = getBrowserTabs().get(tabId)!;

    expect(tab.snapshot).toBeDefined();
    const rev1 = tab.snapshot!.revision;
    expect(rev1).toBeGreaterThanOrEqual(1);
    expect(tab.snapshot!.committedUrl).toBe('https://example.com/initial');
    expect(tab.snapshot!.originKind).toBe('secure-web');
    expect(tab.snapshot!.securityState).toBe('secure');

    // Update tab URL and generate new snapshot
    tab.url = 'https://example.com/second';
    const snap2 = updateTabSnapshot(tab);
    expect(snap2.revision).toBe(rev1 + 1);
    expect(snap2.committedUrl).toBe('https://example.com/second');
  });

  it('categorizes error codes accurately for main-frame failures', () => {
    expect(categorizeErrorCode(-105)).toBe('dns');
    expect(categorizeErrorCode(-106)).toBe('offline');
    expect(categorizeErrorCode(-118)).toBe('timeout');
    expect(categorizeErrorCode(-200)).toBe('tls');
    expect(categorizeErrorCode(-3)).toBe('aborted');
    expect(categorizeErrorCode(-10)).toBe('blocked');
    expect(categorizeErrorCode(-101)).toBe('network');
  });

  it('synchronizes BrowserManager before notifying renderer on tab switch (Task 2.5)', () => {
    const tab1 = createTab('https://tab1.com');
    const tab2 = createTab('https://tab2.com');

    switchToTab(tab2);

    expect(mockBrowserManager.attachToTab).toHaveBeenCalledWith(
      tab2,
      expect.objectContaining({ url: 'https://tab2.com' })
    );
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tabs-list', expect.any(Object));
    expect(getActiveTabId()).toBe(tab2);
  });

  it('publishes navigation snapshot over IPC on notifyNavigationState', () => {
    const tabId = createTab('https://tab.example.com');
    switchToTab(tabId);

    mockMainWindow.webContents.send.mockClear();
    notifyNavigationState();

    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith(
      'navigation-state-changed',
      expect.any(Object)
    );
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith(
      'navigation:snapshot-changed',
      expect.objectContaining({
        tabId,
        committedUrl: 'https://tab.example.com',
      })
    );
  });
});
