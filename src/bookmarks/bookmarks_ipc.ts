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
      const { performLegacyMigration } = await import('./bookmarks_migration');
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
      const { parseBookmarksFromHtml } = await import('./bookmarks_exporter');
      const { importIntermediateTree } = await import('./bookmarks_importer');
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
      const { exportBookmarksToHtml } = await import('./bookmarks_exporter');
      const html = exportBookmarksToHtml(snapshot);
      return { success: true, html };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
