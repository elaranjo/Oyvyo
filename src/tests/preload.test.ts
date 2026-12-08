import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createPreloadApi } from '../preload_api.js';

/**
 * preload.ts exposes `window.electronBrowser` via contextBridge. We mock the
 * electron module to capture the object handed to exposeInMainWorld, then
 * assert each method routes to the correct ipcRenderer.invoke channel.
 */

const { invokeMock, onMock, removeListenerMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async () => undefined),
  onMock: vi.fn(),
  removeListenerMock: vi.fn(),
}));

type ExposedApi = Record<string, (...args: unknown[]) => unknown>;

let exposed: ExposedApi;

describe('preload', () => {
  beforeAll(() => {
    exposed = createPreloadApi({
      invoke: invokeMock,
      on: onMock,
      removeListener: removeListenerMock,
    } as unknown as Parameters<typeof createPreloadApi>[0]) as unknown as ExposedApi;
  });

  it('exposes window.electronBrowser with the expected methods', () => {
    expect(exposed).toEqual(expect.objectContaining({
      navigate: expect.any(Function),
      createTab: expect.any(Function),
      getSettings: expect.any(Function),
    }));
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

    await exposed.searchTabs({ query: 'research', limit: 5 });
    expect(invokeMock).toHaveBeenCalledWith('tab-search', { query: 'research', limit: 5 });
    await exposed.duplicateTab('tab-2', { activation: 'background' });
    expect(invokeMock).toHaveBeenCalledWith('tab-duplicate', 'tab-2', { activation: 'background' });
    await exposed.pinTab('tab-2', true, 3);
    expect(invokeMock).toHaveBeenCalledWith('tab-pin', 'tab-2', true, 3);
    await exposed.muteTab('tab-2', true);
    expect(invokeMock).toHaveBeenCalledWith('tab-mute', 'tab-2', true, undefined);
    await exposed.closeTabs({ tabIds: ['tab-1'], confirmBeforeUnload: true });
    expect(invokeMock).toHaveBeenCalledWith('tab-close-many', { tabIds: ['tab-1'], confirmBeforeUnload: true });
    await exposed.createTabGroup({ name: 'Research', color: 'blue' });
    expect(invokeMock).toHaveBeenCalledWith('tab-group-create', { name: 'Research', color: 'blue' });
    await exposed.moveTabToGroup('tab-2', null);
    expect(invokeMock).toHaveBeenCalledWith('tab-group-move', 'tab-2', null);
    await exposed.transferTabToWindow('tab-2', 'window-2', 4);
    expect(invokeMock).toHaveBeenCalledWith('tab-transfer-window', 'tab-2', 'window-2', 4);
    await exposed.openTabInNewWindow('tab-2');
    expect(invokeMock).toHaveBeenCalledWith('tab-open-window', 'tab-2');
  });

  it('exposes a removable command bar event and page focus command', async () => {
    const listener = vi.fn();
    const remove = exposed.onOpenCommandBar(listener) as () => void;
    expect(onMock).toHaveBeenCalledWith('browser:open-command-bar', expect.any(Function));
    remove();
    expect(removeListenerMock).toHaveBeenCalledWith('browser:open-command-bar', expect.any(Function));
    const removeClose = exposed.onCloseCommandBar(listener) as () => void;
    expect(onMock).toHaveBeenCalledWith('browser:close-command-bar', expect.any(Function));
    removeClose();
    expect(removeListenerMock).toHaveBeenCalledWith('browser:close-command-bar', expect.any(Function));
    await exposed.focusActiveTab();
    expect(invokeMock).toHaveBeenCalledWith('browser-focus-active-tab');
    await exposed.isPrimaryWindow();
    expect(invokeMock).toHaveBeenCalledWith('browser-is-primary-window');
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

    await exposed.migrateLegacyCredentials({ openaiApiKey: 'synthetic' });
    expect(invokeMock).toHaveBeenCalledWith('settings-migrate-legacy-credentials', { openaiApiKey: 'synthetic' });

    await exposed.updateSettings({ provider: 'ollama' });
    expect(invokeMock).toHaveBeenCalledWith('settings-update', { provider: 'ollama' });
  });

  it('derives permission and privacy context from the registered sender instead of renderer partition IDs', async () => {
    invokeMock.mockClear();

    await exposed.getSitePermissions('https://example.com');
    expect(invokeMock).toHaveBeenCalledWith('site-permission-get-for-origin', { origin: 'https://example.com' });
    await exposed.setSitePermission('https://example.com', 'camera', 'allow-always');
    expect(invokeMock).toHaveBeenCalledWith('site-permission-set-for-origin', {
      origin: 'https://example.com', capability: 'camera', decision: 'allow-always',
    });
    await exposed.getPrivacyDataInventory();
    expect(invokeMock).toHaveBeenCalledWith('privacy-data-inventory', {});
    await exposed.clearPrivacyData({ categories: ['cookies'] });
    expect(invokeMock).toHaveBeenCalledWith('privacy-data-clear', { categories: ['cookies'] });
    await exposed.setCookiePolicy({ blockThirdPartyCookies: true });
    expect(invokeMock).toHaveBeenCalledWith('privacy-cookie-policy-set', { blockThirdPartyCookies: true });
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
    await exposed.acknowledgePermissionPresentation('permission-1');
    expect(invokeMock).toHaveBeenCalledWith('agent-permission-presented', 'permission-1');
    await exposed.resolvePermission('permission-1', false, 'Declined by user.');
    expect(invokeMock).toHaveBeenCalledWith('agent-permission-resolve', { requestId: 'permission-1', approved: false, reason: 'Declined by user.' });
  });
});

it('copies complete-field recovery selection and nested values through the dedicated shell bridge', async () => {
  const invoke=vi.fn(async(channel:string,payload?:unknown)=>{expect(channel).toMatch(/^agent-operational-recovery-/);expect(payload).toBeDefined();return{success:true};});
  const api=createPreloadApi({invoke,on:vi.fn(),removeListener:vi.fn()} as unknown as Parameters<typeof createPreloadApi>[0]);
  const reference={taskId:'task',revision:2,recordSha256:'a'.repeat(64)},request={...reference,values:[],fields:[{id:'strategy',values:['PRELOAD_PRIVATE_VALUE']}],destination:{profile_id:'profile',window_id:'window',tab_id:'tab',origin:'https://example.test'}};
  await api.getOperationalRecoveryInputs(reference);expect(invoke).toHaveBeenCalledWith('agent-operational-recovery-inputs',reference);
  const pending=api.reenterOperationalRecoveryTask(request),payload=invoke.mock.calls.at(-1)![1] as typeof request;
  request.fields[0].values.fill('');request.destination.origin='https://other.test';
  expect(payload.fields[0].values).toEqual(['PRELOAD_PRIVATE_VALUE']);expect(payload.destination.origin).toBe('https://example.test');expect(await pending).toEqual({success:true});
});
