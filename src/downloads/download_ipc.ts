import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { DownloadCoordinator } from './download_coordinator';
import { DownloadCommand, DownloadQueryOptions, DownloadState } from './types';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';

export interface DownloadIpcOptions {
  coordinator: DownloadCoordinator;
  /** @deprecated Event routing now uses the registered owner windows. */
  getMainWindow?: () => BrowserWindow | null;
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
const VALID_STATES: ReadonlySet<DownloadState> = new Set([
  'queued', 'progressing', 'paused', 'completed', 'cancelled', 'interrupted', 'blocked', 'failed',
]);
const VALID_QUERY_KEYS: ReadonlySet<string> = new Set(['search', 'state', 'limit', 'offset']);
const VALID_COMMAND_KEYS: ReadonlySet<string> = new Set(['id', 'command']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseDownloadQueryOptions(value: unknown): DownloadQueryOptions | null {
  if (value === undefined) return { limit: 50, offset: 0 };
  if (!isRecord(value) || Object.keys(value).some((key) => !VALID_QUERY_KEYS.has(key))) return null;
  if (value.search !== undefined && (typeof value.search !== 'string' || value.search.length > 200)) return null;
  if (value.state !== undefined && (typeof value.state !== 'string' || !VALID_STATES.has(value.state as DownloadState))) return null;
  if (value.limit !== undefined && (!Number.isSafeInteger(value.limit) || (value.limit as number) < 1 || (value.limit as number) > 100)) return null;
  if (value.offset !== undefined && (!Number.isSafeInteger(value.offset) || (value.offset as number) < 0 || (value.offset as number) > 1_000_000)) return null;

  return {
    search: typeof value.search === 'string' ? value.search.slice(0, 100) : undefined,
    state: value.state as DownloadState | undefined,
    limit: (value.limit as number | undefined) ?? 50,
    offset: (value.offset as number | undefined) ?? 0,
  };
}

export function registerDownloadIpc(options: DownloadIpcOptions): () => void {
  const { coordinator } = options;

  // Route progress only to windows that own the exact profile and partition.
  coordinator.setEventCallback((event) => {
    const wins = windowContextRegistry.getBrowserWindowsForProfile(event.item.profileId);
    for (const win of wins) {
      const context = windowContextRegistry.getContextForWindow(win);
      if (!win.isDestroyed() && context && (!event.item.partition || context.partition === event.item.partition)) {
      win.webContents.send('download-updated', event);
      }
    }
  });

  const handleQuery = async (event: IpcMainInvokeEvent, queryOpts?: unknown) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const sanitizedOptions = parseDownloadQueryOptions(queryOpts);
    if (!sanitizedOptions) return { success: false, error: 'INVALID_ARGUMENT' };

    const result = await coordinator.queryDownloads(caller.context, sanitizedOptions);
    if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, result };
  };

  const handleCommand = async (
    event: IpcMainInvokeEvent,
    payload: unknown
  ) => {
    if (!isRecord(payload) || Object.keys(payload).some((key) => !VALID_COMMAND_KEYS.has(key)) ||
        typeof payload.id !== 'string' || !payload.id.trim() || payload.id.length > 200 ||
        typeof payload.command !== 'string' || !VALID_COMMANDS.has(payload.command as DownloadCommand)) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }

    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const result = await coordinator.executeCommand(payload.id, payload.command as DownloadCommand, caller.context);
    if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return result;
  };

  ipcMain.handle('download-query', handleQuery);
  ipcMain.handle('download-command', handleCommand);

  return () => {
    ipcMain.removeHandler('download-query');
    ipcMain.removeHandler('download-command');
  };
}
