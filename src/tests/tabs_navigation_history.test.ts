import { describe, expect, it, vi, beforeEach } from 'vitest';
import { app, dialog } from 'electron';

const {
  mockMainWindow,
} = vi.hoisted(() => {
  return {
    mockMainWindow: {
      webContents: { send: vi.fn(), on: vi.fn() },
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isVisible: vi.fn(() => true),
      show: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => false),
    },
  };
});

vi.mock('electron', () => {
  class MockWebContentsView {
    webContents: any;
    setBounds = vi.fn();
    constructor() {
      let destroyed = false;
      const listeners = new Map<string, (...args: any[]) => void>();
      const webContents: any = {
        send: vi.fn(),
        setWindowOpenHandler: vi.fn(),
        loadURL: vi.fn(async () => undefined),
        setBounds: vi.fn(),
        isDestroyed: vi.fn(() => destroyed),
        close: vi.fn(() => webContents.destroy()),
        destroy: vi.fn(() => {
          if (destroyed) return;
          destroyed = true;
          listeners.get('destroyed')?.();
        }),
        on: vi.fn((event: string, listener: (...args: any[]) => void) => { listeners.set(event, listener); }),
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
      this.webContents = webContents;
    }
  }

  return {
    WebContentsView: MockWebContentsView,
    BrowserWindow: vi.fn(),
    dialog: {
      showMessageBox: vi.fn(async () => ({ response: 0, checkboxChecked: false })),
      showMessageBoxSync: vi.fn(() => 0),
    },
    session: {
      defaultSession: { protocol: { handle: vi.fn() } },
      fromPartition: vi.fn(() => ({ protocol: { handle: vi.fn() } })),
    },
    app: {
      getPath: vi.fn(() => '/tmp/fake-user-data'),
      isReady: vi.fn(() => true),
      focus: vi.fn(),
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
  navigateTab,
  switchToTab,
  getTabNavigationState,
  goToTabHistoryIndex,
  notifyNavigationState,
  closeTab,
  closeTabAndWait,
  closeTabs,
  getBrowserTabs,
  getActiveTab,
  tabDomain,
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

  it('navigates the task tab without selecting it over another foreground tab', async () => {
    const foregroundTabId = createTab('https://example.com/current');
    switchToTab(foregroundTabId);
    const taskTabId = createTab('oyvyo://newtab/');
    const taskTab = getBrowserTabs().get(taskTabId)!;
    const searchUrl = 'https://www.google.com/search?q=Artemis%20II';
    vi.clearAllMocks();

    const result = await navigateTab(taskTabId, searchUrl);

    expect(result).toEqual({ success: true });
    expect(taskTab.view.webContents.loadURL).toHaveBeenCalledWith(searchUrl);
    expect(getActiveTab()?.id).toBe(foregroundTabId);
    expect(mockMainWindow.focus).not.toHaveBeenCalled();
  });

  it('returns a safe navigation failure category instead of native URL details', async () => {
    const secret = 'PRIVATE_NAVIGATION_TOKEN_5201';
    const tabId = createTab('https://example.com/start');
    const tab = getBrowserTabs().get(tabId)!;
    vi.spyOn(tab.view.webContents, 'loadURL').mockRejectedValueOnce(new Error(`net error for https://example.test/?token=${secret}`));

    const result = await navigateTab(tabId, `https://example.test/?token=${secret}`);

    expect(result).toEqual({ success: false, error: 'Navigation failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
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

  it('keeps a dirty page when native beforeunload chooses stay and closes only after leave', async () => {
    const tabId = createTab('https://example.com/dirty');
    switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    const windowRevision = tabDomain.getWindow(tab.windowId!)?.revision;
    const unloadListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'will-prevent-unload')?.[1];
    const closeEvents: Array<{ preventDefault: ReturnType<typeof vi.fn> }> = [];
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(1).mockReturnValueOnce(0);
    const webContents = tab.view.webContents as any;
    vi.spyOn(webContents, 'close').mockImplementation(() => {
      const event = { preventDefault: vi.fn() };
      closeEvents.push(event);
      unloadListener(event);
      if (event.preventDefault.mock.calls.length > 0) {
        const destroyedListener = webContents.on.mock.calls
          .find(([name]: [string]) => name === 'destroyed')?.[1];
        webContents.isDestroyed.mockReturnValue(true);
        destroyedListener?.();
      }
    });

    await expect(closeTabAndWait(tabId)).resolves.toBe(false);
    expect(getBrowserTabs().has(tabId)).toBe(true);
    expect(getActiveTab()?.id).toBe(tabId);
    expect(tabDomain.getWindow(tab.windowId!)?.revision).toBe(windowRevision);
    expect(closeEvents[0].preventDefault).not.toHaveBeenCalled();
    expect(dialog.showMessageBoxSync).toHaveBeenCalledWith(mockMainWindow, expect.objectContaining({
      buttons: ['Fechar aba', 'Ficar na página'],
      defaultId: 0,
      cancelId: 1,
    }));
    expect(app.focus).toHaveBeenCalledWith({ steal: true });

    await expect(closeTabAndWait(tabId)).resolves.toBe(true);
    expect(closeEvents).toHaveLength(2);
    expect(closeEvents[1].preventDefault).toHaveBeenCalledOnce();
    expect(getBrowserTabs().has(tabId)).toBe(false);
  });

  it('waits for a delayed native beforeunload veto without retrying an unconditional close', async () => {
    const tabId = createTab('https://example.com/delayed-dirty');
    switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    const webContents = tab.view.webContents as any;
    const unloadListener = webContents.on.mock.calls
      .find(([name]: [string]) => name === 'will-prevent-unload')?.[1];
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(1);
    const closeCalls: unknown[] = [];
    vi.spyOn(webContents, 'close').mockImplementation((options: unknown) => {
      closeCalls.push(options);
      if ((options as { waitForBeforeUnload?: boolean })?.waitForBeforeUnload) {
        setTimeout(() => unloadListener({ preventDefault: vi.fn() }), 0);
      }
    });

    const closeResult = closeTabAndWait(tabId);
    await expect(closeResult).resolves.toBe(false);

    expect(closeCalls).toEqual([{ waitForBeforeUnload: true }]);
    expect(getBrowserTabs().has(tabId)).toBe(true);
    expect(getActiveTab()?.id).toBe(tabId);
    expect(tab.closing).toBe(false);
    expect(tab.beforeUnloadPending).toBe(true);
  });

  it.each(['close','stay','stalled','error'])('separates native decision time from the bounded destruction wait: %s',async choice=>{
    vi.useFakeTimers();
    try{
      const id=createTab('https://example.com/native-decision');switchToTab(id);const tab=getBrowserTabs().get(id)!,contents=tab.view.webContents as any;
      const listener=contents.on.mock.calls.find(([name]:[string])=>name==='will-prevent-unload')?.[1];
      vi.mocked(dialog.showMessageBoxSync).mockImplementationOnce(()=>{
        vi.advanceTimersByTime(1000); // Simulate modal elapsed time beyond the 20ms close wait.
        if(choice==='error')throw new Error('Unavailable native decision');
        return choice==='stay'?1:0;
      });
      vi.spyOn(contents,'close').mockImplementation(()=>{
        const event={preventDefault:vi.fn()};listener(event);
        if(event.preventDefault.mock.calls.length&&choice!=='stalled')setTimeout(()=>contents.destroy(),5);
      });
      const settled=vi.fn();const closing=closeTabAndWait(id,{},20).then(value=>{settled(value);return value;});
      if(choice==='stay'||choice==='error'){
        await expect(closing).resolves.toBe(false);expect(getBrowserTabs().get(id)).toBe(tab);expect(tab.closing).toBe(false);
      }else{
        expect(settled).not.toHaveBeenCalled();expect(tab.closing).toBe(true);
        await vi.advanceTimersByTimeAsync(choice==='stalled'?20:5);
        await expect(closing).resolves.toBe(choice==='close');
        expect(getBrowserTabs().has(id)).toBe(choice==='stalled');
      }
      expect(contents.close).toHaveBeenCalledOnce();
    }finally{vi.useRealTimers();}
  });

  it('keeps the closing contents reference when Electron releases its view getter synchronously', async () => {
    const tabId = createTab('https://example.com/released-during-close');
    const tab = getBrowserTabs().get(tabId)!, contents = tab.view.webContents as any;
    vi.spyOn(contents, 'close').mockImplementation(() => {
      Object.defineProperty(tab.view, 'webContents', { configurable: true, value: undefined });
      contents.destroy();
    });
    await expect(closeTabAndWait(tabId, {}, 20)).resolves.toBe(true);
    expect(getBrowserTabs().has(tabId)).toBe(false);
  });

  it('settles a timed-out close without dereferencing a released WebContentsView', async () => {
    const tabId = createTab('https://example.com/released-view');
    const tab = getBrowserTabs().get(tabId)!;
    const contents = tab.view.webContents as any;
    vi.spyOn(contents, 'close').mockImplementation(() => {});
    const closing = closeTabAndWait(tabId, {}, 5);
    Object.defineProperty(tab.view, 'webContents', { configurable: true, value: undefined });
    await expect(closing).resolves.toBe(false);
    expect(getBrowserTabs().get(tabId)).toBe(tab);
    Object.defineProperty(tab.view, 'webContents', { configurable: true, value: contents });
  });

  it('does not publish a tab close until Electron emits destroyed', async () => {
    const tabId = createTab('https://example.com/async-close');
    switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    const webContents = tab.view.webContents as any;
    vi.spyOn(webContents, 'close').mockImplementation(() => {});

    const closeResult = closeTabAndWait(tabId);
    expect(getBrowserTabs().has(tabId)).toBe(true);
    expect(getActiveTab()?.id).toBe(tabId);

    const destroyedListener = webContents.on.mock.calls
      .find(([name]: [string]) => name === 'destroyed')?.[1];
    webContents.isDestroyed.mockReturnValue(true);
    destroyedListener?.();
    await expect(closeResult).resolves.toBe(true);
    expect(getBrowserTabs().has(tabId)).toBe(false);
  });

  it('stops a multi-tab close at the dirty page that chooses stay', async () => {
    const firstTabId = createTab('https://example.com/dirty-one');
    const secondTabId = createTab('https://example.com/dirty-two');
    switchToTab(secondTabId);
    const first = getBrowserTabs().get(firstTabId)!.view.webContents as any;
    const second = getBrowserTabs().get(secondTabId)!.view.webContents as any;
    const attachDirtyClose = (webContents: any) => {
      const beforeUnload = webContents.on.mock.calls.find(([name]: [string]) => name === 'will-prevent-unload')?.[1];
      vi.spyOn(webContents, 'close').mockImplementation(() => {
        const event = { preventDefault: vi.fn() };
        beforeUnload(event);
        if (event.preventDefault.mock.calls.length > 0) webContents.destroy();
      });
    };
    attachDirtyClose(first);
    attachDirtyClose(second);
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(0).mockReturnValueOnce(1);

    const result = await closeTabs([firstTabId, secondTabId], { applyLastTabPolicy: false });
    expect(result).toMatchObject({ success: false, closed: [firstTabId], cancelled: [secondTabId] });
    expect(getBrowserTabs().has(firstTabId)).toBe(false);
    expect(getBrowserTabs().has(secondTabId)).toBe(true);
    expect(getActiveTab()?.id).toBe(secondTabId);
    expect(mockMainWindow.focus).toHaveBeenCalledTimes(4);
  });

  it('preserves the second dirty tab when the native close dialog chooses stay', async () => {
    const firstTabId = createTab('https://example.com/async-dirty-one');
    const secondTabId = createTab('https://example.com/async-dirty-two');
    switchToTab(secondTabId);
    const firstTab = getBrowserTabs().get(firstTabId)!;
    const secondTab = getBrowserTabs().get(secondTabId)!;
    const first = firstTab.view.webContents as any;
    const second = secondTab.view.webContents as any;
    const attachAsyncDirtyClose = (webContents: any) => {
      const beforeUnload = webContents.on.mock.calls
        .find(([name]: [string]) => name === 'will-prevent-unload')?.[1];
      const events: Array<{ preventDefault: ReturnType<typeof vi.fn> }> = [];
      vi.spyOn(webContents, 'close').mockImplementation(() => {
        const event = { preventDefault: vi.fn() };
        events.push(event);
        beforeUnload(event);
        if (event.preventDefault.mock.calls.length > 0) webContents.destroy();
      });
      return events;
    };
    const firstEvents = attachAsyncDirtyClose(first);
    const secondEvents = attachAsyncDirtyClose(second);
    vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(0).mockReturnValueOnce(1);
    const revisionBefore = tabDomain.getWindow(firstTab.windowId!)?.revision;

    const result = await closeTabs([firstTabId, secondTabId], { applyLastTabPolicy: false });

    expect(dialog.showMessageBoxSync).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ success: false, closed: [firstTabId], cancelled: [secondTabId] });
    expect(getBrowserTabs().has(firstTabId)).toBe(false);
    expect(getBrowserTabs().has(secondTabId)).toBe(true);
    expect(getActiveTab()?.id).toBe(secondTabId);
    expect(secondTab.closing).toBe(false);
    expect(secondTab.beforeUnloadPending).toBe(true);
    expect(tabDomain.getWindow(secondTab.windowId!)?.revision).toBeGreaterThan(revisionBefore!);
    expect(firstEvents).toHaveLength(1);
    expect(firstEvents[0].preventDefault).toHaveBeenCalledOnce();
    expect(secondEvents).toHaveLength(1);
    expect(secondEvents[0].preventDefault).not.toHaveBeenCalled();
  });

  it('keeps renderer failure local to its tab and publishes recoverable state', () => {
    const tabId = createTab('https://example.com/crash');
    const survivingTabId = createTab('https://example.com/survivor');
    switchToTab(survivingTabId);
    const tab = getBrowserTabs().get(tabId)!;
    const goneListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'render-process-gone')?.[1];
    const unresponsiveListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'unresponsive')?.[1];
    const responsiveListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'responsive')?.[1];
    const destroyedListener = (tab.view.webContents.on as any).mock.calls
      .find(([name]: [string]) => name === 'destroyed')?.[1];
    expect(goneListener).toBeTypeOf('function');
    goneListener({}, { reason: 'crashed' });
    expect(tab.rendererState).toBe('crashed');
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-operation-error', expect.objectContaining({
      code: 'RENDERER_GONE', tabId,
    }));
    unresponsiveListener();
    expect(tab.rendererState).toBe('crashed');
    responsiveListener();
    expect(tab.rendererState).toBe('crashed');
    expect(getActiveTab()?.id).toBe(survivingTabId);
    expect(getBrowserTabs().get(survivingTabId)?.view.webContents.isDestroyed()).toBe(false);
    destroyedListener();
    expect(getBrowserTabs().has(tabId)).toBe(false);
    expect(getActiveTab()?.id).toBe(survivingTabId);
  });
});
