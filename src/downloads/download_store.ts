import * as fs from 'fs';
import { safeErrorNameForLog } from '../security/log_redaction';
import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  DownloadItemRecord,
  DownloadQueryOptions,
  DownloadQueryResult,
  isTerminalDownloadState,
} from './types';

export const CURRENT_DOWNLOADS_SCHEMA_VERSION = 1;
export const DOWNLOADS_STORE_KIND = 'download-history';

export interface DownloadsData {
  version: number;
  profileId: string;
  downloads: Record<string, DownloadItemRecord>;
  updatedAt: number;
}

export function validateDownloadsData(data: unknown): asserts data is DownloadsData {
  if (!data || typeof data !== 'object') {
    throw new Error('DownloadsData must be a non-null object');
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.version !== 'number' || obj.version < 1) {
    throw new Error('DownloadsData.version must be a positive integer');
  }
  if (typeof obj.profileId !== 'string' || !obj.profileId.trim()) {
    throw new Error('DownloadsData.profileId must be a non-empty string');
  }
  if (!obj.downloads || typeof obj.downloads !== 'object') {
    throw new Error('DownloadsData.downloads must be an object');
  }
}

export function registerDownloadsStoreManifest(): void {
  if (!storeManifestRegistry.hasStore(DOWNLOADS_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: DOWNLOADS_STORE_KIND,
      version: CURRENT_DOWNLOADS_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Persistent profile-scoped downloads history store',
      validate: (data: unknown) => {
        try {
          validateDownloadsData(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        if (fromVersion === 1) {
          return data;
        }
        return data;
      },
    });
  }
}

export interface DownloadStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
}

export class DownloadStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private handle: ProfileStoreHandle<DownloadsData> | null = null;
  private inMemoryData: DownloadsData | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private pendingSaveTimeout: NodeJS.Timeout | null = null;
  private isClosed = false;

  constructor(options: DownloadStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    registerDownloadsStoreManifest();
  }

  public async initialize(): Promise<void> {
    if (this.handle || this.isClosed) return;

    this.handle = await this.storageFactory.openStore<DownloadsData>(
      this.profileContext,
      DOWNLOADS_STORE_KIND,
      CURRENT_DOWNLOADS_SCHEMA_VERSION
    );

    try {
      const loaded = await this.handle.read();
      if (loaded) {
        validateDownloadsData(loaded);
        this.inMemoryData = loaded;
      } else {
        this.inMemoryData = {
          version: CURRENT_DOWNLOADS_SCHEMA_VERSION,
          profileId: this.profileContext.id,
          downloads: {},
          updatedAt: Date.now(),
        };
        await this.handle.write(this.inMemoryData);
      }
    } catch {
      this.inMemoryData = {
        version: CURRENT_DOWNLOADS_SCHEMA_VERSION,
        profileId: this.profileContext.id,
        downloads: {},
        updatedAt: Date.now(),
      };
    }

    // Reconcile startup: any non-terminal downloads become interrupted
    let mutated = false;
    for (const id of Object.keys(this.inMemoryData.downloads)) {
      const item = this.inMemoryData.downloads[id];
      if (!isTerminalDownloadState(item.state)) {
        item.state = 'interrupted';
        item.paused = false;
        item.canResume = false;
        item.errorMessage = 'Download interrupted by application shutdown';
        mutated = true;
      }
    }

    if (mutated) {
      await this.saveImmediately();
    }
  }

  public async upsertDownload(item: DownloadItemRecord): Promise<void> {
    if (item.isPrivate || this.isClosed) {
      return; // Never persist private items
    }
    if (!this.inMemoryData) {
      await this.initialize();
    }

    // Clone and sanitize to ensure sensitive properties are omitted
    const sanitizedRecord: DownloadItemRecord = {
      id: item.id,
      profileId: this.profileContext.id,
      partition: this.profileContext.partition,
      isPrivate: false,
      url: item.url,
      origin: item.origin,
      filename: item.filename,
      savePath: item.savePath,
      mimeType: item.mimeType,
      totalBytes: item.totalBytes,
      receivedBytes: item.receivedBytes,
      state: item.state,
      dangerType: item.dangerType,
      dangerAccepted: item.dangerAccepted,
      startTime: item.startTime,
      endTime: item.endTime,
      lastProgressTime: item.lastProgressTime,
      estimatedSpeedBytesPerSec: item.estimatedSpeedBytesPerSec,
      paused: item.paused,
      canResume: item.canResume,
      errorMessage: item.errorMessage,
      fileAvailable: item.fileAvailable,
      retryOfId: item.retryOfId,
    };

    this.inMemoryData!.downloads[item.id] = sanitizedRecord;
    this.inMemoryData!.updatedAt = Date.now();
    this.scheduleSave();
  }

  public async removeDownload(id: string): Promise<boolean> {
    if (!this.inMemoryData) {
      await this.initialize();
    }
    if (this.inMemoryData!.downloads[id]) {
      delete this.inMemoryData!.downloads[id];
      this.inMemoryData!.updatedAt = Date.now();
      await this.saveImmediately();
      return true;
    }
    return false;
  }

  public async clearDownloads(): Promise<number> {
    if (!this.inMemoryData) {
      await this.initialize();
    }
    const count = Object.keys(this.inMemoryData!.downloads).length;
    this.inMemoryData!.downloads = {};
    this.inMemoryData!.updatedAt = Date.now();
    await this.saveImmediately();
    return count;
  }

  public getDownload(id: string): DownloadItemRecord | null {
    if (!this.inMemoryData?.downloads[id]) {
      return null;
    }
    const item = { ...this.inMemoryData.downloads[id] };
    const owned = this.attachOwnerPartition(item);
    if (!owned) return null;
    if (owned.state === 'completed' && owned.savePath) {
      owned.fileAvailable = fs.existsSync(owned.savePath);
    }
    return owned;
  }

  public queryDownloads(options: DownloadQueryOptions = {}): DownloadQueryResult {
    if (!this.inMemoryData) {
      return { items: [], totalCount: 0, hasMore: false };
    }

    const { search, state, limit = 50, offset = 0 } = options;
    let list = Object.values(this.inMemoryData.downloads)
      .map((item) => this.attachOwnerPartition(item))
      .filter((item): item is DownloadItemRecord => item !== null);

    // Filter by search query (filename or url)
    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (it) => it.filename.toLowerCase().includes(q) || it.url.toLowerCase().includes(q)
      );
    }

    // Filter by state
    if (state) {
      list = list.filter((it) => it.state === state);
    }

    // Sort newest first
    list.sort((a, b) => b.startTime - a.startTime);

    const totalCount = list.length;
    const paginated = list.slice(offset, offset + limit);

    // Check file availability lazily for returned items
    const enriched = paginated.map((item) => {
      const copy = { ...item };
      if (copy.state === 'completed' && copy.savePath) {
        copy.fileAvailable = fs.existsSync(copy.savePath);
      }
      return copy;
    });

    return {
      items: enriched,
      totalCount,
      hasMore: offset + limit < totalCount,
    };
  }

  /** Supplies the profile's known partition to legacy rows and rejects corrupted rows. */
  private attachOwnerPartition(item: DownloadItemRecord): DownloadItemRecord | null {
    if (!item || typeof item !== 'object' || item.isPrivate || item.profileId !== this.profileContext.id) return null;
    if (item.partition !== undefined && item.partition !== this.profileContext.partition) return null;
    return { ...item, partition: this.profileContext.partition, isPrivate: false };
  }

  private scheduleSave(): void {
    if (this.pendingSaveTimeout) return;
    this.pendingSaveTimeout = setTimeout(() => {
      this.pendingSaveTimeout = null;
      void this.saveImmediately();
    }, 200);
  }

  public async saveImmediately(): Promise<void> {
    if (this.pendingSaveTimeout) {
      clearTimeout(this.pendingSaveTimeout);
      this.pendingSaveTimeout = null;
    }
    if (!this.handle || !this.inMemoryData) return;

    const dataToSave = JSON.parse(JSON.stringify(this.inMemoryData)) as DownloadsData;
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await this.handle!.write(dataToSave);
      } catch (err) {
        console.error('[DownloadStore] Failed to write download history:', safeErrorNameForLog(err));
      }
    });
    await this.writeQueue;
  }

  public async close(): Promise<void> {
    this.isClosed = true;
    if (this.pendingSaveTimeout) {
      clearTimeout(this.pendingSaveTimeout);
      this.pendingSaveTimeout = null;
    }
    await this.saveImmediately();
  }
}
