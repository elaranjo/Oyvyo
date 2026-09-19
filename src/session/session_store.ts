import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
  CURRENT_SESSION_SCHEMA_VERSION,
  DEFAULT_RECENTLY_CLOSED_LIMIT,
  RECENTLY_CLOSED_STORE_KIND,
  SESSION_STORE_KIND,
  type ClosedTabRecord,
  type RecentlyClosedData,
  type SerializableTab,
  type SerializableWindow,
  type SessionSnapshot,
  validateRecentlyClosedData,
  validateSessionSnapshot,
} from './types';
import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';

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
        if (fromVersion === 1) return data;
        return data;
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
        if (fromVersion === 1) return data;
        return data;
      },
    });
  }
}

export interface SessionStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
  maxClosedTabs?: number;
}

export class SessionStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private maxClosedTabs: number;
  private sessionHandle: ProfileStoreHandle<SessionSnapshot> | null = null;
  private recentlyClosedHandle: ProfileStoreHandle<RecentlyClosedData> | null = null;
  private inMemorySnapshot: SessionSnapshot | null = null;
  private inMemoryRecentlyClosed: RecentlyClosedData | null = null;
  private isUncleanShutdownDetected = false;
  private recoverableSnapshot: SessionSnapshot | null = null;
  private isClosed = false;

  constructor(options: SessionStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    this.maxClosedTabs = options.maxClosedTabs ?? DEFAULT_RECENTLY_CLOSED_LIMIT;
    registerSessionStoreManifests();
  }

  public async initialize(): Promise<void> {
    if (this.isClosed) return;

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

    // Read previous session snapshot to detect unclean exit
    try {
      const stored = await this.sessionHandle.read();
      if (stored) {
        const validated = validateSessionSnapshot(stored);
        this.recoverableSnapshot = validated;
        if (validated.windows.length > 0 && validated.cleanExit !== true) {
          this.isUncleanShutdownDetected = true;
        }
      }
    } catch (err) {
      // Corrupt snapshot
      this.isUncleanShutdownDetected = true;
      this.recoverableSnapshot = null;
    }

    // Read recently closed tabs
    try {
      const storedClosed = await this.recentlyClosedHandle.read();
      if (storedClosed) {
        this.inMemoryRecentlyClosed = validateRecentlyClosedData(storedClosed);
      } else {
        this.inMemoryRecentlyClosed = {
          schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
          profileId: this.profileContext.id,
          tabs: [],
          maxEntries: this.maxClosedTabs,
        };
      }
    } catch {
      this.inMemoryRecentlyClosed = {
        schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        tabs: [],
        maxEntries: this.maxClosedTabs,
      };
    }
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
    this.isUncleanShutdownDetected = false;
    const current = await this.getLatestSnapshot();
    if (current) {
      await this.saveSnapshot(current.windows, true);
    }
  }

  public async discardCrashSnapshot(): Promise<void> {
    this.clearCrashState();
    this.recoverableSnapshot = null;
    this.inMemorySnapshot = null;
    if (this.sessionHandle) {
      await this.sessionHandle.write({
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
    const sanitizedWindows: SerializableWindow[] = windows.map((w) => ({
      ...w,
      tabs: w.tabs
        .filter((t) => isEligibleForHistory(t.url, this.profileContext.partition))
        .map((t) => ({
          ...t,
          url: canonicalizeUrl(t.url, { stripFragment: false }) || t.url,
        })),
    }));

    const snapshot: SessionSnapshot = {
      schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
      profileId: this.profileContext.id,
      timestamp: Date.now(),
      windows: sanitizedWindows,
      cleanExit,
    };

    this.inMemorySnapshot = snapshot;
    await this.sessionHandle.write(snapshot);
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
  public async recordClosedTab(tab: { url: string; title: string; favicon?: string; partition?: string }): Promise<ClosedTabRecord | null> {
    if (this.isClosed) return null;

    const partition = tab.partition || this.profileContext.partition;
    if (!isEligibleForHistory(tab.url, partition)) {
      return null;
    }

    const canonical = canonicalizeUrl(tab.url, { stripFragment: false });
    if (!canonical) return null;

    if (!this.inMemoryRecentlyClosed) {
      this.inMemoryRecentlyClosed = {
        schemaVersion: CURRENT_RECENTLY_CLOSED_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        tabs: [],
        maxEntries: DEFAULT_RECENTLY_CLOSED_LIMIT,
      };
    }

    const record: ClosedTabRecord = {
      id: `closed-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      url: canonical,
      title: tab.title || 'Untitled',
      favicon: tab.favicon,
      closedAt: Date.now(),
    };

    this.inMemoryRecentlyClosed.tabs.unshift(record);

    const max = this.inMemoryRecentlyClosed.maxEntries || DEFAULT_RECENTLY_CLOSED_LIMIT;
    if (this.inMemoryRecentlyClosed.tabs.length > max) {
      this.inMemoryRecentlyClosed.tabs = this.inMemoryRecentlyClosed.tabs.slice(0, max);
    }

    if (this.recentlyClosedHandle) {
      await this.recentlyClosedHandle.write(this.inMemoryRecentlyClosed);
    }

    return record;
  }

  /**
   * Pops and returns the most recently closed tab record.
   */
  public async popRecentlyClosedTab(): Promise<ClosedTabRecord | null> {
    if (this.isClosed || !this.inMemoryRecentlyClosed || this.inMemoryRecentlyClosed.tabs.length === 0) {
      return null;
    }

    const popped = this.inMemoryRecentlyClosed.tabs.shift() || null;
    if (this.recentlyClosedHandle) {
      await this.recentlyClosedHandle.write(this.inMemoryRecentlyClosed);
    }
    return popped;
  }

  public getRecentlyClosedTabs(): ClosedTabRecord[] {
    return this.inMemoryRecentlyClosed ? [...this.inMemoryRecentlyClosed.tabs] : [];
  }

  public getRecentlyClosed(): ClosedTabRecord[] {
    return this.getRecentlyClosedTabs();
  }

  public async removeClosedTab(id: string): Promise<ClosedTabRecord | null> {
    if (this.isClosed || !this.inMemoryRecentlyClosed) return null;
    const index = this.inMemoryRecentlyClosed.tabs.findIndex((t) => t.id === id);
    if (index === -1) return null;

    const [removed] = this.inMemoryRecentlyClosed.tabs.splice(index, 1);
    if (this.recentlyClosedHandle) {
      await this.recentlyClosedHandle.write(this.inMemoryRecentlyClosed);
    }
    return removed || null;
  }

  /**
   * Clears the recently closed tab list (e.g. on full history wipe).
   */
  public async clearRecentlyClosed(): Promise<void> {
    if (this.isClosed) return;
    if (this.inMemoryRecentlyClosed) {
      this.inMemoryRecentlyClosed.tabs = [];
      if (this.recentlyClosedHandle) {
        await this.recentlyClosedHandle.write(this.inMemoryRecentlyClosed);
      }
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
}
