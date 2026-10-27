import { BrowserWindow, type Session } from 'electron';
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
  closePrivateTabs?: (profileId: string, partition: string) => Promise<void> | void;
  resolveSession?: (partition: string) => Session | undefined;
  unregisterSession?: (partition: string, browserSession: Session) => void;
}

interface PrivateProfileSession {
  sessionId: string;
  activeWindows: Set<BrowserWindow>;
  activeDownloads: Map<string, PrivateDownloadItem>;
  transientHost: boolean;
  closing: boolean;
  tabsClosed: boolean;
}

export class PrivateWindowCoordinator {
  private profileSessions = new Map<string, PrivateProfileSession>();
  private windowProfiles = new Map<BrowserWindow, string>();
  private permissionStore?: SitePermissionStore;
  private onPromptDownloadClosure?: (activeCount: number, profileId: string) => Promise<DownloadClosureChoice>;
  private closePrivateTabs?: (profileId: string, partition: string) => Promise<void> | void;
  private resolveSession?: (partition: string) => Session | undefined;
  private unregisterSession?: (partition: string, browserSession: Session) => void;

  constructor(options: PrivateCoordinatorOptions = {}) {
    this.permissionStore = options.permissionStore;
    this.onPromptDownloadClosure = options.onPromptDownloadClosure;
    this.closePrivateTabs = options.closePrivateTabs;
    this.resolveSession = options.resolveSession;
    this.unregisterSession = options.unregisterSession;
  }

  public setPermissionStore(store: SitePermissionStore): void {
    this.permissionStore = store;
  }

  public setDownloadClosureHandler(handler: (activeCount: number, profileId: string) => Promise<DownloadClosureChoice>): void {
    this.onPromptDownloadClosure = handler;
  }

  public setPrivateTabsCleanupHandler(handler: (profileId: string, partition: string) => Promise<void> | void): void {
    this.closePrivateTabs = handler;
  }

  public getProfileIdForPartition(partition: string): string | undefined {
    for (const [profileId, state] of this.profileSessions) {
      if (`private:${state.sessionId}` === partition) return profileId;
    }
    return undefined;
  }

  public finishTransientHost(profileId: string): void {
    const state = this.profileSessions.get(profileId);
    if (state?.transientHost && state.activeWindows.size === 0) void this.teardownPrivateSession(profileId);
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
  public createPrivateWindow(preloadPath?: string, profileId = 'default'): BrowserWindow {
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
      win.on('close', () => console.info('[PrivateWindow] close event', { windowId }));
      shellWebContents.on('will-prevent-unload', () => {
        console.info('[PrivateWindow] shell unload was prevented', { windowId });
      });
    }

    win.on('closed', () => {
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] closed event', {
          windowId,
          shellWebContentsDestroyed: shellWebContents.isDestroyed(),
        });
      }
      state.activeWindows.delete(win);
      this.windowProfiles.delete(win);
      const cleanup = () => { void this.handleWindowClosed(profileId); };
      if (shellWebContents.isDestroyed()) {
        cleanup();
      } else {
        // A remote debugger or pending renderer teardown can keep the shell's
        // WebContents alive after the native window closes. Do not clear its
        // session storage until that final owner has actually been destroyed.
        shellWebContents.once('destroyed', cleanup);
      }
    });

    return win;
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

    const activeCount = this.getActiveDownloadsCount(profileId);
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
  public async teardownPrivateSession(profileId = 'default'): Promise<void> {
    const state = this.profileSessions.get(profileId);
    if (!state || state.closing) return;
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'close-tabs-start' });
    const tabsClosed = await this.closeTabsForProfileSession(profileId, state);
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'close-tabs-finished', tabsClosed });
    if (!tabsClosed) return;
    state.closing = true;
    const partition = `private:${state.sessionId}`;
    if (partition) {
      // Clear in-memory site permissions for this private partition
      this.permissionStore?.clearPrivatePartition(partition);

      // Clear session memory storage
      let privateSession: Session | undefined;
      try {
        privateSession = this.resolveSession?.(partition);
        if (privateSession && typeof privateSession.clearStorageData === 'function') {
          if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'clear-storage-start' });
          await privateSession.clearStorageData();
          if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[PrivateWindow] cleanup stage', { stage: 'clear-storage-finished' });
        }
      } catch {
        // Clearing private storage is best effort during shutdown.
      } finally {
        if (privateSession) this.unregisterSession?.(partition, privateSession);
      }
    }

    state.activeDownloads.clear();
    if (this.profileSessions.get(profileId) === state) this.profileSessions.delete(profileId);
  }

  private async closeTabsForProfileSession(profileId: string, state: PrivateProfileSession): Promise<boolean> {
    if (state.tabsClosed) return true;
    const partition = `private:${state.sessionId}`;
    try {
      const cleanup = this.closePrivateTabs?.(profileId, partition);
      // The main-process tab cleanup is synchronous. Avoid yielding from the
      // native BrowserWindow `closed` callback unless a custom async handler
      // explicitly returns a Promise.
      if (cleanup && typeof (cleanup as Promise<void>).then === 'function') {
        await cleanup;
      }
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
