import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createSecureWebPreferences,
  createSecureBrowserWindowOptions,
  createSecureWebContentsViewOptions,
  isExplicitInsecureDevModeAllowed,
  isInsecureDevModeRequested,
  sanitizeBrowserUserAgent,
  applySanitizedBrowserUserAgent,
} from '../security/web_content_config';

describe('Security Configuration Factory', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Protected Invariants', () => {
    it('enforces contextIsolation: true even if caller attempts to override', () => {
      const prefs = createSecureWebPreferences('browser_tab', {
        contextIsolation: false as any,
      });
      expect(prefs.contextIsolation).toBe(true);
    });

    it('enforces nodeIntegration: false even if caller attempts to override', () => {
      const prefs = createSecureWebPreferences('browser_tab', {
        nodeIntegration: true as any,
        nodeIntegrationInWorker: true as any,
        nodeIntegrationInSubFrames: true as any,
      });
      expect(prefs.nodeIntegration).toBe(false);
      expect(prefs.nodeIntegrationInWorker).toBe(false);
      expect(prefs.nodeIntegrationInSubFrames).toBe(false);
    });

    it('enforces webSecurity: true by default in development', () => {
      const prefs = createSecureWebPreferences('browser_tab', {
        webSecurity: false as any,
      }, { isPackaged: false, env: {} });
      expect(prefs.webSecurity).toBe(true);
    });

    it('enforces allowRunningInsecureContent: false', () => {
      const prefs = createSecureWebPreferences('browser_tab', {
        allowRunningInsecureContent: true as any,
      });
      expect(prefs.allowRunningInsecureContent).toBe(false);
    });
  });

  describe('Development Opt-in and Packaged Hard-Stop', () => {
    it('detects insecure dev mode flag from environment', () => {
      expect(isInsecureDevModeRequested({ OYVYO_INSECURE_DEV_MODE: '1' })).toBe(true);
      expect(isInsecureDevModeRequested({ OYVYO_INSECURE_DEV_MODE: 'true' })).toBe(true);
      expect(isInsecureDevModeRequested({ ALLOW_INSECURE_DEVELOPMENT: '1' })).toBe(true);
      expect(isInsecureDevModeRequested({})).toBe(false);
    });

    it('allows webSecurity: false only with explicit opt-in in non-packaged build', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const allowed = isExplicitInsecureDevModeAllowed({
        isPackaged: false,
        env: { OYVYO_INSECURE_DEV_MODE: '1' },
      });
      expect(allowed).toBe(true);
      expect(warnSpy).toHaveBeenCalled();

      const prefs = createSecureWebPreferences('browser_tab', {}, {
        isPackaged: false,
        env: { OYVYO_INSECURE_DEV_MODE: '1' },
      });
      expect(prefs.webSecurity).toBe(false);
    });

    it('strictly rejects insecure dev mode in packaged build', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const allowed = isExplicitInsecureDevModeAllowed({
        isPackaged: true,
        env: { OYVYO_INSECURE_DEV_MODE: '1' },
      });
      expect(allowed).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Refusing to enable insecure development mode'));

      const prefs = createSecureWebPreferences('browser_tab', {}, {
        isPackaged: true,
        env: { OYVYO_INSECURE_DEV_MODE: '1' },
      });
      expect(prefs.webSecurity).toBe(true);
    });
  });

  describe('Surface Factory Helpers', () => {
    it('creates secure BrowserWindow options for main_window', () => {
      const opts = createSecureBrowserWindowOptions('main_window', {
        width: 1200,
        height: 800,
        webPreferences: {
          preload: '/path/to/preload.js',
          nodeIntegration: true as any,
        },
      }, { isPackaged: true });

      expect(opts.width).toBe(1200);
      expect(opts.height).toBe(800);
      expect(opts.webPreferences?.preload).toBe('/path/to/preload.js');
      expect(opts.webPreferences?.nodeIntegration).toBe(false);
      expect(opts.webPreferences?.contextIsolation).toBe(true);
      expect(opts.webPreferences?.webSecurity).toBe(true);
      expect(opts.webPreferences?.sandbox).toBe(true);
    });

    it('creates secure WebContentsView options for browser_tab', () => {
      const opts = createSecureWebContentsViewOptions('browser_tab', {
        webPreferences: {
          nodeIntegration: true as any,
          contextIsolation: false as any,
        },
      }, { isPackaged: true });

      expect(opts.webPreferences?.sandbox).toBe(true);
      expect(opts.webPreferences?.nodeIntegration).toBe(false);
      expect(opts.webPreferences?.contextIsolation).toBe(true);
      expect(opts.webPreferences?.webSecurity).toBe(true);
    });

    it('creates secure options for overlay with javascript: false', () => {
      const prefs = createSecureWebPreferences('overlay', {}, { isPackaged: true });
      expect(prefs.sandbox).toBe(true);
      expect(prefs.javascript).toBe(false);
    });
  });

  describe('Browser identity compatibility', () => {
    it('removes Electron and application tokens while preserving Chromium identity', () => {
      const sanitized = sanitizeBrowserUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.52 Safari/537.36 Electron/39.0.0 Oyvyo-Browser/0.1.0',
      );

      expect(sanitized).toContain('Chrome/142.0.7444.52');
      expect(sanitized).not.toContain('Electron/');
      expect(sanitized).not.toContain('Oyvyo-Browser/');
    });

    it('applies the sanitized identity to persistent profile sessions', () => {
      const setUserAgent = vi.fn();
      const userAgent = applySanitizedBrowserUserAgent(
        { setUserAgent },
        'Mozilla/5.0 Electron/39.0.0 Oyvyo/0.1.0',
      );

      expect(setUserAgent).toHaveBeenCalledWith(userAgent);
      expect(userAgent).not.toContain('Electron/');
      expect(userAgent).not.toContain('Oyvyo/');
    });
  });
});
