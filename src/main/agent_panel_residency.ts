import type { BrowserWindow, WebContents } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';

interface PanelOwner {
  contents: WebContents;
  frame: Electron.WebFrameMain;
  profileId: string;
  partition: string;
  removeListeners: () => void;
}

/** Residence only: no task, action, profile or egress authority is granted. */
export class AgentPanelResidency {
  private owners = new Map<BrowserWindow, PanelOwner>();
  private published = false;
  private unsubscribeRegistry?: () => void;

  constructor(private readonly onChange: (anyOpen: boolean) => void) {}

  private current(window: BrowserWindow, owner: PanelOwner): boolean {
    if (window.isDestroyed() || owner.contents.isDestroyed() || owner.frame.isDestroyed()) return false;
    const context = windowContextRegistry.getContextForWindow(window);
    const lifecycle = windowContextRegistry.getWindowLifecycle(window);
    const senderContext = windowContextRegistry.getContextForSender(owner.contents);
    return windowContextRegistry.getWindowForSender(owner.contents) === window &&
      senderContext?.id === owner.profileId && senderContext.partition === owner.partition && senderContext.status === 'active' &&
      window.webContents === owner.contents && owner.contents.mainFrame === owner.frame &&
      context?.status === 'active' && context.id === owner.profileId && context.partition === owner.partition &&
      (lifecycle?.state === 'active' || lifecycle?.state === 'closing') && lifecycle.ownerProfileId === owner.profileId && lifecycle.partition === owner.partition;
  }

  private prune(): void {
    for (const [window, owner] of this.owners) if (!this.current(window, owner)) this.remove(window, owner);
  }

  private publish(): boolean {
    const anyOpen = this.owners.size > 0;
    if (anyOpen !== this.published) { this.published = anyOpen; this.onChange(anyOpen); }
    return anyOpen;
  }

  private remove(window: BrowserWindow, expected: PanelOwner): void {
    if (this.owners.get(window) !== expected) return;
    this.owners.delete(window); expected.removeListeners();
    if (!this.owners.size) { this.unsubscribeRegistry?.(); this.unsubscribeRegistry = undefined; }
  }

  public get anyOpen(): boolean { this.prune(); return this.publish(); }

  public set(window: BrowserWindow, open: boolean): boolean {
    this.prune();
    const existing = this.owners.get(window);
    if (!open) { if (existing) this.remove(window, existing); return this.publish(); }
    if (existing) return this.publish();
    if (window.isDestroyed()) return this.publish();
    const contents = window.webContents, context = windowContextRegistry.getContextForWindow(window);
    if (!context || windowContextRegistry.getWindowLifecycle(window)?.state !== 'active' || contents.isDestroyed() || typeof window.on !== 'function' || typeof contents.on !== 'function') return this.publish();
    const owner: PanelOwner = { contents, frame: contents.mainFrame, profileId: context.id, partition: context.partition, removeListeners: () => {} };
    if (!this.current(window, owner)) return this.publish();
    const retire = () => { this.remove(window, owner); this.publish(); };
    const navigate = (_event: unknown, _url: string, inPlace: boolean, mainFrame: boolean) => { if (mainFrame && !inPlace) retire(); };
    owner.removeListeners = () => {
      window.removeListener('closed', retire);
      contents.removeListener('destroyed', retire);
      contents.removeListener('render-process-gone', retire);
      contents.removeListener('did-start-navigation', navigate);
    };
    window.on('closed', retire);
    contents.on('destroyed', retire);
    contents.on('render-process-gone', retire);
    contents.on('did-start-navigation', navigate);
    this.owners.set(window, owner);
    // Subscribe only while owners exist so the registry cannot retain an idle
    // residency manager (or its model callback) across teardown/tests.
    this.unsubscribeRegistry ??= windowContextRegistry.subscribeChanges(() => { this.prune(); this.publish(); });
    return this.publish();
  }
}
