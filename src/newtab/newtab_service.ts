import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import type { HistoryService } from '../history/history_service';
import { safeErrorNameForLog } from '../security/log_redaction';
import { NewTabStore } from './newtab_store';
import type {
  NewTabPagePayload,
  NewTabPreferences,
  NewTabRecentVisit,
  NewTabShortcut,
} from './types';

export interface NewTabServiceOptions {
  storageFactory: ProfileStorageFactory;
  historyService?: HistoryService | null;
  getSearchEngineInfo?: (context: ProfileContext) => Promise<{ name: string; searchUrl: string }>;
}

export class NewTabService {
  private storageFactory: ProfileStorageFactory;
  private historyService?: HistoryService | null;
  private getSearchEngineInfo?: (context: ProfileContext) => Promise<{ name: string; searchUrl: string }>;
  private stores = new Map<string, NewTabStore>();

  constructor(options: NewTabServiceOptions) {
    this.storageFactory = options.storageFactory;
    this.historyService = options.historyService;
    this.getSearchEngineInfo = options.getSearchEngineInfo;
  }

  public async getStoreForContext(context: ProfileContext): Promise<NewTabStore> {
    let store = this.stores.get(context.id);
    if (!store) {
      store = new NewTabStore({
        storageFactory: this.storageFactory,
        profileContext: context,
      });
      await store.initialize();
      this.stores.set(context.id, store);
    }
    return store;
  }

  public async getPagePayload(context: ProfileContext): Promise<NewTabPagePayload> {
    const store = await this.getStoreForContext(context);
    const data = store.getData();

    const recentVisits: NewTabRecentVisit[] = [];
    const privateContext = Boolean(
      context.partition?.startsWith('private:') || context.partition?.startsWith('transient:') || context.partition?.includes('persist:private')
    );
    if (!privateContext && data.preferences.showRecent && this.historyService) {
      try {
        const queryRes = await this.historyService.queryHistory(context, { limit: 12 });
        const seen = new Set<string>();
        for (const item of queryRes.items) {
          if (!seen.has(item.url) && !item.url.startsWith('oyvyo://')) {
            seen.add(item.url);
            recentVisits.push({
              title: item.title || item.url,
              url: item.url,
              favicon: item.favicon,
              lastVisitTime: item.lastVisitTime,
            });
            if (recentVisits.length >= 8) break;
          }
        }
      } catch (err) {
        console.warn('[NewTabService] Failed to load recent visits from history:', safeErrorNameForLog(err));
      }
    }

    let searchEngineName = 'Google';
    let searchUrlTemplate: string | undefined;
    if (this.getSearchEngineInfo) {
      try {
        const info = await this.getSearchEngineInfo(context);
        searchEngineName = info.name;
        searchUrlTemplate = info.searchUrl;
      } catch {
        // default fallback
      }
    }

    return {
      shortcuts: data.shortcuts,
      preferences: data.preferences,
      recentVisits,
      searchEngineName,
      searchUrlTemplate,
    };
  }

  public async addShortcut(
    context: ProfileContext,
    shortcut: { title: string; url: string; bookmarkId?: string; favicon?: string },
    isCurrent: () => boolean = () => true
  ): Promise<NewTabShortcut> {
    const store = await this.getStoreForContext(context);
    return store.addShortcut(shortcut, isCurrent);
  }

  public async removeShortcut(context: ProfileContext, id: string, isCurrent: () => boolean = () => true): Promise<boolean> {
    const store = await this.getStoreForContext(context);
    return store.removeShortcut(id, isCurrent);
  }

  public async reorderShortcuts(context: ProfileContext, ids: string[], isCurrent: () => boolean = () => true): Promise<boolean> {
    const store = await this.getStoreForContext(context);
    return store.reorderShortcuts(ids, isCurrent);
  }

  public async updatePreferences(
    context: ProfileContext,
    prefs: Partial<NewTabPreferences>,
    isCurrent: () => boolean = () => true
  ): Promise<NewTabPreferences> {
    const store = await this.getStoreForContext(context);
    return store.updatePreferences(prefs, isCurrent);
  }

  public closeAll(): void {
    for (const store of this.stores.values()) {
      store.close();
    }
    this.stores.clear();
  }
}
