import { sessionWindowId } from '../session/window_identity';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { SessionCoordinator } from '../session/session_coordinator';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const {
  mockIsDestroyedWin,
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockWebContentsViewCtor,
} = vi.hoisted(() => {
  let nextWebContentsId = 100;
  function createMockWebContents() {
    const listeners = new Map<string, (...args: any[]) => void>();
    return {
      id: nextWebContentsId++,
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(async () => undefined),
      setBounds: vi.fn(),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(() => listeners.get('destroyed')?.()),
      on: vi.fn((event: string, listener: (...args: any[]) => void) => { listeners.set(event, listener); }),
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

  function createMockWebContentsView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  const isDestroyedWin = vi.fn(() => false);

  return {
    mockIsDestroyedWin: isDestroyedWin,
    mockMainWindow: {
      webContents: { id: 1, send: vi.fn(), on: vi.fn(), once: vi.fn(), isDestroyed: () => false },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: isDestroyedWin,
    },
    mockApp: {
      focus: vi.fn(),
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
    mockWebContentsViewCtor: vi.fn(function MockWebContentsView(options: any) { void options; return createMockWebContentsView(); }),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  dialog: { showMessageBoxSync: () => 1 },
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
  closeTab,
  reorderTabs,
  reopenClosedTab,
  switchNextTab,
  switchPreviousTab,
  switchToTabIndex,
  handleTabKeyboardShortcut,
  getBrowserTabs,
  getBrowserTab,
  getWindowRefForTab,
  getActiveTabId,
  registerTabsRuntime,
  tabDomain,
  notifyTabsList,
  notifySessionChanged,
  captureSessionByProfile,
  captureClosingWindow,
  cancelClosingWindow,
  notifyNavigationState,
  setOverlayState,
  isOverlayActive,
  updateOverlayState,
  setCanvasBounds,
  suspendInactiveTabs,
  resetBrowserTabsForTests,
} from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';

describe('tabs reordering and shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete (mockMainWindow as any).id;
    windowContextRegistry.clear();
    mockIsDestroyedWin.mockReturnValue(false);
    resetBrowserTabsForTests();
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
    });
  });

  it('captures each live window in visual order even after the original primary closes', () => {
    const context = { id: 'capture', name: 'Capture', partition: 'persist:capture', status: 'active', isDefault: true } as const;
    const windows = [1, 2, 3].map(id => ({
      ...mockMainWindow, id, isDestroyed: (): boolean => false,
      webContents: { ...mockMainWindow.webContents, id },
      getBounds: mockMainWindow.getContentBounds, isMaximized: () => false,
    }));
    const notifyTabsChanged = vi.fn();
    registerTabsRuntime({
      getMainWindow: () => windows[0].isDestroyed() ? null : windows[0] as any,
      getWindowById: id => windows.find(win => id === `window-${win.id}`) as any,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
      getSessionCoordinator: () => ({ notifyTabsChanged } as any), isBusy: () => false,
    });
    const expected = windows.map(win => {
      windowContextRegistry.bindWindow(win as any, context);
      const options = { targetWindowId: `window-${win.id}`, activation: 'background' as const };
      const first = createTab('https://same.example/', context, options);
      const second = createTab('https://same.example/', context, options);
      switchToTab(second);
      return { ids: [first, second], active: 1 };
    });
    function verifyCapture() {
      notifySessionChanged();
      const snapshot = captureSessionByProfile().get(context.id)!.windows;
      expect(notifyTabsChanged.mock.lastCall).toEqual([context, snapshot]);
      return snapshot.map(win => ({ ids: win.tabs.map(tab => tab.id), active: win.activeTabIndex }));
    }
    expect(verifyCapture()).toEqual(expected);
    windowContextRegistry.unbindWindow(windows[0] as any);
    windows[0].isDestroyed = () => true;
    expect(verifyCapture()).toEqual(expected.slice(1));
    const survivor = expected[1].ids[0];
    expect(switchToTab(survivor)).toBe(true);
    notifyTabsList();
    expect(windows[1].webContents.send).toHaveBeenCalledWith('tabs-list', expect.objectContaining({ activeTabId: survivor }));
  });

  it('preserves the last window while draining and resumes live capture on a cancelled close', () => {
    const context = { id: 'last', name: 'Last', partition: 'persist:last', isDefault: true, status: 'active' } as const;
    const win = { ...mockMainWindow, id: 81, getBounds: mockMainWindow.getContentBounds, isMaximized: () => false };
    windowContextRegistry.bindWindow(win as any, context);
    registerTabsRuntime({ getMainWindow: () => win as any, isBusy: () => false,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any) });
    const id = createTab('https://last.example/', context);
    const before = captureClosingWindow(win as any, context);
    getBrowserTab(id)!.url = 'https://after-cancel.example/';
    expect(captureSessionByProfile().get(context.id)?.windows).toEqual([before]);
    cancelClosingWindow(win as any);
    expect(captureSessionByProfile().get(context.id)?.windows[0].tabs[0].url).toBe('https://after-cancel.example/');
  });

  it('returns a detached read-only view of registered tabs', () => {
    const id = createTab('https://snapshot.example');
    const snapshot = getBrowserTabs();
    expect(snapshot.get(id)).toBe(getBrowserTab(id));
    (snapshot as Map<string, unknown>).clear();
    expect(getBrowserTab(id)).toBeDefined();
  });

  it('installs tab listeners once and applies zoom with the owning profile on activation', () => {
    const suffix = `${Date.now()}-${Math.random()}`;
    const contextA = { id: `profile-a-${suffix}`, name: 'A', partition: `persist:a-${suffix}`, isDefault: true } as any;
    const contextB = { id: `profile-b-${suffix}`, name: 'B', partition: `persist:b-${suffix}`, isDefault: false } as any;
    const mainWindowId = 91001 + Math.floor(Math.random() * 1000);
    const secondaryWindowId = mainWindowId + 1001;
    const secondaryWindow = {
      id: secondaryWindowId,
      isDestroyed: () => false,
      webContents: { id: 902, send: vi.fn(), isDestroyed: () => false, once: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    } as any;
    const attachTabEventListeners = vi.fn();
    const applyEffectiveZoom = vi.fn();
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      getWindowById: id => id === `window-${mainWindowId}` ? mockMainWindow as any
        : id === `window-${secondaryWindowId}` ? secondaryWindow : null,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
      getPageToolsDispatcher: () => ({ attachTabEventListeners, applyEffectiveZoom } as any),
      isBusy: () => false,
    });
    (mockMainWindow as any).id = mainWindowId;
    windowContextRegistry.bindWindow(mockMainWindow as any, contextA);
    windowContextRegistry.bindWindow(secondaryWindow, contextB);

    const tabA = createTab('https://same-origin.example/a', contextA, {
      targetWindowId: `window-${mainWindowId}`, activation: 'background',
    });
    const tabB = createTab('https://same-origin.example/b', contextB, {
      targetWindowId: `window-${secondaryWindowId}`, activation: 'background',
    });
    expect(tabA).not.toBe('');
    expect(tabB).not.toBe('');
    expect(attachTabEventListeners.mock.calls.map(([tab, profileId]) => [tab.id, profileId]))
      .toEqual([[tabA, contextA.id], [tabB, contextB.id]]);

    expect(switchToTab(tabB)).toBe(true);
    expect(switchToTab(tabB)).toBe(true);
    expect(switchToTab(tabA)).toBe(true);

    expect(attachTabEventListeners).toHaveBeenCalledTimes(2);
    expect(applyEffectiveZoom.mock.calls.map(([tab, profileId]) => [tab.id, profileId]))
      .toEqual([[tabB, contextB.id], [tabB, contextB.id], [tabA, contextA.id]]);
  });

  it('fails closed when a named profile has no registered session factory', () => {
    expect(() => createTab('https://profile.example', {
      id: 'profile-a',
      name: 'Profile A',
      partition: 'persist:profile-a',
    } as any)).toThrow(/registered browser-session factory/);
    expect(mockWebContentsViewCtor).not.toHaveBeenCalled();
  });

  it('loads the origin-guarded New Tab preload into browser tabs', () => {
    createTab('oyvyo://newtab/');
    const options = mockWebContentsViewCtor.mock.calls.at(-1)?.[0] as any;
    expect(options.webPreferences.preload).toMatch(/newtab[\\/]newtab_preload\.js$/);
    expect(options.webPreferences.contextIsolation).toBe(true);
    expect(options.webPreferences.nodeIntegration).toBe(false);
    expect(options.webPreferences.sandbox).toBe(true);
  });

  it('resolves permission-prompt owners without falling back to another window', () => {
    const context = {
      id: 'profile_prompt_owner',
      name: 'Prompt owner',
      partition: 'persist:profile-prompt-owner',
      isDefault: false,
      status: 'active',
    } as any;
    const secondaryWindow = {
      id: 2,
      isDestroyed: () => false,
      webContents: { send: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    };
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      getWindowById: (id) => id === 'window-2' ? secondaryWindow as any : null,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
      isBusy: () => false,
    });
    windowContextRegistry.bindWindow(mockMainWindow as any, context);
    windowContextRegistry.bindWindow(secondaryWindow as any, context);
    const tabId = createTab('https://secondary.example', context, { targetWindowId: 'window-2' });

    expect(getWindowRefForTab(tabId)).toBe(secondaryWindow);
    expect(getWindowRefForTab('missing-tab')).toBeNull();
  });

  it('publishes profile-scoped tab lists to each registered window without cross-profile tabs', () => {
    const contextA = {
      id: 'profile-window-a', name: 'Profile A', partition: 'persist:profile-window-a', isDefault: true,
    } as any;
    const contextB = {
      id: 'profile-window-b', name: 'Profile B', partition: 'persist:profile-window-b', isDefault: false,
    } as any;
    const secondaryWindow = {
      id: 9002,
      isDestroyed: () => false,
      webContents: { id: 202, send: vi.fn(), isDestroyed: () => false, once: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    } as any;
    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      getWindowById: (id) => id === 'window-9002' ? secondaryWindow : id === 'window-9001' ? mockMainWindow as any : null,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any),
      isBusy: () => false,
    });
    (mockMainWindow as any).id = 9001;
    windowContextRegistry.bindWindow(mockMainWindow as any, contextA);
    windowContextRegistry.bindWindow(secondaryWindow, contextB);
    tabDomain.registerWindow({ id: 'window-9001', profileId: contextA.id, partition: contextA.partition });
    tabDomain.registerWindow({ id: 'window-9002', profileId: contextB.id, partition: contextB.partition });

    const tabA = createTab('https://profile-a.example', contextA, { targetWindowId: 'window-9001' });
    const tabB = createTab('https://profile-b.example', contextB, { targetWindowId: 'window-9002' });
    notifyTabsList();
    const payloadA = mockMainWindow.webContents.send.mock.calls
      .filter(([channel]) => channel === 'tabs-list').at(-1)?.[1];
    const payloadB = secondaryWindow.webContents.send.mock.calls
      .filter(([channel]: [string]) => channel === 'tabs-list').at(-1)?.[1];
    mockMainWindow.webContents.send.mockClear();
    secondaryWindow.webContents.send.mockClear();
    notifyNavigationState(tabB);

    expect(payloadA.tabs.map((tab: any) => tab.id)).toContain(tabA);
    expect(payloadA.tabs.map((tab: any) => tab.id)).not.toContain(tabB);
    expect(payloadB.tabs.map((tab: any) => tab.id)).toContain(tabB);
    expect(payloadB.tabs.map((tab: any) => tab.id)).not.toContain(tabA);
    expect(secondaryWindow.webContents.send).toHaveBeenCalledWith('navigation-state-changed', expect.any(Object));
    expect(mockMainWindow.webContents.send).not.toHaveBeenCalledWith('navigation-state-changed', expect.anything());
  });

  it('redacts OAuth userinfo, path, codes, and tokens before popup logs', () => {
    const tabId = createTab('https://source.example');
    const opener = getBrowserTabs().get(tabId)!.view.webContents as any;
    const handler = opener.setWindowOpenHandler.mock.calls[0]?.[0];
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const secretUrl = 'https://user:password@accounts.google.com/o/oauth2/auth?code=AUTH_CODE&access_token=ACCESS_TOKEN#id_token=ID_TOKEN';
    try {
      expect(handler({ url: secretUrl, features: '' })).toEqual({ action: 'deny' });

      const logged = JSON.stringify(logSpy.mock.calls);
      expect(logged).toContain('https://accounts.google.com/');
      expect(logged).not.toContain('password');
      expect(logged).not.toContain('AUTH_CODE');
      expect(logged).not.toContain('ACCESS_TOKEN');
      expect(logged).not.toContain('ID_TOKEN');
    } finally {
      logSpy.mockRestore();
    }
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
    it('rejects empty or blocked targets before constructing a WebContentsView', () => {
      expect(createTab('')).toBe('');
      expect(createTab('javascript:alert(1)')).toBe('');
      expect(mockWebContentsViewCtor).not.toHaveBeenCalled();
    });

    it('resolves a search target before loading it into a new tab', () => {
      const tabId = createTab('search the web');
      const tab = getBrowserTabs().get(tabId);

      expect(tab?.url).toBe('https://www.google.com/search?q=search%20the%20web');
      expect(tab?.view.webContents.loadURL).toHaveBeenCalledWith('https://www.google.com/search?q=search%20the%20web');
    });
  });

  async function withSession(run: (coordinator: SessionCoordinator, context: import('../profiles/schemas').ProfileContext, win: any) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), 'oyvyo-closed-tabs-'));
    const context = { id: 'profile-closed-tabs', name: 'Test', partition: 'persist:test', status: 'active', isDefault: true } as const;
    const win = { ...mockMainWindow, id: 92010, getBounds: mockMainWindow.getContentBounds, isMaximized: () => false };
    windowContextRegistry.bindWindow(win as any, context);
    const coordinator = new SessionCoordinator({ storageFactory: new ProfileStorageFactory({ baseDir: dir }),
      tabRestoreHandler: { openTab: (url, ctx, _active, options) => {
        const id = createTab(url, ctx, { id: options?.id, activation: 'foreground' });
        switchToTab(id);
        return id;
      } },
    });
    registerTabsRuntime({ getMainWindow: () => win as any, isBusy: () => false,
      getBrowserSession: () => ({ protocol: { handle: vi.fn() } } as any), getSessionCoordinator: () => coordinator });
    try { await coordinator.initializeForProfile(context); await run(coordinator, context, win); }
    finally { await coordinator.close(); rmSync(dir, { recursive: true, force: true }); }
  }

  it('records explicit web and new-tab closures, ignores refused and teardown closes, and honors clearing', async () => {
    await withSession(async (coordinator, context, win) => {
      const pinned = createTab('https://pinned.test/', context, { pinned: true });
      expect(closeTab(pinned)).toBe(false);
      const dirty = createTab('https://dirty.test/', context);
      const contents = getBrowserTab(dirty)!.view.webContents;
      const listeners: ReadonlyArray<[string, (...args: any[]) => void]> = vi.mocked(contents.on).mock.calls;
      const [, veto] = listeners.find(([event]) => event === 'will-prevent-unload')!;
      vi.mocked(contents.close).mockImplementationOnce(() => veto({ preventDefault: vi.fn() }));
      expect(closeTab(dirty)).toBe(false);
      expect(getBrowserTabs().has(dirty)).toBe(true);
      expect(await coordinator.getRecentlyClosedTabs(context)).toEqual([]);
      const page = createTab('https://example.com/two', context);
      expect(closeTab(page)).toBe(true);
      const blank = createTab('oyvyo://newtab', context);
      expect(closeTab(blank)).toBe(true);
      await vi.waitFor(async () => expect((await coordinator.getRecentlyClosedTabs(context)).map(tab => tab.url))
        .toEqual(['oyvyo://newtab', 'https://example.com/two']));
      const reopened = await reopenClosedTab();
      expect(getActiveTabId()).toBe(reopened);
      captureClosingWindow(win, context);
      closeTab(reopened!);
      expect((await coordinator.getRecentlyClosedTabs(context)).map(tab => tab.url)).toEqual(['https://example.com/two']);
      await (await coordinator.getStoreForProfile(context)).clearRecentlyClosed();
      expect(await reopenClosedTab()).toBeNull();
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
    it('opens the command bar without creating a tab with Cmd+T / Ctrl+T', () => {
      mockMainWindow.webContents.send.mockClear();
      const handled = handleTabKeyboardShortcut({
        type: 'keyDown',
        key: 't',
        meta: true,
        control: true,
      });
      expect(handled).toBe(true);
      expect(getBrowserTabs().size).toBe(0);
      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('browser:open-command-bar');
      mockMainWindow.webContents.send.mockClear();
      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 't', meta: true, control: true, isAutoRepeat: true })).toBe(true);
      expect(mockMainWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('delivers the command bar event only to the focused window', () => {
      const other = { isDestroyed: () => false, webContents: { send: vi.fn(), focus: vi.fn() } };
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        getWindowById: (id) => id === 'window-2' ? other as any : null,
        isBusy: () => false,
      });
      mockMainWindow.webContents.send.mockClear();
      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 't', meta: true, control: true }, 'window-2')).toBe(true);
      expect(other.webContents.send).toHaveBeenCalledWith('browser:open-command-bar');
      expect(mockMainWindow.webContents.send).not.toHaveBeenCalled();
      expect(getBrowserTabs().size).toBe(0);
    });

    it('routes navigation shortcuts to the active tab in the window that received them', () => {
      const secondaryWindow = {
        id: 2,
        isDestroyed: () => false,
        webContents: { send: vi.fn(), focus: vi.fn() },
        contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
        getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      };
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        getWindowById: (id) => id === 'window-2' ? secondaryWindow as any : null,
        isBusy: () => false,
      });
      const primaryId = createTab('https://primary.example');
      const secondaryId = createTab('https://secondary.example', undefined, { targetWindowId: 'window-2' });
      switchToTab(primaryId);
      switchToTab(secondaryId);
      const primaryReload = vi.spyOn(getBrowserTabs().get(primaryId)!.view.webContents, 'reload');
      const secondaryReload = vi.spyOn(getBrowserTabs().get(secondaryId)!.view.webContents, 'reload');

      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 'r', meta: true }, 'window-primary')).toBe(true);
      expect(primaryReload).toHaveBeenCalledOnce();
      expect(secondaryReload).not.toHaveBeenCalled();
    });

    it('routes settings and sidebar shortcuts through the focused window renderer', () => {
      const secondaryWindow = {
        isDestroyed: () => false,
        webContents: { send: vi.fn(), focus: vi.fn() },
      };
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        getWindowById: (id) => id === 'window-2' ? secondaryWindow as any : null,
        isBusy: () => false,
      });

      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: ',', meta: true }, 'window-2')).toBe(true);
      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 's', meta: true }, 'window-2')).toBe(true);
      expect(secondaryWindow.webContents.send).toHaveBeenNthCalledWith(1, 'browser:open-settings');
      expect(secondaryWindow.webContents.send).toHaveBeenNthCalledWith(2, 'browser:toggle-sidebar');
      expect(mockMainWindow.webContents.send).not.toHaveBeenCalledWith('browser:open-settings');
    });

    it('routes Cmd+T to the main window when the explicit window lookup misses', () => {
      const mainWindowWithId = { ...mockMainWindow, id: 17 };
      registerTabsRuntime({
        getMainWindow: () => mainWindowWithId as any,
        getWindowById: () => null,
        isBusy: () => false,
      });
      mockMainWindow.webContents.send.mockClear();

      const handled = handleTabKeyboardShortcut({ type: 'keyDown', key: 't', meta: true }, 'window-17');

      expect(handled).toBe(true);
      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('browser:open-command-bar');
    });

    it('does not consume Cmd+T when no live destination window exists', () => {
      registerTabsRuntime({
        getMainWindow: () => null,
        getWindowById: () => null,
        isBusy: () => false,
      });

      expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 't', meta: true }, 'window-stale')).toBe(false);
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

    it('reopens closed tab with Cmd+Shift+T / Ctrl+Shift+T', async () => {
      await withSession(async (coordinator, context) => {
        const tab = createTab('https://tab1.com/', context);
        closeTab(tab);
        await vi.waitFor(async () => expect(await coordinator.getRecentlyClosedTabs(context)).toHaveLength(1));
        expect(handleTabKeyboardShortcut({ type: 'keyDown', key: 't', shift: true, meta: process.platform === 'darwin', control: process.platform !== 'darwin' })).toBe(true);
        await vi.waitFor(() => expect(getBrowserTabs().size).toBe(1));
        expect(getBrowserTab(getActiveTabId()!)?.url).toBe('https://tab1.com/');
      });
    });

    it.each(['darwin', 'win32', 'linux'])('routes one reopen per press on %s', async platform => {
      const primary = { ...mockMainWindow, id: 1461 };
      const secondary = { ...mockMainWindow, id: 1462, webContents: { ...mockMainWindow.webContents, id: 1462 } };
      const context = { id: 'profile-keys', name: 'Keys', partition: 'persist:keys', isDefault: true, status: 'active' } as const;
      windowContextRegistry.bindWindow(primary as any, context);
      windowContextRegistry.bindWindow(secondary as any, context);
      const openRecentlyClosedTab = vi.fn(async () => null);
      registerTabsRuntime({ getMainWindow: () => primary as any, getWindowById: id => id === 'window-1462' ? secondary as any : null,
        getSessionCoordinator: () => ({ openRecentlyClosedTab } as any), isBusy: () => false });
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!;
      try {
        Object.defineProperty(process, 'platform', { ...descriptor, value: platform });
        const press = { type: 'keyDown', key: 'T', shift: true, meta: platform === 'darwin', control: platform !== 'darwin' };
        expect(handleTabKeyboardShortcut({ ...press, meta: !press.meta, control: !press.control }, 'window-1462')).toBe(false);
        expect(handleTabKeyboardShortcut(press, 'window-1462')).toBe(true);
        expect(handleTabKeyboardShortcut({ ...press, isAutoRepeat: true }, 'window-1462')).toBe(true);
        expect(handleTabKeyboardShortcut({ ...press, type: 'keyUp' }, 'window-1462')).toBe(false);
      } finally { Object.defineProperty(process, 'platform', descriptor); }
      expect(openRecentlyClosedTab.mock.calls).toEqual([[context, sessionWindowId(secondary as any), expect.any(Function)]]);
      expect(sessionWindowId(primary as any)).not.toBe(sessionWindowId(secondary as any));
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
    it('scopes overlay hiding and canvas bounds to the owning window', () => {
      const secondaryWindow = {
        id: 2,
        isDestroyed: () => false,
        webContents: { send: vi.fn(), focus: vi.fn() },
        contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
        getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      };
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        getWindowById: (id) => id === 'window-2' ? secondaryWindow as any : null,
        isBusy: () => false,
      });
      const primaryId = createTab('https://primary.example');
      const secondaryId = createTab('https://secondary.example', undefined, { targetWindowId: 'window-2' });
      switchToTab(primaryId);
      const primary = getBrowserTabs().get(primaryId)!;
      const secondary = getBrowserTabs().get(secondaryId)!;
      expect(setCanvasBounds({ x: 260, y: 124, width: 700, height: 676 }, 'window-primary')).toBe(true);
      expect(setCanvasBounds({ x: 180, y: 90, width: 600, height: 500 }, 'window-2')).toBe(true);

      setOverlayState('settings-modal', true, 'window-primary');

      expect(primary.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 0, height: 0 });
      expect(secondary.view.setBounds).toHaveBeenLastCalledWith({ x: 180, y: 90, width: 600, height: 500 });
      expect(isOverlayActive('window-primary')).toBe(true);
      expect(isOverlayActive('window-2')).toBe(false);
      setOverlayState('settings-modal', false, 'window-primary');
      expect(primary.view.setBounds).toHaveBeenLastCalledWith({ x: 260, y: 124, width: 700, height: 676 });
    });

    it('rejects invalid canvas bounds without applying them to a native view', () => {
      const tabId = createTab('https://bounds.example');
      const tab = getBrowserTabs().get(tabId)!;
      expect(setCanvasBounds({ x: 1000, y: 100, width: 400, height: 300 })).toBe(false);
      expect(tab.view.setBounds).not.toHaveBeenLastCalledWith({ x: 1000, y: 100, width: 400, height: 300 });
    });

    it('uses the immediate hide fallback when a page snapshot is unavailable', () => {
      const tab1 = createTab('https://tab1.com');
      const tab = getBrowserTabs().get(tab1);
      expect(tab).toBeDefined();

      const initialBounds = (tab!.view.setBounds as any).mock.lastCall?.[0];
      expect(initialBounds).toBeDefined();
      expect(initialBounds).not.toEqual({ x: 0, y: 0, width: 1200, height: 800 });
      expect(setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 })).toBe(true);
      expect(tab!.view.setBounds).toHaveBeenLastCalledWith({ x: 264, y: 124, width: 700, height: 676 });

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
      expect(tab!.view.setBounds).toHaveBeenCalledWith({ x: 264, y: 124, width: 700, height: 676 });
    });

    it('emits tab-preview-updated to renderer when opening and closing overlay', () => {
      const tab1 = createTab('https://tab1.com');
      switchToTab(tab1);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });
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

    it('keeps an open overlay above the native surface while an agent task starts', () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });

      setOverlayState('omnibox-dropdown', true);
      expect(isOverlayActive()).toBe(true);

      updateOverlayState(true);

      expect(isOverlayActive()).toBe(true);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 0, height: 0 });
      setOverlayState('omnibox-dropdown', false);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 264, y: 124, width: 700, height: 676 });
    });

    it('keeps modal visibility while the agent is busy without destroying its WebContents', () => {
      registerTabsRuntime({
        getMainWindow: () => mockMainWindow as any,
        isBusy: () => true,
      });
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });

      setOverlayState('omnibox-dropdown', true);

      expect(isOverlayActive()).toBe(true);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 0, height: 0 });
      expect(tab.view.webContents.isDestroyed()).toBe(false);
      setOverlayState('omnibox-dropdown', false);
    });

    it('does not publish a page capture after its overlay has already closed', async () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });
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

    it('hides the native surface immediately and refreshes its preview asynchronously', async () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });

      let resolveCapture!: (image: { isEmpty: () => boolean; toDataURL: () => string }) => void;
      (tab.view.webContents as any).capturePage = vi.fn(() => new Promise((resolve) => {
        resolveCapture = resolve;
      }));

      setOverlayState('tab-context-menu', true);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 0, height: 0 });
      expect((tab.view.webContents as any).capturePage.mock.invocationCallOrder[0])
        .toBeLessThan((tab.view.setBounds as any).mock.invocationCallOrder.at(-1));

      resolveCapture({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,ready' });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 124, width: 0, height: 0 });
      expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-preview-updated', {
        tabId,
        dataUrl: 'data:image/png;base64,ready',
      });

      setOverlayState('tab-context-menu', false);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 264, y: 124, width: 700, height: 676 });
    });

    it('keeps the native viewport dimensions while hiding and restoring an overlay', () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      (tab.view as any).setVisible = vi.fn();
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });

      setOverlayState('command-bar', true);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 264, y: 124, width: 700, height: 676 });
      expect(tab.view.setVisible).toHaveBeenLastCalledWith(false);

      setOverlayState('command-bar', false);
      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 264, y: 124, width: 700, height: 676 });
      expect(tab.view.setVisible).toHaveBeenLastCalledWith(true);
    });

    it('does not change native visibility when only the canvas dimensions change', () => {
      const tabId = createTab('https://example.com');
      const tab = getBrowserTabs().get(tabId)!;
      (tab.view as any).getVisible = vi.fn(() => true);
      (tab.view as any).setVisible = vi.fn();
      switchToTab(tabId);
      setCanvasBounds({ x: 264, y: 124, width: 700, height: 676 });
      setCanvasBounds({ x: 300, y: 124, width: 664, height: 676 });

      expect(tab.view.setBounds).toHaveBeenLastCalledWith({ x: 300, y: 124, width: 664, height: 676 });
      expect(tab.view.setVisible).not.toHaveBeenCalled();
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
