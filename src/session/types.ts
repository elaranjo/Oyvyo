export const SESSION_STORE_KIND = 'browser-session';
export const RECENTLY_CLOSED_STORE_KIND = 'browser-recently-closed';
export const CURRENT_SESSION_SCHEMA_VERSION = 1;
export const CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION = 1;

export interface SerializableTab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  lastAccessed?: number;
}

export interface SerializableWindow {
  id: string;
  tabs: SerializableTab[];
  activeTabIndex: number;
  bounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  isMaximized?: boolean;
}

export interface SessionSnapshot {
  schemaVersion: number;
  profileId: string;
  timestamp: number;
  windows: SerializableWindow[];
  cleanExit?: boolean;
}

export interface ClosedTabRecord {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  closedAt: number;
}

export interface RecentlyClosedData {
  schemaVersion: number;
  profileId?: string;
  tabs: ClosedTabRecord[];
  maxEntries?: number;
}

export const DEFAULT_RECENTLY_CLOSED_LIMIT = 50;

export function validateSerializableTab(data: unknown): SerializableTab {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid SerializableTab: expected object.');
  }

  const t = data as Partial<SerializableTab>;
  if (typeof t.id !== 'string' || !t.id.trim()) {
    throw new Error('SerializableTab id must be a non-empty string.');
  }
  if (typeof t.url !== 'string' || !t.url.trim()) {
    throw new Error('SerializableTab url must be a non-empty string.');
  }
  if (typeof t.title !== 'string') {
    throw new Error('SerializableTab title must be a string.');
  }

  return {
    id: t.id.trim(),
    url: t.url.trim(),
    title: t.title,
    favicon: typeof t.favicon === 'string' ? t.favicon.trim() : undefined,
    pinned: Boolean(t.pinned),
    lastAccessed: typeof t.lastAccessed === 'number' ? t.lastAccessed : undefined,
  };
}

export function validateSerializableWindow(data: unknown): SerializableWindow {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid SerializableWindow: expected object.');
  }

  const w = data as Partial<SerializableWindow>;
  if (typeof w.id !== 'string' || !w.id.trim()) {
    throw new Error('SerializableWindow id must be a non-empty string.');
  }
  if (!Array.isArray(w.tabs)) {
    throw new Error('SerializableWindow tabs must be an array.');
  }

  const validatedTabs = w.tabs.map(validateSerializableTab);
  const activeIndex = typeof w.activeTabIndex === 'number' && w.activeTabIndex >= 0 ? Math.floor(w.activeTabIndex) : 0;

  return {
    id: w.id.trim(),
    tabs: validatedTabs,
    activeTabIndex: validatedTabs.length > 0 ? Math.min(activeIndex, validatedTabs.length - 1) : 0,
    bounds: w.bounds && typeof w.bounds === 'object' ? {
      x: Number(w.bounds.x) || 0,
      y: Number(w.bounds.y) || 0,
      width: Number(w.bounds.width) || 800,
      height: Number(w.bounds.height) || 600,
    } : undefined,
    isMaximized: Boolean(w.isMaximized),
  };
}

export function validateSessionSnapshot(data: unknown): SessionSnapshot {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid SessionSnapshot: expected object.');
  }

  const s = data as Partial<SessionSnapshot>;
  if (typeof s.schemaVersion !== 'number' || s.schemaVersion <= 0) {
    throw new Error('SessionSnapshot schemaVersion must be a positive integer.');
  }
  if (s.schemaVersion > CURRENT_SESSION_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported session schemaVersion: ${s.schemaVersion} (max supported: ${CURRENT_SESSION_SCHEMA_VERSION})`
    );
  }

  if (typeof s.profileId !== 'string' || !s.profileId.trim()) {
    throw new Error('SessionSnapshot profileId must be a non-empty string.');
  }
  if (typeof s.timestamp !== 'number' || s.timestamp <= 0 || isNaN(s.timestamp)) {
    throw new Error('SessionSnapshot timestamp must be a valid positive number.');
  }
  if (!Array.isArray(s.windows)) {
    throw new Error('SessionSnapshot windows must be an array.');
  }

  return {
    schemaVersion: s.schemaVersion,
    profileId: s.profileId.trim(),
    timestamp: s.timestamp,
    windows: s.windows.map(validateSerializableWindow),
    cleanExit: s.cleanExit !== undefined ? Boolean(s.cleanExit) : undefined,
  };
}

export function validateClosedTabRecord(data: unknown): ClosedTabRecord {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid ClosedTabRecord: expected object.');
  }

  const c = data as Partial<ClosedTabRecord>;
  if (typeof c.id !== 'string' || !c.id.trim()) {
    throw new Error('ClosedTabRecord id must be a non-empty string.');
  }
  if (typeof c.url !== 'string' || !c.url.trim()) {
    throw new Error('ClosedTabRecord url must be a non-empty string.');
  }
  if (typeof c.title !== 'string') {
    throw new Error('ClosedTabRecord title must be a string.');
  }
  if (typeof c.closedAt !== 'number' || c.closedAt <= 0 || isNaN(c.closedAt)) {
    throw new Error('ClosedTabRecord closedAt must be a valid positive timestamp.');
  }

  return {
    id: c.id.trim(),
    url: c.url.trim(),
    title: c.title,
    favicon: typeof c.favicon === 'string' ? c.favicon.trim() : undefined,
    closedAt: c.closedAt,
  };
}

export function validateRecentlyClosedData(data: unknown): RecentlyClosedData {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid RecentlyClosedData: expected object.');
  }

  const r = data as Partial<RecentlyClosedData>;
  if (typeof r.schemaVersion !== 'number' || r.schemaVersion <= 0) {
    throw new Error('RecentlyClosedData schemaVersion must be a positive integer.');
  }
  if (r.schemaVersion > CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported recently closed schemaVersion: ${r.schemaVersion} (max supported: ${CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION})`
    );
  }

  if (!Array.isArray(r.tabs)) {
    throw new Error('RecentlyClosedData tabs must be an array.');
  }

  return {
    schemaVersion: r.schemaVersion,
    profileId: typeof r.profileId === 'string' ? r.profileId : undefined,
    tabs: r.tabs.map(validateClosedTabRecord),
    maxEntries: typeof r.maxEntries === 'number' && r.maxEntries > 0 ? r.maxEntries : DEFAULT_RECENTLY_CLOSED_LIMIT,
  };
}
