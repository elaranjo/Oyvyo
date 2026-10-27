import { app, type BrowserWindowConstructorOptions, type WebContentsViewConstructorOptions, type WebPreferences } from 'electron';

export type WebContentSurface = 'main_window' | 'private_window' | 'browser_tab' | 'browser_popup' | 'internal_page' | 'overlay';

export interface SecurityConfigOptions {
  isPackaged?: boolean;
  env?: NodeJS.ProcessEnv;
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
