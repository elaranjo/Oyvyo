import { assertAgentActionCommandCurrent, createAgentInputGuard } from './agent_input_fence';
import { EventEmitter } from 'events';
import { beginAgentPointerInput, clearAgentPointerInput } from './agent_pointer_input';
import type { WebContents } from 'electron';
import { safeErrorNameForLog } from '../security/log_redaction';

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
  private sessionEpoch = 0;
  private inputDocumentEpoch = 0;
  private directInputGuard?: ReturnType<typeof createAgentInputGuard>;
  private removeSessionListeners?: () => void;
  private readonly protocolVersion: string;

  public readonly Runtime: CdpDomainProxy;
  public readonly Page: CdpDomainProxy;
  public readonly DOM: CdpDomainProxy;
  public readonly CSS: CdpDomainProxy;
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
    this.CSS = this.createDomainProxy('CSS');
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
    this.directInputGuard = undefined;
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
      if (this.activeTabId !== tabId) { ++this.inputDocumentEpoch; this.directInputGuard = createAgentInputGuard(webContents, false); }
      this.activeTabId = tabId;
      return true;
    }

    const epoch = ++this.sessionEpoch;
    await this.detachCurrent();
    if (epoch !== this.sessionEpoch || webContents.isDestroyed()) return false;

    try {
      if (!webContents.debugger.isAttached()) {
        webContents.debugger.attach(this.protocolVersion);
      }

      this.activeWebContents = webContents;
      this.directInputGuard = createAgentInputGuard(webContents, false);
      this.activeTabId = tabId;
      this.attached = true;

      const debuggerTarget = webContents.debugger;
      const current = () => this.sessionEpoch === epoch && this.activeWebContents === webContents;
      const onMessage = (_event: unknown, method: string, params: Record<string, unknown>) => {
        void _event;
        if (!current()) return;
        if (['Page.frameNavigated', 'Page.frameDetached', 'Runtime.executionContextsCleared'].includes(method)) { ++this.inputDocumentEpoch; clearAgentPointerInput(webContents); this.directInputGuard = createAgentInputGuard(webContents, false); }
        this.emit(method, params); this.emit('message', { method, params });
      };
      const onDetach = (_event: unknown, _reason: string) => {
        void _event;
        void _reason;
        if (!current()) return;
        console.warn('[DebuggerAdapter] Debugger detached from the active target.');
        ++this.sessionEpoch; this.handleDetach();
      };
      const onDestroyed = () => { if (current()) { ++this.sessionEpoch; this.handleDetach(); } };
      this.removeSessionListeners = () => {
        debuggerTarget.removeListener?.('message', onMessage); debuggerTarget.removeListener?.('detach', onDetach);
        webContents.removeListener?.('destroyed', onDestroyed);
      };
      debuggerTarget.on('message', onMessage); debuggerTarget.on('detach', onDetach); webContents.once('destroyed', onDestroyed);

      // Enable required basic domains
      await Promise.allSettled([
        this.sendCommand('Page.enable').catch(() => {}),
        this.sendCommand('Runtime.enable').catch(() => {}),
        this.sendCommand('DOM.enable').catch(() => {}),
      ]);

      return epoch === this.sessionEpoch && this.activeWebContents === webContents && this.isAttached();
    } catch (error) {
      console.warn('[DebuggerAdapter] Failed to attach debugger:', safeErrorNameForLog(error));
      if (epoch === this.sessionEpoch) this.handleDetach();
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

    const contents = this.activeWebContents, epoch = this.sessionEpoch, documentEpoch = this.inputDocumentEpoch;
    try {
      assertAgentActionCommandCurrent(contents, method);
      const inputGuard = this.directInputGuard;
      inputGuard?.before(method, params);
      const release = beginAgentPointerInput(contents, method, params);
      let result: unknown;
      try { result = await contents.debugger.sendCommand(method, params); } finally { release(); }
      if (epoch !== this.sessionEpoch || this.activeWebContents !== contents || (method.startsWith('Input.') && this.inputDocumentEpoch !== documentEpoch)) throw new Error('CDP scope changed before the command result');
      inputGuard?.confirmed(method, params);
      return result;
    } catch (error) {
      if (epoch === this.sessionEpoch && this.activeWebContents === contents && (contents.isDestroyed() || !contents.debugger.isAttached())) {
        ++this.sessionEpoch; this.handleDetach();
      }
      throw error;
    }
  }

  /** Bound input never follows this adapter to a new tab or document. A command
   * already sent can have effects even when its late result is rejected. */
  public captureInputSession(): CdpDomainProxy {
    if (!this.isAttached()) throw new Error('[DebuggerAdapter] Input session unavailable');
    const contents = this.activeWebContents!;
    const epoch = this.sessionEpoch, documentEpoch = this.inputDocumentEpoch;
    const inputGuard = createAgentInputGuard(contents);
    const current = () => this.sessionEpoch === epoch && this.inputDocumentEpoch === documentEpoch &&
      this.activeWebContents === contents && !contents.isDestroyed() && this.isAttached();
    return new Proxy({}, {
      get: (_target, method: string) => {
        if (typeof method !== 'string') return undefined;
        return async (params?: Record<string, unknown>) => {
          if (!current()) throw new Error('[DebuggerAdapter] Input session changed before dispatch');
          inputGuard.before(`Input.${method}`, params);
          const release = beginAgentPointerInput(contents, `Input.${method}`, params);
          let result: unknown;
          try { result = await contents.debugger.sendCommand(`Input.${method}`, params); } finally { release(); }
          if (!current()) throw new Error('[DebuggerAdapter] Input session changed after dispatch');
          inputGuard.confirmed(`Input.${method}`, params);
          return result;
        };
      },
    });
  }

  /**
   * Detaches from current target cleanly.
   */
  public async detach(): Promise<void> { ++this.sessionEpoch; await this.detachCurrent(); }

  private async detachCurrent(): Promise<void> {
    this.removeSessionListeners?.(); this.removeSessionListeners = undefined;
    if (this.activeWebContents && !this.activeWebContents.isDestroyed()) {
      try {
        if (this.activeWebContents.debugger.isAttached()) {
          this.activeWebContents.debugger.detach();
        }
      } catch (err) {
        console.warn('[DebuggerAdapter] Error during detach:', safeErrorNameForLog(err));
      }
    }
    this.handleDetach();
  }

  private handleDetach(): void {
    if (this.activeWebContents) clearAgentPointerInput(this.activeWebContents);
    this.removeSessionListeners?.(); this.removeSessionListeners = undefined;
    const previousTabId = this.activeTabId;
    this.attached = false;
    this.directInputGuard = undefined;
    this.activeWebContents = undefined;
    this.activeTabId = undefined;
    if (previousTabId) {
      this.emit('detached', { tabId: previousTabId });
      this.emit('disconnect');
    }
  }
}
