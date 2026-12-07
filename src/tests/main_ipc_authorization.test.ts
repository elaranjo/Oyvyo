import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => any>();
  const tabs = new Map<string, any>();
  const sender = { id: 101, isDestroyed: vi.fn(() => false) };
  const frame = { parent: null as unknown, isDestroyed: vi.fn(() => false) };
  const context = { id: 'profile-a', partition: 'persist:profile-a' };
  const owner = { id: 1, webContents: sender, isDestroyed: vi.fn(() => false) };
  const targetContexts = new Map<any, any>();
  const switchToTab = vi.fn(() => true);
  const duplicateTab = vi.fn(() => 'tab-duplicate');
  const closeOtherTabs = vi.fn(async () => ({ success: true }));
  const closeTabsToRight = vi.fn(async () => ({ success: true }));
  const closeTabs = vi.fn(async () => ({ success: true }));
  const transferTabToWindow = vi.fn((tabId: string, targetWindowId: string) => typeof tabId === 'string' && typeof targetWindowId === 'string');
  const openTabInNewWindow = vi.fn(async () => true);
  const navigateTab = vi.fn(async () => ({ success: true }));
  const getActiveTabIdForWindow = vi.fn(() => 'tab-a');
  const importAndPersistBrowserData = vi.fn(async (): Promise<{ bookmarks: unknown[]; history: unknown[] }> => ({ bookmarks: [], history: [] }));
  const waitForTabCdpIdle = vi.fn(async () => undefined);
  const notifyTabsList = vi.fn();
  return { handlers, tabs, sender, frame, context, owner, targetContexts, switchToTab, duplicateTab, closeOtherTabs, closeTabsToRight, closeTabs, transferTabToWindow, openTabInNewWindow, navigateTab, getActiveTabIdForWindow, importAndPersistBrowserData, waitForTabCdpIdle, notifyTabsList };
});

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler) },
  app: { getPath: () => '/tmp/oyvyo-ipc-test', isReady: () => true },
  safeStorage: { isAsyncEncryptionAvailable: () => false },
  nativeTheme: { shouldUseDarkColors: false },
}));

vi.mock('../security/trusted_browser_caller', () => ({
  resolveTrustedBrowserCaller: (event: any) => {
    if (!event?.sender || event.sender.isDestroyed() || !event.senderFrame || event.senderFrame.isDestroyed() ||
        event.senderFrame.parent || event.sender !== mocks.sender || event.senderFrame !== mocks.frame) return null;
    return { sender: mocks.sender, frame: mocks.frame, window: mocks.owner, context: mocks.context };
  },
  isTrustedBrowserCallerCurrent: (event: any, expected: any) => Boolean(
    event?.sender === mocks.sender && event?.senderFrame === mocks.frame &&
    !mocks.sender.isDestroyed() && !mocks.frame.isDestroyed() && !mocks.frame.parent &&
    expected?.sender === mocks.sender && expected?.frame === mocks.frame && expected?.window === mocks.owner &&
    expected?.context?.id === mocks.context.id && expected?.context?.partition === mocks.context.partition
  ),
}));

vi.mock('../profiles/window_context_registry', () => ({
  windowContextRegistry: { getContextForSender: (sender: unknown) => mocks.targetContexts.get(sender) },
}));

vi.mock('../main/tabs', () => {
    const noop = vi.fn();
  return {
    createTab: noop,
    switchToTab: mocks.switchToTab,
    closeTabAndWait: noop,
    getBrowserTab: (id: string) => mocks.tabs.get(id),
    getBrowserTabCount: () => mocks.tabs.size,
    reorderTabs: noop,
    duplicateTab: mocks.duplicateTab,
    closeOtherTabs: mocks.closeOtherTabs,
    closeTabsToRight: mocks.closeTabsToRight,
    closeTabs: mocks.closeTabs,
    reopenClosedTab: noop,
    switchNextTab: noop,
    switchPreviousTab: noop,
    switchToTabIndex: noop,
    setPanelWidth: noop,
    updateAllTabsBounds: noop,
    setToolbarHeight: noop,
    setCanvasBounds: noop,
    getTabNavigationState: noop,
    goToTabHistoryIndex: noop,
    notifyNavigationState: noop,
    setOverlayState: noop,
    getTabDomainSnapshot: () => ({ windows: [{ id: 'window-2', partition: 'persist:profile-a' }] }),
    searchOpenTabs: noop,
    setTabPinned: noop,
    setTabMuted: noop,
    createTabGroup: noop,
    updateTabGroup: noop,
    moveTabToGroup: noop,
    getTabMediaState: noop,
    getActiveTabIdForWindow: mocks.getActiveTabIdForWindow,
    getTabWindowIdForWebContents: (sender: unknown) => sender === mocks.sender ? 'window-1' : undefined,
    getWindowRefForTab: noop,
    getTabsForContext: noop,
    projectTabList: noop,
    tabDomain: noop,
    getTabPreferences: () => ({ cycleByRecentlyUsed: false }),
    setTabPreferences: noop,
    transferTabToWindow: mocks.transferTabToWindow,
    openTabInNewWindow: mocks.openTabInNewWindow,
    waitForTabCdpIdle: mocks.waitForTabCdpIdle,
    navigateTab: mocks.navigateTab,
    notifyTabsList: mocks.notifyTabsList,
  };
});

vi.mock('../main/agent_permission_router', () => ({ AgentPermissionRouter: class { attach() {} } }));
vi.mock('../main/window_ipc', () => ({ registerWindowIpcHandlers: () => undefined }));
vi.mock('../main/settings', () => ({
  settingsCache: {}, getSettingsCache: () => ({}), applyAgentSettings: vi.fn(), coerceSettings: vi.fn(),
  waitForApiKeysLoaded: vi.fn(async () => undefined), verifiedPersistedApiKeyFields: vi.fn(),
  migrateLegacyApiKeys: vi.fn(), ProtectedCredentialStorageError: class extends Error {},
}));
vi.mock('../agents/agent_permissions', () => ({ sharedPermissionManager: {} }));
vi.mock('../security/ipc_contracts', () => ({ validateChatPayload: vi.fn(), streamLifecycleManager: {} }));
vi.mock('../browserImporter', () => ({
  detectBrowsers: () => [{ browser: 'chrome', profileName: 'Default', profilePath: '/tmp/browser-profile' }],
  importAndPersistBrowserData: mocks.importAndPersistBrowserData,
}));

import { registerIpcHandlers } from '../main/ipc';

describe('tab IPC owner checks', () => {
  const event = () => ({ sender: mocks.sender, senderFrame: mocks.frame });

  beforeEach(() => {
    mocks.handlers.clear();
    mocks.tabs.clear();
    mocks.targetContexts.clear();
    mocks.sender.isDestroyed.mockReset().mockReturnValue(false);
    mocks.frame.isDestroyed.mockReset().mockReturnValue(false);
    mocks.frame.parent = null;
    mocks.switchToTab.mockReset().mockReturnValue(true);
    mocks.duplicateTab.mockReset().mockReturnValue('tab-duplicate');
    mocks.closeOtherTabs.mockReset().mockResolvedValue({ success: true });
    mocks.closeTabsToRight.mockReset().mockResolvedValue({ success: true });
    mocks.closeTabs.mockReset().mockResolvedValue({ success: true });
    mocks.transferTabToWindow.mockReset().mockImplementation((_tabId: string, targetWindowId: string) => {
      const tab = mocks.tabs.get('tab-a');
      if (tab) tab.windowId = targetWindowId;
      return true;
    });
    mocks.openTabInNewWindow.mockReset().mockResolvedValue(true);
    mocks.navigateTab.mockReset().mockResolvedValue({ success: true });
    mocks.getActiveTabIdForWindow.mockReset().mockReturnValue('tab-a');
    mocks.importAndPersistBrowserData.mockReset().mockResolvedValue({ bookmarks: [], history: [] });
    mocks.waitForTabCdpIdle.mockClear();
    mocks.notifyTabsList.mockClear();
    const webContents = { id: 202, isDestroyed: vi.fn(() => false) };
    mocks.tabs.set('tab-a', { id: 'tab-a', windowId: 'window-1', view: { webContents } });
    mocks.tabs.set('tab-b', { id: 'tab-b', windowId: 'window-2', view: { webContents: { id: 303, isDestroyed: vi.fn(() => false) } } });
    mocks.targetContexts.set(webContents, mocks.context);
    mocks.targetContexts.set(mocks.tabs.get('tab-b').view.webContents, { id: 'profile-b', partition: 'persist:profile-b' });

    registerIpcHandlers({
      getMainWindow: () => mocks.owner as any,
      getExtensions: () => null,
    });
  });

  it('rejects a chat attachment request from a page subframe before parsing or dispatch', async () => {
    mocks.frame.parent = {};
    const handler = mocks.handlers.get('agent-send-chat')!;
    await expect(handler(event(), { text: 'Leia', attachmentIds: [] })).resolves.toEqual({
      success: false, error: 'UNAUTHORIZED_SENDER',
    });
  });

  it('keeps a legitimate switch scoped to the caller window', async () => {
    const handler = mocks.handlers.get('tab-switch')!;
    await expect(handler(event(), 'tab-a')).resolves.toEqual({ success: true });
    expect(mocks.switchToTab).toHaveBeenCalledWith('tab-a');
    expect(mocks.notifyTabsList).toHaveBeenCalledOnce();
  });

  it('rejects an explicit tab owned by another window before switching', async () => {
    const handler = mocks.handlers.get('tab-switch')!;
    await expect(handler(event(), 'tab-b')).resolves.toMatchObject({ success: false });
    expect(mocks.switchToTab).not.toHaveBeenCalled();
    expect(mocks.notifyTabsList).not.toHaveBeenCalled();
  });

  it.each(['subframe', 'destroyed sender'])('rejects a %s before switching', async (reason) => {
    if (reason === 'subframe') mocks.frame.parent = {};
    else mocks.sender.isDestroyed.mockReturnValue(true);
    const handler = mocks.handlers.get('tab-switch')!;

    await expect(handler(event(), 'tab-a')).resolves.toMatchObject({ success: false });
    expect(mocks.switchToTab).not.toHaveBeenCalled();
    expect(mocks.notifyTabsList).not.toHaveBeenCalled();
  });

  it('rejects malformed tab ids before switching', async () => {
    const handler = mocks.handlers.get('tab-switch')!;
    await expect(handler(event(), { tabId: 'tab-a' })).resolves.toMatchObject({ success: false });
    expect(mocks.switchToTab).not.toHaveBeenCalled();
  });

  it('does not notify or return success if the caller is destroyed while tab switch settles', async () => {
    let finishIdle!: () => void;
    mocks.waitForTabCdpIdle.mockReturnValueOnce(new Promise<undefined>((resolve) => { finishIdle = () => resolve(undefined); }));
    const handler = mocks.handlers.get('tab-switch')!;
    const pending = handler(event(), 'tab-a');
    expect(mocks.switchToTab).toHaveBeenCalledWith('tab-a');

    mocks.sender.isDestroyed.mockReturnValue(true);
    finishIdle();

    await expect(pending).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    expect(mocks.notifyTabsList).not.toHaveBeenCalled();
  });

  it.each([
    ['tab-duplicate', 'tab-a', () => mocks.duplicateTab.mockReturnValue('tab-duplicate')],
    ['tab-close-others', 'tab-a', () => mocks.closeOtherTabs.mockResolvedValue({ success: true })],
    ['tab-close-right', 'tab-a', () => mocks.closeTabsToRight.mockResolvedValue({ success: true })],
  ])('withholds %s result when the caller is destroyed during CDP settling', async (channel, tabId, prepare) => {
    prepare();
    if (channel === 'tab-duplicate') {
      const webContents = { id: 404, isDestroyed: vi.fn(() => false) };
      mocks.tabs.set('tab-duplicate', { id: 'tab-duplicate', windowId: 'window-1', view: { webContents } });
      mocks.targetContexts.set(webContents, mocks.context);
    }
    let finishIdle!: () => void;
    mocks.waitForTabCdpIdle.mockReturnValueOnce(new Promise<undefined>((resolve) => { finishIdle = () => resolve(undefined); }));
    const payload = channel === 'tab-duplicate' ? [event(), tabId, {}] : [event(), tabId, {}];
    const pending = mocks.handlers.get(channel)!(...payload);
    mocks.sender.isDestroyed.mockReturnValue(true);
    finishIdle();

    await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });

  it.each([
    ['tab-close-many', [{ tabIds: ['tab-a'] }]],
    ['tab-transfer-window', ['tab-a', 'window-2']],
    ['tab-open-window', ['tab-a']],
  ])('withholds %s result if its caller disappears during CDP settling', async (channel, args) => {
    let finishIdle!: () => void;
    mocks.waitForTabCdpIdle.mockReturnValueOnce(new Promise<undefined>((resolve) => { finishIdle = () => resolve(undefined); }));
    const pending = mocks.handlers.get(channel)!(event(), ...args);
    mocks.sender.isDestroyed.mockReturnValue(true);
    finishIdle();

    await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });

  it('does not return a navigation result from the owner after the caller disappears', async () => {
    let finishNavigation!: (result: { success: boolean }) => void;
    mocks.navigateTab.mockReturnValueOnce(new Promise<{ success: boolean }>((resolve) => { finishNavigation = resolve; }));
    const pending = mocks.handlers.get('browser-navigate')!(event(), 'https://example.com/');
    expect(mocks.navigateTab).toHaveBeenCalledWith('tab-a', 'https://example.com/');

    mocks.sender.isDestroyed.mockReturnValue(true);
    finishNavigation({ success: true });

    await expect(pending).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });

  it('does not return imported browser data if its caller closes during import', async () => {
    let finishImport!: (result: { bookmarks: unknown[]; history: unknown[] }) => void;
    mocks.importAndPersistBrowserData.mockReturnValueOnce(new Promise<{ bookmarks: unknown[]; history: unknown[] }>((resolve) => {
      finishImport = resolve;
    }));
    const pending = mocks.handlers.get('browser-import-data')!(event(), {
      browser: 'chrome', profileName: 'Default', profilePath: '/tmp/browser-profile',
    });

    mocks.sender.isDestroyed.mockReturnValue(true);
    finishImport({ bookmarks: [{ title: 'private' }], history: [] });

    await expect(pending).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });
});
