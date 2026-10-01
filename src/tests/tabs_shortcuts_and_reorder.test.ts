import { describe, expect, it, vi, beforeEach } from 'vitest';

const {
  mockIsDestroyedWin,
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockBrowserViewCtor,
} = vi.hoisted(() => {
  function createMockWebContents() {
    return {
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
      openDevTools: vi.fn(),
      closeDevTools: vi.fn(),
      isDevToolsOpened: vi.fn(() => false),
      discard: vi.fn(),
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
      webContents: { send: vi.fn(), on: vi.fn() },
      addBrowserView: vi.fn(),
      removeBrowserView: vi.fn(),
      setTopBrowserView: vi.fn(),
      setBrowserView: vi.fn(),
      getBrowserView: vi.fn(() => null),
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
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
  session: {
    defaultSession: { protocol: { handle: vi.fn() } },
    fromPartition: vi.fn(() => ({ protocol: { handle: vi.fn() } })),
  },
}));

import {
  createTab,
  switchToTab,
  closeTab,
  reorderTabs,
  reopenClosedTab,
  switchNextTab,
  switchPreviousTab,
  switchToTabIndex,
  handleTabKeyboardShortcut,
  getBrowserTabs,
  getActiveTabId,
  getClosedTabsHistory,
  registerTabsRuntime,
  setOverlayState,
  isOverlayActive,
  updateOverlayState,
  suspendInactiveTabs,
} from '../main/tabs';

describe('tabs reordering and shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsDestroyedWin.mockReturnValue(false);
    getBrowserTabs().clear();
    getClosedTabsHistory().length = 0;
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
    });
  });

  describe('reorderTabs', () => {
    it('reorders tabs according to the specified array of IDs', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      const tab3 = createTab('https://tab3.com');

      expect(Array.from(getBrowserTabs().keys())).toEqual([tab1, tab2, tab3]);

      // Move tab3 to the beginning: [tab3, tab1, tab2]
      const success = reorderTabs([tab3, tab1, tab2]);
      expect(success).toBe(true);
      expect(Array.from(getBrowserTabs().keys())).toEqual([tab3, tab1, tab2]);

      // Checks that tabs-list was emitted to renderer
      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tabs-list', {
        tabs: expect.arrayContaining([
          expect.objectContaining({ id: tab3 }),
          expect.objectContaining({ id: tab1 }),
          expect.objectContaining({ id: tab2 }),
        ]),
        activeTabId: getActiveTabId(),
      });
    });

    it('preserves tabs that were not included in the reordered array at the end', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      const tab3 = createTab('https://tab3.com');

      reorderTabs([tab2]);
      expect(Array.from(getBrowserTabs().keys())).toEqual([tab2, tab1, tab3]);
    });
  });

  describe('createTab navigation target validation', () => {
    it('rejects empty or blocked targets before constructing a BrowserView', () => {
      expect(createTab('')).toBe('');
      expect(createTab('javascript:alert(1)')).toBe('');
      expect(mockBrowserViewCtor).not.toHaveBeenCalled();
    });

    it('resolves a search target before loading it into a new tab', () => {
      const tabId = createTab('search the web');
      const tab = getBrowserTabs().get(tabId);

      expect(tab?.url).toBe('https://www.google.com/search?q=search%20the%20web');
      expect(tab?.view.webContents.loadURL).toHaveBeenCalledWith('https://www.google.com/search?q=search%20the%20web');
    });
  });

  describe('closedTabsHistory and reopenClosedTab', () => {
    it('saves closed tabs in history and reopens them', () => {
      createTab('https://example.com/one');
      const tab2 = createTab('https://example.com/two');
      switchToTab(tab2);

      closeTab(tab2);
      expect(getClosedTabsHistory()).toEqual([
        expect.objectContaining({ url: 'https://example.com/two' }),
      ]);

      const reopenedId = reopenClosedTab();
      expect(reopenedId).toBeTruthy();
      expect(getClosedTabsHistory()).toHaveLength(0);
      expect(getActiveTabId()).toBe(reopenedId);
    });

    it('returns null if no closed tabs are in history', () => {
      expect(reopenClosedTab()).toBeNull();
    });
  });

  describe('switchNextTab and switchPreviousTab', () => {
    it('cycles forward and backward through tabs', () => {
      const tab1 = createTab('https://one.com');
      const tab2 = createTab('https://two.com');
      const tab3 = createTab('https://three.com');
      switchToTab(tab1);

      expect(getActiveTabId()).toBe(tab1);

      // Next tab -> tab2
      expect(switchNextTab()).toBe(true);
      expect(getActiveTabId()).toBe(tab2);

      // Next tab -> tab3
      expect(switchNextTab()).toBe(true);
      expect(getActiveTabId()).toBe(tab3);

      // Next tab cycles back -> tab1
      expect(switchNextTab()).toBe(true);
      expect(getActiveTabId()).toBe(tab1);

      // Prev tab cycles backward -> tab3
      expect(switchPreviousTab()).toBe(true);
      expect(getActiveTabId()).toBe(tab3);

      // Prev tab -> tab2
      expect(switchPreviousTab()).toBe(true);
      expect(getActiveTabId()).toBe(tab2);
    });
  });

  describe('switchToTabIndex', () => {
    it('switches to tab by 0-based index and 8 for the last tab', () => {
      const tab1 = createTab('https://one.com');
      const tab2 = createTab('https://two.com');
      const tab3 = createTab('https://three.com');
      switchToTab(tab1);

      // Switch to index 1 (second tab)
      expect(switchToTabIndex(1)).toBe(true);
      expect(getActiveTabId()).toBe(tab2);

      // Switch to index 8 (representing 9th or last tab)
      expect(switchToTabIndex(8)).toBe(true);
      expect(getActiveTabId()).toBe(tab3);

      // Switch to index 0 (first tab)
      expect(switchToTabIndex(0)).toBe(true);
      expect(getActiveTabId()).toBe(tab1);
    });
  });

  describe('handleTabKeyboardShortcut', () => {
    it('creates a new tab with Cmd+T / Ctrl+T', () => {
      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 't',
        meta: true,
        control: true,
      });
      expect(handled).toBe(true);
      expect(getBrowserTabs().size).toBe(1);
    });

    it('closes the active tab with Cmd+W / Ctrl+W', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      switchToTab(tab2);

      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 'w',
        meta: true,
        control: true,
      });
      expect(handled).toBe(true);
      expect(getBrowserTabs().has(tab2)).toBe(false);
      expect(getBrowserTabs().has(tab1)).toBe(true);
    });

    it('reopens closed tab with Cmd+Shift+T / Ctrl+Shift+T', () => {
      const tab1 = createTab('https://tab1.com');
      closeTab(tab1);

      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 't',
        shift: true,
        meta: true,
        control: true,
      });
      expect(handled).toBe(true);
      expect(getBrowserTabs().size).toBe(1);
    });

    it('switches next tab with Ctrl+Tab', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      switchToTab(tab1);

      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        control: true,
        shift: false,
      });
      expect(handled).toBe(true);
      expect(getActiveTabId()).toBe(tab2);
    });

    it('switches previous tab with Ctrl+Shift+Tab', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      switchToTab(tab2);

      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        control: true,
        shift: true,
      });
      expect(handled).toBe(true);
      expect(getActiveTabId()).toBe(tab1);
    });

    it('switches to tab index with Cmd/Ctrl+1..9', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      const tab3 = createTab('https://tab3.com');
      switchToTab(tab1);

      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: '2',
        meta: true,
        control: true,
      });
      expect(handled).toBe(true);
      expect(getActiveTabId()).toBe(tab2);

      // Cmd+9 switches to last tab (tab3)
      const handled9 = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: '9',
        meta: true,
        control: true,
      });
      expect(handled9).toBe(true);
      expect(getActiveTabId()).toBe(tab3);
    });
  });

  describe('setOverlayState and modal visibility', () => {
    it('sets BrowserView bounds to zero when overlays are active and restores on close', () => {
      const tab1 = createTab('https://tab1.com');
      const tab = getBrowserTabs().get(tab1);
      expect(tab).toBeDefined();

      setOverlayState('privacy-manager', true);
      expect(isOverlayActive()).toBe(true);
      expect(tab!.view.setBounds).toHaveBeenCalledWith({ x: 0, y: 124, width: 0, height: 0 });

      // Add another overlay
      setOverlayState('site-permissions-dropdown', true);
      expect(isOverlayActive()).toBe(true);

      // Remove one overlay - still active
      setOverlayState('privacy-manager', false);
      expect(isOverlayActive()).toBe(true);

      // Remove all overlays - restores normal bounds
      setOverlayState('site-permissions-dropdown', false);
      expect(isOverlayActive()).toBe(false);
      expect(tab!.view.setBounds).toHaveBeenCalledWith({ x: 0, y: 124, width: 1200, height: 676 });
    });

    it('emits tab-preview-updated to renderer when opening and closing overlay', () => {
      const tab1 = createTab('https://tab1.com');
      switchToTab(tab1);
      const tab = getBrowserTabs().get(tab1)!;
      tab.previewDataUrl = 'data:image/png;base64,mockPreview';

      mockMainWindow.webContents.send.mockClear();
      setOverlayState('test-modal', true);

      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-preview-updated', {
        tabId: tab1,
        dataUrl: 'data:image/png;base64,mockPreview',
      });

      mockMainWindow.webContents.send.mockClear();
      setOverlayState('test-modal', false);

      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-preview-updated', {
        tabId: tab1,
        dataUrl: null,
      });
    });

    it('clears a stale overlay when an agent task starts and restores the live BrowserView', () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);

      setOverlayState('omnibox-dropdown', true);
      expect(isOverlayActive()).toBe(true);

      updateOverlayState(true);

      expect(isOverlayActive()).toBe(false);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 1200, height: 676 });
      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-preview-updated', {
        tabId,
        dataUrl: null,
      });
    });

    it('keeps the live BrowserView visible when a renderer opens an overlay during an agent task', () => {
      let busy = true;
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        isBusy: () => busy,
      });
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);

      setOverlayState('omnibox-dropdown', true);

      expect(isOverlayActive()).toBe(false);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 1200, height: 676 });
      expect(mockMainWindow.webContents.send).not.toHaveBeenCalledWith('tab-preview-updated', {
        tabId,
        dataUrl: expect.any(String),
      });

      busy = false;
      setOverlayState('omnibox-dropdown', true);
      expect(isOverlayActive()).toBe(true);
      setOverlayState('omnibox-dropdown', false);
    });

    it('does not publish a page capture after its overlay has already closed', async () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);
      let resolveCapture!: (image: { isEmpty: () => boolean; toDataURL: () => string }) => void;
      (tab.view.webContents as any).capturePage = vi.fn(() => new Promise((resolve) => {
        resolveCapture = resolve;
      }));

      setOverlayState('history-dropdown', true);
      setOverlayState('history-dropdown', false);
      resolveCapture({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,late' });
      await Promise.resolve();

      expect(mockMainWindow.webContents.send).not.toHaveBeenCalledWith('tab-preview-updated', {
        tabId,
        dataUrl: 'data:image/png;base64,late',
      });
      expect(mockMainWindow.webContents.send).toHaveBeenLastCalledWith('tab-preview-updated', {
        tabId,
        dataUrl: null,
      });
    });
  });

  describe('Tab Sleeper (suspendInactiveTabs)', () => {
    it('discards inactive background tabs while preserving the active tab', () => {
      const tab1 = createTab('https://tab1.com');
      const tab2 = createTab('https://tab2.com');
      const tab3 = createTab('https://tab3.com');

      switchToTab(tab2); // tab2 is active

      const t1 = getBrowserTabs().get(tab1)!;
      const t2 = getBrowserTabs().get(tab2)!;
      const t3 = getBrowserTabs().get(tab3)!;

      const suspendedCount = suspendInactiveTabs();
      expect(suspendedCount).toBe(2);

      expect((t1.view.webContents as any).discard).toHaveBeenCalledTimes(1);
      expect((t2.view.webContents as any).discard).not.toHaveBeenCalled();
      expect((t3.view.webContents as any).discard).toHaveBeenCalledTimes(1);
    });
  });
});
