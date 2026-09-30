import { BrowserWindow, session, type Session } from 'electron';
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
  onPromptDownloadClosure?: (activeCount: number) => Promise<DownloadClosureChoice>;
}

export class PrivateWindowCoordinator {
  private activeWindows = new Set<BrowserWindow>();
  private currentSessionId: string | null = null;
  private isTransientHost = false;
  private activeDownloads = new Map<string, PrivateDownloadItem>();
  private permissionStore?: SitePermissionStore;
  private onPromptDownloadClosure?: (activeCount: number) => Promise<DownloadClosureChoice>;

  constructor(options: PrivateCoordinatorOptions = {}) {
    this.permissionStore = options.permissionStore;
    this.onPromptDownloadClosure = options.onPromptDownloadClosure;
  }

  public setPermissionStore(store: SitePermissionStore): void {
    this.permissionStore = store;
  }

  public getActiveWindowCount(): number {
    return this.activeWindows.size;
  }

  public isTransientHostActive(): boolean {
    return this.isTransientHost;
  }

  public getCurrentPartition(): string | null {
    return this.currentSessionId ? `private:${this.currentSessionId}` : null;
  }

  public getOrCreatePrivatePartition(): string {
    if (!this.currentSessionId) {
      this.currentSessionId = `session-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`;
    }
    return `private:${this.currentSessionId}`;
  }

  public getPrivateSession(): Session | null {
    const partition = this.getCurrentPartition();
    if (!partition) return null;
    return session.fromPartition(partition, { cache: false });
  }

  /**
   * Creates and registers a new private browser window backed by the ephemeral private partition.
   */
  public createPrivateWindow(preloadPath?: string): BrowserWindow {
    const partition = this.getOrCreatePrivatePartition();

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

    this.activeWindows.add(win);

    win.on('closed', () => {
      this.activeWindows.delete(win);
      void this.handleWindowClosed();
    });

    return win;
  }

  /**
   * Tracks an active private download.
   */
  public registerPrivateDownload(item: PrivateDownloadItem): void {
    if (this.isTransientHost) {
      throw new Error('[PrivateWindowCoordinator] New downloads are rejected in transient host mode.');
    }
    this.activeDownloads.set(item.id, item);
  }

  public updateDownloadState(id: string, state: PrivateDownloadItem['state']): void {
    const item = this.activeDownloads.get(id);
    if (item) {
      item.state = state;
      if (state === 'completed' || state === 'cancelled' || state === 'interrupted') {
        if (this.isTransientHost) {
          this.checkTransientHostTeardown();
        }
      }
    }
  }

  public getActiveDownloadsCount(): number {
    let count = 0;
    for (const item of this.activeDownloads.values()) {
      if (item.state === 'progressing') {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Handles closing a private window.
   */
  public async handleWindowClosed(): Promise<void> {
    if (this.activeWindows.size > 0) {
      return; // Other private windows still open
    }

    const activeCount = this.getActiveDownloadsCount();
    if (activeCount === 0) {
      await this.teardownPrivateSession();
      return;
    }

    // Active downloads exist: prompt or decide
    let choice: DownloadClosureChoice = 'cancel';
    if (this.onPromptDownloadClosure) {
      try {
        choice = await this.onPromptDownloadClosure(activeCount);
      } catch {
        choice = 'cancel';
      }
    }

    if (choice === 'cancel') {
      this.cancelAllActiveDownloads();
      await this.teardownPrivateSession();
    } else {
      // Continue in transient headless host
      this.isTransientHost = true;
      this.checkTransientHostTeardown();
    }
  }

  public cancelAllActiveDownloads(): void {
    for (const item of this.activeDownloads.values()) {
      if (item.state === 'progressing') {
        item.state = 'cancelled';
      }
    }
  }

  private checkTransientHostTeardown(): void {
    if (!this.isTransientHost) return;
    if (this.getActiveDownloadsCount() === 0) {
      void this.teardownPrivateSession();
    }
  }

  /**
   * Fully destroys the private session and clears all ephemeral data, in-memory permissions, and references.
   */
  public async teardownPrivateSession(): Promise<void> {
    const partition = this.getCurrentPartition();
    if (partition) {
      // Clear in-memory site permissions for this private partition
      this.permissionStore?.clearPrivatePartition(partition);

      // Clear session memory storage
      try {
        const privSession = session.fromPartition(partition, { cache: false });
        if (typeof privSession.clearStorageData === 'function') {
          await privSession.clearStorageData();
        }
      } catch {
        // Clearing private storage is best effort during shutdown.
      }
    }

    this.activeDownloads.clear();
    this.currentSessionId = null;
    this.isTransientHost = false;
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
    for (const win of this.activeWindows) {
      if (!win.isDestroyed() && win.webContents.id === senderWebContents.id) {
        return true;
      }
    }
    return false;
  }
}

export const privateWindowCoordinator = new PrivateWindowCoordinator();
