import type { BrowserWindow, WebContents } from 'electron';
import type { ProfileContext } from './schemas';

export type WindowLifecycleState = 'opening' | 'active' | 'closing' | 'closed';
export interface WindowLifecycleSnapshot {
  ownerProfileId: string;
  partition: string;
  state: WindowLifecycleState;
  revision: number;
}

/**
 * Tracks and enforces ProfileContext ownership across BrowserWindows,
 * BrowserViews, tabs, popups, and background content keyed by WebContents.
 * Ensures automatic lifecycle cleanup upon destruction.
 */
export class WindowContextRegistry {
  private webContentsContextMap = new Map<number, { context: ProfileContext; webContents: WebContents }>();
  private webContentsWindowMap = new Map<number, BrowserWindow>();
  private windowWebContentsMap = new WeakMap<BrowserWindow, { id: number; webContents: WebContents }>();
  private windowContextMap = new WeakMap<BrowserWindow, ProfileContext>();
  private windowLifecycleMap = new WeakMap<BrowserWindow, WindowLifecycleSnapshot>();
  private changeListeners = new Set<() => void>();

  /** Read-only invalidation observers; never a source of caller authority. */
  public subscribeChanges(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => { this.changeListeners.delete(listener); };
  }

  private notifyChanges(): void {
    for (const listener of [...this.changeListeners]) {
      try { listener(); }
      catch { console.warn('[WindowContextRegistry] Invalidation observer failed'); }
    }
  }


  /**
   * Binds a BrowserWindow and its main WebContents to a specific ProfileContext.
   */
  public bindWindow(window: BrowserWindow, context: ProfileContext): void {
    if (!window || (typeof window.isDestroyed === 'function' && window.isDestroyed())) {
      throw new Error('[WindowContextRegistry] Cannot bind destroyed or null window.');
    }
    this.windowContextMap.set(window, context);
    const previous = this.windowLifecycleMap.get(window);
    this.windowLifecycleMap.set(window, {
      ownerProfileId: context.id,
      partition: context.partition,
      state: 'opening',
      revision: (previous?.revision ?? 0) + 1,
    });
    const contents = window.webContents;
    if (contents) {
      const webContentsId = contents.id;
      this.windowWebContentsMap.set(window, { id: webContentsId, webContents: contents });
      this.bindWebContents(contents, context);
      this.webContentsWindowMap.set(webContentsId, window);
      if (typeof contents.once === 'function') {
        contents.once('destroyed', () => {
          this.webContentsWindowMap.delete(webContentsId);
        });
      }
    }
    this.notifyChanges();
  }

  /**
   * Binds an individual WebContents (tab, view, popup) to a ProfileContext.
   */
  public bindWebContents(webContents: WebContents, context: ProfileContext): void {
    if (!webContents || (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed())) {
      return;
    }

    const id = webContents.id;
    this.webContentsContextMap.set(id, { context, webContents });

    // Cleanup automatically when webContents is destroyed
    if (typeof webContents.once === 'function') {
      webContents.once('destroyed', () => {
        this.webContentsContextMap.delete(id);
      });
    }
    this.notifyChanges();
  }

  /**
   * Resolves the ProfileContext for an IPC sender or WebContents.
   * Returns undefined if sender is unregistered or destroyed.
   */
  public getContextForSender(sender: WebContents | null | undefined): ProfileContext | undefined {
    if (!sender || (typeof sender.isDestroyed === 'function' && sender.isDestroyed())) {
      return undefined;
    }
    const entry = this.webContentsContextMap.get(sender.id);
    return entry?.context;
  }

  /**
   * Resolves the ProfileContext for a BrowserWindow.
   */
  public getContextForWindow(window: BrowserWindow | null | undefined): ProfileContext | undefined {
    if (!window || (typeof window.isDestroyed === 'function' && window.isDestroyed())) {
      return undefined;
    }
    return this.windowContextMap.get(window) ?? (window.webContents ? this.getContextForSender(window.webContents) : undefined);
  }

  /** Resolves the owning browser window for a renderer IPC sender. */
  public getWindowForSender(sender: WebContents | null | undefined): BrowserWindow | undefined {
    if (!sender || (typeof sender.isDestroyed === 'function' && sender.isDestroyed())) return undefined;
    return this.webContentsWindowMap.get(sender.id);
  }

  /**
   * Returns all active WebContents associated with the specified profile ID.
   */
  public getWebContentsForProfile(profileId: string): WebContents[] {
    const list: WebContents[] = [];
    for (const entry of this.webContentsContextMap.values()) {
      if (entry.context.id === profileId) {
        if (!entry.webContents.isDestroyed || !entry.webContents.isDestroyed()) {
          list.push(entry.webContents);
        }
      }
    }
    return list;
  }

  /**
   * Returns all active windows/contexts for a profile.
   */
  public getWindowsForProfile(profileId: string): WebContents[] {
    return this.getWebContentsForProfile(profileId);
  }

  /** Returns only renderer-owned BrowserWindow instances for a profile. */
  public getBrowserWindowsForProfile(profileId: string): BrowserWindow[] {
    const windows: BrowserWindow[] = [];
    const seen = new Set<BrowserWindow>();
    for (const [webContentsId, window] of this.webContentsWindowMap.entries()) {
      const context = this.webContentsContextMap.get(webContentsId)?.context;
      if (context?.id !== profileId || seen.has(window)) continue;
      if (typeof window.isDestroyed === 'function' && window.isDestroyed()) continue;
      seen.add(window);
      windows.push(window);
    }
    return windows;
  }

  /** Returns every live, registered browser shell window exactly once. */
  public getAllBrowserWindows(): BrowserWindow[] {
    const windows: BrowserWindow[] = [];
    const seen = new Set<BrowserWindow>();
    for (const window of this.webContentsWindowMap.values()) {
      if (seen.has(window) || (typeof window.isDestroyed === 'function' && window.isDestroyed())) continue;
      if (!this.getContextForWindow(window)) continue;
      seen.add(window);
      windows.push(window);
    }
    return windows;
  }

  /**
   * Returns whether any active WebContents are bound to the specified profile ID.
   */
  public hasActiveContextForProfile(profileId: string): boolean {
    for (const entry of this.webContentsContextMap.values()) {
      if (entry.context.id === profileId) {
        if (!entry.webContents.isDestroyed || !entry.webContents.isDestroyed()) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Unbinds a BrowserWindow explicitly.
   */
  public unbindWindow(window: BrowserWindow): void {
    if (!window) return;
    const lifecycle = this.windowLifecycleMap.get(window);
    if (lifecycle && lifecycle.state !== 'closed') {
      this.windowLifecycleMap.set(window, { ...lifecycle, state: 'closed', revision: lifecycle.revision + 1 });
    }
    // `closed` is emitted after Electron invalidates BrowserWindow getters.
    // Use the WebContents reference and ID captured by bindWindow instead of
    // reading `window.webContents` after destruction.
    const registered = this.windowWebContentsMap.get(window);
    if (registered) {
      this.webContentsContextMap.delete(registered.id);
      this.webContentsWindowMap.delete(registered.id);
      this.windowWebContentsMap.delete(window);
    }
    this.windowContextMap.delete(window);
    this.notifyChanges();
  }

  public getWindowLifecycle(window: BrowserWindow | null | undefined): WindowLifecycleSnapshot | undefined {
    if (!window) return undefined;
    const lifecycle = this.windowLifecycleMap.get(window);
    return lifecycle ? { ...lifecycle } : undefined;
  }

  public activateWindow(window: BrowserWindow, expectedContext?: ProfileContext): boolean {
    const lifecycle = this.windowLifecycleMap.get(window);
    if (!lifecycle || lifecycle.state === 'closing' || lifecycle.state === 'closed') return false;
    const context = this.getContextForWindow(window);
    if (!context || (expectedContext && (context.id !== expectedContext.id || context.partition !== expectedContext.partition))) return false;
    if (lifecycle.state === 'opening') {
      this.windowLifecycleMap.set(window, { ...lifecycle, state: 'active', revision: lifecycle.revision + 1 });
      this.notifyChanges();
    }
    return true;
  }

  public beginWindowClose(window: BrowserWindow): boolean {
    const lifecycle = this.windowLifecycleMap.get(window);
    if (!lifecycle || lifecycle.state === 'closed') return false;
    if (lifecycle.state !== 'closing') {
      this.windowLifecycleMap.set(window, { ...lifecycle, state: 'closing', revision: lifecycle.revision + 1 });
      this.notifyChanges();
    }
    return true;
  }

  public cancelWindowClose(window: BrowserWindow): boolean {
    const lifecycle = this.windowLifecycleMap.get(window);
    if (!lifecycle || lifecycle.state !== 'closing') return false;
    this.windowLifecycleMap.set(window, { ...lifecycle, state: 'active', revision: lifecycle.revision + 1 });
    this.notifyChanges();
    return true;
  }

  /**
   * Unbinds a WebContents explicitly.
   */
  public unbindWebContents(webContents: WebContents): void {
    if (!webContents) return;
    this.webContentsContextMap.delete(webContents.id);
    this.notifyChanges();
  }

  /**
   * Returns total count of active registered webContents bindings.
   */
  public getRegisteredCount(): number {
    return this.webContentsContextMap.size;
  }

  /**
   * Clears all registrations (e.g. for testing).
   */
  public clear(): void {
    this.webContentsContextMap.clear();
    this.webContentsWindowMap.clear();
    this.windowWebContentsMap = new WeakMap<BrowserWindow, { id: number; webContents: WebContents }>();
    this.windowContextMap = new WeakMap<BrowserWindow, ProfileContext>();
    this.windowLifecycleMap = new WeakMap<BrowserWindow, WindowLifecycleSnapshot>();
    this.notifyChanges();
  }
}

export const windowContextRegistry = new WindowContextRegistry();
