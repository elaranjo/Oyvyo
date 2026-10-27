import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerNewTabIpcHandlers } from '../newtab/newtab_ipc';

const { handlers, handleMock, resolveCaller } = vi.hoisted(() => {
  const handlers = new Map<string, (event: any, payload?: any) => Promise<any>>();
  const handleMock = vi.fn((channel: string, handler: any) => { handlers.set(channel, handler); });
  const resolveCaller = vi.fn(() => ({ context: { id: 'profile-a', partition: 'persist:profile-a' } }));
  return { handlers, handleMock, resolveCaller };
});

vi.mock('electron', () => ({ ipcMain: { handle: handleMock } }));
vi.mock('../security/trusted_browser_caller', () => ({ resolveTrustedBrowserCaller: resolveCaller }));

describe('New Tab IPC payload validation', () => {
  const service = {
    addShortcut: vi.fn(async () => ({ id: 'shortcut-1' })),
    removeShortcut: vi.fn(async () => true),
    reorderShortcuts: vi.fn(async () => true),
    updatePreferences: vi.fn(async () => ({ showShortcuts: true, showRecent: true, showSearch: true })),
  } as any;
  const event = { sender: { id: 1 } } as any;

  beforeEach(() => {
    handlers.clear();
    handleMock.mockClear();
    resolveCaller.mockClear();
    service.addShortcut.mockClear();
    service.removeShortcut.mockClear();
    service.reorderShortcuts.mockClear();
    service.updatePreferences.mockClear();
    registerNewTabIpcHandlers({ newTabService: service });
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
});
