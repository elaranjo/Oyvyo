import type { ProfileContext } from '../profiles/schemas';
import { safeErrorNameForLog, sanitizeUrlForLog } from '../security/log_redaction';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import type { SessionRestoreProvider, SessionRestoreResult } from '../profiles/startup_coordinator';
import { SessionStore } from './session_store';
import { serializeSessionWindows, type WindowInput } from './session_serializer';
import { type ClosedTabRecord, type ClosedWindowRecord, type SerializableGroup, type SessionSnapshot } from './types';

export interface TabRestoreHandler {
  bindPrimaryWindow?: (context: ProfileContext, savedWindowId: string, targetWindowId: string) => void;
  openTab: (url: string, context: ProfileContext, activate?: boolean, options?: { attachmentConversationId?: string; reattachFiles?: boolean; id?: string; title?: string; favicon?: string; pinned?: boolean; groupId?: string; muted?: boolean; windowId?: string; closingPolicy?: 'new-tab' | 'close-window' }) => Promise<string | null> | string | null;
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
      await store.initialize();
      this.stores.set(profileId, store);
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
    this.pendingSaveOperations.set(profileId, operation);
    const existing = this.debouncedSaveTimers.get(profileId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => { void this.flushProfileSave(profileId).catch(() => undefined); }, this.debounceMs);
    this.debouncedSaveTimers.set(profileId, timer);
  }

  private async flushProfileSave(profileId: string): Promise<void> {
    const timer = this.debouncedSaveTimers.get(profileId);
    if (timer) clearTimeout(timer);
    this.debouncedSaveTimers.delete(profileId);
    const operation = this.pendingSaveOperations.get(profileId);
    if (!operation) return;
    this.pendingSaveOperations.delete(profileId);
    try {
      await operation();
    } catch (err) {
      console.warn('[SessionCoordinator] Failed to save debounced snapshot:', safeErrorNameForLog(err));
      throw err;
    }
  }

  public async flushPendingSaves(): Promise<void> {
    await Promise.all([...this.pendingSaveOperations.keys()].map((profileId) => this.flushProfileSave(profileId)));
  }

  /**
   * Immediately flushes and marks clean shutdown for all or specific profiles.
   */
  public async handleCleanShutdown(context: ProfileContext, windows: WindowInput[]): Promise<void> {
    const existing = this.debouncedSaveTimers.get(context.id);
    if (existing) {
      clearTimeout(existing);
      this.debouncedSaveTimers.delete(context.id);
    }
    this.pendingSaveOperations.delete(context.id);

    try {
      const store = await this.getStoreForProfile(context);
      const serialized = serializeSessionWindows(windows);
      await store.saveSnapshot(serialized, true);
    } catch (err) {
      console.warn('[SessionCoordinator] Failed to write clean shutdown snapshot:', safeErrorNameForLog(err));
      throw err;
    }
  }

  public async saveSnapshotNow(context: ProfileContext, windows: WindowInput[]): Promise<void> {
    this.profileContexts.set(context.id, context);
    const timer = this.debouncedSaveTimers.get(context.id);
    if (timer) clearTimeout(timer);
    this.debouncedSaveTimers.delete(context.id);
    this.pendingSaveOperations.delete(context.id);
    const store = await this.getStoreForProfile(context);
    await store.saveSnapshot(serializeSessionWindows(windows), false);
  }

  public async markAllProfilesClean(): Promise<void> {
    for (const [profileId, context] of this.profileContexts) {
      if (context.partition.startsWith('private:')) continue;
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
  public restoreSession(context: ProfileContext, isCallerCurrent = () => true, primaryWindowId?: string): Promise<SessionRestoreResult> {
    return this.restoreTabs(context, isCallerCurrent, primaryWindowId, false);
  }

  public restorePinnedTabs(context: ProfileContext, isCallerCurrent = () => true, primaryWindowId?: string): Promise<SessionRestoreResult> {
    return this.restoreTabs(context, isCallerCurrent, primaryWindowId, true);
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
  public async recordClosedTab(context: ProfileContext, tab: { url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; windowId?: string; muted?: boolean }): Promise<ClosedTabRecord | null> {
    const store = await this.getStoreForProfile(context);
    return await store.recordClosedTab(tab);
  }

  /**
   * Reopens the most recently closed tab into the profile.
   */
  public async reopenClosedTab(context: ProfileContext): Promise<ClosedTabRecord | null> {
    const store = await this.getStoreForProfile(context);
    const popped = await store.popRecentlyClosedTab();
    if (popped && this.tabRestoreHandler) {
      await this.tabRestoreHandler.openTab(popped.url, context, true, {
        id: popped.id,
        title: popped.title,
        favicon: popped.favicon,
        pinned: popped.pinned,
        groupId: popped.groupId,
        muted: popped.muted,
        windowId: popped.windowId,
      });
    }
    return popped;
  }

  public async recordClosedWindow(context: ProfileContext, window: { id: string; tabs: Array<{ url: string; title: string; favicon?: string; partition?: string; pinned?: boolean; groupId?: string; muted?: boolean }>; activeTabIndex: number }): Promise<ClosedWindowRecord | null> {
    const store = await this.getStoreForProfile(context);
    return store.recordClosedWindow(window);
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
    const store = await this.getStoreForProfile(context);
    return store.getRecentlyClosedTabs();
  }

  public async closeAll(): Promise<void> {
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
