import { describe, expect, it, vi, beforeEach } from 'vitest';

const {
  mockMainWindow,
} = vi.hoisted(() => {
  return {
    mockMainWindow: {
      webContents: { send: vi.fn(), on: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: vi.fn(() => false),
    },
  };
});

vi.mock('electron', () => {
  class MockWebContentsView {
    webContents: any;
    setBounds = vi.fn();
    constructor() {
      this.webContents = {
        send: vi.fn(),
        setWindowOpenHandler: vi.fn(),
        loadURL: vi.fn(async () => undefined),
        setBounds: vi.fn(),
        isDestroyed: vi.fn(() => false),
        close: vi.fn(),
        destroy: vi.fn(),
        on: vi.fn(),
        navigationHistory: {
          canGoBack: vi.fn(() => true),
          canGoForward: vi.fn(() => true),
          getActiveIndex: vi.fn(() => 1),
          length: 3,
          getEntryAtIndex: vi.fn((idx: number) => {
            const entries = [
              { url: 'https://example.com/first', title: 'First Page' },
              { url: 'https://example.com/second', title: 'Second Page' },
              { url: 'https://example.com/third', title: 'Third Page' },
            ];
            return entries[idx];
          }),
          goToIndex: vi.fn(),
        },
        canGoBack: vi.fn(() => true),
        canGoForward: vi.fn(() => true),
        goBack: vi.fn(),
        goForward: vi.fn(),
        getURL: vi.fn(() => 'https://example.com/second'),
        reload: vi.fn(),
        openDevTools: vi.fn(),
        closeDevTools: vi.fn(),
        isDevToolsOpened: vi.fn(() => false),
      };
    }
  }

  return {
    WebContentsView: MockWebContentsView,
    BrowserWindow: vi.fn(),
    session: {
      defaultSession: { protocol: { handle: vi.fn() } },
      fromPartition: vi.fn(() => ({ protocol: { handle: vi.fn() } })),
    },
    app: {
      getPath: vi.fn(() => '/tmp/fake-user-data'),
      isReady: vi.fn(() => true),
      commandLine: { appendSwitch: vi.fn() },
    },
    safeStorage: {
      isAsyncEncryptionAvailable: vi.fn(async () => false),
      encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
      decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
    },
  };
});

import {
  registerTabsRuntime,
  createTab,
  switchToTab,
  getTabNavigationState,
  goToTabHistoryIndex,
  notifyNavigationState,
  closeTab,
  getBrowserTabs,
} from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';

describe('Tabs Navigation State & History Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    windowContextRegistry.clear();
    windowContextRegistry.bindWindow(mockMainWindow as any, {
      id: 'default', name: 'Default', partition: 'persist:default', isDefault: true,
    } as any);
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
    });
  });

  it('returns empty navigation state when no active tab exists', () => {
    const state = getTabNavigationState('non-existent-id');
    expect(state.canGoBack).toBe(false);
    expect(state.canGoForward).toBe(false);
    expect(state.entries).toEqual([]);
    expect(state.activeIndex).toBe(-1);
  });

  it('extracts canGoBack, canGoForward, activeIndex, and entries from webContents navigationHistory', () => {
    const tabId = createTab('https://example.com/start');
    switchToTab(tabId);

    const state = getTabNavigationState(tabId);
    expect(state.canGoBack).toBe(true);
    expect(state.canGoForward).toBe(true);
    expect(state.activeIndex).toBe(1);
    expect(state.entries).toHaveLength(3);
    expect(state.entries[0]).toEqual({
      index: 0,
      url: 'https://example.com/first',
      title: 'First Page',
    });
    expect(state.entries[1]).toEqual({
      index: 1,
      url: 'https://example.com/second',
      title: 'Second Page',
    });
    expect(state.entries[2]).toEqual({
      index: 2,
      url: 'https://example.com/third',
      title: 'Third Page',
    });
  });

  it('navigates to a specific history index via goToTabHistoryIndex', () => {
    const tabId = createTab('https://example.com/start');
    switchToTab(tabId);

    const success = goToTabHistoryIndex(0, tabId);
    expect(success).toBe(true);

    // Checks that navigation-state-changed was notified to mainWindow
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith(
      'navigation-state-changed',
      expect.objectContaining({
        canGoBack: true,
        canGoForward: true,
        activeIndex: 1,
      })
    );
  });

  it('notifies renderer with navigation-state-changed on notifyNavigationState', () => {
    const tabId = createTab('https://example.com/start');
    switchToTab(tabId);

    notifyNavigationState();
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith(
      'navigation-state-changed',
      expect.objectContaining({
        canGoBack: true,
        canGoForward: true,
        activeIndex: 1,
        entries: expect.any(Array),
      })
    );
  });

  it('destroys an orphaned private WebContents without routing it through the global window', () => {
    let ownerWindowAlive = true;
    const privateWindow = {
      id: 901,
      webContents: { id: 901, send: vi.fn(), once: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: vi.fn(() => !ownerWindowAlive),
    };
    const privateContext = {
      id: 'profile-private-close-test',
      name: 'Private cleanup test',
      partition: 'private:session-close-test',
      isDefault: false,
    } as any;
    windowContextRegistry.bindWindow(privateWindow as any, privateContext);
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      getWindowById: (id) => id === 'window-901' && ownerWindowAlive ? privateWindow as any : null,
      isBusy: () => false,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
    });

    const tabId = createTab('https://private.example', privateContext, { targetWindowId: 'window-901' });
    expect(tabId).toBeTruthy();
    const tab = getBrowserTabs().get(tabId)!;

    const unloadListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'will-prevent-unload')?.[1];
    expect(unloadListener).toBeTypeOf('function');
    (tab as any).beforeUnloadAllowOnce = true;
    const preventDefault = vi.fn();
    unloadListener({ preventDefault, returnValue: false });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect((tab as any).beforeUnloadAllowOnce).toBe(false);

    ownerWindowAlive = false;
    expect(closeTab(tabId, {
      includePinned: true,
      applyLastTabPolicy: false,
      confirmSensitive: true,
      confirmBeforeUnload: true,
      forceCloseForClosedOwner: true,
    })).toBe(true);

    expect(tab.view.webContents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false });
    expect(privateWindow.contentView.removeChildView).not.toHaveBeenCalled();
    expect(mockMainWindow.contentView.removeChildView).not.toHaveBeenCalled();
  });
});
