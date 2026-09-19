import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

let Database: typeof import('better-sqlite3') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Database = require('better-sqlite3');
} catch (error) {
  console.error('better-sqlite3 unavailable, SQLite-based import disabled:', error);
}

// FILETIME epoch offset (1601-01-01) in microseconds; used for Chromium last_visit_time.
const WINDOWS_EPOCH_OFFSET_US = 11644473600000000;

export interface BrowserProfile {
  browser: string;
  profileName: string;
  profilePath: string;
}

export interface ImportedData {
  bookmarks: Bookmark[];
  history: HistoryItem[];
  passwords?: any[]; // Passwords are encrypted, we'll skip for now
}

export interface Bookmark {
  title: string;
  url: string;
  folder?: string;
  dateAdded?: number;
}

export interface HistoryItem {
  title: string;
  url: string;
  visitCount: number;
  lastVisitTime: number;
}

export type ImportedHistoryEntry = HistoryItem;
export type ImportedBookmark = Bookmark;

// Get browser data paths based on OS
function getBrowserPaths(): { [key: string]: string[] } {
  const homeDir = os.homedir();
  const platform = process.platform;

  if (platform === 'darwin') {
    // macOS
    return {
      chrome: [
        path.join(homeDir, 'Library/Application Support/Google/Chrome'),
      ],
      edge: [
        path.join(homeDir, 'Library/Application Support/Microsoft Edge'),
      ],
      firefox: [
        path.join(homeDir, 'Library/Application Support/Firefox/Profiles'),
      ],
      safari: [
        path.join(homeDir, 'Library/Safari'),
      ],
      opera: [
        path.join(homeDir, 'Library/Application Support/com.operasoftware.Opera'),
      ],
      brave: [
        path.join(homeDir, 'Library/Application Support/BraveSoftware/Brave-Browser'),
      ],
    };
  } else if (platform === 'win32') {
    // Windows
    const appData = process.env.APPDATA || '';
    const localAppData = process.env.LOCALAPPDATA || '';
    return {
      chrome: [
        path.join(localAppData, 'Google/Chrome/User Data'),
      ],
      edge: [
        path.join(localAppData, 'Microsoft/Edge/User Data'),
      ],
      firefox: [
        path.join(appData, 'Mozilla/Firefox/Profiles'),
      ],
      opera: [
        path.join(appData, 'Opera Software/Opera Stable'),
      ],
      brave: [
        path.join(localAppData, 'BraveSoftware/Brave-Browser/User Data'),
      ],
    };
  } else {
    // Linux
    return {
      chrome: [
        path.join(homeDir, '.config/google-chrome'),
      ],
      edge: [
        path.join(homeDir, '.config/microsoft-edge'),
      ],
      firefox: [
        path.join(homeDir, '.mozilla/firefox'),
      ],
      opera: [
        path.join(homeDir, '.config/opera'),
      ],
      brave: [
        path.join(homeDir, '.config/BraveSoftware/Brave-Browser'),
      ],
    };
  }
}

// Detect installed browsers and their profiles
export function detectBrowsers(): BrowserProfile[] {
  const browserPaths = getBrowserPaths();
  const profiles: BrowserProfile[] = [];

  for (const [browser, paths] of Object.entries(browserPaths)) {
    for (const basePath of paths) {
      if (!fs.existsSync(basePath)) continue;

      if (browser === 'firefox') {
        // Firefox uses profiles.ini
        const profilesIni = path.join(basePath, '../profiles.ini');
        if (fs.existsSync(profilesIni)) {
          try {
            const content = fs.readFileSync(profilesIni, 'utf-8');
            const profileMatches = content.matchAll(/\[Profile\d+\]\s*Name=([^\n]+)\s*Path=([^\n]+)/g);
            for (const match of profileMatches) {
              const profilePath = path.join(path.dirname(profilesIni), match[2]);
              if (fs.existsSync(profilePath)) {
                profiles.push({
                  browser: 'Firefox',
                  profileName: match[1],
                  profilePath,
                });
              }
            }
          } catch (error) {
            console.error('Error reading Firefox profiles:', error);
          }
        }
      } else if (browser === 'safari') {
        // Safari doesn't use profiles
        if (fs.existsSync(basePath)) {
          profiles.push({
            browser: 'Safari',
            profileName: 'Default',
            profilePath: basePath,
          });
        }
      } else {
        // Chromium-based browsers (Chrome, Edge, Opera, Brave)
        try {
          const items = fs.readdirSync(basePath);
          for (const item of items) {
            const itemPath = path.join(basePath, item);
            const bookmarksPath = path.join(itemPath, 'Bookmarks');
            const historyPath = path.join(itemPath, 'History');

            if (fs.existsSync(bookmarksPath) || fs.existsSync(historyPath)) {
              const profileName = item === 'Default' ? 'Default' : item;
              profiles.push({
                browser: browser.charAt(0).toUpperCase() + browser.slice(1),
                profileName,
                profilePath: itemPath,
              });
            }
          }
        } catch (error) {
          console.error(`Error reading ${browser} profiles:`, error);
        }
      }
    }
  }

  return profiles;
}

// Import bookmarks from Chromium-based browsers
function importChromiumBookmarks(profilePath: string): Bookmark[] {
  const bookmarksPath = path.join(profilePath, 'Bookmarks');
  if (!fs.existsSync(bookmarksPath)) return [];

  try {
    const data = JSON.parse(fs.readFileSync(bookmarksPath, 'utf-8'));
    const bookmarks: Bookmark[] = [];

    function traverseBookmarks(node: any, folder = '') {
      if (node.type === 'url') {
        bookmarks.push({
          title: node.name || 'Untitled',
          url: node.url,
          folder,
          dateAdded: node.date_added ? parseInt(node.date_added) : undefined,
        });
      } else if (node.type === 'folder' && node.children) {
        const newFolder = folder ? `${folder}/${node.name}` : node.name;
        for (const child of node.children) {
          traverseBookmarks(child, newFolder);
        }
      }
    }

    if (data.roots) {
      for (const root of Object.values(data.roots)) {
        traverseBookmarks(root);
      }
    }

    return bookmarks;
  } catch (error) {
    console.error('Error importing Chromium bookmarks:', error);
    return [];
  }
}

// Import bookmarks from Firefox
function importFirefoxBookmarks(profilePath: string): Bookmark[] {
  const placesPath = path.join(profilePath, 'places.sqlite');
  if (!fs.existsSync(placesPath)) return [];
  if (!Database) return [];

  try {
    const db = new Database(placesPath, { readonly: true });
    try {
      const rows = db
        .prepare(
          `SELECT b.title, p.url, b.dateAdded
           FROM moz_bookmarks b
           LEFT JOIN moz_places p ON b.fk = p.id
           WHERE b.type = 1 AND p.url IS NOT NULL`
        )
        .all() as Array<{ title: string; url: string; dateAdded: number }>;

      return rows.map((row) => ({
        title: row.title || 'Untitled',
        url: row.url,
        folder: undefined,
        // Firefox dateAdded is in microseconds since the Unix epoch.
        dateAdded: row.dateAdded ? Math.floor(row.dateAdded / 1000) : undefined,
      }));
    } finally {
      db.close();
    }
  } catch (error) {
    console.error('Error importing Firefox bookmarks:', error);
    return [];
  }
}

// Import bookmarks from Safari
async function importSafariBookmarks(profilePath: string): Promise<Bookmark[]> {
  const bookmarksPath = path.join(profilePath, 'Bookmarks.plist');
  if (!fs.existsSync(bookmarksPath)) return [];

  let parse: ((input: Buffer | string) => any) | null = null;
  try {
    // `plist` v5 é ESM-only; `Function('return import(...)')()` preserva o
    // `import()` literal no output CommonJS para carregá-lo em runtime.
    const mod = await (Function('return import("plist")')() as Promise<{ parse: (input: Buffer | string) => any }>);
    parse = mod.parse;
  } catch (error) {
    console.error('plist unavailable, Safari bookmark import disabled:', error);
    return [];
  }
  if (!parse) return [];

  try {
    const raw = fs.readFileSync(bookmarksPath);
    const parsed = parse(raw);
    const bookmarks: Bookmark[] = [];

    const walk = (node: any, folder = '') => {
      if (!node || typeof node !== 'object') return;
      const type = node.WebBookmarkType;
      if (type === 'WebBookmarkTypeLeaf') {
        const url = node.URLString || node.URLWebResourceURL;
        if (!url) return;
        bookmarks.push({
          title: node.WebBookmarkTitle || 'Untitled',
          url,
          folder,
          dateAdded: node.WebBookmarkDateAdded
            ? new Date(node.WebBookmarkDateAdded).getTime()
            : undefined,
        });
      } else if (type === 'WebBookmarkTypeList' && Array.isArray(node.Children)) {
        const newFolder = folder ? `${folder}/${node.WebBookmarkTitle || ''}` : node.WebBookmarkTitle || '';
        for (const child of node.Children) {
          walk(child, newFolder);
        }
      }
    };

    const children = parsed && parsed.Children;
    if (Array.isArray(children)) {
      for (const child of children) {
        walk(child);
      }
    }

    return bookmarks;
  } catch (error) {
    console.error('Error importing Safari bookmarks:', error);
    return [];
  }
}

// Import history from Chromium-based browsers (History SQLite database)
function importChromiumHistory(profilePath: string): HistoryItem[] {
  const historyPath = path.join(profilePath, 'History');
  if (!fs.existsSync(historyPath)) return [];
  if (!Database) return [];

  try {
    const db = new Database(historyPath, { readonly: true });
    try {
      const rows = db
        .prepare(`SELECT url, title, visit_count, last_visit_time FROM urls`)
        .all() as Array<{
        url: string;
        title: string | null;
        visit_count: number;
        last_visit_time: number;
      }>;

      return rows.map((row) => {
        const lastVisitUs = row.last_visit_time || 0;
        // Chrome last_visit_time is microseconds since 1601-01-01 (FILETIME).
        const lastVisitMs = lastVisitUs
          ? Math.floor((lastVisitUs - WINDOWS_EPOCH_OFFSET_US) / 1000)
          : 0;
        return {
          title: row.title || '',
          url: row.url,
          visitCount: row.visit_count || 0,
          lastVisitTime: lastVisitMs,
        };
      });
    } finally {
      db.close();
    }
  } catch (error) {
    console.error('Error importing Chromium history:', error);
    return [];
  }
}

import type { HistoryStore } from './history/history_store';
import type { HistoryImportSummary } from './history/types';

export type { HistoryImportSummary };

// Main import function
export async function importBrowserData(profile: BrowserProfile): Promise<ImportedData> {
  let bookmarks: Bookmark[] = [];
  let history: HistoryItem[] = [];

  const browserLower = profile.browser.toLowerCase();

  if (['chrome', 'edge', 'opera', 'brave'].includes(browserLower)) {
    bookmarks = importChromiumBookmarks(profile.profilePath);
    history = importChromiumHistory(profile.profilePath);
  } else if (browserLower === 'firefox') {
    bookmarks = importFirefoxBookmarks(profile.profilePath);
  } else if (browserLower === 'safari') {
    bookmarks = await importSafariBookmarks(profile.profilePath);
  }

  return {
    bookmarks,
    history,
  };
}

export async function importAndPersistBrowserData(
  profile: BrowserProfile,
  historyStore?: HistoryStore
): Promise<ImportedData & { historySummary?: HistoryImportSummary }> {
  const data = await importBrowserData(profile);
  let historySummary: HistoryImportSummary | undefined;

  if (historyStore && data.history.length > 0) {
    try {
      historySummary = await historyStore.importBatch(data.history);
    } catch (err) {
      console.warn('[BrowserImporter] Failed to persist imported history to store:', err);
      historySummary = {
        added: 0,
        merged: 0,
        ignored: 0,
        failed: data.history.length,
      };
    }
  }

  return {
    ...data,
    historySummary,
  };
}

