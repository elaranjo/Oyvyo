import type { TaskWindowCloseCoordinator } from '../../main/tabs';
import { BrowserWindow, type Session, type WebContents } from 'electron';
import { SitePermissionStore } from '../../permissions/permission_store';
import { createSecureBrowserWindowOptions } from '../web_content_config';

export type DownloadClosureChoice = 'cancel' | 'continue';

export interface PrivateDownloadItem {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
}

export interface PrivateCoordinatorOptions {
  permissionStore?: SitePermissionStore;
  onPromptDownloadClosure?: (activeCount: number, profileId: string) => Promise<DownloadClosureChoice>;
  closePrivateTabs?: (profileId: string, partition: string, windowId?: string, taskClose?: TaskWindowCloseCoordinator) => Promise<boolean | void> | boolean | void;
  getActivePrivateDownloadsCount?: (partition: string) => number;
  resolveSession?: (partition: string) => Session | undefined;
  unregisterSession?: (partition: string, browserSession: Session) => void;
}

interface PrivateProfileSession {
  sessionId: string;
  activeWindows: Set<BrowserWindow>;
  pendingShellWebContents: Set<WebContents>;
  activeDownloads: Map<string, PrivateDownloadItem>;
  transientHost: boolean;
  closing: boolean;
  tabsClosed: boolean;
}

export class PrivateWindowCoordinator {
  private pendingTeardowns = new Map<string, Promise<void>>();
  private profileSessions = new Map<string, PrivateProfileSession>();
  private windowProfiles = new Map<BrowserWindow, string>();
  private permissionStore?: SitePermissionStore;
  private onPromptDownloadClosure?: (activeCount: number, profileId: string) => Promise<DownloadClosureChoice>;
  private closePrivateTabs?: (profileId: string, partition: string, windowId?: string, taskClose?: TaskWindowCloseCoordinator) => Promise<boolean | void> | boolean | void;
  private getActivePrivateDownloadsCount?: (partition: string) => number;
  private resolveSession?: (partition: string) => Session | undefined;
  private unregisterSession?: (partition: string, browserSession: Session) => void;
  private beforeSessionRelease?: (profileId: string, partition: string) => Promise<void>;
  private beginTaskWindowClose?: (win: BrowserWindow) => TaskWindowCloseCoordinator | undefined;
  private readonly authorizedWindowCloses = new WeakSet<BrowserWindow>();
  private readonly pendingWindowCloses = new WeakSet<BrowserWindow>();

  constructor(options: PrivateCoordinatorOptions = {}) {
    this.permissionStore = options.permissionStore;
    this.onPromptDownloadClosure = options.onPromptDownloadClosure;
    this.closePrivateTabs = options.closePrivateTabs;
    this.getActivePrivateDownloadsCount = options.getActivePrivateDownloadsCount;
    this.resolveSession = options.resolveSession;
    this.unregisterSession = options.unregisterSession;
  }

  public setBeforeSessionReleaseHandler(handler: (profileId: string, partition: string) => Promise<void>): void {
    this.beforeSessionRelease = handler;
  }

  public setPermissionStore(store: SitePermissionStore): void {
    this.permissionStore = store;
  }

  public setDownloadClosureHandler(handler: (activeCount: number, profileId: string) => Promise<DownloadClosureChoice>): void {
    this.onPromptDownloadClosure = handler;
  }

  public setPrivateTabsCleanupHandler(handler: (profileId: string, partition: string, windowId?: string, taskClose?: TaskWindowCloseCoordinator) => Promise<boolean | void> | boolean | void): void {
    this.closePrivateTabs = handler;
  }

  public setTaskWindowCloseHandler(handler: (win: BrowserWindow) => TaskWindowCloseCoordinator | undefined): void {
    this.beginTaskWindowClose = handler;
  }

  public setActivePrivateDownloadsCountProvider(provider: (partition: string) => number): void {
    this.getActivePrivateDownloadsCount = provider;
  }

  public getProfileIdForPartition(partition: string): string | undefined {
    for (const [profileId, state] of this.profileSessions) {
      if (`private:${state.sessionId}` === partition) return profileId;
    }
    return undefined;
  }

  public finishTransientHost(profileId: string): void {
    const state = this.profileSessions.get(profileId);
    if (!state?.transientHost || state.activeWindows.size > 0 || state.pendingShellWebContents.size > 0) return;
    const partition = `private:${state.sessionId}`;
    const activeCount = Math.max(
      this.getActivePrivateDownloadsCount?.(partition) ?? 0,
      this.getActiveDownloadsCount(profileId),
    );
    if (activeCount > 0) return;
    state.transientHost = false;
    void this.teardownPrivateSession(profileId);
  }

  public setSessionRegistry(
    resolveSession: (partition: string) => Session | undefined,
    unregisterSession?: (partition: string, browserSession: Session) => void,
  ): void {
    this.resolveSession = resolveSession;
    this.unregisterSession = unregisterSession;
  }

  public getActiveWindowCount(profileId?: string): number {
    if (profileId !== undefined) return this.profileSessions.get(profileId)?.activeWindows.size ?? 0;
    return [...this.profileSessions.values()].reduce((count, state) => count + state.activeWindows.size, 0);
  }

  public isTransientHostActive(profileId = 'default'): boolean {
    return this.profileSessions.get(profileId)?.transientHost ?? false;
  }

  public getCurrentPartition(profileId = 'default'): string | null {
    const state = this.profileSessions.get(profileId);
    return state ? `private:${state.sessionId}` : null;
  }

  public getOrCreatePrivatePartition(profileId = 'default'): string {
    let state = this.profileSessions.get(profileId);
    if (state?.closing) throw new Error('[PrivateWindowCoordinator] Private session teardown is still in progress.');
    if (state?.transientHost) throw new Error('[PrivateWindowCoordinator] A private download host is still closing for this profile.');
    if (!state) {
      state = {
        sessionId: `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        activeWindows: new Set(),
        pendingShellWebContents: new Set(),
        activeDownloads: new Map(),
        transientHost: false,
        closing: false,
        tabsClosed: false,
      };
      this.profileSessions.set(profileId, state);
    }
    return `private:${state.sessionId}`;
  }

  public isPrivatePartition(partition: string): boolean {
    return [...this.profileSessions.values()].some((state) => `private:${state.sessionId}` === partition);
  }

  public getPrivateSession(profileId = 'default'): Session | null {
    const partition = this.getCurrentPartition(profileId);
    if (!partition) return null;
    return this.resolveSession?.(partition) ?? null;
  }

  public getPrivateSessionForPartition(partition: string): Session | null {
    if (!this.isPrivatePartition(partition)) return null;
    return this.resolveSession?.(partition) ?? null;
  }

  /**
   * Creates and registers a new private browser window backed by the ephemeral private partition.
   */
  public createPrivateWindow(preloadPath?: string, profileId = 'default', onCloseRefused?: () => void): BrowserWindow {
    const partition = this.getOrCreatePrivatePartition(profileId);
    if (!this.getPrivateSession(profileId)) {
      throw new Error('[PrivateWindowCoordinator] Private session policies must be registered before creating a window.');
    }

    const win = new BrowserWindow(
      createSecureBrowserWindowOptions('private_window', {
        width: 1200,
        height: 800,
        title: 'Oyvyo (Navegação Privada)',
        webPreferences: {
          partition,
          preload: preloadPath,
        },
      })
    );
    // Electron may invalidate BrowserWindow getters as soon as `closed` is
    // emitted. Keep the stable WebContents reference and id for teardown
    // callbacks, which necessarily run after the native window is gone.
    const windowId = win.id;
    const shellWebContents = win.webContents;

    const state = this.profileSessions.get(profileId);
    if (!state) throw new Error('[PrivateWindowCoordinator] Private profile state was not created.');
    state.activeWindows.add(win);
    this.windowProfiles.set(win, profileId);

    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      shellWebContents.on('will-prevent-unload', () => {
        console.info('[PrivateWindow] shell unload was prevented', { windowId });
      });
    }

    win.on('close', (event) => {
      if (this.authorizedWindowCloses.has(win) || win.isDestroyed()) return;
      event.preventDefault();
      if (this.pendingWindowCloses.has(win)) return;
      this.pendingWindowCloses.add(win);
      const taskClose = this.beginTaskWindowClose?.(win);
      void this.preparePrivateWindowClose(win, profileId, partition, `window-${windowId}`, taskClose).catch((error) => {
        console.error('[PrivateWindowCoordinator] Could not prepare private window close.', {
          profileId,
          message: error instanceof Error ? error.message : 'unknown error',
        });
        this.pendingWindowCloses.delete(win);
      }).finally(() => {
        const authorized = this.authorizedWindowCloses.has(win);
        if (!authorized && !win.isDestroyed()) onCloseRefused?.();
        taskClose?.finish(authorized);
      });
    });

    win.on('closed', () => {
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] closed event', {
          windowId,
          shellWebContentsDestroyed: shellWebContents.isDestroyed(),
        });
      }
      state.activeWindows.delete(win);
      this.windowProfiles.delete(win);
      const cleanup = () => {
        if (state.activeWindows.size > 0 || state.closing) return;
        const activeCount = Math.max(
          this.getActivePrivateDownloadsCount?.(`private:${state.sessionId}`) ?? 0,
          this.getActiveDownloadsCount(profileId),
        );
        if (state.transientHost && activeCount > 0) return;
        // The download can finish while the native window is closing. In that
        // case there may be no later finished callback, so re-check here.
        state.transientHost = false;
        void this.teardownPrivateSession(profileId).catch((error) => {
          console.error('[PrivateWindowCoordinator] Private session cleanup failed; partition remains blocked.', {
            profileId,
            message: error instanceof Error ? error.message : 'unknown error',
          });
        });
      };
      if (shellWebContents.isDestroyed()) {
        cleanup();
      } else {
        // A remote debugger or pending renderer teardown can keep the shell's
        // WebContents alive after the native window closes. Do not clear its
        // session storage until that final owner has actually been destroyed.
        state.pendingShellWebContents.add(shellWebContents);
        shellWebContents.once('destroyed', () => {
          state.pendingShellWebContents.delete(shellWebContents);
          cleanup();
        });
      }
    });

    return win;
  }

  private async preparePrivateWindowClose(
    win: BrowserWindow,
    profileId: string,
    partition: string,
    windowId: string,
    taskClose?: TaskWindowCloseCoordinator,
  ): Promise<void> {
    const state = this.profileSessions.get(profileId);
    if (!state || !state.activeWindows.has(win)) {
      this.pendingWindowCloses.delete(win);
      return;
    }

    const tabsClosed = taskClose
      ? await this.closePrivateTabs?.(profileId, partition, windowId, taskClose)
      : await this.closePrivateTabs?.(profileId, partition, windowId);
    if (tabsClosed === false || win.isDestroyed() || (taskClose && !taskClose.canCommit())) {
      this.pendingWindowCloses.delete(win);
      return;
    }

    let keepDownloadsAlive: boolean | undefined;
    const isLastWindow = [...state.activeWindows].filter((candidate) => !candidate.isDestroyed()).length <= 1;
    if (isLastWindow) {
      // This close already drained the only private window's tabs. Remember
      // that fact so the eventual session teardown does not race another
      // close request against the same WebContents.
      state.tabsClosed = true;
      const activeCount = Math.max(
        this.getActivePrivateDownloadsCount?.(partition) ?? 0,
        this.getActiveDownloadsCount(profileId),
      );
      if (activeCount > 0) {
        let choice: DownloadClosureChoice = 'cancel';
        if (this.onPromptDownloadClosure) {
          try {
            choice = await this.onPromptDownloadClosure(activeCount, profileId);
          } catch {
            choice = 'cancel';
          }
        }
        keepDownloadsAlive = choice === 'continue';
      }
    }

    if (win.isDestroyed() || (taskClose && !taskClose.canCommit())) {
      this.pendingWindowCloses.delete(win);
      return;
    }
    // A task may be revoked while the native/download decision is pending.
    // Do not leave a visible surviving window in transient-host mode.
    if (keepDownloadsAlive !== undefined) state.transientHost = keepDownloadsAlive;
    this.pendingWindowCloses.delete(win);
    this.authorizedWindowCloses.add(win);
    win.close();
  }

  /**
   * Tracks an active private download.
   */
  public registerPrivateDownload(item: PrivateDownloadItem, profileId = 'default'): void {
    const state = this.profileSessions.get(profileId);
    if (!state || state.closing) throw new Error('[PrivateWindowCoordinator] Private session is not active.');
    if (state.transientHost) {
      throw new Error('[PrivateWindowCoordinator] New downloads are rejected in transient host mode.');
    }
    state.activeDownloads.set(item.id, item);
  }

  public updateDownloadState(id: string, downloadState: PrivateDownloadItem['state'], profileId = 'default'): void {
    const state = this.profileSessions.get(profileId);
    const item = state?.activeDownloads.get(id);
    if (item) {
      item.state = downloadState;
      if (downloadState === 'completed' || downloadState === 'cancelled' || downloadState === 'interrupted') {
        if (state?.transientHost) {
          this.checkTransientHostTeardown(profileId);
        }
      }
    }
  }

  public getActiveDownloadsCount(profileId?: string): number {
    let count = 0;
    const states = profileId === undefined
      ? [...this.profileSessions.values()]
      : [this.profileSessions.get(profileId)].filter((state): state is PrivateProfileSession => Boolean(state));
    for (const state of states) {
      for (const item of state.activeDownloads.values()) if (item.state === 'progressing') count += 1;
    }
    return count;
  }

  /**
   * Handles closing a private window.
   */
  public async handleWindowClosed(profileId = 'default'): Promise<void> {
    const state = this.profileSessions.get(profileId);
    const trace = (stage: string, data: Record<string, unknown> = {}) => {
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] cleanup stage', { stage, ...data });
      }
    };
    trace('window-closed-handler', { statePresent: Boolean(state), activeWindows: state?.activeWindows.size ?? 0 });
    if (!state || state.activeWindows.size > 0 || state.closing) {
      return; // Other private windows still open
    }

    const partition = `private:${state.sessionId}`;
    const activeCount = Math.max(
      this.getActivePrivateDownloadsCount?.(partition) ?? 0,
      this.getActiveDownloadsCount(profileId),
    );
    trace('active-download-count', { activeCount });
    if (activeCount === 0) {
      // No decision is needed when there are no active downloads. Avoid
      // routing last-window teardown through an unnecessary UI callback.
      trace('teardown-start');
      await this.teardownPrivateSession(profileId);
      trace('teardown-finished');
      return;
    }

    // Active downloads exist: prompt or decide
    let choice: DownloadClosureChoice = 'cancel';
    if (this.onPromptDownloadClosure) {
      try {
        choice = await this.onPromptDownloadClosure(activeCount, profileId);
      } catch {
        choice = 'cancel';
      }
    }

    if (!(await this.closeTabsForProfileSession(profileId, state))) return;

    if (choice === 'cancel') {
      this.cancelAllActiveDownloads(profileId);
      await this.teardownPrivateSession(profileId);
    } else {
      // Continue in transient headless host
      state.transientHost = true;
      const partition = `private:${state.sessionId}`;
      const activeCount = Math.max(
        this.getActivePrivateDownloadsCount?.(partition) ?? 0,
        this.getActiveDownloadsCount(profileId),
      );
      if (activeCount === 0) {
        state.transientHost = false;
        await this.teardownPrivateSession(profileId);
      }
    }
  }

  public cancelAllActiveDownloads(profileId = 'default'): void {
    const state = this.profileSessions.get(profileId);
    for (const item of state?.activeDownloads.values() ?? []) {
      if (item.state === 'progressing') {
        item.state = 'cancelled';
      }
    }
  }

  private checkTransientHostTeardown(profileId: string): void {
    if (!this.profileSessions.get(profileId)?.transientHost) return;
    if (this.getActiveDownloadsCount(profileId) === 0) {
      void this.teardownPrivateSession(profileId);
    }
  }

  /**
   * Fully destroys the private session and clears all ephemeral data, in-memory permissions, and references.
   */
  public teardownPrivateSession(profileId = 'default'): Promise<void> {
    const pending=this.pendingTeardowns.get(profileId);if(pending)return pending;
    const operation=this.performSessionTeardown(profileId).finally(()=>this.pendingTeardowns.delete(profileId));
    this.pendingTeardowns.set(profileId,operation);return operation;
  }

  private async performSessionTeardown(profileId: string): Promise<void> {
    const state = this.profileSessions.get(profileId);
    if (!state) return;
    state.closing = true;
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'close-tabs-start' });
    const tabsClosed = await this.closeTabsForProfileSession(profileId, state);
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'close-tabs-finished', tabsClosed });
    if (!tabsClosed) {
      state.closing = false;
      return;
    }
    const partition = `private:${state.sessionId}`;
    // Clear the ephemeral partition before releasing its handles. If Electron
    // cannot confirm deletion, retain the closing state and block reuse rather
    // than silently exposing data from the prior private session.
    if(this.beforeSessionRelease)await this.beforeSessionRelease(profileId,partition);
    this.permissionStore?.clearPrivatePartition(partition);
    const privateSession = this.resolveSession?.(partition);
    if (privateSession && typeof privateSession.clearStorageData === 'function') {
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'clear-storage-start' });
      await privateSession.clearStorageData();
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'clear-storage-finished' });
    }
    if (privateSession) this.unregisterSession?.(partition, privateSession);

    state.activeDownloads.clear();
    if (this.profileSessions.get(profileId) === state) this.profileSessions.delete(profileId);
  }

  private async closeTabsForProfileSession(profileId: string, state: PrivateProfileSession): Promise<boolean> {
    if (state.tabsClosed) return true;
    const partition = `private:${state.sessionId}`;
    try {
      const cleanup = await this.closePrivateTabs?.(profileId, partition);
      if (cleanup === false) return false;
      state.tabsClosed = true;
      return true;
    } catch (error) {
      console.error('[PrivateWindowCoordinator] Could not close private tabs before session cleanup.', {
        profileId,
        message: error instanceof Error ? error.message : 'unknown error',
      });
      return false;
    }
  }

  /**
   * Validates if a partition request from a renderer is authorized.
   * Prevents standard/common windows from querying or manipulating private partitions.
   */
  public isAuthorizedForPrivatePartition(senderWebContents: { id: number }, partition: string): boolean {
    if (!partition.startsWith('private')) {
      return true; // Not private partition
    }

    // Check if sender belongs to an active private window
    for (const [win, profileId] of this.windowProfiles) {
      if (`private:${this.profileSessions.get(profileId)?.sessionId}` === partition && !win.isDestroyed() && win.webContents.id === senderWebContents.id) return true;
    }
    return false;
  }
}

export const privateWindowCoordinator = new PrivateWindowCoordinator();
