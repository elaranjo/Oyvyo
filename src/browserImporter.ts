import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { app } from 'electron';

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
              const profileName = item === 'Default' ? 'Default' : item.replace('Profile ', 'Profile ');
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
  // Firefox uses places.sqlite which requires sqlite3
  // For now, we'll return empty and implement later if needed
  console.log('Firefox bookmark import not yet implemented');
  return [];
}

// Import bookmarks from Safari
function importSafariBookmarks(profilePath: string): Bookmark[] {
  const bookmarksPath = path.join(profilePath, 'Bookmarks.plist');
  if (!fs.existsSync(bookmarksPath)) return [];

  // Safari uses plist format which requires a parser
  // For now, we'll return empty and implement later if needed
  console.log('Safari bookmark import not yet implemented');
  return [];
}

// Main import function
export async function importBrowserData(profile: BrowserProfile): Promise<ImportedData> {
  let bookmarks: Bookmark[] = [];
  const history: HistoryItem[] = [];

  const browserLower = profile.browser.toLowerCase();
  
  if (['chrome', 'edge', 'opera', 'brave'].includes(browserLower)) {
    bookmarks = importChromiumBookmarks(profile.profilePath);
  } else if (browserLower === 'firefox') {
    bookmarks = importFirefoxBookmarks(profile.profilePath);
  } else if (browserLower === 'safari') {
    bookmarks = importSafariBookmarks(profile.profilePath);
  }

  return {
    bookmarks,
    history,
  };
}
