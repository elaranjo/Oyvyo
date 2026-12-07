import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => any>();
  const sender = { id: 7 };
  const frame = { id: 8 };
  const window = { id: 1, webContents: sender };
  const context = { id: 'profile-test', partition: 'persist:profile-test' };
  const tab = { id: 'tab-test', windowId: 'window-1', view: { webContents: { isDestroyed: () => false } } };
  const handleChatInput = vi.fn();
  const navigateTab = vi.fn();
  const getSidecar = vi.fn();
  const detectBrowsers = vi.fn();
  const importAndPersistBrowserData = vi.fn();
  return { handlers, sender, frame, window, context, tab, handleChatInput, navigateTab, getSidecar, detectBrowsers, importAndPersistBrowserData };
});

vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler) } }));
vi.mock('../security/trusted_browser_caller', () => ({
  resolveTrustedBrowserCaller: () => ({ sender: mocks.sender, frame: mocks.frame, window: mocks.window, context: mocks.context }),
  isTrustedBrowserCallerCurrent: () => true,
}));
vi.mock('../profiles/window_context_registry', () => ({
  windowContextRegistry: { getContextForSender: () => mocks.context },
}));
vi.mock('../main/chat', () => ({
  handleChatInput: mocks.handleChatInput,
  abortCurrentChat: () => false,
  getChatStatusProgress: () => undefined,
}));
vi.mock('../browserImporter', () => ({ detectBrowsers: mocks.detectBrowsers, importAndPersistBrowserData: mocks.importAndPersistBrowserData }));
vi.mock('../main/tabs', () => ({
  getActiveTabIdForWindow: () => 'tab-test',
  getTabWindowIdForWebContents: () => 'window-1',
  getBrowserTab: (id: string) => id === 'tab-test' ? mocks.tab : undefined,
  getBrowserTabs: () => new Map([['tab-test', mocks.tab]]),
  navigateTab: mocks.navigateTab,
  getWindowRefForTab: () => null,
}));
vi.mock('../security/ipc_contracts', () => ({
  validateChatPayload: (payload: any) => ({ valid: true, text: payload?.text, requestId: payload?.requestId }),
  streamLifecycleManager: { startStream: vi.fn(), terminateStream: vi.fn() },
}));
vi.mock('./window_ipc', () => ({ registerWindowIpcHandlers: vi.fn() }));

import { registerIpcHandlers } from '../main/ipc';

describe('chat IPC failure boundary', () => {
  beforeEach(() => {
    mocks.handlers.clear();
    mocks.handleChatInput.mockReset();
    mocks.navigateTab.mockReset();
    mocks.getSidecar.mockReset();
    mocks.detectBrowsers.mockReset();
    mocks.importAndPersistBrowserData.mockReset();
    registerIpcHandlers({ getMainWindow: () => null, getExtensions: () => null, getSidecar: mocks.getSidecar as any });
  });

  it('does not return an unexpected private exception to the renderer', async () => {
    const secret = 'PRIVATE_PROVIDER_BODY_5928';
    mocks.handleChatInput.mockRejectedValueOnce(new Error(`provider failed: ${secret}`));
    const handler = mocks.handlers.get('agent-send-chat')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, { text: 'Inspect this page', requestId: 'request-test' });

    expect(result).toEqual({ success: false, error: '[operation_failed] A operação falhou. Observe e reconcilie o estado atual antes de continuar.', requestId: 'request-test' });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(mocks.handleChatInput).toHaveBeenCalledWith('Inspect this page', 'tab-test');
  });

  it('does not return a raw failed-navigation URL to the renderer', async () => {
    const secret = 'PRIVATE_NAVIGATION_TOKEN_7168';
    mocks.navigateTab.mockRejectedValueOnce(new Error(`navigation failed for https://example.test/?token=${secret}`));
    const handler = mocks.handlers.get('browser-navigate')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, `https://example.test/?token=${secret}`);

    expect(result).toEqual({ success: false, error: 'Navigation failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return provider response details to the renderer', async () => {
    const secret = 'PRIVATE_PROVIDER_ERROR_7169';
    mocks.getSidecar.mockReturnValue({ listProviderModels: vi.fn(async () => { throw new Error(secret); }) });
    const handler = mocks.handlers.get('ollama-list-models')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame });

    expect(result).toEqual({ success: false, error: 'Provider model listing failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return provider response details from the active provider catalog', async () => {
    const secret = 'PRIVATE_ACTIVE_PROVIDER_ERROR_7171';
    mocks.getSidecar.mockReturnValue({ listProviderModels: vi.fn(async () => { throw new Error(secret); }) });
    const handler = mocks.handlers.get('provider-list-models')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, 'openai');

    expect(result).toEqual({ success: false, provider: 'openai', error: 'Provider model listing failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return browser import paths or details to renderer or console', async () => {
    const secret = 'PRIVATE_IMPORT_PATH_7170';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.detectBrowsers.mockImplementationOnce(() => { throw new Error(secret); });
    try {
      const handler = mocks.handlers.get('browser-import-detect')!;
      const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame });
      expect(result).toEqual({ success: false, error: 'Browser detection failed (Error).' });
      expect(JSON.stringify([result, log.mock.calls])).not.toContain(secret);
    } finally { log.mockRestore(); }
  });

  it('does not return browser import persistence details to renderer or console', async () => {
    const secret = 'PRIVATE_IMPORT_DATA_PATH_7172';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const profile = { browser: 'Chrome', profileName: 'Default', profilePath: `/Users/private/${secret}` };
    mocks.detectBrowsers.mockReturnValueOnce([profile]);
    mocks.importAndPersistBrowserData.mockRejectedValueOnce(new Error(secret));
    try {
      const handler = mocks.handlers.get('browser-import-data')!;
      const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, profile);
      expect(result).toEqual({ success: false, error: 'Browser data import failed (Error).' });
      expect(JSON.stringify([result, log.mock.calls])).not.toContain(secret);
    } finally { log.mockRestore(); }
  });
});
