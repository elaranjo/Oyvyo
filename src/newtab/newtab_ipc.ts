import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { NewTabService } from './newtab_service';
import type { NewTabPreferences } from './types';

export interface NewTabIpcOptions {
  newTabService: NewTabService;
  onSearch?: (query: string, sender: any) => Promise<void>;
  onFocusOmnibox?: (sender: any) => void;
}

export function registerNewTabIpcHandlers(options: NewTabIpcOptions): void {
  const { newTabService, onSearch, onFocusOmnibox } = options;

  function getValidatedContext(event: IpcMainInvokeEvent) {
    const context = windowContextRegistry.getContextForSender(event.sender);
    if (!context) {
      throw new Error('[NewTabIPC] Unauthorized or unregistered sender.');
    }
    return context;
  }

  ipcMain.handle('newtab:get-data', async (event) => {
    try {
      const context = getValidatedContext(event);
      return await newTabService.getPagePayload(context);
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
    try {
      const context = getValidatedContext(event);
      return await newTabService.addShortcut(context, data);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:remove-shortcut', async (event, id: string) => {
    try {
      const context = getValidatedContext(event);
      return await newTabService.removeShortcut(context, id);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:reorder-shortcuts', async (event, ids: string[]) => {
    try {
      const context = getValidatedContext(event);
      return await newTabService.reorderShortcuts(context, ids);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:update-preferences', async (event, prefs: Partial<NewTabPreferences>) => {
    try {
      const context = getValidatedContext(event);
      return await newTabService.updatePreferences(context, prefs);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:search', async (event, query: string) => {
    try {
      if (onSearch) {
        await onSearch(query, event.sender);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('newtab:focus-omnibox', (event) => {
    try {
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
