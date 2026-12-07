import { ipcMain } from 'electron';
import type { ProfileContext } from '../../profiles/schemas';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../trusted_browser_caller';

export function registerPrivateWindowIpcHandler(openPrivateWindow: (context: ProfileContext) => Promise<boolean>): void {
  ipcMain.handle('private-window-open', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    try {
      const success = await openPrivateWindow(caller.context);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success };
    } catch {
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, error: 'PRIVATE_WINDOW_OPEN_FAILED' };
    }
  });
}
