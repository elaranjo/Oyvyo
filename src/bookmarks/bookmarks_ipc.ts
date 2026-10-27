import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import type { BookmarksService } from './bookmarks_service';
import type {
  BookmarkCreateInput,
  BookmarkMoveInput,
  BookmarkReorderInput,
  BookmarkUpdateInput,
  BookmarksBarPreferences,
} from './types';
import {
  hasOnlyIpcKeys,
  validateBookmarkBarPreferencesRequest,
  validateBookmarkCreateRequest,
  validateBookmarkIdRequest,
  validateBookmarkMoveRequest,
  validateBookmarkQuery,
  validateBookmarkReorderRequest,
  validateBookmarkUpdateRequest,
  validateLegacyBookmarkMigration,
} from '../security/ipc_payload_schemas';

export function registerBookmarksIpcHandlers(bookmarksService: BookmarksService): void {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function getValidatedCaller(event: IpcMainInvokeEvent) {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) {
      throw new Error('[BookmarksIPC] Unauthorized or unregistered sender.');
    }
    return caller;
  }

  const isCallerCurrent = (event: IpcMainInvokeEvent, caller: ReturnType<typeof getValidatedCaller>) =>
    isTrustedBrowserCallerCurrent(event, caller);
  const staleCaller = () => ({ success: false, error: 'UNAUTHORIZED_CONTEXT' });

  ipcMain.handle('bookmarks:get-snapshot', async (event) => {
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const snapshot = await bookmarksService.getSnapshot(context);
      if (!isCallerCurrent(event, caller)) return staleCaller();
      return { success: true, snapshot };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:find-by-url', async (event, url: string) => {
    if (typeof url !== 'string' || url.length === 0 || url.length > 8192) return { success: false, isBookmarked: false, error: 'INVALID_ARGUMENT' };
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const bookmark = await bookmarksService.findByUrl(context, url);
      if (!isCallerCurrent(event, caller)) return { ...staleCaller(), isBookmarked: false };
      return { success: true, bookmark, isBookmarked: Boolean(bookmark) };
    } catch (err: any) {
      return { success: false, isBookmarked: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:query', async (event, queryStr: string) => {
    if (!validateBookmarkQuery(queryStr)) return { success: false, results: [], error: 'INVALID_ARGUMENT' };
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const results = await bookmarksService.query(context, queryStr || '');
      if (!isCallerCurrent(event, caller)) return { ...staleCaller(), results: [] };
      return { success: true, results };
    } catch (err: any) {
      return { success: false, results: [], error: err.message };
    }
  });

  ipcMain.handle(
    'bookmarks:add',
    async (event, input: BookmarkCreateInput, baseRevision?: number) => {
      if (!validateBookmarkCreateRequest(input, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
      try {
        const caller = getValidatedCaller(event);
        const result = await bookmarksService.add(caller.context, input, baseRevision);
        return isCallerCurrent(event, caller) ? result : staleCaller();
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:update',
    async (event, id: string, updates: BookmarkUpdateInput, baseRevision?: number) => {
      if (!validateBookmarkUpdateRequest(id, updates, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
      try {
        const caller = getValidatedCaller(event);
        const result = await bookmarksService.update(caller.context, id, updates, baseRevision);
        return isCallerCurrent(event, caller) ? result : staleCaller();
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('bookmarks:remove', async (event, id: string, baseRevision?: number) => {
    if (!validateBookmarkIdRequest(id, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const caller = getValidatedCaller(event);
      const result = await bookmarksService.remove(caller.context, id, baseRevision);
      return isCallerCurrent(event, caller) ? result : staleCaller();
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'bookmarks:move',
    async (event, input: BookmarkMoveInput, baseRevision?: number) => {
      if (!validateBookmarkMoveRequest(input, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
      try {
        const caller = getValidatedCaller(event);
        const result = await bookmarksService.move(caller.context, input, baseRevision);
        return isCallerCurrent(event, caller) ? result : staleCaller();
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:reorder',
    async (event, input: BookmarkReorderInput, baseRevision?: number) => {
      if (!validateBookmarkReorderRequest(input, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
      try {
        const caller = getValidatedCaller(event);
        const result = await bookmarksService.reorder(caller.context, input, baseRevision);
        return isCallerCurrent(event, caller) ? result : staleCaller();
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'bookmarks:set-bar-preferences',
    async (event, prefs: Partial<BookmarksBarPreferences>, baseRevision?: number) => {
      if (!validateBookmarkBarPreferencesRequest(prefs, baseRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
      try {
        const caller = getValidatedCaller(event);
        const result = await bookmarksService.setBarPreferences(caller.context, prefs, baseRevision);
        return isCallerCurrent(event, caller) ? result : staleCaller();
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('bookmarks:migrate-legacy', async (event, payload: any) => {
    if (!validateLegacyBookmarkMigration(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const store = await bookmarksService.getStoreForContext(context);
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const { performLegacyMigration } = await import('./bookmarks_migration.js');
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const summary = await performLegacyMigration(store, payload);
      if (!isCallerCurrent(event, caller)) return staleCaller();
      if (summary.added > 0) {
        bookmarksService.notifySubscribers(context, store.getSnapshot().revision);
      }
      return { success: true, summary };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:import-html', async (event, htmlContent: string) => {
    if (typeof htmlContent !== 'string' || htmlContent.length > 10_000_000) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const store = await bookmarksService.getStoreForContext(context);
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const { parseBookmarksFromHtml } = await import('./bookmarks_exporter.js');
      const { importIntermediateTree } = await import('./bookmarks_importer.js');
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const nodes = parseBookmarksFromHtml(htmlContent);
      const summary = await importIntermediateTree(store, nodes);
      if (!isCallerCurrent(event, caller)) return staleCaller();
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
      const caller = getValidatedCaller(event);
      const context = caller.context;
      const snapshot = await bookmarksService.getSnapshot(context);
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const { exportBookmarksToHtml } = await import('./bookmarks_exporter.js');
      if (!isCallerCurrent(event, caller)) return staleCaller();
      const html = exportBookmarksToHtml(snapshot);
      return { success: true, html };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('bookmarks:save-tabs', async (event, payload: { tabIds?: unknown; tabs?: unknown; folderTitle?: unknown; baseRevision?: unknown }) => {
    try {
      const caller = getValidatedCaller(event);
      const context = caller.context;
      if (!isRecord(payload) || !hasOnlyIpcKeys(payload, ['tabIds', 'tabs', 'folderTitle', 'baseRevision']) || !Array.isArray(payload.tabIds) || payload.tabIds.length === 0 || payload.tabIds.length > 1000) {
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
            if (!isRecord(tab) || !hasOnlyIpcKeys(tab, ['id', 'url', 'title', 'favicon', 'partition', 'private'])) throw new Error('INVALID_ARGUMENT');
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
      const result = await bookmarksService.saveTabsAsFolder(
        context,
        entries,
        typeof payload.folderTitle === 'string' ? payload.folderTitle : 'Abas salvas',
        typeof payload.baseRevision === 'number' ? payload.baseRevision : undefined,
      );
      return isCallerCurrent(event, caller) ? result : staleCaller();
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
