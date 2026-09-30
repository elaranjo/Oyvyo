import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  CURRENT_HISTORY_SCHEMA_VERSION,
  DEFAULT_HISTORY_RETENTION,
  HISTORY_STORE_KIND,
  type HistoryData,
  type HistoryImportSummary,
  type HistoryQueryOptions,
  type HistoryQueryResult,
  type HistoryRetentionConfig,
  type HistoryTransitionType,
  type HistoryVisitRecord,
  validateHistoryData,
} from './types';
import { canonicalizeUrl, extractOrigin, isEligibleForHistory } from './url_sanitizer';
import { createHash } from 'crypto';
import fs from 'fs';
import { historyDiagnostics } from './history_diagnostics';

/**
 * Registers the history store manifest with the global StoreManifestRegistry.
 * Must be called before registry lock.
 */
export function registerHistoryStoreManifest(): void {
  if (!storeManifestRegistry.hasStore(HISTORY_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: HISTORY_STORE_KIND,
      version: CURRENT_HISTORY_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Persistent, profile-scoped browsing history store',
      validate: (data: unknown) => {
        try {
          validateHistoryData(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        // Monotonic migration path
        if (fromVersion === 1) {
          return data;
        }
        return data;
      },
    });
  }
}

export interface HistoryStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
  retentionConfig?: HistoryRetentionConfig;
  retentionOptions?: HistoryRetentionConfig;
  persistence?: {
    read: (profileId: string, kind: 'history') => Promise<{ schemaVersion: number; data: unknown } | null>;
    write: (profileId: string, kind: 'history', schemaVersion: number, data: unknown) => Promise<void>;
  };
}

export class HistoryStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private retentionConfig: HistoryRetentionConfig;
  private handle: ProfileStoreHandle<HistoryData> | null = null;
  private inMemoryData: HistoryData | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private pendingSaveTimeout: NodeJS.Timeout | null = null;
  private isDirty = false;
  private isClosed = false;
  private persistence?: HistoryStoreOptions['persistence'];

  constructor(options: HistoryStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    this.persistence = options.persistence;
    const incomingRetention = options.retentionConfig || options.retentionOptions || {};
    this.retentionConfig = {
      ...DEFAULT_HISTORY_RETENTION,
      ...incomingRetention,
      maxDays: incomingRetention.maxDays ?? incomingRetention.retentionDays ?? DEFAULT_HISTORY_RETENTION.maxDays,
    };
    registerHistoryStoreManifest();
  }

  public async initialize(): Promise<void> {
    if (this.isClosed) return;

    this.handle = await this.storageFactory.openStore<HistoryData>(
      this.profileContext,
      HISTORY_STORE_KIND,
      CURRENT_HISTORY_SCHEMA_VERSION
    );

    let legacy: HistoryData | null = null;
    try {
      const stored = await this.handle.read();
      if (stored) {
        legacy = validateHistoryData(stored);
      } else {
        legacy = {
          schemaVersion: CURRENT_HISTORY_SCHEMA_VERSION,
          profileId: this.profileContext.id,
          visits: {},
          lastUpdated: Date.now(),
        };
      }
    } catch {
      historyDiagnostics.log({
        operation: 'record_visit',
        status: 'failed',
        profileId: this.profileContext.id,
        errorCategory: 'store_corrupt_or_unreadable',
      });
      legacy = {
        schemaVersion: CURRENT_HISTORY_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        visits: {},
        lastUpdated: Date.now(),
      };
    }
    this.inMemoryData = legacy;
    if (this.persistence) {
      try {
        const stored = await this.persistence.read(this.profileContext.id, 'history');
        if (stored) {
          this.inMemoryData = validateHistoryData(stored.data);
          if (this.inMemoryData.profileId !== this.profileContext.id) throw new Error('SQLite history belongs to a different profile');
        } else if (legacy) {
          this.backupLegacyStore();
          await this.persistence.write(this.profileContext.id, 'history', CURRENT_HISTORY_SCHEMA_VERSION, legacy);
          this.inMemoryData = legacy;
        }
      } catch (error) {
        historyDiagnostics.log({ operation: 'record_visit', status: 'failed', profileId: this.profileContext.id, errorCategory: 'rust_sqlite_unavailable' });
        console.warn('[HistoryStore] Rust SQLite unavailable; using profile JSON:', error instanceof Error ? error.message : 'unknown error');
      }
    } else if (legacy && !this.handle.isClosed()) {
      await this.handle.write(legacy).catch(() => undefined);
    }
  }

  private ensureInitialized(): HistoryData {
    if (!this.inMemoryData) {
      this.inMemoryData = {
        schemaVersion: CURRENT_HISTORY_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        visits: {},
        lastUpdated: Date.now(),
      };
    }
    return this.inMemoryData;
  }

  /**
   * Records a confirmed navigation visit.
   * Asynchronous, bounded write queue to never block navigation.
   */
  public async recordVisit(params: {
    url: string;
    title?: string;
    transition?: HistoryTransitionType;
    timestamp?: number;
    favicon?: string;
  }): Promise<HistoryVisitRecord | null> {
    if (this.isClosed) return null;

    if (!isEligibleForHistory(params.url, this.profileContext.partition)) {
      return null;
    }

    const canonicalUrl = canonicalizeUrl(params.url);
    if (!canonicalUrl) {
      return null;
    }

    const data = this.ensureInitialized();
    const now = params.timestamp && params.timestamp > 0 ? params.timestamp : Date.now();
    const title = params.title ? params.title.trim() : '';
    const transition = params.transition || 'link';
    const origin = extractOrigin(canonicalUrl);

    let visitRecord = data.visits[canonicalUrl];
    if (visitRecord) {
      visitRecord.visitCount += 1;
      visitRecord.lastVisitTime = Math.max(visitRecord.lastVisitTime, now);
      if (title && (!visitRecord.title || title !== visitRecord.title)) {
        visitRecord.title = title;
      }
      if (params.favicon) {
        visitRecord.favicon = params.favicon;
      }
      visitRecord.transition = transition;
    } else {
      const id = `hist-${now}-${Math.random().toString(36).substr(2, 7)}`;
      visitRecord = {
        id,
        url: canonicalUrl,
        title,
        firstVisitTime: now,
        lastVisitTime: now,
        visitCount: 1,
        transition,
        origin,
        favicon: params.favicon,
      };
      data.visits[canonicalUrl] = visitRecord;
    }

    data.lastUpdated = now;
    this.isDirty = true;

    // Prune if volume exceeds limit
    this.pruneInternal(data, undefined, false);

    this.scheduleSave();
    return visitRecord;
  }

  /**
   * Updates title or favicon on an existing visit record without creating a new visit.
   */
  public async updateVisitMetadata(url: string, metadata: { title?: string; favicon?: string }): Promise<boolean> {
    if (this.isClosed) return false;
    const canonical = canonicalizeUrl(url);
    if (!canonical) return false;

    const data = this.ensureInitialized();
    const record = data.visits[canonical];
    if (!record) return false;

    let changed = false;
    if (metadata.title && metadata.title !== record.title) {
      record.title = metadata.title.trim();
      changed = true;
    }
    if (metadata.favicon && metadata.favicon !== record.favicon) {
      record.favicon = metadata.favicon;
      changed = true;
    }

    if (changed) {
      data.lastUpdated = Date.now();
      this.isDirty = true;
      this.scheduleSave();
    }
    return true;
  }

  /**
   * Queries history with optional search term, time range, and pagination cursor.
   */
  /**
   * Queries history with optional search term, time range, and pagination cursor.
   */
  public query(options: HistoryQueryOptions = {}): HistoryQueryResult {
    const data = this.ensureInitialized();
    let records = Object.values(data.visits);

    // Filter by search string
    const searchStr = options.search || options.query || options.searchTerm;
    if (searchStr && searchStr.trim()) {
      const queryLower = searchStr.trim().toLowerCase();
      records = records.filter(
        (r) => r.title.toLowerCase().includes(queryLower) || r.url.toLowerCase().includes(queryLower)
      );
    }

    // Filter by time range
    if (typeof options.startTime === 'number' && options.startTime > 0) {
      records = records.filter((r) => r.lastVisitTime >= options.startTime!);
    }
    if (typeof options.endTime === 'number' && options.endTime > 0) {
      records = records.filter((r) => r.lastVisitTime <= options.endTime!);
    }

    // Sort newest-first (descending by lastVisitTime)
    records.sort((a, b) => b.lastVisitTime - a.lastVisitTime);

    const totalCount = records.length;
    const limit = typeof options.limit === 'number' && options.limit > 0 ? options.limit : 50;

    let startIndex = 0;
    if (typeof options.offset === 'number' && options.offset >= 0) {
      startIndex = options.offset;
    } else if (options.cursor) {
      const cursorIndex = parseInt(options.cursor, 10);
      if (!isNaN(cursorIndex) && cursorIndex >= 0) {
        startIndex = cursorIndex;
      }
    }

    const items = records.slice(startIndex, startIndex + limit);
    const nextIndex = startIndex + limit;
    const nextCursor = nextIndex < totalCount ? String(nextIndex) : undefined;
    const hasMore = nextIndex < totalCount;

    return {
      items,
      nextCursor,
      totalCount,
      hasMore,
    };
  }

  /**
   * Deletes a single visit entry by URL or ID.
   */
  public async deleteVisit(urlOrId: string): Promise<boolean> {
    if (this.isClosed) return false;
    const data = this.ensureInitialized();

    let targetKey: string | null = null;
    if (data.visits[urlOrId]) {
      targetKey = urlOrId;
    } else {
      // Find by id or canonical url
      const canonical = canonicalizeUrl(urlOrId);
      if (canonical && data.visits[canonical]) {
        targetKey = canonical;
      } else {
        for (const [k, v] of Object.entries(data.visits)) {
          if (v.id === urlOrId) {
            targetKey = k;
            break;
          }
        }
      }
    }

    if (!targetKey) return false;

    delete data.visits[targetKey];
    data.lastUpdated = Date.now();
    this.isDirty = true;
    await this.flush();

    historyDiagnostics.log({
      operation: 'delete_item',
      status: 'success',
      profileId: this.profileContext.id,
      itemCount: 1,
    });
    return true;
  }

  /**
   * Alias for deleteVisit.
   */
  public async deleteItem(idOrUrl: string): Promise<boolean> {
    return this.deleteVisit(idOrUrl);
  }

  /**
   * Deletes all visits within a specific time interval.
   */
  public async deleteRange(startTime: number, endTime: number): Promise<number> {
    if (this.isClosed) return 0;
    const data = this.ensureInitialized();
    let count = 0;

    for (const [key, record] of Object.entries(data.visits)) {
      if (record.lastVisitTime >= startTime && record.lastVisitTime <= endTime) {
        delete data.visits[key];
        count++;
      }
    }

    if (count > 0) {
      data.lastUpdated = Date.now();
      this.isDirty = true;
      await this.flush();
    }

    historyDiagnostics.log({
      operation: 'delete_range',
      status: 'success',
      profileId: this.profileContext.id,
      itemCount: count,
    });
    return count;
  }

  /**
   * Clears the entire history for this profile.
   */
  public async clearAll(): Promise<{ clearedCount: number }> {
    if (this.isClosed) return { clearedCount: 0 };
    const data = this.ensureInitialized();
    const count = Object.keys(data.visits).length;

    data.visits = {};
    data.lastUpdated = Date.now();
    this.isDirty = true;
    await this.flush();

    historyDiagnostics.log({
      operation: 'clear_all',
      status: 'success',
      profileId: this.profileContext.id,
      itemCount: count,
    });
    return { clearedCount: count };
  }

  /**
   * Performs oldest-first pruning by volume and age.
   */
  private pruneInternal(data: HistoryData, referenceTime?: number, checkAge = true): number {
    const maxEntries = this.retentionConfig.maxEntries || DEFAULT_HISTORY_RETENTION.maxEntries!;
    const maxDays = this.retentionConfig.maxDays || DEFAULT_HISTORY_RETENTION.maxDays!;
    const refNow = referenceTime ?? Date.now();
    const cutoffTime = refNow - maxDays * 24 * 60 * 60 * 1000;

    let entries = Object.entries(data.visits);
    let prunedCount = 0;

    // 1. Prune by max age if checkAge is true
    if (checkAge) {
      for (const [key, record] of entries) {
        if (record.lastVisitTime < cutoffTime) {
          delete data.visits[key];
          prunedCount++;
        }
      }
    }

    // 2. Prune by volume (oldest first)
    entries = Object.entries(data.visits);
    if (entries.length > maxEntries) {
      // Sort oldest first (ascending by lastVisitTime)
      entries.sort((a, b) => a[1].lastVisitTime - b[1].lastVisitTime);
      const excess = entries.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        const [key] = entries[i];
        delete data.visits[key];
        prunedCount++;
      }
    }

    return prunedCount;
  }

  public async prune(referenceTime?: number): Promise<{ prunedCount: number }> {
    const data = this.ensureInitialized();
    const count = this.pruneInternal(data, referenceTime, true);
    if (count > 0) {
      data.lastUpdated = Date.now();
      this.isDirty = true;
      await this.flush();
    }
    return { prunedCount: count };
  }

  public async pruneExpired(referenceTime?: number): Promise<{ prunedCount: number }> {
    return this.prune(referenceTime);
  }

  private scheduleSave(): void {
    if (this.pendingSaveTimeout) return;
    this.pendingSaveTimeout = setTimeout(() => {
      this.pendingSaveTimeout = null;
      void this.flush();
    }, 200);
  }

  /**
   * Bounded flush to disk.
   */
  public async flush(): Promise<void> {
    if (this.isClosed || !this.isDirty || !this.handle || !this.inMemoryData) return;

    if (this.pendingSaveTimeout) {
      clearTimeout(this.pendingSaveTimeout);
      this.pendingSaveTimeout = null;
    }

    const payload = { ...this.inMemoryData };
    this.isDirty = false;

    this.writeQueue = this.writeQueue
      .then(async () => {
        if (this.persistence) {
          try {
            await this.persistence.write(this.profileContext.id, 'history', CURRENT_HISTORY_SCHEMA_VERSION, payload);
            return;
          } catch {
            // Keep browsing available and preserve a recoverable profile JSON copy if Rust is offline.
          }
        }
        if (this.handle) await this.handle.write(payload);
      })
      .catch(() => {
        historyDiagnostics.log({
          operation: 'record_visit',
          status: 'failed',
          profileId: this.profileContext.id,
          errorCategory: 'disk_write_failure',
        });
      });

    await this.writeQueue;
  }

  /**
   * Imports a batch of historical items idempotently with deduplication.
   */
  public async importBatch(
    items: Array<{ url: string; title?: string; visitCount?: number; lastVisitTime?: number }>
  ): Promise<HistoryImportSummary> {
    if (this.isClosed) return { added: 0, merged: 0, ignored: 0, failed: 0 };
    const data = this.ensureInitialized();
    let added = 0;
    let merged = 0;
    let ignored = 0;
    let failed = 0;

    for (const item of items) {
      if (!item || typeof item.url !== 'string') {
        failed++;
        continue;
      }

      try {
        new URL(item.url);
      } catch {
        failed++;
        continue;
      }

      if (!isEligibleForHistory(item.url, this.profileContext.partition)) {
        ignored++;
        continue;
      }

      const canonical = canonicalizeUrl(item.url);
      if (!canonical) {
        failed++;
        continue;
      }

      let visitTime = typeof item.lastVisitTime === 'number' && item.lastVisitTime > 0 ? item.lastVisitTime : Date.now();
      if (visitTime > 100000000000000) {
        // Chromium microseconds since Jan 1, 1601 to Unix ms
        const unixMicroseconds = visitTime - 11644473600000000;
        visitTime = Math.max(0, Math.floor(unixMicroseconds / 1000));
      }
      const count = typeof item.visitCount === 'number' && item.visitCount > 0 ? Math.round(item.visitCount) : 1;
      const title = typeof item.title === 'string' ? item.title.trim() : '';

      const existing = data.visits[canonical];
      if (existing) {
        existing.visitCount += count;
        existing.firstVisitTime = Math.min(existing.firstVisitTime, visitTime);
        existing.lastVisitTime = Math.max(existing.lastVisitTime, visitTime);
        if (!existing.title && title) {
          existing.title = title;
        }
        merged++;
      } else {
        const id = `import-${visitTime}-${Math.random().toString(36).substr(2, 7)}`;
        data.visits[canonical] = {
          id,
          url: canonical,
          title,
          firstVisitTime: visitTime,
          lastVisitTime: visitTime,
          visitCount: count,
          transition: 'link',
          origin: extractOrigin(canonical),
        };
        added++;
      }
    }

    if (added > 0 || merged > 0) {
      data.lastUpdated = Date.now();
      this.isDirty = true;
      this.pruneInternal(data, undefined, false);
      await this.flush();
    }

    historyDiagnostics.log({
      operation: 'import',
      status: failed > 0 ? 'partial' : 'success',
      profileId: this.profileContext.id,
      itemCount: added + merged,
    });

    return { added, merged, ignored, failed };
  }

  public close(): void {
    this.isClosed = true;
    if (this.pendingSaveTimeout) {
      clearTimeout(this.pendingSaveTimeout);
      this.pendingSaveTimeout = null;
    }
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }

  private backupLegacyStore(): void {
    if (!this.handle) return;
    const source = this.storageFactory.getStoreFilePath(this.profileContext.id, HISTORY_STORE_KIND);
    if (!fs.existsSync(source)) return;
    const sourceBytes = fs.readFileSync(source);
    const digest = createHash('sha256').update(sourceBytes).digest('hex');
    const backup = `${source}.pre-sqlite-${digest}.bak`;
    if (fs.existsSync(backup)) {
      if (sourceBytes.equals(fs.readFileSync(backup))) return;
      throw new Error('legacy history backup does not match its source');
    }
    const temporary = `${backup}.${process.pid}.tmp`;
    try {
      fs.copyFileSync(source, temporary);
      if (!sourceBytes.equals(fs.readFileSync(temporary))) throw new Error('legacy history backup verification failed');
      fs.renameSync(temporary, backup);
    } finally {
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
    }
  }
}
