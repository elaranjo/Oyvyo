import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockWebContentsViewCtor,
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

  function createMockWebContentsView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  const isDestroyedWin = vi.fn(() => false);

  return {
    mockMainWindow: {
      webContents: { id: 1, send: vi.fn(), on: vi.fn(), isDestroyed: () => false },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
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
      isAsyncEncryptionAvailable: vi.fn(async () => false),
      encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
      decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
      setUsePlainTextEncryption: vi.fn(),
    },
    mockWebContentsViewCtor: vi.fn(function MockWebContentsView() { return createMockWebContentsView(); }),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  WebContentsView: mockWebContentsViewCtor,
  session: {
    defaultSession: { protocol: { handle: vi.fn() } },
    fromPartition: vi.fn(() => ({ protocol: { handle: vi.fn() } })),
  },
}));

import {
  createTab,
  switchToTab,
  getBrowserTabs,
  registerTabsRuntime,
  handleTabKeyboardShortcut,
  resetBrowserTabsForTests,} from '../main/tabs';

describe('Navigation Commands and Shortcuts Dispatcher (Tasks 5.1, 5.2, 5.3, 5.4)', () => {
  beforeEach(() => {
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
    });

    resetBrowserTabsForTests();
  });

  it('handles Cmd+L / Ctrl+L shortcut to trigger focus-location', () => {
    mockMainWindow.webContents.send.mockClear();
    const handled = handleTabKeyboardShortcut({
      type: 'keyDown',
      key: 'l',
      meta: true,
      control: true,
    });

    expect(handled).toBe(true);
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('navigation:focus-location');
  });

  it('handles Cmd+R / F5 reload shortcut on active tab', () => {
    const tabId = createTab('https://example.com');
    switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    const reloadSpy = vi.spyOn(tab.view.webContents, 'reload');

    const handled = handleTabKeyboardShortcut({
      type: 'keyDown',
      key: 'r',
      meta: true,
      control: true,
    });

    expect(handled).toBe(true);
    expect(reloadSpy).toHaveBeenCalled();
  });

  it('handles Escape shortcut to stop loading when active tab is loading', () => {
    const tabId = createTab('https://example.com');
    switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    tab.isLoading = true;
    const stopSpy = vi.spyOn(tab.view.webContents, 'stop');

    const handled = handleTabKeyboardShortcut({
      type: 'keyDown',
      key: 'escape',
    });

    expect(handled).toBe(true);
    expect(stopSpy).toHaveBeenCalled();
  });
});
