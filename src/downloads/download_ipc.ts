import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { DownloadCoordinator } from './download_coordinator';
import { DownloadCommand, DownloadQueryOptions } from './types';
import { windowContextRegistry } from '../profiles/window_context_registry';

export interface DownloadIpcOptions {
  coordinator: DownloadCoordinator;
  getMainWindow: () => BrowserWindow | null;
}

const VALID_COMMANDS: ReadonlySet<DownloadCommand> = new Set([
  'pause',
  'resume',
  'cancel',
  'retry',
  'open',
  'show',
  'remove-history',
  'clear-history',
  'accept-danger',
]);

export function registerDownloadIpc(options: DownloadIpcOptions): () => void {
  const { coordinator, getMainWindow } = options;

  // Broadcast download updates to all active windows
  coordinator.setEventCallback((event) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('download-updated', event);
    }
  });

  const handleQuery = async (event: IpcMainInvokeEvent, queryOpts?: DownloadQueryOptions) => {
    const context = windowContextRegistry.getContextForSender(event.sender);
    const sanitizedOptions: DownloadQueryOptions = {
      search: typeof queryOpts?.search === 'string' ? queryOpts.search.substring(0, 100) : undefined,
      state: queryOpts?.state,
      limit: Math.min(100, Math.max(1, typeof queryOpts?.limit === 'number' ? queryOpts.limit : 50)),
      offset: Math.max(0, typeof queryOpts?.offset === 'number' ? queryOpts.offset : 0),
    };

    const result = await coordinator.queryDownloads(sanitizedOptions, context ?? undefined);
    return { success: true, result };
  };

  const handleCommand = async (
    event: IpcMainInvokeEvent,
    payload: { id: string; command: DownloadCommand }
  ) => {
    if (!payload || typeof payload !== 'object') {
      return { success: false, error: 'Invalid payload' };
    }
    const { id, command } = payload;
    if (typeof id !== 'string' || !id.trim()) {
      return { success: false, error: 'Invalid or missing download ID' };
    }
    if (!VALID_COMMANDS.has(command)) {
      return { success: false, error: `Invalid command: ${command}` };
    }

    const context = windowContextRegistry.getContextForSender(event.sender);
    const result = await coordinator.executeCommand(id, command, context ?? undefined);
    return result;
  };

  ipcMain.handle('download-query', handleQuery);
  ipcMain.handle('download-command', handleCommand);

  return () => {
    ipcMain.removeHandler('download-query');
    ipcMain.removeHandler('download-command');
  };
}
