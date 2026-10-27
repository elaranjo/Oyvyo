import { EventEmitter } from 'events';
import type { WebContents } from 'electron';

export interface DebuggerAdapterOptions {
  protocolVersion?: string;
}

export interface CdpDomainProxy {
  [method: string]: (params?: Record<string, unknown>) => Promise<any>;
}

/**
 * WebContentsDebuggerAdapter provides a secure, in-process CDP bridge
 * attached directly to Electron's webContents.debugger.
 * Eliminates all raw TCP / HTTP / WebSocket remote-debugging listeners.
 */
export class WebContentsDebuggerAdapter extends EventEmitter {
  private activeWebContents?: WebContents;
  private activeTabId?: string;
  private attached = false;
  private readonly protocolVersion: string;

  public readonly Runtime: CdpDomainProxy;
  public readonly Page: CdpDomainProxy;
  public readonly DOM: CdpDomainProxy;
  public readonly DOMSnapshot: CdpDomainProxy;
  public readonly Input: CdpDomainProxy;
  public readonly Accessibility: CdpDomainProxy;
  public readonly Emulation: CdpDomainProxy;
  public readonly Network: CdpDomainProxy;
  public readonly Target: CdpDomainProxy;

  constructor(options: DebuggerAdapterOptions = {}) {
    super();
    this.protocolVersion = options.protocolVersion ?? '1.3';

    // Create dynamic proxies for CDP domains
    this.Runtime = this.createDomainProxy('Runtime');
    this.Page = this.createDomainProxy('Page');
    this.DOM = this.createDomainProxy('DOM');
    this.DOMSnapshot = this.createDomainProxy('DOMSnapshot');
    this.Input = this.createDomainProxy('Input');
    this.Accessibility = this.createDomainProxy('Accessibility');
    this.Emulation = this.createDomainProxy('Emulation');
    this.Network = this.createDomainProxy('Network');
    this.Target = this.createDomainProxy('Target');
  }

  public async close(): Promise<void> {
    return this.detach();
  }

  private createDomainProxy(domain: string): CdpDomainProxy {
    return new Proxy({}, {
      get: (_target, prop: string) => {
        if (typeof prop !== 'string') return undefined;
        return (params?: Record<string, unknown>) => this.sendCommand(`${domain}.${prop}`, params);
      },
    });
  }

  public isAttached(): boolean {
    if (!this.activeWebContents || this.activeWebContents.isDestroyed()) {
      this.attached = false;
      return false;
    }
    return this.attached && (this.activeWebContents.debugger.isAttached?.() ?? false);
  }

  public getAttachedTabId(): string | undefined {
    return this.activeTabId;
  }

  public getAttachedWebContents(): WebContents | undefined {
    return this.activeWebContents;
  }

  /**
   * Attaches debugger to the specified webContents for a managed tab.
   * If already attached to another target, detaches first.
   */
  public async attach(webContents: WebContents, tabId: string): Promise<boolean> {
    if (!webContents || webContents.isDestroyed()) {
      await this.detach();
      return false;
    }

    if (this.activeWebContents === webContents && this.isAttached()) {
      this.activeTabId = tabId;
      return true;
    }

    // Detach current session if any
    await this.detach();

    try {
      if (!webContents.debugger.isAttached()) {
        webContents.debugger.attach(this.protocolVersion);
      }

      this.activeWebContents = webContents;
      this.activeTabId = tabId;
      this.attached = true;

      // Listen for CDP events
      webContents.debugger.on('message', (_event, method, params) => {
        this.emit(method, params);
        this.emit('message', { method, params });
      });

      webContents.debugger.on('detach', (_event, reason) => {
        console.warn(`[DebuggerAdapter] Debugger detached for tab ${this.activeTabId}: ${reason}`);
        this.handleDetach();
      });

      webContents.once('destroyed', () => {
        this.handleDetach();
      });

      // Enable required basic domains
      await Promise.allSettled([
        this.sendCommand('Page.enable').catch(() => {}),
        this.sendCommand('Runtime.enable').catch(() => {}),
        this.sendCommand('DOM.enable').catch(() => {}),
      ]);

      return true;
    } catch (error) {
      console.warn(`[DebuggerAdapter] Failed to attach debugger to tab ${tabId}:`, error);
      this.handleDetach();
      return false;
    }
  }

  /**
   * Sends a CDP command directly to the active webContents debugger.
   */
  public async sendCommand(method: string, params?: Record<string, unknown>): Promise<any> {
    if (!this.isAttached() || !this.activeWebContents || this.activeWebContents.isDestroyed()) {
      throw new Error(`[DebuggerAdapter] Cannot execute command '${method}': No active or alive debugger attached.`);
    }

    try {
      return await this.activeWebContents.debugger.sendCommand(method, params);
    } catch (error) {
      // Check if detached during command
      if (!this.activeWebContents.debugger.isAttached()) {
        this.handleDetach();
      }
      throw error;
    }
  }

  /**
   * Detaches from current target cleanly.
   */
  public async detach(): Promise<void> {
    if (this.activeWebContents && !this.activeWebContents.isDestroyed()) {
      try {
        if (this.activeWebContents.debugger.isAttached()) {
          this.activeWebContents.debugger.detach();
        }
      } catch (err) {
        console.warn('[DebuggerAdapter] Error during detach:', err);
      }
    }
    this.handleDetach();
  }

  private handleDetach(): void {
    const previousTabId = this.activeTabId;
    this.attached = false;
    this.activeWebContents = undefined;
    this.activeTabId = undefined;
    if (previousTabId) {
      this.emit('detached', { tabId: previousTabId });
      this.emit('disconnect');
    }
  }
}
