import { ipcMain } from 'electron';
import { pageToolsDispatcher } from './page_tools_dispatcher';
import type {
  FindInPageOptions,
  PrintOptions,
  PrintToPdfOptions,
  SavePageOptions,
  SharePayload,
} from './types';

export function registerPageToolsIpc(): void {
  // Find in page
  ipcMain.handle('page-tools:find-in-page', async (event, options: FindInPageOptions) => {
    return pageToolsDispatcher.executeCommand('find-in-page', event.sender, options);
  });

  ipcMain.handle('page-tools:find-next', async (event, forward?: boolean) => {
    return pageToolsDispatcher.executeCommand('find-next', event.sender, { forward: forward !== false });
  });

  ipcMain.handle('page-tools:find-previous', async (event) => {
    return pageToolsDispatcher.executeCommand('find-previous', event.sender);
  });

  ipcMain.handle('page-tools:stop-find', async (event, action?: 'clearSelection' | 'keepSelection') => {
    return pageToolsDispatcher.executeCommand('stop-find', event.sender, { action });
  });

  // Zoom
  ipcMain.handle('page-tools:get-zoom', async (event) => {
    return pageToolsDispatcher.executeCommand('get-zoom', event.sender);
  });

  ipcMain.handle('page-tools:zoom-in', async (event) => {
    return pageToolsDispatcher.executeCommand('zoom-in', event.sender);
  });

  ipcMain.handle('page-tools:zoom-out', async (event) => {
    return pageToolsDispatcher.executeCommand('zoom-out', event.sender);
  });

  ipcMain.handle('page-tools:zoom-reset', async (event) => {
    return pageToolsDispatcher.executeCommand('zoom-reset', event.sender);
  });

  ipcMain.handle('page-tools:set-zoom', async (event, payload: { zoomLevel: number }) => {
    return pageToolsDispatcher.executeCommand('set-zoom', event.sender, payload);
  });

  // Printing & PDF
  ipcMain.handle('page-tools:print', async (event, options?: PrintOptions) => {
    return pageToolsDispatcher.executeCommand('print', event.sender, options);
  });

  ipcMain.handle('page-tools:print-to-pdf', async (event, options?: PrintToPdfOptions) => {
    return pageToolsDispatcher.executeCommand('print-to-pdf', event.sender, options);
  });

  // Save & Copy & Share
  ipcMain.handle('page-tools:save-page', async (event, options?: SavePageOptions) => {
    return pageToolsDispatcher.executeCommand('save-page', event.sender, options);
  });

  ipcMain.handle('page-tools:copy-url', async (event) => {
    return pageToolsDispatcher.executeCommand('copy-url', event.sender);
  });

  ipcMain.handle('page-tools:share-page', async (event, payload?: SharePayload) => {
    return pageToolsDispatcher.executeCommand('share-page', event.sender, payload);
  });
}
