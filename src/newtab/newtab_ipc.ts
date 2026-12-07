import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { isInternalNewTabUrl } from './newtab_origin';
import {
  validateNewTabPreferences,
  validateNewTabShortcut,
  validateNewTabShortcutId,
  validateNewTabShortcutOrder,
} from '../security/ipc_payload_schemas';
import type { NewTabService } from './newtab_service';
import type { NewTabPreferences } from './types';

export interface NewTabIpcOptions {
  newTabService: NewTabService;
  resolveTabContext: (sender: any) => ProfileContext | null;
  onSearch?: (query: string, sender: any, isCurrent: () => boolean) => Promise<void>;
  onFocusOmnibox?: (sender: any) => void;
}

export function registerNewTabIpcHandlers(options: NewTabIpcOptions): void {
  const { newTabService, resolveTabContext, onSearch, onFocusOmnibox } = options;

  function getValidatedContext(event: IpcMainInvokeEvent) {
    const sender = event?.sender;
    const frame = event?.senderFrame;
    if (!sender || sender.isDestroyed() || !frame || frame.isDestroyed() || frame.parent || sender.mainFrame !== frame ||
        !isInternalNewTabUrl(frame.url ?? sender.getURL?.())) {
      throw new Error('[NewTabIPC] Unauthorized or unregistered sender.');
    }
    const context = resolveTabContext(sender);
    if (!context) throw new Error('[NewTabIPC] Unauthorized or unregistered sender.');
    return context;
  }
  function isContextCurrent(event: IpcMainInvokeEvent, expected: ProfileContext): boolean {
    try {
      const current = getValidatedContext(event);
      return current.id === expected.id && current.partition === expected.partition;
    } catch {
      return false;
    }
  }

  ipcMain.handle('newtab:get-data', async (event) => {
    try {
      const context = getValidatedContext(event);
      const payload = await newTabService.getPagePayload(context);
      if (!isContextCurrent(event, context)) throw new Error('UNAUTHORIZED_CONTEXT');
      return payload;
    } catch (err: any) {
      return {
        shortcuts: [],
        preferences: { showShortcuts: true, showRecent: true, showSearch: true },
        recentVisits: [],
        error: err.message,
      };
    }
  });

  ipcMain.handle('newtab:add-shortcut', async (event, data: { title: string; url: string; bookmarkId?: string; favicon?: string }) => {
    if (!validateNewTabShortcut(data)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const context = getValidatedContext(event);
      const result = await newTabService.addShortcut(context, data, () => isContextCurrent(event, context));
      return isContextCurrent(event, context) ? result : { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:remove-shortcut', async (event, id: string) => {
    if (!validateNewTabShortcutId(id)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const context = getValidatedContext(event);
      const result = await newTabService.removeShortcut(context, id, () => isContextCurrent(event, context));
      return isContextCurrent(event, context) ? result : { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:reorder-shortcuts', async (event, ids: string[]) => {
    if (!validateNewTabShortcutOrder(ids)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const context = getValidatedContext(event);
      const result = await newTabService.reorderShortcuts(context, ids, () => isContextCurrent(event, context));
      return isContextCurrent(event, context) ? result : { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:update-preferences', async (event, prefs: Partial<NewTabPreferences>) => {
    if (!validateNewTabPreferences(prefs)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const context = getValidatedContext(event);
      const result = await newTabService.updatePreferences(context, prefs, () => isContextCurrent(event, context));
      return isContextCurrent(event, context) ? result : { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:search', async (event, query: string) => {
    if (typeof query !== 'string' || query.length > 2048) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const context = getValidatedContext(event);
      if (onSearch) {
        await onSearch(query, event.sender, () => isContextCurrent(event, context));
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:focus-omnibox', (event) => {
    try {
      getValidatedContext(event);
      if (onFocusOmnibox) {
        onFocusOmnibox(event.sender);
      } else {
        event.sender.send('navigation:focus-location');
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
