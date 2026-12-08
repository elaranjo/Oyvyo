import type { ProfileContext } from '../profiles/schemas';
import { safeErrorNameForLog, sanitizeUrlForLog } from '../security/log_redaction';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import type { SessionRestoreProvider, SessionRestoreResult } from '../profiles/startup_coordinator';
import { SessionStore } from './session_store';
import { serializeSessionWindows, type WindowInput } from './session_serializer';
import { type ClosedTabRecord, type ClosedWindowRecord, type SerializableGroup, type SessionSnapshot } from './types';

export interface TabRestoreHandler {
  bindPrimaryWindow?: (context: ProfileContext, savedWindowId: string, targetWindowId: string) => void;
  openTab: (url: string, context: ProfileContext, activate?: boolean, options?: { attachmentConversationId?: string; reattachFiles?: boolean; reopening?: boolean; id?: string; title?: string; favicon?: string; pinned?: boolean; groupId?: string; muted?: boolean; windowId?: string; closingPolicy?: 'new-tab' | 'close-window' }) => Promise<string | null> | string | null;
  restoreGroup?: (group: SerializableGroup, context: ProfileContext, windowId: string) => Promise<boolean> | boolean;
  clearTabs?: (context: ProfileContext) => void;
}

export interface SessionCoordinatorOptions {
  storageFactory: ProfileStorageFactory;
  persistence?: {
    read: (profileId: string, kind: 'session' | 'recently_closed') => Promise<{ schemaVersion: number; data: unknown } | null>;
    write: (profileId: string, kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown) => Promise<void>;
  };
  tabRestoreHandler?: TabRestoreHandler;
  debounceMs?: number;
}

export type WindowProvider = (profileId: string) => Promise<WindowInput[]> | WindowInput[];

export class SessionCoordinator implements SessionRestoreProvider {
  private storageFactory: ProfileStorageFactory;
  private persistence?: SessionCoordinatorOptions['persistence'];
  private tabRestoreHandler?: TabRestoreHandler;
  private debounceMs: number;
  private windowProvider?: WindowProvider;
  private stores = new Map<string, SessionStore>();
  private openingStores = new Map<string, Promise<SessionStore>>();
  private recentOperations = new Map<string, Promise<void>>();
  private createdClosedTabs = new Map<string, string>();
  private restoringProfiles = new Map<string, number>();
  private saveOperations = new Map<string, Promise<void>>();
  private profileContexts = new Map<string, ProfileContext>();
  private debouncedSaveTimers = new Map<string, NodeJS.Timeout>();
  private pendingSaveOperations = new Map<string, () => Promise<void>>();

  constructor(options: SessionCoordinatorOptions) {
    this.storageFactory = options.storageFactory;
    this.persistence = options.persistence;
    this.tabRestoreHandler = options.tabRestoreHandler;
    this.debounceMs = options.debounceMs ?? 300;
  }

  public setTabRestoreHandler(handler: TabRestoreHandler): void {
    this.tabRestoreHandler = handler;
  }

  public registerWindowProvider(provider: WindowProvider): void {
    this.windowProvider = provider;
  }

  public async initializeForProfile(context: ProfileContext): Promise<SessionStore> {
    return this.getStoreForProfile(context);
  }

  public async getStoreForProfile(contextOrId: ProfileContext | string): Promise<SessionStore> {
    const profileId = typeof contextOrId === 'string' ? contextOrId : contextOrId.id;
    const opening = this.openingStores.get(profileId);
    if (opening) return opening;
    let store = this.stores.get(profileId);
    if (!store) {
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
      this.profileContexts.set(profileId, context);
      store = new SessionStore({
        storageFactory: this.storageFactory,
        profileContext: context,
        persistence: this.persistence,
      });
      const newStore = store;
      const initialized = newStore.initialize().then(() => {
        this.stores.set(profileId, newStore);
        return newStore;
      }).finally(() => this.openingStores.delete(profileId));
      this.openingStores.set(profileId, initialized);
      return initialized;
    }
    return store;
  }

  /**
   * Schedules a debounced snapshot save for a profile.
   */
  public notifyTabsChanged(context: ProfileContext, windows: WindowInput[]): void {
    this.profileContexts.set(context.id, context);
    this.scheduleSave(context.id, async () => {
      const store = await this.getStoreForProfile(context);
      await store.saveSnapshot(serializeSessionWindows(windows), false);
    });
  }

  /**
   * Triggered by dirty events when windows can be pulled from registered windowProvider.
   */
  public notifySessionChanged(profileId: string): void {
    this.scheduleSave(profileId, async () => {
      if (!this.windowProvider) return;
      const windows = await this.windowProvider(profileId);
      const store = await this.getStoreForProfile(profileId);
      await store.saveSnapshot(serializeSessionWindows(windows), false);
    });
  }

  private scheduleSave(profileId: string, operation: () => Promise<void>): void {
    if (this.restoringProfiles.has(profileId)) return;
    this.pendingSaveOperations.set(profileId, operation);
    const existing = this.debouncedSaveTimers.get(profileId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => { void this.flushProfileSave(profileId).catch(() => undefined); }, this.debounceMs);
    this.debouncedSaveTimers.set(profileId, timer);
  }

  private async enqueueSave(profileId: string, operation: () => Promise<void>): Promise<void> {
    const previous = this.saveOperations.get(profileId);
    const next = (previous ?? Promise.resolve()).catch(() => {}).then(operation);
    this.saveOperations.set(profileId, next);
    try {
      await next;
    } finally {
      if (this.saveOperations.get(profileId) === next) this.saveOperations.delete(profileId);
    }
  }

  private async flushProfileSave(profileId: string): Promise<void> {
    const timer = this.debouncedSaveTimers.get(profileId);
    if (timer) clearTimeout(timer);
    this.debouncedSaveTimers.delete(profileId);
    const operation = this.pendingSaveOperations.get(profileId);
    if (!operation) return this.saveOperations.get(profileId);
    this.pendingSaveOperations.delete(profileId);
    try {
      await this.enqueueSave(profileId, operation);
    } catch (err) {
      console.warn('[SessionCoordinator] Failed to save debounced snapshot:', safeErrorNameForLog(err));
      throw err;
    }
  }

  public async flushPendingSaves(): Promise<void> {
    await Promise.all(Array.from(new Set([...this.pendingSaveOperations.keys(), ...this.saveOperations.keys()])).map((profileId) => this.flushProfileSave(profileId)));
  }

  /**
   * Immediately flushes and marks clean shutdown for all or specific profiles.
   */
  public async handleCleanShutdown(context: ProfileContext, windows: WindowInput[]): Promise<void> {
    await this.saveSnapshotNow(context, windows, true);
  }

  public async saveSnapshotNow(context: ProfileContext, windows: WindowInput[], cleanExit = false): Promise<void> {
    this.profileContexts.set(context.id, context);
    const timer = this.debouncedSaveTimers.get(context.id);
    if (timer) clearTimeout(timer);
    this.debouncedSaveTimers.delete(context.id);
    this.pendingSaveOperations.delete(context.id);
    if (this.restoringProfiles.has(context.id)) return;
    await this.enqueueSave(context.id, async () => {
      const store = await this.getStoreForProfile(context);
      await store.saveSnapshot(serializeSessionWindows(windows), cleanExit);
    });
  }

  public async markAllProfilesClean(): Promise<void> {
    for (const [profileId, context] of this.profileContexts) {
      if (context.partition.startsWith('private:') || this.restoringProfiles.has(profileId)) continue;
      const store = await this.getStoreForProfile(context);
      const snapshot = await store.getLatestSnapshot();
      if (snapshot) await store.saveSnapshot(snapshot.windows, true);
      this.profileContexts.set(profileId, context);
    }
  }

  public async getRecoverableCrashSession(profileId: string): Promise<SessionSnapshot | null> {
    const store = await this.getStoreForProfile(profileId);
    if (await store.isCrashRecoverable()) {
      return store.getRecoverableSnapshot() || (await store.getLatestSnapshot());
    }
    return null;
  }

  public async discardCrashSession(profileId: string): Promise<void> {
    const store = await this.getStoreForProfile(profileId);
    await store.discardCrashSnapshot();
  }

  /**
   * Implements SessionRestoreProvider interface for StartupCoordinator.
   */
  public async withProtectedSnapshot<T>(profileId: string, operation: () => Promise<T>): Promise<T> {
    this.restoringProfiles.set(profileId, (this.restoringProfiles.get(profileId) ?? 0) + 1);
    const timer = this.debouncedSaveTimers.get(profileId);
    if (timer) clearTimeout(timer);
    this.debouncedSaveTimers.delete(profileId);
    this.pendingSaveOperations.delete(profileId);
    try {
      await this.saveOperations.get(profileId);
      return await operation();
    } finally {
      const remaining = this.restoringProfiles.get(profileId)! - 1;
      if (remaining) this.restoringProfiles.set(profileId, remaining);
      else this.restoringProfiles.delete(profileId);
    }
  }

  public restoreSession(context: ProfileContext, isCallerCurrent = () => true, primaryWindowId?: string): Promise<SessionRestoreResult> {
    return this.withProtectedSnapshot(context.id, () => this.restoreTabs(context, isCallerCurrent, primaryWindowId, false));
  }

  public restorePinnedTabs(context: ProfileContext, isCallerCurrent = () => true, primaryWindowId?: string): Promise<SessionRestoreResult> {
    return this.withProtectedSnapshot(context.id, () => this.restoreTabs(context, isCallerCurrent, primaryWindowId, true));
  }

  private async restoreTabs(context: ProfileContext, isCallerCurrent: () => boolean, primaryWindowId: string | undefined, pinnedOnly: boolean): Promise<SessionRestoreResult> {
    try {
      const store = await this.getStoreForProfile(context);
      if (!isCallerCurrent()) return { success: false, restoredCount: 0, error: 'UNAUTHORIZED_CONTEXT' };
      const snapshot = await store.getLatestSnapshot();
      if (!isCallerCurrent()) return { success: false, restoredCount: 0, error: 'UNAUTHORIZED_CONTEXT' };

      if (!snapshot || snapshot.windows.length === 0) {
        return { success: false, restoredCount: 0, error: 'No previous session found' };
      }

      // A crash half-way through replay must offer the original complete session.
      if (!pinnedOnly && snapshot.cleanExit) await store.saveSnapshot(snapshot.windows, false);
      let restoredCount = 0;
      if (this.tabRestoreHandler) {
        if (primaryWindowId) this.tabRestoreHandler.bindPrimaryWindow?.(context, snapshot.windows[0].id, primaryWindowId);
        for (const win of snapshot.windows) {
          if (!isCallerCurrent()) break;
          if (!pinnedOnly && this.tabRestoreHandler.restoreGroup) {
            for (const group of win.groups ?? []) {
              if (!isCallerCurrent()) break;
              try { await this.tabRestoreHandler.restoreGroup(group, context, win.id); } catch { /* keep valid tabs restorable */ }
            }
          }
          const tabs = pinnedOnly ? win.tabs.filter(tab => tab.pinned) : win.tabs;
          const savedActiveId = win.tabs[win.activeTabIndex]?.id;
          const activeId = tabs.find(tab => tab.id === savedActiveId)?.id ?? tabs[0]?.id;
          for (const tab of tabs) {
            if (!isCallerCurrent()) break;
            const isTargetActive = tab.id === activeId;
            try {
              const res = await this.tabRestoreHandler.openTab(tab.url, context, isTargetActive, {
                ...(tab.attachmentConversationId ? {attachmentConversationId:tab.attachmentConversationId} : {}),
                ...(tab.reattachFiles ? {reattachFiles:true} : {}),
                id: tab.id,
                title: tab.title,
                favicon: tab.favicon,
                pinned: tab.pinned,
                groupId: tab.groupId,
                muted: tab.muted,
                windowId: win.id,
                closingPolicy: win.closingPolicy,
              });
              if (res) restoredCount++;
            } catch (tabErr) {
              console.warn(
                `[SessionCoordinator] Failed restoring tab ${sanitizeUrlForLog(tab.url, { privateContext: context.partition.startsWith('private:') })}:`,
                safeErrorNameForLog(tabErr),
              );
            }
          }
        }
      }

      if (!isCallerCurrent()) return { success: false, restoredCount, error: 'UNAUTHORIZED_CONTEXT' };

      return {
        success: restoredCount > 0,
        restoredCount,
      };
    } catch (err: any) {
      return {
        success: false,
        restoredCount: 0,
        error: err?.message || String(err),
      };
    }
  }

  /**
   * Records a closed tab for reopening.
   */
  private runRecentOperation<T>(context: ProfileContext, operation: (store: SessionStore) => Promise<T>): Promise<T> {
    const previous = this.recentOperations.get(context.id) ?? Promise.resolve();
    const result = previous.then(async () => operation(await this.getStoreForProfile(context)));
    const settled = result.then(() => {}, () => {});
    this.recentOperations.set(context.id, settled);
    void settled.then(() => {
      if (this.recentOperations.get(context.id) === settled) this.recentOperations.delete(context.id);
    });
    return result;
  }

  public async clearRecentlyClosed(context: ProfileContext): Promise<void> {
    await this.runRecentOperation(context, async store => {
      const entries = store.getRecentlyClosedTabs();
      await store.clearRecentlyClosed();
      for (const entry of entries) this.createdClosedTabs.delete(entry.id);
    });
  }

  public async recordClosedTab(context: ProfileContext, tab: { url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; windowId?: string; muted?: boolean }): Promise<ClosedTabRecord | null> {
    return this.runRecentOperation(context, store => store.recordClosedTab(tab));
  }

  /**
   * Reopens the most recently closed tab into the profile.
   */
  public async reopenClosedTab(context: ProfileContext): Promise<ClosedTabRecord | null> {
    return (await this.openRecentlyClosedTab(context))?.record ?? null;
  }

  public async openRecentlyClosedTab(context: ProfileContext, windowId?: string, current = () => true) {
    if (context.partition.startsWith('private:')) return null;
    return this.runRecentOperation(context, async store => {
      const record = store.getRecentlyClosedTabs().find(entry => !windowId || entry.windowId === windowId);
      if (!record || !this.tabRestoreHandler || !current()) return null;
      // A failed acknowledgement must retry consumption without creating another view.
      const tabId = this.createdClosedTabs.get(record.id) ?? await this.tabRestoreHandler.openTab(
        record.url, context, true, { ...record, reopening: true },
      );
      if (!tabId) return null;
      this.createdClosedTabs.set(record.id, tabId);
      await store.removeClosedTab(record.id);
      this.createdClosedTabs.delete(record.id);
      return { record, tabId };
    });
  }

  public async recordClosedWindow(context: ProfileContext, window: { id: string; tabs: Array<{ url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; muted?: boolean }>; activeTabIndex: number }): Promise<ClosedWindowRecord | null> {
    return this.runRecentOperation(context, store => store.recordClosedWindow(window));
  }

  public async getRecentlyClosedWindows(context: ProfileContext): Promise<ClosedWindowRecord[]> {
    const store = await this.getStoreForProfile(context);
    return store.getRecentlyClosedWindows();
  }

  public async reopenRecentlyClosedWindow(context: ProfileContext): Promise<ClosedWindowRecord | null> {
    const store = await this.getStoreForProfile(context);
    const window = await store.popRecentlyClosedWindow();
    if (window && this.tabRestoreHandler) {
      for (let index = 0; index < window.tabs.length; index += 1) {
        const tab = window.tabs[index];
        await this.tabRestoreHandler.openTab(tab.url, context, index === window.activeTabIndex, {
          id: tab.id,
          title: tab.title,
          favicon: tab.favicon,
          pinned: tab.pinned,
          groupId: tab.groupId,
          muted: tab.muted,
          windowId: window.id,
        });
      }
    }
    return window;
  }

  public async getRecentlyClosedTabs(context: ProfileContext): Promise<ClosedTabRecord[]> {
    return this.runRecentOperation(context, async store => store.getRecentlyClosedTabs());
  }

  public async closeAll(): Promise<void> {
    await Promise.all(this.recentOperations.values());
    await this.flushPendingSaves();
    for (const timer of this.debouncedSaveTimers.values()) {
      clearTimeout(timer);
    }
    this.debouncedSaveTimers.clear();
    this.pendingSaveOperations.clear();
    for (const store of this.stores.values()) {
      store.close();
    }
    this.stores.clear();
  }

  public async close(): Promise<void> {
    await this.closeAll();
  }
}
