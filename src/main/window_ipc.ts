import { ipcMain } from 'electron';
import { resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';

export function registerWindowIpcHandlers(): void {
  ipcMain.handle('window-minimize', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false };
    caller.window.minimize();
    return { success: true };
  });

  ipcMain.handle('window-maximize', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false };
    if (caller.window.isMaximized()) caller.window.unmaximize();
    else caller.window.maximize();
    return { success: true, isMaximized: caller.window.isMaximized() };
  });

  ipcMain.handle('window-close', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false };
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[WindowIpc] close requested', {
        windowId: caller.window.id,
        private: caller.context.partition.startsWith('private:'),
      });
    }
    caller.window.close();
    return { success: true };
  });

  ipcMain.handle('window-is-maximized', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    return { isMaximized: caller ? caller.window.isMaximized() : false };
  });
}
