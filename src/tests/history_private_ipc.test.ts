import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { registerHistoryIpc } from '../history/history_ipc';

const handlers = new Map<string, (event: any, payload?: any) => unknown>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: any, payload?: any) => unknown) => handlers.set(channel, handler)),
  },
}));

describe('private history IPC isolation', () => {
  afterEach(() => {
    handlers.clear();
    windowContextRegistry.clear();
  });

  it('does not expose or mutate persistent history from a private context', async () => {
    const sender = new EventEmitter() as any;
    const frame = { isDestroyed: () => false, parent: null };
    sender.id = 9041;
    sender.mainFrame = frame;
    sender.isDestroyed = () => false;
    const win = { id: 9041, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(win, {
      id: 'profile-alpha', name: 'Alpha (Private)', partition: 'private:session-a', status: 'active',
    } as any);
    const historyService = {
      queryHistory: vi.fn(),
      deleteVisit: vi.fn(),
      deleteRange: vi.fn(),
      clearAllHistory: vi.fn(),
    };
    registerHistoryIpc({ historyService: historyService as any });
    const event = { sender, senderFrame: frame };

    await expect(handlers.get('history-query')!(event, {})).resolves.toEqual({
      success: true, result: { items: [], totalCount: 0, hasMore: false },
    });
    await expect(handlers.get('history-delete-item')!(event, { urlOrId: 'item-1' })).resolves.toEqual({
      success: false, error: 'PRIVATE_CONTEXT',
    });
    await expect(handlers.get('history-delete-range')!(event, { startTime: 0, endTime: 10 })).resolves.toEqual({
      success: false, deletedCount: 0, error: 'PRIVATE_CONTEXT',
    });
    await expect(handlers.get('history-clear-all')!(event, {})).resolves.toEqual({
      success: false, clearedCount: 0,
    });
    expect(historyService.queryHistory).not.toHaveBeenCalled();
    expect(historyService.deleteVisit).not.toHaveBeenCalled();
    expect(historyService.deleteRange).not.toHaveBeenCalled();
    expect(historyService.clearAllHistory).not.toHaveBeenCalled();
  });

  it('rejects malformed history payloads before profile history operations', async () => {
    const sender = new EventEmitter() as any;
    const frame = { isDestroyed: () => false, parent: null };
    sender.id = 9042;
    sender.mainFrame = frame;
    sender.isDestroyed = () => false;
    windowContextRegistry.bindWindow({ id: 9042, webContents: sender, isDestroyed: () => false } as any, {
      id: 'profile-beta', name: 'Beta', partition: 'persist:profile-beta', status: 'active',
    } as any);
    const historyService = {
      queryHistory: vi.fn(), deleteVisit: vi.fn(), deleteRange: vi.fn(), clearAllHistory: vi.fn(),
    };
    registerHistoryIpc({ historyService: historyService as any });
    const event = { sender, senderFrame: frame };

    await expect(handlers.get('history-query')!(event, { limit: 999999, profileId: 'other' })).resolves.toMatchObject({ success: false });
    await expect(handlers.get('history-delete-item')!(event, { urlOrId: 'item-1', partition: 'persist:other' })).resolves.toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    await expect(handlers.get('history-delete-range')!(event, { startTime: 100, endTime: 0 })).resolves.toEqual({ success: false, deletedCount: 0, error: 'INVALID_ARGUMENT' });
    await expect(handlers.get('history-clear-all')!(event, { clearRelatedData: true, profileId: 'other' })).resolves.toEqual({ success: false, clearedCount: 0, error: 'INVALID_ARGUMENT' });
    expect(historyService.queryHistory).not.toHaveBeenCalled();
    expect(historyService.deleteVisit).not.toHaveBeenCalled();
    expect(historyService.deleteRange).not.toHaveBeenCalled();
    expect(historyService.clearAllHistory).not.toHaveBeenCalled();
  });
});
