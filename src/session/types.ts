import { createHash } from 'crypto';

export const SESSION_STORE_KIND = 'browser-session';
export const RECENTLY_CLOSED_STORE_KIND = 'browser-recently-closed';
export const CURRENT_SESSION_SCHEMA_VERSION = 2;
export const CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION = 2;

export interface SerializableTab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
  lastAccessed?: number;
  reattachFiles?: boolean;
  attachmentConversationId?: string;
}

export interface SerializableGroup {
  id: string;
  name: string;
  color: string;
  collapsed?: boolean;
  orderedMemberIds: string[];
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
  groups?: SerializableGroup[];
  mruTabIds?: string[];
  closingPolicy?: 'new-tab' | 'close-window';
}

export interface SessionSnapshot {
  schemaVersion: number;
  profileId: string;
  timestamp: number;
  revision?: number;
  checksum?: string;
  windows: SerializableWindow[];
  cleanExit?: boolean;
}

export function computeSessionSnapshotChecksum(snapshot: Omit<SessionSnapshot, 'checksum'> | SessionSnapshot): string {
  const payload = { ...snapshot } as SessionSnapshot;
  delete payload.checksum;
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export interface ClosedTabRecord {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  closedAt: number;
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
  windowId?: string;
}

export interface ClosedWindowRecord {
  id: string;
  tabs: ClosedTabRecord[];
  activeTabIndex: number;
  closedAt: number;
}

export interface RecentlyClosedData {
  schemaVersion: number;
  profileId?: string;
  tabs: ClosedTabRecord[];
  windows?: ClosedWindowRecord[];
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
    groupId: typeof t.groupId === 'string' && t.groupId.trim() ? t.groupId.trim() : undefined,
    muted: Boolean(t.muted),
    ...(isAttachmentConversationReference(t.attachmentConversationId) ? {attachmentConversationId:t.attachmentConversationId} : {}),
    ...(t.reattachFiles === true ? {reattachFiles:true} : {}),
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
    groups: Array.isArray(w.groups) ? w.groups.map(validateSerializableGroup) : undefined,
    mruTabIds: Array.isArray(w.mruTabIds) ? w.mruTabIds.filter((id): id is string => typeof id === 'string') : undefined,
    closingPolicy: w.closingPolicy === 'close-window' ? 'close-window' : 'new-tab',
  };
}

export function validateSerializableGroup(data: unknown): SerializableGroup {
  if (!data || typeof data !== 'object') throw new Error('Invalid SerializableGroup: expected object.');
  const g = data as Partial<SerializableGroup>;
  if (typeof g.id !== 'string' || !g.id.trim() || typeof g.name !== 'string' || !g.name.trim() ||
      typeof g.color !== 'string' || !g.color.trim() || !Array.isArray(g.orderedMemberIds) ||
      new Set(g.orderedMemberIds).size !== g.orderedMemberIds.length) {
    throw new Error('SerializableGroup contains invalid fields.');
  }
  return {
    id: g.id.trim(), name: g.name.trim(), color: g.color.trim(), collapsed: Boolean(g.collapsed),
    orderedMemberIds: g.orderedMemberIds.filter((id): id is string => typeof id === 'string'),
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

  const validated: SessionSnapshot = {
    schemaVersion: s.schemaVersion,
    profileId: s.profileId.trim(),
    timestamp: s.timestamp,
    revision: s.revision,
    checksum: s.checksum,
    windows: s.windows.map(validateSerializableWindow),
    cleanExit: s.cleanExit !== undefined ? Boolean(s.cleanExit) : undefined,
  };
  if (validated.revision !== undefined && (!Number.isSafeInteger(validated.revision) || validated.revision < 1)) {
    throw new Error('SessionSnapshot revision must be a positive safe integer.');
  }
  if (validated.checksum !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(validated.checksum) || computeSessionSnapshotChecksum(validated) !== validated.checksum) {
      throw new Error('SessionSnapshot checksum does not match its contents.');
    }
  }
  return validated;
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
    pinned: Boolean(c.pinned),
    groupId: typeof c.groupId === 'string' && c.groupId.trim() ? c.groupId.trim() : undefined,
    muted: Boolean(c.muted),
    windowId: typeof c.windowId === 'string' && c.windowId.trim() ? c.windowId.trim() : undefined,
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
    windows: Array.isArray(r.windows) ? r.windows.map((window) => {
      const candidate = window as Partial<ClosedWindowRecord>;
      if (typeof candidate.id !== 'string' || !candidate.id.trim() || !Array.isArray(candidate.tabs) ||
          typeof candidate.closedAt !== 'number' || !Number.isFinite(candidate.closedAt) || candidate.closedAt <= 0) {
        throw new Error('ClosedWindowRecord contains invalid fields.');
      }
      const tabs = candidate.tabs.map(validateClosedTabRecord);
      const activeTabIndex = Number.isSafeInteger(candidate.activeTabIndex)
        ? Math.max(0, Math.min(candidate.activeTabIndex as number, Math.max(0, tabs.length - 1)))
        : 0;
      return { id: candidate.id.trim(), tabs, activeTabIndex, closedAt: candidate.closedAt };
    }) : undefined,
    maxEntries: typeof r.maxEntries === 'number' && r.maxEntries > 0 ? r.maxEntries : DEFAULT_RECENTLY_CLOSED_LIMIT,
  };
}

/** Migrates v1 records without trusting runtime-only fields or private data. */
export function migrateSessionSnapshot(data: unknown): SessionSnapshot {
  const validated = validateSessionSnapshot(data);
  const migrated: SessionSnapshot = {
    ...validated,
    schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
    revision: validated.revision ?? 1,
    checksum: undefined,
    windows: validated.windows.map((window) => ({
      ...window,
      groups: window.groups ?? [],
      mruTabIds: window.mruTabIds ?? window.tabs.map((tab) => tab.id),
      closingPolicy: window.closingPolicy ?? 'new-tab',
      tabs: window.tabs.map((tab) => ({ ...tab, pinned: Boolean(tab.pinned), muted: Boolean(tab.muted), groupId: tab.groupId })),
    })),
  };
  return { ...migrated, checksum: computeSessionSnapshotChecksum(migrated) };
}

export function isAttachmentConversationReference(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
}
