import { describe, it, expect } from 'vitest';
import {
  createSecureBrowserWindowOptions,
  createSecureWebContentsViewOptions,
  createSecureWebPreferences,
} from '../security/web_content_config';

describe('Surface Protection Integration', () => {
  const surfaces = ['main_window', 'browser_tab', 'browser_popup', 'internal_page', 'overlay'] as const;

  it('confirms identical effective protections across all surfaces', () => {
    for (const surface of surfaces) {
      const prefs = createSecureWebPreferences(surface, {
        nodeIntegration: true as any,
        contextIsolation: false as any,
        webSecurity: false as any,
        allowRunningInsecureContent: true as any,
      }, { isPackaged: true });

      expect(prefs.nodeIntegration, `nodeIntegration for ${surface}`).toBe(false);
      expect(prefs.nodeIntegrationInWorker, `nodeIntegrationInWorker for ${surface}`).toBe(false);
      expect(prefs.nodeIntegrationInSubFrames, `nodeIntegrationInSubFrames for ${surface}`).toBe(false);
      expect(prefs.contextIsolation, `contextIsolation for ${surface}`).toBe(true);
      expect(prefs.webSecurity, `webSecurity for ${surface}`).toBe(true);
      expect(prefs.allowRunningInsecureContent, `allowRunningInsecureContent for ${surface}`).toBe(false);
      expect(prefs.sandbox, `sandbox for ${surface}`).toBe(true);
    }
  });

  it('confirms BrowserWindow options for main window and popup have secure webPreferences', () => {
    const mainWin = createSecureBrowserWindowOptions('main_window', {}, { isPackaged: true });
    const popupWin = createSecureBrowserWindowOptions('browser_popup', {}, { isPackaged: true });

    expect(mainWin.webPreferences?.contextIsolation).toBe(true);
    expect(mainWin.webPreferences?.nodeIntegration).toBe(false);
    expect(mainWin.webPreferences?.webSecurity).toBe(true);
    expect(mainWin.webPreferences?.sandbox).toBe(true);

    expect(popupWin.webPreferences?.contextIsolation).toBe(true);
    expect(popupWin.webPreferences?.nodeIntegration).toBe(false);
    expect(popupWin.webPreferences?.webSecurity).toBe(true);
    expect(popupWin.webPreferences?.sandbox).toBe(true);
  });

  it('confirms WebContentsView options for tabs and overlay have secure webPreferences', () => {
    const tabView = createSecureWebContentsViewOptions('browser_tab', {}, { isPackaged: true });
    const overlayView = createSecureWebContentsViewOptions('overlay', {}, { isPackaged: true });

    expect(tabView.webPreferences?.contextIsolation).toBe(true);
    expect(tabView.webPreferences?.nodeIntegration).toBe(false);
    expect(tabView.webPreferences?.webSecurity).toBe(true);
    expect(tabView.webPreferences?.sandbox).toBe(true);

    expect(overlayView.webPreferences?.contextIsolation).toBe(true);
    expect(overlayView.webPreferences?.nodeIntegration).toBe(false);
    expect(overlayView.webPreferences?.webSecurity).toBe(true);
    expect(overlayView.webPreferences?.sandbox).toBe(true);
  });
});
