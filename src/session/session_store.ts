import type { ProfileContext } from '../profiles/schemas';
import { isProfileStoreWriteOutcomeUnknown } from '../profiles/profile_store_outcome';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
  CURRENT_SESSION_SCHEMA_VERSION,
  DEFAULT_RECENTLY_CLOSED_LIMIT,
  RECENTLY_CLOSED_STORE_KIND,
  SESSION_STORE_KIND,
  type ClosedTabRecord,
  type ClosedWindowRecord,
  type RecentlyClosedData,
  type SerializableWindow,
  type SessionSnapshot,
  isAttachmentConversationReference,
  validateRecentlyClosedData,
  validateSessionSnapshot,
  migrateSessionSnapshot,
} from './types';
import fs from 'fs';
import { createHash } from 'crypto';
import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';
import { safeErrorNameForLog } from '../security/log_redaction';

export function registerSessionStoreManifests(): void {
  if (!storeManifestRegistry.hasStore(SESSION_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: SESSION_STORE_KIND,
      version: CURRENT_SESSION_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Persistent browser session snapshot store for tabs and windows',
      validate: (data: unknown) => {
        try {
          validateSessionSnapshot(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        return fromVersion < CURRENT_SESSION_SCHEMA_VERSION ? migrateSessionSnapshot(data) : data;
      },
    });
  }

  if (!storeManifestRegistry.hasStore(RECENTLY_CLOSED_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: RECENTLY_CLOSED_STORE_KIND,
      version: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Persistent list of recently closed tabs',
      validate: (data: unknown) => {
        try {
          validateRecentlyClosedData(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        if (fromVersion < CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION && data && typeof data === 'object') {
          return { ...(data as object), schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION };
        }
        return data;
      },
    });
  }
}

export interface SessionStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
  maxClosedTabs?: number;
  persistence?: {
    read: (profileId: string, kind: 'session' | 'recently_closed') => Promise<{ schemaVersion: number; data: unknown } | null>;
    write: (profileId: string, kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown) => Promise<void>;
  };
}

export class SessionStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private maxClosedTabs: number;
  private persistence?: SessionStoreOptions['persistence'];
  private sessionHandle: ProfileStoreHandle<SessionSnapshot> | null = null;
  private recentlyClosedHandle: ProfileStoreHandle<RecentlyClosedData> | null = null;
  private inMemorySnapshot: SessionSnapshot | null = null;
  private inMemoryRecentlyClosed: RecentlyClosedData | null = null;
  private isUncleanShutdownDetected = false;
  private recoverableSnapshot: SessionSnapshot | null = null;
  private isClosed = false;
  private readonly unknownWriteKinds = new Set<'session' | 'recently_closed'>();

  constructor(options: SessionStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    this.maxClosedTabs = options.maxClosedTabs ?? DEFAULT_RECENTLY_CLOSED_LIMIT;
    this.persistence = options.persistence;
    registerSessionStoreManifests();
  }

  public async initialize(): Promise<void> {
    if (this.isClosed) return;
    if (this.unknownWriteKinds.size) throw new Error('Profile write outcome is unresolved; reconciliation is required before retrying');

    this.sessionHandle = await this.storageFactory.openStore<SessionSnapshot>(
      this.profileContext,
      SESSION_STORE_KIND,
      CURRENT_SESSION_SCHEMA_VERSION
    );

    this.recentlyClosedHandle = await this.storageFactory.openStore<RecentlyClosedData>(
      this.profileContext,
      RECENTLY_CLOSED_STORE_KIND,
      CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION
    );

    // Read previous session snapshot from Rust SQLite, importing the profile JSON
    // store once when the database has no record yet.
    let legacySnapshot: SessionSnapshot | null = null;
    try {
      const stored = await this.sessionHandle.read();
      if (stored) {
        legacySnapshot = migrateSessionSnapshot(stored);
      }
    } catch {
      this.isUncleanShutdownDetected = true;
    }
    let selectedSnapshot = legacySnapshot;
    if (this.persistence) {
      try {
        const stored = await this.persistence.read(this.profileContext.id, 'session');
        if (stored) {
          const primary = migrateSessionSnapshot(stored.data);
          if (primary.profileId !== this.profileContext.id) throw new Error('SQLite session belongs to a different profile');
          if (legacySnapshot && legacySnapshot.revision === primary.revision &&
              legacySnapshot.timestamp === primary.timestamp && legacySnapshot.checksum !== primary.checksum) {
            throw new Error('SESSION_SNAPSHOT_CONFLICT: matching revision has different contents');
          }
          selectedSnapshot = legacySnapshot && (
            (legacySnapshot.revision ?? 0) > (primary.revision ?? 0) ||
            (legacySnapshot.revision === primary.revision && legacySnapshot.timestamp > primary.timestamp)
          ) ? legacySnapshot : primary;
          if (selectedSnapshot !== primary) {
            await this.persistence.write(this.profileContext.id, 'session', CURRENT_SESSION_SCHEMA_VERSION, selectedSnapshot);
          }
          if (this.sessionHandle) await this.sessionHandle.write(selectedSnapshot);
        }
        else if (legacySnapshot) {
          this.backupLegacyStore(SESSION_STORE_KIND);
          await this.persistence.write(this.profileContext.id, 'session', CURRENT_SESSION_SCHEMA_VERSION, legacySnapshot);
        }
      } catch (error) {
        if (isProfileStoreWriteOutcomeUnknown(error)) { this.unknownWriteKinds.add('session'); throw error; }
        if (error instanceof Error && error.message.startsWith('SESSION_SNAPSHOT_CONFLICT:')) throw error;
        console.warn('[SessionStore] Rust SQLite unavailable; using recoverable profile snapshot:', safeErrorNameForLog(error));
      }
    }
    this.recoverableSnapshot = selectedSnapshot;
    this.inMemorySnapshot = selectedSnapshot;
    if (selectedSnapshot?.windows.length && selectedSnapshot.cleanExit !== true) {
      this.isUncleanShutdownDetected = true;
    }

    // Read recently closed tabs from Rust SQLite, importing the JSON store if needed.
    let legacyRecentlyClosed: RecentlyClosedData | null = null;
    try {
      const storedClosed = await this.recentlyClosedHandle.read();
      if (storedClosed) {
        legacyRecentlyClosed = validateRecentlyClosedData({ ...storedClosed, schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION });
      }
    } catch {
      legacyRecentlyClosed = null;
    }
    let selectedRecentlyClosed = legacyRecentlyClosed;
    if (this.persistence) {
      try {
        const stored = await this.persistence.read(this.profileContext.id, 'recently_closed');
        if (stored) {
          selectedRecentlyClosed = validateRecentlyClosedData({ ...stored.data as any, schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION });
          if (selectedRecentlyClosed.profileId && selectedRecentlyClosed.profileId !== this.profileContext.id) {
            throw new Error('SQLite recently-closed list belongs to a different profile');
          }
        }
        else if (legacyRecentlyClosed) {
          this.backupLegacyStore(RECENTLY_CLOSED_STORE_KIND);
          await this.persistence.write(this.profileContext.id, 'recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, legacyRecentlyClosed);
        }
      } catch (error) {
        if (isProfileStoreWriteOutcomeUnknown(error)) { this.unknownWriteKinds.add('recently_closed'); throw error; }
        console.warn('[SessionStore] Rust SQLite recently-closed store unavailable; using profile JSON:', safeErrorNameForLog(error));
      }
    }
    this.inMemoryRecentlyClosed = selectedRecentlyClosed ?? {
      schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
      profileId: this.profileContext.id,
      tabs: [],
      maxEntries: this.maxClosedTabs,
    };
  }

  public wasUncleanShutdown(): boolean {
    return this.isUncleanShutdownDetected;
  }

  public async isCrashRecoverable(): Promise<boolean> {
    if (this.isUncleanShutdownDetected && !!this.recoverableSnapshot && this.recoverableSnapshot.windows.length > 0) {
      return true;
    }
    const current = await this.getLatestSnapshot();
    if (current && current.windows.length > 0 && current.cleanExit !== true) {
      return true;
    }
    return false;
  }

  public getRecoverableSnapshot(): SessionSnapshot | null {
    return this.recoverableSnapshot;
  }

  public clearCrashState(): void {
    this.isUncleanShutdownDetected = false;
  }

  public async writeCleanShutdownMarker(): Promise<void> {
    const current = await this.getLatestSnapshot();
    if (current) {
      await this.saveSnapshot(current.windows, true);
      this.isUncleanShutdownDetected = false;
    }
  }

  public async discardCrashSnapshot(): Promise<void> {
    this.clearCrashState();
    this.recoverableSnapshot = null;
    this.inMemorySnapshot = null;
    if (this.sessionHandle) {
      await this.writeStore('session', CURRENT_SESSION_SCHEMA_VERSION, {
        schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        timestamp: Date.now(),
        windows: [],
        cleanExit: true,
      });
    }
  }

  /**
   * Saves an atomic snapshot of the current windows and tabs.
   */
  public async saveSnapshot(windows: SerializableWindow[], cleanExit: boolean = false): Promise<void> {
    if (this.isClosed || !this.sessionHandle) return;

    // Sanitize URLs in windows
    const sanitizedWindows: SerializableWindow[] = windows.map((w) => {
      const tabs = w.tabs
        .filter((t) => isEligibleForHistory(t.url, this.profileContext.partition) ||
          (this.profileContext.partition === 'persist:profile-' + this.profileContext.id &&
            t.url === 'oyvyo://newtab' && isAttachmentConversationReference(t.attachmentConversationId)))
        .map((t) => ({
          ...t,
          url: canonicalizeUrl(t.url, { stripFragment: false }) || t.url,
          muted: Boolean(t.muted),
        }));
      const visibleIds = new Set(tabs.map((tab) => tab.id));
      const groups = Array.isArray(w.groups)
        ? w.groups
          .map((group) => ({ ...group, orderedMemberIds: group.orderedMemberIds.filter((id) => visibleIds.has(id)) }))
          .filter((group) => group.orderedMemberIds.length > 0)
        : undefined;
      return {
        ...w,
        tabs,
        groups,
        mruTabIds: Array.isArray(w.mruTabIds) ? w.mruTabIds.filter((id) => visibleIds.has(id)) : undefined,
        activeTabIndex: tabs.length ? Math.min(w.activeTabIndex, tabs.length - 1) : 0,
        closingPolicy: w.closingPolicy ?? 'new-tab',
      };
    }).filter((window) => window.tabs.length > 0);

    const snapshot: SessionSnapshot = {
      schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
      profileId: this.profileContext.id,
      timestamp: Date.now(),
      revision: (this.inMemorySnapshot?.revision ?? this.recoverableSnapshot?.revision ?? 0) + 1,
      windows: sanitizedWindows,
      cleanExit,
    };

    // Validate before changing the in-memory pointer so a malformed or
    // partially written snapshot cannot become the next recovery source.
    const validated = migrateSessionSnapshot(snapshot);

    await this.writeStore('session', CURRENT_SESSION_SCHEMA_VERSION, validated);
    this.inMemorySnapshot = validated;
  }

  public async getLatestSnapshot(): Promise<SessionSnapshot | null> {
    if (this.inMemorySnapshot) return this.inMemorySnapshot;
    if (this.sessionHandle) {
      return await this.sessionHandle.read();
    }
    return null;
  }

  /**
   * Records a closed tab into recently-closed list.
   */
  public async recordClosedTab(tab: { url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; windowId?: string; muted?: boolean }): Promise<ClosedTabRecord | null> {
    if (this.isClosed) return null;

    const partition = tab.partition || this.profileContext.partition;
    if (!isEligibleForHistory(tab.url, partition)) {
      return null;
    }

    if (!this.inMemoryRecentlyClosed) {
      this.inMemoryRecentlyClosed = {
        schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        tabs: [],
        maxEntries: DEFAULT_RECENTLY_CLOSED_LIMIT,
      };
    }

    const record = this.prepareClosedTabRecord(tab);
    if (!record) return null;

    this.inMemoryRecentlyClosed.tabs.unshift(record);

    const max = this.inMemoryRecentlyClosed.maxEntries || DEFAULT_RECENTLY_CLOSED_LIMIT;
    if (this.inMemoryRecentlyClosed.tabs.length > max) {
      this.inMemoryRecentlyClosed.tabs = this.inMemoryRecentlyClosed.tabs.slice(0, max);
    }

    await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);

    return record;
  }

  public async recordClosedWindow(window: { id: string; tabs: Array<{ url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; muted?: boolean }>; activeTabIndex: number }): Promise<ClosedWindowRecord | null> {
    if (this.isClosed || this.profileContext.partition.startsWith('private')) return null;
    const prepared = window.tabs.map((tab, index) => ({ index, record: this.prepareClosedTabRecord(tab) })).filter((entry): entry is { index: number; record: ClosedTabRecord } => Boolean(entry.record));
    const records = prepared.map((entry) => entry.record);
    if (records.length === 0) return null;
    const activeOriginalIndex = Math.max(0, Math.min(window.activeTabIndex, Math.max(0, window.tabs.length - 1)));
    const activeTabIndex = Math.max(0, prepared.findIndex((entry) => entry.index === activeOriginalIndex));
    const closedWindow: ClosedWindowRecord = {
      id: window.id,
      tabs: records,
      activeTabIndex,
      closedAt: Date.now(),
    };
    if (!this.inMemoryRecentlyClosed) {
      this.inMemoryRecentlyClosed = { schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, profileId: this.profileContext.id, tabs: [], windows: [], maxEntries: this.maxClosedTabs };
    }
    this.inMemoryRecentlyClosed.windows = [closedWindow, ...(this.inMemoryRecentlyClosed.windows ?? [])].slice(0, this.maxClosedTabs);
    await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);
    return closedWindow;
  }

  /**
   * Pops and returns the most recently closed tab record.
   */
  public async popRecentlyClosedTab(): Promise<ClosedTabRecord | null> {
    if (this.isClosed || !this.inMemoryRecentlyClosed || this.inMemoryRecentlyClosed.tabs.length === 0) {
      return null;
    }

    const popped = this.inMemoryRecentlyClosed.tabs.shift() || null;
    await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);
    return popped;
  }

  public getRecentlyClosedTabs(): ClosedTabRecord[] {
    return this.inMemoryRecentlyClosed ? [...this.inMemoryRecentlyClosed.tabs] : [];
  }

  public getRecentlyClosed(): ClosedTabRecord[] {
    return this.getRecentlyClosedTabs();
  }

  public getRecentlyClosedWindows(): ClosedWindowRecord[] {
    return this.inMemoryRecentlyClosed?.windows ? JSON.parse(JSON.stringify(this.inMemoryRecentlyClosed.windows)) : [];
  }

  public async popRecentlyClosedWindow(): Promise<ClosedWindowRecord | null> {
    if (this.isClosed || !this.inMemoryRecentlyClosed?.windows?.length) return null;
    const window = this.inMemoryRecentlyClosed.windows.shift() ?? null;
    await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);
    return window;
  }

  public async removeClosedTab(id: string): Promise<ClosedTabRecord | null> {
    if (this.isClosed || !this.inMemoryRecentlyClosed) return null;
    const index = this.inMemoryRecentlyClosed.tabs.findIndex((t) => t.id === id);
    if (index === -1) return null;

    const [removed] = this.inMemoryRecentlyClosed.tabs.splice(index, 1);
    await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);
    return removed || null;
  }

  /**
   * Clears the recently closed tab list (e.g. on full history wipe).
   */
  public async clearRecentlyClosed(): Promise<void> {
    if (this.isClosed) return;
    if (this.inMemoryRecentlyClosed) {
      this.inMemoryRecentlyClosed.tabs = [];
      this.inMemoryRecentlyClosed.windows = [];
      await this.writeStore('recently_closed', CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION, this.inMemoryRecentlyClosed);
    }
  }

  public close(): void {
    this.isClosed = true;
    if (this.sessionHandle) {
      this.sessionHandle.close();
      this.sessionHandle = null;
    }
    if (this.recentlyClosedHandle) {
      this.recentlyClosedHandle.close();
      this.recentlyClosedHandle = null;
    }
  }

  private async writeStore(kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown): Promise<void> {
    if (this.unknownWriteKinds.has(kind)) throw new Error(`Profile ${kind} write outcome is unresolved; reconciliation is required before retrying`);
    if (this.persistence) {
      try {
        await this.persistence.write(this.profileContext.id, kind, schemaVersion, data);
        const handle = kind === 'session' ? this.sessionHandle : this.recentlyClosedHandle;
        if (handle) await handle.write(data as any);
        else throw new Error(`Profile ${kind} fallback is unavailable.`);
        return;
      } catch (error) {
        if (isProfileStoreWriteOutcomeUnknown(error)) { this.unknownWriteKinds.add(kind); throw error; }
        console.warn(`[SessionStore] Rust SQLite write failed for ${kind}; preserving profile JSON fallback:`, safeErrorNameForLog(error));
      }
    }
    const handle = kind === 'session' ? this.sessionHandle : this.recentlyClosedHandle;
    if (handle) await handle.write(data as any);
  }

  private prepareClosedTabRecord(tab: { url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; windowId?: string; muted?: boolean }): ClosedTabRecord | null {
    const partition = tab.partition || this.profileContext.partition;
    if (!isEligibleForHistory(tab.url, partition)) return null;
    const canonical = canonicalizeUrl(tab.url, { stripFragment: false });
    if (!canonical) return null;
    return {
      id: `closed-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      url: canonical,
      title: tab.title || 'Untitled',
      favicon: tab.favicon,
      closedAt: Date.now(),
      pinned: Boolean(tab.pinned),
      groupId: tab.groupId,
      windowId: tab.windowId,
      muted: Boolean(tab.muted),
    };
  }

  private backupLegacyStore(storeKind: string): void {
    const source = this.storageFactory.getStoreFilePath(this.profileContext.id, storeKind);
    if (!fs.existsSync(source)) return;
    const sourceBytes = fs.readFileSync(source);
    const digest = createHash('sha256').update(sourceBytes).digest('hex');
    const backup = `${source}.pre-sqlite-${digest}.bak`;
    if (fs.existsSync(backup)) {
      if (sourceBytes.equals(fs.readFileSync(backup))) return;
      throw new Error('legacy profile backup does not match its source');
    }
    const temporary = `${backup}.${process.pid}.tmp`;
    try {
      fs.copyFileSync(source, temporary);
      if (!sourceBytes.equals(fs.readFileSync(temporary))) {
        throw new Error('legacy profile backup verification failed');
      }
      fs.renameSync(temporary, backup);
    } finally {
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
    }
  }
}
