import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { BookmarksService } from './bookmarks_service';
import type {
  BookmarkCreateInput,
  BookmarkMoveInput,
  BookmarkReorderInput,
  BookmarkUpdateInput,
  BookmarksBarPreferences,
} from './types';

export function registerBookmarksIpcHandlers(bookmarksService: BookmarksService): void {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function getValidatedContext(event: IpcMainInvokeEvent) {
    const context = windowContextRegistry.getContextForSender(event.sender);
    if (!context) {
      throw new Error('[BookmarksIPC] Unauthorized or unregistered sender.');
    }
    return context;
  }

  ipcMain.handle('bookmarks:get-snapshot', async (event) => {
    try {
      const context = getValidatedContext(event);
      const snapshot = await bookmarksService.getSnapshot(context);
      return { success: true, snapshot };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:find-by-url', async (event, url: string) => {
    try {
      const context = getValidatedContext(event);
      const bookmark = await bookmarksService.findByUrl(context, url);
      return { success: true, bookmark, isBookmarked: Boolean(bookmark) };
    } catch (err: any) {
      return { success: false, isBookmarked: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:query', async (event, queryStr: string) => {
    try {
      const context = getValidatedContext(event);
      const results = await bookmarksService.query(context, queryStr || '');
      return { success: true, results };
    } catch (err: any) {
      return { success: false, results: [], error: err.message };
    }
  });

  ipcMain.handle(
    'bookmarks:add',
    async (event, input: BookmarkCreateInput, baseRevision?: number) => {
      try {
        const context = getValidatedContext(event);
        return await bookmarksService.add(context, input, baseRevision);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:update',
    async (event, id: string, updates: BookmarkUpdateInput, baseRevision?: number) => {
      try {
        const context = getValidatedContext(event);
        return await bookmarksService.update(context, id, updates, baseRevision);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('bookmarks:remove', async (event, id: string, baseRevision?: number) => {
    try {
      const context = getValidatedContext(event);
      return await bookmarksService.remove(context, id, baseRevision);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'bookmarks:move',
    async (event, input: BookmarkMoveInput, baseRevision?: number) => {
      try {
        const context = getValidatedContext(event);
        return await bookmarksService.move(context, input, baseRevision);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:reorder',
    async (event, input: BookmarkReorderInput, baseRevision?: number) => {
      try {
        const context = getValidatedContext(event);
        return await bookmarksService.reorder(context, input, baseRevision);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:set-bar-preferences',
    async (event, prefs: Partial<BookmarksBarPreferences>, baseRevision?: number) => {
      try {
        const context = getValidatedContext(event);
        return await bookmarksService.setBarPreferences(context, prefs, baseRevision);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('bookmarks:migrate-legacy', async (event, payload: any) => {
    try {
      const context = getValidatedContext(event);
      const store = await bookmarksService.getStoreForContext(context);
      const { performLegacyMigration } = await import('./bookmarks_migration.js');
      const summary = await performLegacyMigration(store, payload);
      if (summary.added > 0) {
        bookmarksService.notifySubscribers(context, store.getSnapshot().revision);
      }
      return { success: true, summary };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:import-html', async (event, htmlContent: string) => {
    try {
      const context = getValidatedContext(event);
      const store = await bookmarksService.getStoreForContext(context);
      const { parseBookmarksFromHtml } = await import('./bookmarks_exporter.js');
      const { importIntermediateTree } = await import('./bookmarks_importer.js');
      const nodes = parseBookmarksFromHtml(htmlContent);
      const summary = await importIntermediateTree(store, nodes);
      if (summary.added > 0) {
        bookmarksService.notifySubscribers(context, store.getSnapshot().revision);
      }
      return { success: true, summary };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:export-html', async (event) => {
    try {
      const context = getValidatedContext(event);
      const snapshot = await bookmarksService.getSnapshot(context);
      const { exportBookmarksToHtml } = await import('./bookmarks_exporter.js');
      const html = exportBookmarksToHtml(snapshot);
      return { success: true, html };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:save-tabs', async (event, payload: { tabIds?: unknown; tabs?: unknown; folderTitle?: unknown; baseRevision?: unknown }) => {
    try {
      const context = getValidatedContext(event);
      if (!isRecord(payload) || !Array.isArray(payload.tabIds) || payload.tabIds.length === 0 || payload.tabIds.length > 1000) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      const tabIds = payload.tabIds;
      if (
        tabIds.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 200) ||
        new Set(tabIds).size !== tabIds.length
      ) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      if (payload.tabs !== undefined && (!Array.isArray(payload.tabs) || payload.tabs.length > 1000)) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      if (
        payload.folderTitle !== undefined &&
        (typeof payload.folderTitle !== 'string' || payload.folderTitle.length > 500)
      ) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      if (
        payload.baseRevision !== undefined &&
        (typeof payload.baseRevision !== 'number' || !Number.isSafeInteger(payload.baseRevision) || payload.baseRevision < 0)
      ) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      const entries = Array.isArray(payload.tabs)
        ? payload.tabs.map((tab: unknown) => {
            if (!isRecord(tab)) throw new Error('INVALID_ARGUMENT');
            if (tab.id !== undefined && (typeof tab.id !== 'string' || tab.id.length > 200)) {
              throw new Error('INVALID_ARGUMENT');
            }
            if (typeof tab.url !== 'string' || tab.url.length > 8192) {
              throw new Error('INVALID_ARGUMENT');
            }
            if (tab.title !== undefined && (typeof tab.title !== 'string' || tab.title.length > 2000)) {
              throw new Error('INVALID_ARGUMENT');
            }
            if (tab.favicon !== undefined && (typeof tab.favicon !== 'string' || tab.favicon.length > 8192)) {
              throw new Error('INVALID_ARGUMENT');
            }
            if (tab.partition !== undefined && (typeof tab.partition !== 'string' || tab.partition.length > 256)) {
              throw new Error('INVALID_ARGUMENT');
            }
            if (tab.private !== undefined && typeof tab.private !== 'boolean') {
              throw new Error('INVALID_ARGUMENT');
            }
            return {
              id: typeof tab.id === 'string' ? tab.id : undefined,
              url: tab.url,
              title: typeof tab.title === 'string' ? tab.title : undefined,
              favicon: typeof tab.favicon === 'string' ? tab.favicon : undefined,
              partition: typeof tab.partition === 'string' ? tab.partition : undefined,
              private: tab.private === true,
            };
          })
        : [];
      return await bookmarksService.saveTabsAsFolder(
        context,
        entries,
        typeof payload.folderTitle === 'string' ? payload.folderTitle : 'Abas salvas',
        typeof payload.baseRevision === 'number' ? payload.baseRevision : undefined,
      );
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
