import type { BrowserWindow, WebContents } from 'electron';
import type { ProfileContext } from './schemas';

/**
 * Tracks and enforces ProfileContext ownership across BrowserWindows,
 * BrowserViews, tabs, popups, and background content keyed by WebContents.
 * Ensures automatic lifecycle cleanup upon destruction.
 */
export class WindowContextRegistry {
  private webContentsContextMap = new Map<number, { context: ProfileContext; webContents: WebContents }>();
  private windowContextMap = new WeakMap<BrowserWindow, ProfileContext>();

  /**
   * Binds a BrowserWindow and its main WebContents to a specific ProfileContext.
   */
  public bindWindow(window: BrowserWindow, context: ProfileContext): void {
    if (!window || (typeof window.isDestroyed === 'function' && window.isDestroyed())) {
      throw new Error('[WindowContextRegistry] Cannot bind destroyed or null window.');
    }
    this.windowContextMap.set(window, context);
    if (window.webContents) {
      this.bindWebContents(window.webContents, context);
    }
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
    if (window.webContents) {
      this.unbindWebContents(window.webContents);
    }
  }

  /**
   * Unbinds a WebContents explicitly.
   */
  public unbindWebContents(webContents: WebContents): void {
    if (!webContents) return;
    this.webContentsContextMap.delete(webContents.id);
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
  }
}

export const windowContextRegistry = new WindowContextRegistry();
