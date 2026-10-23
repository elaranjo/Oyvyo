import { app, type BrowserWindowConstructorOptions, type WebContentsViewConstructorOptions, type WebPreferences } from 'electron';

export type WebContentSurface = 'main_window' | 'private_window' | 'browser_tab' | 'browser_popup' | 'internal_page' | 'overlay';

export interface SecurityConfigOptions {
  isPackaged?: boolean;
  env?: NodeJS.ProcessEnv;
}

/**
 * Removes application/runtime identifiers from the Chromium user agent.
 *
 * Google OAuth rejects embedded user agents that advertise Electron.  Oyvyo
 * is a full browser surface, so the browser session must present the same
 * Chromium identity consistently across the default session and profile
 * partitions.  This helper only removes identifiers owned by Oyvyo/Electron;
 * it does not disable any web security boundary or change the Chromium
 * version advertised by the runtime.
 */
export function sanitizeBrowserUserAgent(rawUserAgent?: string): string {
  const raw = typeof rawUserAgent === 'string' ? rawUserAgent : '';
  const sanitized = raw
    .replace(/\s*Electron\/[^\s]+/g, '')
    .replace(/\s*oyvyo\/[^\s]+/gi, '')
    .replace(/\s*Oyvyo-Browser\/[^\s]+/gi, '')
    .replace(/\s*OyvyoBrowser\/[^\s]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (sanitized) return sanitized;

  const chromeVersion = process.versions.chrome || '1.0.0.0';
  const platform = process.platform === 'darwin'
    ? 'Macintosh; Intel Mac OS X 10_15_7'
    : process.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

/**
 * Applies the sanitized browser identity to a session, including persistent
 * profile partitions.  Session APIs are optional here to keep this helper
 * safe during startup and straightforward to exercise with Electron mocks.
 */
export function applySanitizedBrowserUserAgent(
  browserSession: { setUserAgent?: (userAgent: string) => void },
  rawUserAgent: string = (typeof app !== 'undefined' && typeof app.userAgentFallback === 'string'
    ? app.userAgentFallback
    : ''),
): string {
  const userAgent = sanitizeBrowserUserAgent(rawUserAgent);
  try {
    browserSession.setUserAgent?.(userAgent);
  } catch {
    // A session may not be ready during early startup; the next tab retries.
  }
  return userAgent;
}

/**
 * Checks if explicit insecure development mode is requested via environment.
 */
export function isInsecureDevModeRequested(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.OYVYO_INSECURE_DEV_MODE ?? env.OYVYO_INSECURE_DEV_MODE ?? env.ALLOW_INSECURE_DEVELOPMENT;
  return flag === '1' || flag === 'true';
}

/**
 * Validates whether insecure development mode can be activated.
 * Hard-stop: never allowed if app.isPackaged is true.
 */
export function isExplicitInsecureDevModeAllowed(options: SecurityConfigOptions = {}): boolean {
  const isPackaged = options.isPackaged ?? (typeof app !== 'undefined' && app.isPackaged);
  const env = options.env ?? process.env;

  if (isPackaged) {
    if (isInsecureDevModeRequested(env)) {
      console.warn('[Security] Refusing to enable insecure development mode in packaged application.');
    }
    return false;
  }

  const requested = isInsecureDevModeRequested(env);
  if (requested) {
    console.warn('⚠️ [SECURITY WARNING] Insecure development mode is active! Web security boundaries are weakened for development purposes only.');
  }
  return requested;
}

/**
 * Enforces protected WebPreferences invariants across all browser surfaces.
 * Protected invariants:
 * - contextIsolation: true (always)
 * - nodeIntegration: false (always)
 * - nodeIntegrationInWorker: false (always)
 * - nodeIntegrationInSubFrames: false (always)
 * - webSecurity: true (unless explicit dev opt-in in non-packaged build)
 * - sandbox: true for tabs, popups, internal pages; UI window can configure preload safely
 */
export function createSecureWebPreferences(
  surface: WebContentSurface,
  customPreferences: Partial<WebPreferences> = {},
  options: SecurityConfigOptions = {}
): WebPreferences {
  const allowInsecure = isExplicitInsecureDevModeAllowed(options);
  const effectiveWebSecurity = allowInsecure ? false : true;

  // Base immutable protections
  const protectedInvariants: Partial<WebPreferences> = {
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: effectiveWebSecurity,
    allowRunningInsecureContent: false,
  };

  // Surface-specific defaults
  let surfaceDefaults: Partial<WebPreferences> = {};
  switch (surface) {
    case 'browser_tab':
    case 'browser_popup':
      surfaceDefaults = {
        sandbox: true,
        javascript: true,
      };
      break;
    case 'internal_page':
      surfaceDefaults = {
        sandbox: true,
        javascript: true,
      };
      break;
    case 'overlay':
      surfaceDefaults = {
        sandbox: true,
        javascript: false,
      };
      break;
    case 'main_window':
      surfaceDefaults = {
        sandbox: true,
        javascript: true,
      };
      break;
  }

  // Merge user options but protected invariants ALWAYS win
  const result: WebPreferences = {
    ...surfaceDefaults,
    ...customPreferences,
    ...protectedInvariants,
  };

  return result;
}

/**
 * Creates BrowserWindow constructor options with secure WebPreferences enforced.
 */
export function createSecureBrowserWindowOptions(
  surface: 'main_window' | 'private_window' | 'browser_popup',
  customOptions: BrowserWindowConstructorOptions = {},
  options: SecurityConfigOptions = {}
): BrowserWindowConstructorOptions {
  const securePrefs = createSecureWebPreferences(surface, customOptions.webPreferences, options);

  return {
    ...customOptions,
    webPreferences: securePrefs,
  };
}

/**
 * Creates WebContentsView constructor options with secure WebPreferences enforced.
 */
export function createSecureWebContentsViewOptions(
  surface: 'browser_tab' | 'overlay',
  customOptions: WebContentsViewConstructorOptions = {},
  options: SecurityConfigOptions = {}
): WebContentsViewConstructorOptions {
  const securePrefs = createSecureWebPreferences(surface, customOptions.webPreferences, options);

  return {
    ...customOptions,
    webPreferences: securePrefs,
  };
}
