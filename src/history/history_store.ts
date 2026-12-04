import type { ProfileContext } from '../profiles/schemas';
import { isProfileStoreWriteOutcomeUnknown } from '../profiles/profile_store_outcome';
import { isDeepStrictEqual } from 'node:util';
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
import path from 'path';
import { historyDiagnostics } from './history_diagnostics';
import { HistoryIndexRepository, type HistoryIndexMutation } from './history_index_repository';
import { safeErrorNameForLog } from '../security/log_redaction';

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

function historiesEquivalent(left: HistoryData, right: HistoryData): boolean {
  // The index returns these checksums in database order; their order does not
  // change which imported batches are represented in the current snapshot.
  return isDeepStrictEqual(
    { ...left, importBatchReceipts: [...(left.importBatchReceipts ?? [])].sort() },
    { ...right, importBatchReceipts: [...(right.importBatchReceipts ?? [])].sort() },
  );
}

export class HistoryStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private retentionConfig: HistoryRetentionConfig;
  private handle: ProfileStoreHandle<HistoryData> | null = null;
  private inMemoryData: HistoryData | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private unknownWriteOutcome: Error | undefined;
  private pendingSaveTimeout: NodeJS.Timeout | null = null;
  private isDirty = false;
  private mutationRevision = 0;
  private isClosed = false;
  private persistence?: HistoryStoreOptions['persistence'];
  private indexRepository: HistoryIndexRepository | null = null;
  private pendingIndexMutations: HistoryIndexMutation[] = [];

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
    if (this.unknownWriteOutcome) throw this.unknownWriteOutcome;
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
      }
    } catch {
      historyDiagnostics.log({
        operation: 'record_visit',
        status: 'failed',
        profileId: this.profileContext.id,
        errorCategory: 'store_corrupt_or_unreadable',
      });
      legacy = null;
    }
    if (!this.profileContext.partition.startsWith('private:')) {
      try { this.backupLegacyStore(); } catch (error) {
        historyDiagnostics.log({ operation: 'record_visit', status: 'failed', profileId: this.profileContext.id, errorCategory: 'store_corrupt_or_unreadable' });
        throw error;
      }
    }
    this.inMemoryData = legacy ?? {
      schemaVersion: CURRENT_HISTORY_SCHEMA_VERSION,
      profileId: this.profileContext.id,
      visits: {},
      // No snapshot was observed. Do not let a synthetic timestamp outrank
      // an existing index when primary storage is unavailable.
      lastUpdated: 0,
    };
    const openIndexGuard = (candidate: HistoryData): { indexed?: HistoryData; verify: () => void; close: () => void } => {
      const noGuard = { verify: () => {}, close: () => {} };
      if (this.profileContext.partition.startsWith('private:') || candidate.lastUpdated <= 0) return noGuard;
      const indexPath = path.join(this.storageFactory.getProfileDirectory(this.profileContext.id), 'history-index.sqlite3');
      if (!fs.existsSync(indexPath)) return {
        verify: () => { if (fs.existsSync(indexPath)) throw new Error('HISTORY_SNAPSHOT_CHANGED: index appeared during synchronization'); },
        close: () => {},
      };
      let index: HistoryIndexRepository | undefined;
      try {
        const initialStat = fs.statSync(indexPath);
        index = new HistoryIndexRepository(indexPath, this.profileContext.id);
        const versionBeforeRead = index.dataVersion();
        const indexed = index.loadSnapshot();
        const version = index.dataVersion();
        const afterReadStat = fs.statSync(indexPath);
        if (versionBeforeRead !== version || afterReadStat.dev !== initialStat.dev || afterReadStat.ino !== initialStat.ino) {
          throw new Error('HISTORY_SNAPSHOT_CHANGED: index changed while reading');
        }
        if (indexed && indexed.lastUpdated === candidate.lastUpdated && !historiesEquivalent(indexed, candidate)) {
          throw new Error('HISTORY_SNAPSHOT_CONFLICT: index and snapshot differ at the same timestamp');
        }
        const openIndex = index;
        index = undefined;
        return {
          ...(indexed ? { indexed } : {}),
          verify: () => {
            let currentStat: fs.Stats;
            try { currentStat = fs.statSync(indexPath); }
            catch { throw new Error('HISTORY_SNAPSHOT_CHANGED: index disappeared during synchronization'); }
            let currentVersion: number;
            try { currentVersion = openIndex.dataVersion(); }
            catch { throw new Error('HISTORY_SNAPSHOT_CHANGED: index could not be rechecked'); }
            if (currentStat.dev !== initialStat.dev || currentStat.ino !== initialStat.ino || currentVersion !== version) {
              throw new Error('HISTORY_SNAPSHOT_CHANGED: index changed during synchronization');
            }
          },
          close: () => openIndex.close(),
        };
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('HISTORY_SNAPSHOT_CONFLICT:')) throw error;
        throw new Error('HISTORY_SNAPSHOT_CHANGED: index could not be checked before synchronization');
      } finally { index?.close(); }
    };
    if (this.persistence) {
      try {
        const stored = await this.persistence.read(this.profileContext.id, 'history');
        if (stored) {
          const primary = validateHistoryData(stored.data);
          if (primary.profileId !== this.profileContext.id) throw new Error('SQLite history belongs to a different profile');
          if (legacy && legacy.lastUpdated === primary.lastUpdated && !historiesEquivalent(legacy, primary)) {
            throw new Error('HISTORY_SNAPSHOT_CONFLICT: matching timestamp has different contents');
          }
          const newest = legacy && legacy.lastUpdated > primary.lastUpdated ? legacy : primary;
          const guard = openIndexGuard(newest);
          const selected = guard.indexed && guard.indexed.lastUpdated > newest.lastUpdated ? guard.indexed : newest;
          this.inMemoryData = selected;
          try {
            if (selected !== primary) {
              await this.persistence.write(this.profileContext.id, 'history', CURRENT_HISTORY_SCHEMA_VERSION, selected);
            }
            guard.verify();
            if (this.handle) await this.handle.write(selected);
          } finally { guard.close(); }
        } else if (legacy) {
          const guard = openIndexGuard(legacy);
          const selected = guard.indexed && guard.indexed.lastUpdated > legacy.lastUpdated ? guard.indexed : legacy;
          this.backupLegacyStore();
          try {
            await this.persistence.write(this.profileContext.id, 'history', CURRENT_HISTORY_SCHEMA_VERSION, selected);
            guard.verify();
            if (selected !== legacy && this.handle) await this.handle.write(selected);
          }
          finally { guard.close(); }
          this.inMemoryData = selected;
        }
      } catch (error) {
        if (isProfileStoreWriteOutcomeUnknown(error)) { this.unknownWriteOutcome = error as Error; throw error; }
        if (error instanceof Error && (error.message.startsWith('HISTORY_SNAPSHOT_CONFLICT:') || error.message.startsWith('HISTORY_SNAPSHOT_CHANGED:'))) throw error;
        historyDiagnostics.log({ operation: 'record_visit', status: 'failed', profileId: this.profileContext.id, errorCategory: 'rust_sqlite_unavailable' });
        console.warn('[HistoryStore] Rust SQLite unavailable; using profile JSON:', safeErrorNameForLog(error));
      }
    } else if (legacy && !this.handle.isClosed()) {
      const guard = openIndexGuard(legacy);
      const selected = guard.indexed && guard.indexed.lastUpdated > legacy.lastUpdated ? guard.indexed : legacy;
      this.inMemoryData = selected;
      try { guard.verify(); await this.handle.write(selected).catch(() => undefined); }
      finally { guard.close(); }
    }

    if (!this.profileContext.partition.startsWith('private:') && this.inMemoryData) {
      try {
        const indexPath = path.join(this.storageFactory.getProfileDirectory(this.profileContext.id), 'history-index.sqlite3');
        this.indexRepository = new HistoryIndexRepository(indexPath, this.profileContext.id);
        const indexed = this.indexRepository.loadSnapshot();
        if (indexed && indexed.lastUpdated === this.inMemoryData.lastUpdated && this.inMemoryData.lastUpdated > 0 && !historiesEquivalent(indexed, this.inMemoryData)) {
          throw new Error('HISTORY_SNAPSHOT_CONFLICT: index and snapshot differ at the same timestamp');
        }
        if (indexed && indexed.lastUpdated >= this.inMemoryData.lastUpdated) {
          this.inMemoryData = indexed;
        } else {
          const sourceChecksum = createHash('sha256').update(JSON.stringify(this.inMemoryData)).digest('hex');
          const migration = this.indexRepository.migrateLegacy(this.inMemoryData, sourceChecksum);
          if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
            console.info('[HistoryStore] Indexed migration complete', {
              profileId: this.profileContext.id,
              imported: migration.imported,
              resumed: migration.resumed,
            });
          }
        }
      } catch (error) {
        this.indexRepository?.close();
        this.indexRepository = null;
        if (error instanceof Error && error.message.startsWith('HISTORY_SNAPSHOT_CONFLICT:')) throw error;
        console.warn('[HistoryStore] Indexed history unavailable; using profile store:', safeErrorNameForLog(error));
      }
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
    const priorUrls = new Set(Object.keys(data.visits));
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
    this.markDirty();
    this.pendingIndexMutations.push({ kind: 'upsert', visit: { ...visitRecord } });

    // Prune if volume exceeds limit
    this.pruneInternal(data, undefined, false);
    for (const url of priorUrls) {
      if (!data.visits[url]) this.pendingIndexMutations.push({ kind: 'delete', url });
    }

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
      this.markDirty();
      this.pendingIndexMutations.push({ kind: 'upsert', visit: { ...record } });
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
    if (this.indexRepository && !this.isDirty && this.pendingIndexMutations.length === 0) {
      try {
        return this.indexRepository.query(options);
      } catch (error) {
        console.warn('[HistoryStore] Indexed query failed; using in-memory history:', safeErrorNameForLog(error));
        this.indexRepository.close();
        this.indexRepository = null;
      }
    }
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
    this.markDirty();
    this.pendingIndexMutations.push({ kind: 'delete', url: targetKey });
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
      this.markDirty();
      this.pendingIndexMutations.push({ kind: 'delete-range', startTime, endTime });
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
    this.markDirty();
    this.pendingIndexMutations.push({ kind: 'clear' });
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
    const before = new Set(Object.keys(data.visits));
    const count = this.pruneInternal(data, referenceTime, true);
    if (count > 0) {
      for (const url of before) if (!data.visits[url]) this.pendingIndexMutations.push({ kind: 'delete', url });
      data.lastUpdated = Date.now();
      this.markDirty();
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
      void this.flush().catch((error) => console.warn('[HistoryStore] Scheduled flush failed:', safeErrorNameForLog(error)));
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

    const payload = { ...this.inMemoryData, visits: { ...this.inMemoryData.visits } };
    const writeRevision = this.mutationRevision;
    const indexMutations = this.pendingIndexMutations.splice(0);

    let indexedCommit = false;
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      if (this.unknownWriteOutcome) throw this.unknownWriteOutcome;
      if (this.indexRepository && indexMutations.length) {
        try {
          this.indexRepository.apply(indexMutations, payload.lastUpdated);
          indexedCommit = true;
        } catch (error) {
          console.warn('[HistoryStore] Indexed write failed; falling back to profile snapshot:', safeErrorNameForLog(error));
          this.indexRepository.close();
          this.indexRepository = null;
        }
      }
      try {
        if (this.persistence) {
          try {
            await this.persistence.write(this.profileContext.id, 'history', CURRENT_HISTORY_SCHEMA_VERSION, payload);
          } catch (error) {
            if (isProfileStoreWriteOutcomeUnknown(error)) { this.unknownWriteOutcome = error as Error; throw error; }
            console.warn('[HistoryStore] Rust SQLite history write failed; persisting the profile JSON copy:', safeErrorNameForLog(error));
          }
        }
        if (!this.handle) throw new Error('Profile history fallback is unavailable.');
        await this.handle.write(payload);
      } catch (error) {
        if (isProfileStoreWriteOutcomeUnknown(error)) throw error;
        if (!indexedCommit) throw error;
        console.warn('[HistoryStore] Indexed history committed; compatibility snapshot could not be refreshed:', safeErrorNameForLog(error));
      }
      if (this.mutationRevision === writeRevision) this.isDirty = false;
    }).catch((error) => {
        if (!indexedCommit) this.pendingIndexMutations = [...indexMutations, ...this.pendingIndexMutations];
        historyDiagnostics.log({
          operation: 'record_visit',
          status: 'failed',
          profileId: this.profileContext.id,
          errorCategory: 'disk_write_failure',
        });
        throw error;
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
    const batchChecksum = createHash('sha256').update(JSON.stringify(items.map((item) => item && ({
      url: item.url,
      title: item.title,
      visitCount: item.visitCount,
      lastVisitTime: item.lastVisitTime,
    })))).digest('hex');
    if (data.importBatchReceipts?.includes(batchChecksum) || this.indexRepository?.hasImportReceipt(batchChecksum)) {
      return { added: 0, merged: 0, ignored: items.length, failed: 0 };
    }
    const priorUrls = new Set(Object.keys(data.visits));
    const mutationStart = this.pendingIndexMutations.length;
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
      this.pendingIndexMutations.push({ kind: 'upsert', visit: { ...data.visits[canonical] } });
    }

    if (added > 0 || merged > 0 || ignored > 0 || failed > 0) {
      data.importBatchReceipts = [...new Set([...(data.importBatchReceipts ?? []), batchChecksum])].slice(-256);
      this.pendingIndexMutations.push({ kind: 'import-receipt', checksum: batchChecksum });
      data.lastUpdated = Date.now();
      this.markDirty();
      this.pruneInternal(data, data.lastUpdated, true);
      const retainedUrls = new Set(Object.keys(data.visits));
      const newlyQueued = this.pendingIndexMutations.slice(mutationStart).filter((mutation) =>
        mutation.kind !== 'upsert' || retainedUrls.has(mutation.visit.url),
      );
      this.pendingIndexMutations.splice(mutationStart, this.pendingIndexMutations.length - mutationStart, ...newlyQueued);
      for (const url of priorUrls) if (!data.visits[url]) this.pendingIndexMutations.push({ kind: 'delete', url });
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

  public async close(): Promise<void> {
    if (this.pendingSaveTimeout) {
      clearTimeout(this.pendingSaveTimeout);
      this.pendingSaveTimeout = null;
    }
    try { await this.flush(); }
    finally {
      this.isClosed = true;
      this.indexRepository?.close();
      this.indexRepository = null;
      if (this.handle) {
        this.handle.close();
        this.handle = null;
      }
    }
  }

  private markDirty(): void {
    this.isDirty = true;
    this.mutationRevision += 1;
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
