import type { WebContents } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { HistoryStore } from './history_store';
import {
  type HistoryQueryOptions,
  type HistoryQueryResult,
  type HistoryRetentionConfig,
  type HistoryTransitionType,
  type HistoryVisitRecord,
} from './types';
import { isEligibleForHistory } from './url_sanitizer';

export interface HistoryServiceOptions {
  storageFactory: ProfileStorageFactory;
  retentionConfig?: HistoryRetentionConfig;
  persistence?: {
    read: (profileId: string, kind: 'history') => Promise<{ schemaVersion: number; data: unknown } | null>;
    write: (profileId: string, kind: 'history', schemaVersion: number, data: unknown) => Promise<void>;
  };
}

export class HistoryService {
  private storageFactory: ProfileStorageFactory;
  private retentionConfig?: HistoryRetentionConfig;
  private persistence?: HistoryServiceOptions['persistence'];
  private stores = new Map<string, HistoryStore>();
  private storeInitializations = new Map<string, Promise<HistoryStore>>();

  constructor(options: HistoryServiceOptions) {
    this.storageFactory = options.storageFactory;
    this.retentionConfig = options.retentionConfig;
    this.persistence = options.persistence;
  }

  public async initializeForProfile(context: ProfileContext): Promise<HistoryStore> {
    return this.getStoreForProfile(context);
  }

  public async getStoreForProfile(contextOrId: ProfileContext | string): Promise<HistoryStore> {
    const profileId = typeof contextOrId === 'string' ? contextOrId : contextOrId.id;
    const existing = this.stores.get(profileId);
    if (existing) return existing;

    let initialization = this.storeInitializations.get(profileId);
    if (!initialization) {
      const context: ProfileContext =
        typeof contextOrId === 'object'
          ? contextOrId
          : {
              id: profileId,
              name: profileId,
              partition: `persist:${profileId}`,
              isDefault: false,
              status: 'active',
            };
      const store = new HistoryStore({
        storageFactory: this.storageFactory,
        profileContext: context,
        retentionConfig: this.retentionConfig,
        persistence: this.persistence,
      });
      initialization = store.initialize().then(() => {
        this.stores.set(profileId, store);
        return store;
      }).catch(async error => {
        // Initialization can fail after opening the profile/index handles.
        // Do not retain them while allowing a later attempt to start.
        await store.close().catch(() => {});
        throw error;
      });
      this.storeInitializations.set(profileId, initialization);
    }

    try {
      return await initialization;
    } finally {
      if (this.storeInitializations.get(profileId) === initialization) {
        this.storeInitializations.delete(profileId);
      }
    }
  }

  public async onNavigationCommitted(
    context: ProfileContext,
    url: string,
    title?: string,
    transition?: HistoryTransitionType,
    httpStatusCode?: number
  ): Promise<HistoryVisitRecord | null> {
    if (httpStatusCode && (httpStatusCode < 200 || httpStatusCode >= 400)) {
      return null;
    }
    return this.handleNavigation({
      context,
      url,
      isMainFrame: true,
      title,
      transition,
    });
  }

  public async onTitleUpdated(
    context: ProfileContext,
    url: string,
    title: string
  ): Promise<boolean> {
    return this.handleTitleUpdate({
      context,
      url,
      title,
    });
  }

  /**
   * Records a navigation committed on the main frame.
   * Derives ProfileContext securely from the WebContents or window.
   */
  public async handleNavigation(params: {
    webContents?: WebContents;
    context?: ProfileContext;
    url: string;
    isMainFrame: boolean;
    transition?: HistoryTransitionType;
    title?: string;
    favicon?: string;
  }): Promise<HistoryVisitRecord | null> {
    if (!params.isMainFrame) {
      return null;
    }

    const context = params.context || (params.webContents ? windowContextRegistry.getContextForSender(params.webContents) : null);
    if (!context) {
      return null;
    }

    if (!isEligibleForHistory(params.url, context.partition)) {
      return null;
    }

    const store = await this.getStoreForProfile(context);
    return await store.recordVisit({
      url: params.url,
      title: params.title,
      transition: params.transition || 'link',
      favicon: params.favicon,
    });
  }

  /**
   * Updates title for the current visit or last navigation on that URL.
   */
  public async handleTitleUpdate(params: {
    webContents?: WebContents;
    context?: ProfileContext;
    url: string;
    title: string;
    favicon?: string;
  }): Promise<boolean> {
    const context = params.context || (params.webContents ? windowContextRegistry.getContextForSender(params.webContents) : null);
    if (!context) return false;

    if (!isEligibleForHistory(params.url, context.partition)) {
      return false;
    }

    const store = await this.getStoreForProfile(context);
    return await store.updateVisitMetadata(params.url, {
      title: params.title,
      favicon: params.favicon,
    });
  }

  public async queryHistory(context: ProfileContext, options: HistoryQueryOptions = {}): Promise<HistoryQueryResult> {
    const store = await this.getStoreForProfile(context);
    return store.query(options);
  }

  public async deleteVisit(context: ProfileContext, urlOrId: string): Promise<boolean> {
    const store = await this.getStoreForProfile(context);
    return await store.deleteVisit(urlOrId);
  }

  public async deleteRange(context: ProfileContext, startTime: number, endTime: number): Promise<{ deletedCount: number }> {
    const store = await this.getStoreForProfile(context);
    const deletedCount = await store.deleteRange(startTime, endTime);
    return { deletedCount };
  }

  public async clearAllHistory(context: ProfileContext): Promise<{ clearedCount: number }> {
    const store = await this.getStoreForProfile(context);
    return await store.clearAll();
  }

  public async pruneHistory(context: ProfileContext): Promise<{ prunedCount: number }> {
    const store = await this.getStoreForProfile(context);
    return await store.prune();
  }

  public async importHistory(
    context: ProfileContext,
    items: Array<{ url: string; title?: string; visitCount?: number; lastVisitTime?: number }>
  ) {
    const store = await this.getStoreForProfile(context);
    return await store.importBatch(items);
  }

  public async closeAll(): Promise<void> {
    await Promise.all([...this.stores.values()].map((store) => store.close()));
    this.stores.clear();
  }

  public async close(): Promise<void> {
    await this.closeAll();
  }
}
