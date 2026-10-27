import { ipcMain } from 'electron';
import type { ProfileContext } from '../../profiles/schemas';
import { resolveTrustedBrowserCaller } from '../trusted_browser_caller';

export function registerPrivateWindowIpcHandler(openPrivateWindow: (context: ProfileContext) => Promise<boolean>): void {
  ipcMain.handle('private-window-open', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    try {
      return { success: await openPrivateWindow(caller.context) };
    } catch {
      return { success: false, error: 'PRIVATE_WINDOW_OPEN_FAILED' };
    }
  });
}
