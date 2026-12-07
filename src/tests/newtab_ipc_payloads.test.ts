import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerNewTabIpcHandlers } from '../newtab/newtab_ipc';

const { handlers, handleMock, resolveTabContext } = vi.hoisted(() => {
  const handlers = new Map<string, (event: any, payload?: any) => Promise<any>>();
  const handleMock = vi.fn((channel: string, handler: any) => { handlers.set(channel, handler); });
  const resolveTabContext = vi.fn((): any => ({ id: 'profile-a', partition: 'persist:profile-a', name: 'Profile A', isDefault: true, status: 'active' }));
  return { handlers, handleMock, resolveTabContext };
});

vi.mock('electron', () => ({ ipcMain: { handle: handleMock } }));
describe('New Tab IPC payload validation', () => {
  const service = {
    getPagePayload: vi.fn(async () => ({ shortcuts: [], preferences: {}, recentVisits: [] })),
    addShortcut: vi.fn(async () => ({ id: 'shortcut-1' })),
    removeShortcut: vi.fn(async () => true),
    reorderShortcuts: vi.fn(async () => true),
    updatePreferences: vi.fn(async () => ({ showShortcuts: true, showRecent: true, showSearch: true })),
  } as any;
  const frame = { url: 'oyvyo://newtab/', parent: null, isDestroyed: () => false };
  const sender = { id: 1, getURL: () => 'oyvyo://newtab/', isDestroyed: () => false, mainFrame: frame };
  const event = { sender, senderFrame: frame } as any;

  beforeEach(() => {
    handlers.clear();
    handleMock.mockClear();
    resolveTabContext.mockClear();
    service.getPagePayload.mockClear();
    service.addShortcut.mockClear();
    service.removeShortcut.mockClear();
    service.reorderShortcuts.mockClear();
    service.updatePreferences.mockClear();
    registerNewTabIpcHandlers({ newTabService: service, resolveTabContext });
  });

  it('rejects malformed shortcut, ordering, preference, and search payloads before service access', async () => {
    expect(await handlers.get('newtab:add-shortcut')!(event, { title: 'A', url: 'https://example.com', partition: 'persist:other' }))
      .toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('newtab:remove-shortcut')!(event, '  '))
      .toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('newtab:reorder-shortcuts')!(event, ['same', 'same']))
      .toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('newtab:update-preferences')!(event, { showRecent: true, partition: 'persist:other' }))
      .toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('newtab:search')!(event, 'x'.repeat(2049)))
      .toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(service.addShortcut).not.toHaveBeenCalled();
    expect(service.removeShortcut).not.toHaveBeenCalled();
    expect(service.reorderShortcuts).not.toHaveBeenCalled();
    expect(service.updatePreferences).not.toHaveBeenCalled();
  });

  it('awaits the requested search handler and returns navigation failures to the caller', async () => {
    const onSearch = vi.fn(async (query: string, sender: any) => {
      expect(query).toBe('objetivos da Artemis II');
      expect(sender).toBe(event.sender);
    });
    registerNewTabIpcHandlers({ newTabService: service, resolveTabContext, onSearch });

    await expect(handlers.get('newtab:search')!(event, 'objetivos da Artemis II'))
      .resolves.toEqual({ success: true });
    expect(onSearch).toHaveBeenCalledOnce();

    onSearch.mockRejectedValueOnce(new Error('SEARCH_NAVIGATION_FAILED'));
    await expect(handlers.get('newtab:search')!(event, 'objetivos da Artemis II'))
      .resolves.toEqual({ success: false, error: 'SEARCH_NAVIGATION_FAILED' });
  });

  it('rejects external-page and unregistered-tab senders before New Tab operations', async () => {
    registerNewTabIpcHandlers({ newTabService: service, resolveTabContext });
    const remoteFrame = { url: 'https://example.com/', parent: null, isDestroyed: () => false };
    const remoteSender = { id: 2, getURL: () => 'https://example.com/', isDestroyed: () => false, mainFrame: remoteFrame };
    const remotePage = { sender: remoteSender, senderFrame: remoteFrame } as any;
    expect(await handlers.get('newtab:search')!(remotePage, 'query'))
      .toEqual({ success: false, error: '[NewTabIPC] Unauthorized or unregistered sender.' });

    resolveTabContext.mockReturnValueOnce(null as any);
    expect(await handlers.get('newtab:search')!(event, 'query'))
      .toEqual({ success: false, error: '[NewTabIPC] Unauthorized or unregistered sender.' });
  });

  it('rejects subframes and destroyed senders before focusing the omnibox', async () => {
    const onFocusOmnibox = vi.fn();
    registerNewTabIpcHandlers({ newTabService: service, resolveTabContext, onFocusOmnibox });

    const subframe = { ...frame, parent: frame };
    expect(await handlers.get('newtab:focus-omnibox')!({ sender, senderFrame: subframe } as any))
      .toEqual({ success: false, error: '[NewTabIPC] Unauthorized or unregistered sender.' });
    expect(resolveTabContext).not.toHaveBeenCalled();
    expect(onFocusOmnibox).not.toHaveBeenCalled();

    const destroyedSender = { ...sender, isDestroyed: () => true };
    expect(await handlers.get('newtab:focus-omnibox')!({ sender: destroyedSender, senderFrame: frame } as any))
      .toEqual({ success: false, error: '[NewTabIPC] Unauthorized or unregistered sender.' });
    expect(resolveTabContext).not.toHaveBeenCalled();
    expect(onFocusOmnibox).not.toHaveBeenCalled();
  });

  it('allows focus requests from a registered New Tab main frame', async () => {
    const onFocusOmnibox = vi.fn();
    registerNewTabIpcHandlers({ newTabService: service, resolveTabContext, onFocusOmnibox });

    expect(handlers.get('newtab:focus-omnibox')!(event)).toEqual({ success: true });
    expect(resolveTabContext).toHaveBeenCalledWith(sender);
    expect(onFocusOmnibox).toHaveBeenCalledWith(sender);
  });

  it('withholds profile data when the New Tab sender navigates away during the service await', async () => {
    let complete!: (value: any) => void;
    service.getPagePayload.mockReturnValueOnce(new Promise<any>((resolve) => { complete = resolve; }));
    const pending = handlers.get('newtab:get-data')!(event);

    frame.url = 'https://example.com/';
    complete({ shortcuts: [{ id: 'private-profile-data' }], preferences: {}, recentVisits: [] });

    await expect(pending).resolves.toMatchObject({ error: 'UNAUTHORIZED_CONTEXT' });
  });
});
