import { describe, expect, it, vi } from 'vitest';

/**
 * preload.ts exposes `window.electronBrowser` via contextBridge. We mock the
 * electron module to capture the object handed to exposeInMainWorld, then
 * assert each method routes to the correct ipcRenderer.invoke channel.
 */

const { exposeInMainWorldMock, invokeMock, onMock, removeListenerMock } = vi.hoisted(() => ({
  exposeInMainWorldMock: vi.fn(),
  invokeMock: vi.fn(async () => undefined),
  onMock: vi.fn(),
  removeListenerMock: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: exposeInMainWorldMock,
  },
  ipcRenderer: {
    invoke: invokeMock,
    on: onMock,
    removeListener: removeListenerMock,
  },
}));

import '../preload';

type ExposedApi = Record<string, (...args: unknown[]) => unknown>;

let exposed: ExposedApi;

describe('preload', () => {
  it('exposes window.electronBrowser with the expected methods', () => {
    expect(exposeInMainWorldMock).toHaveBeenCalledTimes(1);
    expect(exposeInMainWorldMock).toHaveBeenCalledWith(
      'electronBrowser',
      expect.any(Object),
    );
    exposed = exposeInMainWorldMock.mock.calls[0][1] as ExposedApi;
  });

  it('browser control methods invoke the correct channels', async () => {
    await exposed.navigate('https://example.com');
    expect(invokeMock).toHaveBeenCalledWith('browser-navigate', 'https://example.com');

    await exposed.goBack();
    expect(invokeMock).toHaveBeenCalledWith('browser-go-back');

    await exposed.goForward();
    expect(invokeMock).toHaveBeenCalledWith('browser-go-forward');

    await exposed.reload();
    expect(invokeMock).toHaveBeenCalledWith('browser-reload');

    await exposed.getURL();
    expect(invokeMock).toHaveBeenCalledWith('browser-get-url');

    await exposed.toggleDevTools();
    expect(invokeMock).toHaveBeenCalledWith('browser-toggle-devtools');

    await exposed.updateLayout(300);
    expect(invokeMock).toHaveBeenCalledWith('browser-update-layout', 300);
  });

  it('tab management methods invoke the correct channels', async () => {
    await exposed.createTab('https://example.com');
    expect(invokeMock).toHaveBeenCalledWith('tab-create', 'https://example.com');

    await exposed.closeTab('tab-1');
    expect(invokeMock).toHaveBeenCalledWith('tab-close', 'tab-1');

    await exposed.switchTab('tab-2');
    expect(invokeMock).toHaveBeenCalledWith('tab-switch', 'tab-2');

    await exposed.reorderTabs(['tab-2', 'tab-1']);
    expect(invokeMock).toHaveBeenCalledWith('tab-reorder', ['tab-2', 'tab-1']);

    await exposed.reopenClosedTab();
    expect(invokeMock).toHaveBeenCalledWith('tab-reopen-closed');

    await exposed.switchNextTab();
    expect(invokeMock).toHaveBeenCalledWith('tab-switch-next');

    await exposed.switchPreviousTab();
    expect(invokeMock).toHaveBeenCalledWith('tab-switch-prev');

    await exposed.switchTabByIndex(2);
    expect(invokeMock).toHaveBeenCalledWith('tab-switch-index', 2);

    await exposed.getTabList();
    expect(invokeMock).toHaveBeenCalledWith('tab-get-list');
  });

  it('model methods invoke the correct channels', async () => {
    await exposed.listProviderModels('ollama');
    expect(invokeMock).toHaveBeenCalledWith('provider-list-models', 'ollama');

    await exposed.getEmbeddedModelStatus('showui-2b');
    expect(invokeMock).toHaveBeenCalledWith('embedded-model-status', 'showui-2b');

    await exposed.downloadEmbeddedModel('showui-2b');
    expect(invokeMock).toHaveBeenCalledWith('embedded-model-download', 'showui-2b');

    await exposed.getLayaStatus();
    expect(invokeMock).toHaveBeenCalledWith('laya-status');
    await exposed.prepareLaya();
    expect(invokeMock).toHaveBeenCalledWith('laya-prepare');
    expect(exposed).not.toHaveProperty('cancelLayaPreparation');
    expect(exposed).not.toHaveProperty('unloadLaya');
  });

  it('settings methods invoke the correct channels', async () => {
    await exposed.getSettings();
    expect(invokeMock).toHaveBeenCalledWith('settings-get');

    await exposed.updateSettings({ provider: 'ollama' });
    expect(invokeMock).toHaveBeenCalledWith('settings-update', { provider: 'ollama' });
  });

  it('event subscription methods wire ipcRenderer.on and return an unsubscribe fn', () => {
    invokeMock.mockClear();

    const unsubTabs = exposed.onTabsUpdated(vi.fn()) as () => void;
    expect(onMock).toHaveBeenCalledWith('tabs-list', expect.any(Function));
    expect(typeof unsubTabs).toBe('function');
    unsubTabs();
    expect(removeListenerMock).toHaveBeenCalledWith('tabs-list', expect.any(Function));

    const unsubTab = exposed.onTabUpdated(vi.fn()) as () => void;
    expect(onMock).toHaveBeenCalledWith('tab-updated', expect.any(Function));
    unsubTab();

    const unsubMsgs = exposed.onTabMessagesUpdated(vi.fn()) as () => void;
    expect(onMock).toHaveBeenCalledWith('tab-messages-updated', expect.any(Function));
    unsubMsgs();

    const unsubPermission = exposed.onPermissionRequest(vi.fn()) as () => void;
    expect(onMock).toHaveBeenCalledWith('agent-permission-request', expect.any(Function));
    unsubPermission();
  });

  it('subscribes to agent permission settlement and removes the listener', () => {
    const callback = vi.fn();
    const unsubscribe = exposed.onPermissionSettled(callback) as () => void;
    expect(onMock).toHaveBeenCalledWith('agent-permission-settled', expect.any(Function));
    const [, handler] = onMock.mock.calls.at(-1)!;
    const payload = { requestId: 'permission-1', approved: false, reason: 'The page changed.' };
    handler({}, payload);
    expect(callback).toHaveBeenCalledWith(payload);
    unsubscribe();
    expect(removeListenerMock).toHaveBeenCalledWith('agent-permission-settled', handler);
  });

  it('resolves permission decisions through IPC', async () => {
    await exposed.resolvePermission('permission-1', false, 'Declined by user.');
    expect(invokeMock).toHaveBeenCalledWith('agent-permission-resolve', { requestId: 'permission-1', approved: false, reason: 'Declined by user.' });
  });
});
