export const CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION = 3;
export const BROWSER_SETTINGS_STORE_KIND = 'browser-settings';

export type StartupMode = 'new-tab' | 'home-pages' | 'restore';
export type LastTabPolicy = 'new-tab' | 'close-window';
export type TabOverflowBehavior = 'scroll' | 'search';
export type ThemeMode = 'light' | 'dark' | 'system';

export interface StartupSettings {
  mode: StartupMode;
  homePages: string[];
}

export interface SearchProvider {
  id: string;
  name: string;
  searchUrlTemplate: string;
  suggestUrlTemplate?: string;
  isBuiltIn?: boolean;
}

export interface SearchSettings {
  defaultProviderId: string;
  providers: SearchProvider[];
}

export interface DownloadSettings {
  downloadDirectory?: string;
  askEveryTime: boolean;
}

export interface AppearanceSettings {
  defaultZoomLevel: number;
  minFontSize: number;
  standardFontSize: number;
  fontFamily?: string;
  theme?: ThemeMode;
}

export interface SystemIntegrationSettings {
  isDefaultBrowser?: boolean;
}

export interface TabSettings {
  lastTabPolicy: LastTabPolicy;
  openLinksInBackground: boolean;
  cycleByRecentlyUsed: boolean;
  overflowBehavior: TabOverflowBehavior;
  maxRecentlyClosed: number;
}

export interface PrivacySettings {
  blockThirdPartyCookies: boolean;
}

export interface BrowserDefaultSettings {
  schemaVersion: number;
  startup: StartupSettings;
  search: SearchSettings;
  downloads: DownloadSettings;
  appearance: AppearanceSettings;
  system: SystemIntegrationSettings;
  tabs: TabSettings;
  privacy: PrivacySettings;
}

export const BUILTIN_SEARCH_PROVIDERS: SearchProvider[] = [
  {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q={searchTerms}',
    suggestUrlTemplate: 'https://www.google.com/complete/search?client=chrome&q={searchTerms}',
    isBuiltIn: true,
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrlTemplate: 'https://duckduckgo.com/?q={searchTerms}',
    suggestUrlTemplate: 'https://duckduckgo.com/ac/?q={searchTerms}&type=list',
    isBuiltIn: true,
  },
  {
    id: 'bing',
    name: 'Bing',
    searchUrlTemplate: 'https://www.bing.com/search?q={searchTerms}',
    suggestUrlTemplate: 'https://api.bing.com/osjson.aspx?query={searchTerms}',
    isBuiltIn: true,
  },
  {
    id: 'ecosia',
    name: 'Ecosia',
    searchUrlTemplate: 'https://www.ecosia.org/search?q={searchTerms}',
    suggestUrlTemplate: 'https://ac.ecosia.org/autocomplete?q={searchTerms}&type=list',
    isBuiltIn: true,
  },
];

export const DEFAULT_BROWSER_SETTINGS: BrowserDefaultSettings = {
  schemaVersion: CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
  startup: {
    mode: 'new-tab',
    homePages: ['https://www.google.com'],
  },
  search: {
    defaultProviderId: 'google',
    providers: [...BUILTIN_SEARCH_PROVIDERS],
  },
  downloads: {
    downloadDirectory: undefined,
    askEveryTime: true,
  },
  appearance: {
    defaultZoomLevel: 1.0,
    minFontSize: 6,
    standardFontSize: 16,
    fontFamily: undefined,
    theme: 'light',
  },
  system: {
    isDefaultBrowser: false,
  },
  tabs: {
    lastTabPolicy: 'new-tab',
    openLinksInBackground: false,
    cycleByRecentlyUsed: false,
    overflowBehavior: 'scroll',
    maxRecentlyClosed: 50,
  },
  privacy: {
    blockThirdPartyCookies: false,
  },
};

/**
 * Validates if a URL is safe for home pages and startup navigation.
 * Disallows dangerous schemes like javascript:, data:, file:, etc.
 */
export function isSafeStartupUrl(urlStr: unknown): boolean {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  const trimmed = urlStr.trim();
  if (trimmed === 'about:blank') return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates HTTPS search URL template containing `{searchTerms}` placeholder.
 */
export function isValidSearchTemplate(template: unknown): boolean {
  if (typeof template !== 'string' || !template.trim()) return false;
  const trimmed = template.trim();
  if (!trimmed.includes('{searchTerms}')) return false;
  try {
    const dummyUrl = trimmed.replace('{searchTerms}', 'test');
    const parsed = new URL(dummyUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates startup settings.
 */
export function validateStartupSettings(data: unknown): StartupSettings {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid startup settings: expected object.');
  }

  const obj = data as Partial<StartupSettings>;
  if (obj.mode !== 'new-tab' && obj.mode !== 'home-pages' && obj.mode !== 'restore') {
    throw new Error(`Invalid startup mode: '${obj.mode}'. Must be 'new-tab', 'home-pages', or 'restore'.`);
  }

  if (!Array.isArray(obj.homePages)) {
    throw new Error('Invalid homePages: must be an array of URLs.');
  }

  const validatedUrls: string[] = [];
  for (const url of obj.homePages) {
    if (!isSafeStartupUrl(url)) {
      throw new Error(`Invalid or unsafe home page URL: '${url}'. Only http:, https:, and about:blank are permitted.`);
    }
    validatedUrls.push(url.trim());
  }

  if (obj.mode === 'home-pages' && validatedUrls.length === 0) {
    throw new Error('Startup mode is "home-pages" but homePages list is empty.');
  }

  return {
    mode: obj.mode,
    homePages: validatedUrls,
  };
}

/**
 * Validates a single search provider.
 */
export function validateSearchProvider(data: unknown): SearchProvider {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid search provider: expected object.');
  }

  const p = data as Partial<SearchProvider>;
  if (typeof p.id !== 'string' || !p.id.trim()) {
    throw new Error('Search provider must have a non-empty string id.');
  }
  if (typeof p.name !== 'string' || !p.name.trim()) {
    throw new Error('Search provider must have a non-empty string name.');
  }
  if (typeof p.searchUrlTemplate !== 'string' || !isValidSearchTemplate(p.searchUrlTemplate)) {
    throw new Error(
      `Invalid searchUrlTemplate '${p.searchUrlTemplate}'. Must be a valid HTTPS URL template containing '{searchTerms}'.`
    );
  }
  if (p.suggestUrlTemplate !== undefined && p.suggestUrlTemplate !== null && p.suggestUrlTemplate !== '') {
    if (typeof p.suggestUrlTemplate !== 'string' || !isValidSearchTemplate(p.suggestUrlTemplate)) {
      throw new Error(
        `Invalid suggestUrlTemplate '${p.suggestUrlTemplate}'. Must be a valid HTTPS URL template containing '{searchTerms}'.`
      );
    }
  }

  return {
    id: p.id.trim(),
    name: p.name.trim(),
    searchUrlTemplate: p.searchUrlTemplate.trim(),
    suggestUrlTemplate: p.suggestUrlTemplate ? p.suggestUrlTemplate.trim() : undefined,
    isBuiltIn: Boolean(p.isBuiltIn),
  };
}

/**
 * Validates search settings.
 */
export function validateSearchSettings(data: unknown): SearchSettings {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid search settings: expected object.');
  }

  const s = data as Partial<SearchSettings>;
  if (!Array.isArray(s.providers) || s.providers.length === 0) {
    throw new Error('Search settings must contain a non-empty array of providers.');
  }

  const validatedProviders: SearchProvider[] = [];
  const seenIds = new Set<string>();

  for (const prov of s.providers) {
    const validated = validateSearchProvider(prov);
    if (seenIds.has(validated.id)) {
      throw new Error(`Duplicate search provider ID: '${validated.id}'.`);
    }
    seenIds.add(validated.id);
    validatedProviders.push(validated);
  }

  if (typeof s.defaultProviderId !== 'string' || !seenIds.has(s.defaultProviderId)) {
    throw new Error(`defaultProviderId '${s.defaultProviderId}' does not match any registered provider.`);
  }

  return {
    defaultProviderId: s.defaultProviderId,
    providers: validatedProviders,
  };
}

/**
 * Validates download preferences.
 */
export function validateDownloadSettings(data: unknown): DownloadSettings {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid download settings: expected object.');
  }

  const d = data as Partial<DownloadSettings>;
  if (typeof d.askEveryTime !== 'boolean') {
    throw new Error('Download settings: askEveryTime must be a boolean.');
  }

  let validatedDir: string | undefined;
  if (d.downloadDirectory !== undefined && d.downloadDirectory !== null && d.downloadDirectory !== '') {
    if (typeof d.downloadDirectory !== 'string') {
      throw new Error('Download directory must be a string path.');
    }
    const trimmed = d.downloadDirectory.trim();
    if (trimmed.includes('\0')) {
      throw new Error('Download directory contains illegal null characters.');
    }
    validatedDir = trimmed;
  }

  return {
    downloadDirectory: validatedDir,
    askEveryTime: d.askEveryTime,
  };
}

/**
 * Validates appearance preferences (zoom, fonts).
 */
export function validateAppearanceSettings(data: unknown): AppearanceSettings {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid appearance settings: expected object.');
  }

  const a = data as Partial<AppearanceSettings>;
  if (typeof a.defaultZoomLevel !== 'number' || Number.isNaN(a.defaultZoomLevel)) {
    throw new Error('Appearance settings: defaultZoomLevel must be a valid number.');
  }
  // Bounded zoom level between 0.25 (25%) and 5.0 (500%)
  if (a.defaultZoomLevel < 0.25 || a.defaultZoomLevel > 5.0) {
    throw new Error(`defaultZoomLevel (${a.defaultZoomLevel}) is outside allowed bounds [0.25, 5.0].`);
  }

  if (typeof a.minFontSize !== 'number' || Number.isNaN(a.minFontSize) || a.minFontSize < 6 || a.minFontSize > 24) {
    throw new Error(`minFontSize must be an integer between 6 and 24.`);
  }

  if (
    typeof a.standardFontSize !== 'number' ||
    Number.isNaN(a.standardFontSize) ||
    a.standardFontSize < 9 ||
    a.standardFontSize > 72
  ) {
    throw new Error(`standardFontSize must be an integer between 9 and 72.`);
  }

  if (a.minFontSize > a.standardFontSize) {
    throw new Error(`minFontSize (${a.minFontSize}) cannot exceed standardFontSize (${a.standardFontSize}).`);
  }

  if (a.theme !== undefined && a.theme !== 'light' && a.theme !== 'dark' && a.theme !== 'system') {
    throw new Error(`Appearance settings: theme must be light, dark, or system.`);
  }

  return {
    defaultZoomLevel: Math.round(a.defaultZoomLevel * 100) / 100,
    minFontSize: Math.round(a.minFontSize),
    standardFontSize: Math.round(a.standardFontSize),
    fontFamily: typeof a.fontFamily === 'string' && a.fontFamily.trim() ? a.fontFamily.trim() : undefined,
    theme: a.theme ?? 'light',
  };
}

/**
 * Validates system integration settings.
 */
export function validateSystemIntegrationSettings(data: unknown): SystemIntegrationSettings {
  if (!data || typeof data !== 'object') {
    return { isDefaultBrowser: false };
  }
  const s = data as Partial<SystemIntegrationSettings>;
  return {
    isDefaultBrowser: typeof s.isDefaultBrowser === 'boolean' ? s.isDefaultBrowser : false,
  };
}

export function validateTabSettings(data: unknown): TabSettings {
  const tabs = (data && typeof data === 'object' ? data : {}) as Partial<TabSettings>;
  if (tabs.lastTabPolicy !== undefined && tabs.lastTabPolicy !== 'new-tab' && tabs.lastTabPolicy !== 'close-window') {
    throw new Error(`Invalid lastTabPolicy: '${tabs.lastTabPolicy}'.`);
  }
  if (tabs.overflowBehavior !== undefined && tabs.overflowBehavior !== 'scroll' && tabs.overflowBehavior !== 'search') {
    throw new Error(`Invalid overflowBehavior: '${tabs.overflowBehavior}'.`);
  }
  if (tabs.openLinksInBackground !== undefined && typeof tabs.openLinksInBackground !== 'boolean') {
    throw new Error('openLinksInBackground must be a boolean.');
  }
  if (tabs.cycleByRecentlyUsed !== undefined && typeof tabs.cycleByRecentlyUsed !== 'boolean') {
    throw new Error('cycleByRecentlyUsed must be a boolean.');
  }
  const maxRecentlyClosed = tabs.maxRecentlyClosed ?? DEFAULT_BROWSER_SETTINGS.tabs.maxRecentlyClosed;
  if (!Number.isSafeInteger(maxRecentlyClosed) || maxRecentlyClosed < 0 || maxRecentlyClosed > 500) {
    throw new Error('maxRecentlyClosed must be an integer between 0 and 500.');
  }
  return {
    lastTabPolicy: tabs.lastTabPolicy ?? 'new-tab',
    openLinksInBackground: tabs.openLinksInBackground ?? false,
    cycleByRecentlyUsed: tabs.cycleByRecentlyUsed ?? false,
    overflowBehavior: tabs.overflowBehavior ?? 'scroll',
    maxRecentlyClosed,
  };
}

export function validatePrivacySettings(data: unknown): PrivacySettings {
  if (data === undefined || data === null) return { ...DEFAULT_BROWSER_SETTINGS.privacy };
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid privacy settings: expected an object.');
  }
  const privacy = data as Partial<PrivacySettings>;
  if (privacy.blockThirdPartyCookies !== undefined && typeof privacy.blockThirdPartyCookies !== 'boolean') {
    throw new Error('blockThirdPartyCookies must be a boolean.');
  }
  return { blockThirdPartyCookies: privacy.blockThirdPartyCookies ?? false };
}

/**
 * Validates the complete BrowserDefaultSettings payload.
 */
export function validateBrowserDefaultSettings(data: unknown): BrowserDefaultSettings {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid browser default settings: expected object.');
  }

  const s = data as Partial<BrowserDefaultSettings>;
  if (typeof s.schemaVersion !== 'number' || s.schemaVersion <= 0) {
    throw new Error('Invalid schemaVersion: must be a positive integer.');
  }
  if (s.schemaVersion > CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported settings schemaVersion (${s.schemaVersion}). Max supported: ${CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION}`
    );
  }

  return {
    schemaVersion: s.schemaVersion,
    startup: validateStartupSettings(s.startup),
    search: validateSearchSettings(s.search),
    downloads: validateDownloadSettings(s.downloads),
    appearance: validateAppearanceSettings(s.appearance),
    system: validateSystemIntegrationSettings(s.system),
    tabs: validateTabSettings(s.tabs),
    privacy: validatePrivacySettings(s.privacy),
  };
}

export function migrateBrowserDefaultSettings(data: unknown): BrowserDefaultSettings {
  const validated = validateBrowserDefaultSettings(data);
  return {
    ...validated,
    schemaVersion: CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
    tabs: validateTabSettings((data as any)?.tabs),
    privacy: validatePrivacySettings((data as any)?.privacy),
  };
}
