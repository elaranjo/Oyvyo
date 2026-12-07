import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => any>();
  const tabs = new Map<string, any>();
  const sender = { id: 101 };
  const frame = { id: 202 };
  const window = { id: 1, webContents: sender };
  const context = { id: 'alpha', name: 'Alpha', partition: 'persist:alpha', isDefault: false };
  const webContents = { isDestroyed: vi.fn(() => false) };
  const resolveCaller = vi.fn(() => ({ sender, frame, window, context }));
  const getContextForSender = vi.fn((contents?: any) => contents ? context : undefined);
  const getActiveTabIdForWindow = vi.fn((windowId: string) => windowId === 'window-1' ? 'tab-alpha' : 'tab-beta');
  const getSettings = vi.fn();
  const navigateTab = vi.fn(async () => ({ success: true }));
  const getSuggestions = vi.fn();
  return {
    handlers, tabs, sender, frame, window, context, webContents, getSuggestions,
    resolveCaller, getContextForSender, getActiveTabIdForWindow, getSettings, navigateTab,
  };
});

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler) },
}));

vi.mock('../security/trusted_browser_caller', () => ({
  resolveTrustedBrowserCaller: mocks.resolveCaller,
}));

vi.mock('../profiles/window_context_registry', () => ({
  windowContextRegistry: { getContextForSender: mocks.getContextForSender },
}));

vi.mock('../main/tabs', () => ({
  getActiveTabIdForWindow: mocks.getActiveTabIdForWindow,
  getTabWindowIdForWebContents: vi.fn(() => 'window-1'),
  getBrowserTabs: vi.fn(() => mocks.tabs),
  navigateTab: mocks.navigateTab,
}));

vi.mock('../navigation/input_resolver', () => ({
  getNavigableUrl: vi.fn((resolution: any) => resolution?.resolvedUrl ?? null),
  resolveOmniboxInput: vi.fn((value: string) => ({ type: 'url', rawInput: value, resolvedUrl: value })),
}));

import { NavigationIpcManager } from '../navigation/navigation_ipc';

describe('Navigation IPC payload and async ownership checks', () => {
  const event = { sender: mocks.sender, senderFrame: mocks.frame } as any;
  const tab = {
    id: 'tab-alpha',
    windowId: 'window-1',
    view: { webContents: mocks.webContents },
  };

  beforeEach(() => {
    mocks.handlers.clear();
    mocks.tabs.clear();
    mocks.tabs.set(tab.id, tab);
    mocks.resolveCaller.mockReset().mockReturnValue({
      sender: mocks.sender,
      frame: mocks.frame,
      window: mocks.window,
      context: mocks.context,
    });
    mocks.getContextForSender.mockReset().mockReturnValue(mocks.context);
    mocks.getActiveTabIdForWindow.mockReset().mockImplementation((windowId: string) => windowId === 'window-1' ? 'tab-alpha' : 'tab-beta');
    mocks.webContents.isDestroyed.mockReset().mockReturnValue(false);
    mocks.getSettings.mockReset();
    mocks.navigateTab.mockReset().mockResolvedValue({ success: true });
    mocks.getSuggestions.mockReset().mockImplementation(async (_context: unknown, request: any) => ({
      query: request.query, sequenceId: request.sequenceId, suggestions: [],
    }));

    new NavigationIpcManager({
      suggestionService: { getSuggestions: mocks.getSuggestions } as any,
      profileSettingsService: { getSettings: mocks.getSettings } as any,
    }).registerHandlers();
  });

  it('rejects malformed commands before resolving a target tab', async () => {
    const handler = mocks.handlers.get('navigation:execute-command')!;
    const result = await handler(event, { command: 'navigate', url: 12 });

    expect(result).toMatchObject({ success: false, command: 'navigate', error: 'INVALID_ARGUMENT' });
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.navigateTab).not.toHaveBeenCalled();
  });

  it('rejects unknown command properties before looking up settings or mutating a tab', async () => {
    const handler = mocks.handlers.get('navigation:execute-command')!;
    const result = await handler(event, {
      command: 'navigate',
      url: 'https://example.com',
      targetWindowId: 'window-2',
    });

    expect(result).toMatchObject({ success: false, command: 'navigate', error: 'INVALID_ARGUMENT' });
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.navigateTab).not.toHaveBeenCalled();
  });

  it.each(['subframe', 'destroyed sender'])('rejects a %s before navigation effects', async () => {
    mocks.resolveCaller.mockReturnValue(null as any);
    const handler = mocks.handlers.get('navigation:execute-command')!;

    await expect(handler(event, { command: 'navigate', url: 'https://example.com' })).resolves.toMatchObject({
      success: false,
      error: 'UNAUTHORIZED_CONTEXT',
    });
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.navigateTab).not.toHaveBeenCalled();
  });

  it('rejects malformed suggestion requests, including extra fields and out-of-range limits', async () => {
    const handler = mocks.handlers.get('navigation:get-suggestions')!;

    await expect(handler(event, { query: 'secret', sequenceId: 1, profileId: 'beta' })).resolves.toEqual({
      query: 'secret', sequenceId: 1, suggestions: [],
    });
    await expect(handler(event, { query: 'secret', sequenceId: 1, limit: 101 })).resolves.toEqual({
      query: 'secret', sequenceId: 1, suggestions: [],
    });
    expect(mocks.getSettings).not.toHaveBeenCalled();
  });

  it('does not query suggestions after the trusted caller disappears during settings lookup', async () => {
    let finishSettings!: (value: unknown) => void;
    mocks.getSettings.mockReturnValue(new Promise((resolve) => { finishSettings = resolve; }));
    mocks.resolveCaller
      .mockReturnValueOnce({ sender: mocks.sender, frame: mocks.frame, window: mocks.window, context: mocks.context })
      .mockReturnValueOnce(null as any);

    const handler = mocks.handlers.get('navigation:get-suggestions')!;
    const resultPromise = handler(event, { query: 'private-site', sequenceId: 7 });
    finishSettings({});

    await expect(resultPromise).resolves.toEqual({ query: 'private-site', sequenceId: 7, suggestions: [] });
    expect(mocks.getSuggestions).not.toHaveBeenCalled();
  });

  it('does not navigate after the authorized tab closes during settings lookup', async () => {
    let finishSettings!: (value: unknown) => void;
    mocks.getSettings.mockReturnValue(new Promise((resolve) => { finishSettings = resolve; }));

    const handler = mocks.handlers.get('navigation:execute-command')!;
    const resultPromise = handler(event, { command: 'navigate', url: 'https://example.com' });
    mocks.tabs.delete(tab.id);
    finishSettings({});

    await expect(resultPromise).resolves.toMatchObject({
      success: false,
      command: 'navigate',
      tabId: tab.id,
      error: 'TARGET_CHANGED',
    });
    expect(mocks.navigateTab).not.toHaveBeenCalled();
  });

  it('uses the sender window active tab and rejects an explicit tab from another window', async () => {
    const tabB = { id: 'tab-beta', windowId: 'window-2', view: { webContents: { isDestroyed: vi.fn(() => false) } } };
    mocks.tabs.set(tabB.id, tabB);
    mocks.getSettings.mockResolvedValue({});
    mocks.getContextForSender.mockImplementation((contents: any) => contents === tabB.view.webContents
      ? { ...mocks.context, id: 'beta', partition: 'persist:beta' }
      : mocks.context);
    const handler = mocks.handlers.get('navigation:execute-command')!;

    await expect(handler(event, { command: 'navigate', url: 'https://alpha.example' })).resolves.toMatchObject({
      success: true,
      command: 'navigate',
      tabId: 'tab-alpha',
    });
    expect(mocks.navigateTab).toHaveBeenCalledOnce();
    expect(mocks.navigateTab).toHaveBeenCalledWith('tab-alpha', 'https://alpha.example');

    mocks.navigateTab.mockClear();
    await expect(handler(event, { command: 'navigate', tabId: 'tab-beta', url: 'https://beta.example' })).resolves.toMatchObject({
      success: false,
      command: 'navigate',
      tabId: 'tab-beta',
      error: 'UNAUTHORIZED_CONTEXT',
    });
    expect(mocks.navigateTab).not.toHaveBeenCalled();
  });
});
