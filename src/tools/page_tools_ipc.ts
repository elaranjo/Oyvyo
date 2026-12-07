import { ipcMain } from 'electron';
import { pageToolsDispatcher } from './page_tools_dispatcher';
import { resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import type {
  FindInPageOptions,
  PrintOptions,
  PrintToPdfOptions,
  SavePageOptions,
  SharePayload,
} from './types';
import { validatePageToolRequest } from '../security/ipc_payload_schemas';

function executeForCaller(event: Electron.IpcMainInvokeEvent, command: Parameters<typeof pageToolsDispatcher.executeCommand>[0], options?: unknown) {
  const caller = resolveTrustedBrowserCaller(event);
  if (!caller) return { status: 'error', error: 'UNAUTHORIZED_CONTEXT' };
  return pageToolsDispatcher.executeCommand(command, caller.sender, options as any);
}

export function registerPageToolsIpc(): void {
  // Find in page
  ipcMain.handle('page-tools:find-in-page', async (event, options: FindInPageOptions) => {
    if (!validatePageToolRequest('find-in-page', options)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'find-in-page', options);
  });

  ipcMain.handle('page-tools:find-next', async (event, forward?: boolean) => {
    if (!validatePageToolRequest('find-next', forward)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'find-next', { forward: forward !== false });
  });

  ipcMain.handle('page-tools:find-previous', async (event) => {
    return executeForCaller(event, 'find-previous');
  });

  ipcMain.handle('page-tools:stop-find', async (event, action?: 'clearSelection' | 'keepSelection') => {
    if (!validatePageToolRequest('stop-find', action)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'stop-find', { action });
  });

  // Zoom
  ipcMain.handle('page-tools:get-zoom', async (event) => {
    return executeForCaller(event, 'get-zoom');
  });

  ipcMain.handle('page-tools:zoom-in', async (event) => {
    return executeForCaller(event, 'zoom-in');
  });

  ipcMain.handle('page-tools:zoom-out', async (event) => {
    return executeForCaller(event, 'zoom-out');
  });

  ipcMain.handle('page-tools:zoom-reset', async (event) => {
    return executeForCaller(event, 'zoom-reset');
  });

  ipcMain.handle('page-tools:set-zoom', async (event, payload: { zoomLevel: number }) => {
    if (!validatePageToolRequest('set-zoom', payload)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'set-zoom', payload);
  });

  // Printing & PDF
  ipcMain.handle('page-tools:print', async (event, options?: PrintOptions) => {
    if (!validatePageToolRequest('print', options)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'print', options);
  });

  ipcMain.handle('page-tools:print-to-pdf', async (event, options?: PrintToPdfOptions) => {
    if (!validatePageToolRequest('print-to-pdf', options)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'print-to-pdf', options);
  });

  // Save & Copy & Share
  ipcMain.handle('page-tools:save-page', async (event, options?: SavePageOptions) => {
    if (!validatePageToolRequest('save-page', options)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'save-page', options);
  });

  ipcMain.handle('page-tools:copy-url', async (event) => {
    return executeForCaller(event, 'copy-url');
  });

  ipcMain.handle('page-tools:share-page', async (event, payload?: SharePayload) => {
    if (!validatePageToolRequest('share-page', payload)) return { status: 'error', error: 'INVALID_ARGUMENT' };
    return executeForCaller(event, 'share-page', payload);
  });
}
