export const NEWTAB_STORE_KIND = 'newtab';
export const CURRENT_NEWTAB_SCHEMA_VERSION = 1;

export interface NewTabShortcut {
  id: string;
  title: string;
  url: string;
  bookmarkId?: string;
  favicon?: string;
  dateAdded: number;
}

export interface NewTabPreferences {
  showShortcuts: boolean;
  showRecent: boolean;
  showSearch: boolean;
}

export interface NewTabData {
  schemaVersion: number;
  profileId: string;
  revision: number;
  shortcuts: NewTabShortcut[];
  preferences: NewTabPreferences;
  lastUpdated: number;
}

export interface NewTabRecentVisit {
  title: string;
  url: string;
  favicon?: string;
  lastVisitTime: number;
}

export interface NewTabPagePayload {
  shortcuts: NewTabShortcut[];
  preferences: NewTabPreferences;
  recentVisits: NewTabRecentVisit[];
  searchEngineName?: string;
  searchUrlTemplate?: string;
}
