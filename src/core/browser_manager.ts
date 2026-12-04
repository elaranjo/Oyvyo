import {inspectCapturePng,capturePngFitsLimits} from './capture_png';
import { LAYOUT_STABILITY_SOURCE } from './layout_stability';
import { observeNetworkIdle, type NetworkIdleClient } from './network_idle';
import { DOM_STABILITY_SOURCE } from './dom_stability';
import { AGENT_PRESENTATION_SOURCE } from '../ai/agent_presentation';
import { BoundedCapture, type CaptureLease } from './bounded_capture';
import { AgentNodeGraphs, AGENT_NODE_GRAPH_SOURCE, type AgentNodeGraphReference } from './agent_node_graph';
import { FOCUSED_CONTROL_SOURCE } from '../ai/focused_control';
import { ACTIONABILITY_SOURCE, type TargetOperation } from '../ai/actionability';
import type { AXNodeSnapshot } from '../ai/accessibility_tree';
import { randomUUID } from 'node:crypto';
import { decodePdf, type PdfRead } from './agent_pdf';
import { AgentWorld, type AgentDocumentIdentity } from './agent_world';
import { AgentPointerTargets, type AgentPointerReference } from './agent_pointer_target';
import { readExactPointerHit } from './exact_pointer_hit';
import CDP, { type Client } from 'chrome-remote-interface';
import { t } from '../i18n/i18n';
import { WebContentsDebuggerAdapter } from './debugger_adapter';
import { AgentInputInterruptedError, isAgentInputFenceCurrent } from './agent_input_fence';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isProtectedAuthUrl } from '../security/protected_auth';
import { safeErrorNameForLog } from '../security/log_redaction';

export type TargetDescriptor = Awaited<ReturnType<typeof CDP.List>> extends (infer U)[]
  ? U
  : never;

export type AgentDocumentReference = Readonly<AgentDocumentIdentity>;

export interface BrowserManagerOptions {
  host?: string;
  port?: number;
  maxConnectAttempts?: number;
  connectRetryDelayMs?: number;
  onScreenshotMetrics?: (metrics: {
    outcome: 'captured' | 'unavailable' | 'failed';
    bytes: number;
    durationMs: number;
  }) => void;
}

export interface TargetHint {
  url?: string;
  title?: string;
  targetId?: string;
  webContents?: any;
}

export type TabInfoProvider = (tabId?: string) => { webContents: any; tabId: string } | undefined;
export interface ScreenshotCaptureOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
}

export interface StabilityOptions {
  timeoutMs?: number;
  networkTimeoutMs?: number;
  mutationSilenceMs?: number;
  signal?: AbortSignal;
}


function isValidScreenshotLimit(value: number | undefined): boolean {
  return value === undefined || (Number.isSafeInteger(value) && value > 0);
}


export type ScreenshotProvider = (tabId?: string, options?: ScreenshotCaptureOptions) => Promise<string | undefined>;

export interface PageStateDivergence {
  diverged: boolean;
  reason?: string;
  type?: 'modal_appeared' | 'navigation_unexpected' | 'alert_appeared' | 'dom_disruption';
  timestamp?: number;
}

/**
 * BrowserManager wraps chrome-remote-interface and Electron WebContentsDebuggerAdapter
 * to provide dynamic access to the DevTools Protocol target that agents operate on,
 * supporting active tab retargeting, network/DOM stabilization, and lifecycle monitoring.
 */
export class BrowserManager {
  private client?: Client;
  private pdfDocument?: { client: Client; key: string; result: Promise<PdfRead> };
  private readonly agentWorld = new AgentWorld();
  private readonly agentPointerTargets = new AgentPointerTargets();
  private readonly agentNodeGraphs = new AgentNodeGraphs();
  private agentScopeRevision = 0;
  private rendererWaitTransitionRevision?: number;
  private readonly rendererWaitRetirements = new Set<() => Promise<boolean>>();
  private readonly agentDocuments = new WeakMap<AgentDocumentReference, { client: Client; current: () => boolean }>();
  private debuggerAdapter: WebContentsDebuggerAdapter = new WebContentsDebuggerAdapter();
  private currentTabId?: string;
  private pinnedTaskTabId?: string;
  private currentTargetId?: string;
  private currentProfileContext?: ProfileContext;
  private screenshotProvider?: ScreenshotProvider;
  private activeTabProvider?: TabInfoProvider;
  private readonly host: string;
  private readonly port: number;
  private readonly maxConnectAttempts: number;
  private readonly connectRetryDelayMs: number;
  private readonly onScreenshotMetrics?: BrowserManagerOptions['onScreenshotMetrics'];
  private lastWatchedUrl?: string;
  private expectedNavigationUrl?: string;
  private targetLifecycleHandler?: (event: { type: 'destroyed' | 'disconnected'; tabId?: string; targetId?: string }) => void;

  constructor(options: BrowserManagerOptions = {}) {
    this.host = options.host ?? 'localhost';
    this.port = options.port ?? 9222;
    this.maxConnectAttempts = options.maxConnectAttempts ?? 20;
    this.connectRetryDelayMs = options.connectRetryDelayMs ?? 250;
    this.onScreenshotMetrics = options.onScreenshotMetrics;
  }

  public setActiveTabProvider(provider: TabInfoProvider): void {
    this.activeTabProvider = provider;
  }

  public setTargetLifecycleHandler(handler?: (event: { type: 'destroyed' | 'disconnected'; tabId?: string; targetId?: string }) => void): void {
    this.targetLifecycleHandler = handler;
  }

  public getCurrentTabId(): string | undefined {
    return this.currentTabId;
  }

  /** Keep every CDP attach path bound to the tab owned by the running task. */
  public pinTaskTarget(tabId: string): boolean {
    if (!tabId || (this.pinnedTaskTabId && this.pinnedTaskTabId !== tabId)) return false;
    this.pinnedTaskTabId = tabId;
    return true;
  }

  public transferTaskTarget(fromTabId: string, toTabId: string): boolean {
    if (!toTabId || this.pinnedTaskTabId !== fromTabId) return false;
    this.pinnedTaskTabId = toTabId;
    return true;
  }

  public releaseTaskTarget(tabId: string): void {
    if (this.pinnedTaskTabId === tabId) this.pinnedTaskTabId = undefined;
  }

  /** Witness a top-frame redirect without exporting an anchor's tracking parameters. */
  public watchSelectedLink(href: string) {
    const tab = this.activeTabProvider?.(this.currentTabId);
    if (!this.currentTabId || tab?.tabId !== this.currentTabId || !tab?.webContents) return;
    const contents = tab.webContents as Electron.WebContents;
    if (contents.isDestroyed() || !/^https?:\/\//i.test(href)) return;
    const revision = this.agentScopeRevision;
    let started = false;
    let destination: string | undefined;
    let committed: string | undefined;
    const start = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (!event.isMainFrame || event.isSameDocument) return;
      started = event.url === href;
      destination = started ? href : undefined;
      committed = undefined;
    };
    const redirect = (event: Electron.Event<Electron.WebContentsDidRedirectNavigationEventParams>) => {
      if (started && event.isMainFrame && !event.isSameDocument) destination = event.url;
    };
    const commit = (_event: Electron.Event, url: string) => {
      committed = started && url === destination ? url : undefined;
      started = false;
    };
    contents.on('did-start-navigation', start);
    contents.on('did-redirect-navigation', redirect);
    contents.on('did-navigate', commit);
    return {
      matches: (url: string) => this.agentScopeRevision === revision && this.currentTabId === tab.tabId &&
        committed === url && !contents.isDestroyed() && contents.getURL() === url,
      close: () => {
        contents.off('did-start-navigation', start);
        contents.off('did-redirect-navigation', redirect);
        contents.off('did-navigate', commit);
      }
    };
  }

  public getAgentScopeRevision(): number { return this.agentScopeRevision; }

  /** Remembered IDs select a destination; they do not prove that its physical
   * transport still exists. This check never reconnects or grants input. */
  public isAgentScopeCurrent(scope: { profileId: string; tabId: string }): boolean {
    try {
      if (this.currentTabId !== scope.tabId || this.currentProfileContext?.id !== scope.profileId ||
          !this.client || this.rendererWaitTransitionRevision !== undefined) return false;
      if (this.client === (this.debuggerAdapter as unknown as Client)) {
        const contents = this.debuggerAdapter.getAttachedWebContents();
        return Boolean(contents && !contents.isDestroyed() && this.debuggerAdapter.isAttached() &&
          this.debuggerAdapter.getAttachedTabId() === scope.tabId);
      }
      return Boolean(this.currentTargetId);
    } catch { return false; }
  }

  public getCurrentProfileId(): string | undefined {
    return this.currentProfileContext?.id;
  }

  public getCurrentTargetId(): string | undefined {
    return this.currentTargetId;
  }

  public async listTargets(): Promise<TargetDescriptor[]> {
    try {
      const targets = (await CDP.List({
        host: this.host,
        port: this.port,
      })) as TargetDescriptor[];
      return Array.isArray(targets) ? targets : [];
    } catch (error) {
      console.warn('[BrowserManager] Failed to list targets:', safeErrorNameForLog(error));
      return [];
    }
  }

  public async targetPage(): Promise<TargetDescriptor | undefined> {
    const targets = await this.listTargets();
    if (this.currentTargetId) {
      const matched = targets.find((t) => (t as any).id === this.currentTargetId);
      if (matched && this.isAgentPageTarget(matched)) return matched;
    }
    const candidates = targets.filter((target) => this.isAgentPageTarget(target));
    // Sem correspondência explícita, uma escolha entre várias páginas também
    // é insegura: o agente poderia marcar uma aba diferente da ativa.
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  private isAgentPageTarget(target: TargetDescriptor): boolean {
    if (target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
    const url = target.url ?? '';
    return !isProtectedAuthUrl(url) && !url.startsWith('devtools://') && !url.startsWith('chrome-devtools://') &&
      !url.startsWith('file://') && !url.startsWith('data:') && url !== 'about:blank';
  }

  /**
   * Connects to a target. If tabId is specified or previously set, attaches to that tab.
   */
  public async connect(): Promise<Client | undefined> {
    // If client exists and is alive, return it
    if (this.client) {
      const attachedWebContents = this.debuggerAdapter.getAttachedWebContents();
      const attachedUrl = typeof attachedWebContents?.getURL === 'function'
        ? attachedWebContents.getURL()
        : undefined;
      if (isProtectedAuthUrl(attachedUrl)) {
        await this.disconnect();
        return undefined;
      }
      try {
        await this.client.Runtime.evaluate({
          expression: "'ping'",
          awaitPromise: true,
        });
        return this.client;
      } catch (err) {
        // An invalidated action fence prevents the ping; it does not mean the
        // debugger disconnected. Preserve the client until the action unwinds.
        if (err instanceof AgentInputInterruptedError) return undefined;
        console.warn('[BrowserManager] Existing client unresponsive, reconnecting...', safeErrorNameForLog(err));
        this.client = undefined;
      }
    }

    // Prioritize in-process active tab debugger
    if (this.activeTabProvider) {
      try {
        const activeTab = this.activeTabProvider(this.currentTabId);
        if (activeTab?.webContents && !activeTab.webContents.isDestroyed?.()) {
          const client = await this.attachToWebContents(activeTab.webContents, activeTab.tabId);
          if (client) {
            return client;
          }
        }
      } catch (error) {
        console.warn('[BrowserManager] Failed to attach in-process debugger via activeTabProvider:', safeErrorNameForLog(error));
      }
    }

    // When operating in in-process mode (activeTabProvider present), do not poll non-existent external ports
    if (this.activeTabProvider) {
      return undefined;
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxConnectAttempts; attempt += 1) {
      try {
        const target = await this.targetPage();
        if (!target) {
          lastError = new Error('No inspectable targets found.');
        } else {
          const endpoint = target.webSocketDebuggerUrl;
          if (!endpoint) {
            lastError = new Error('Target missing webSocketDebuggerUrl.');
          } else {
            this.currentTargetId = (target as any).id;
            this.client = await CDP({
              host: this.host,
              port: this.port,
              target: endpoint,
            });

            // Setup disconnect handler
            this.client.on('disconnect', () => {
              console.warn(t('browserManager.cdp_disconnected'));
              this.client = undefined;
            });

            await this.setupTargetListeners();
            return this.client;
          }
        }
      } catch (error) {
        lastError = error;
      }

      if (attempt < this.maxConnectAttempts) {
        await new Promise((resolve) => setTimeout(resolve, this.connectRetryDelayMs));
      }
    }

    console.warn('[BrowserManager] Failed to connect to CDP.', {
      attempts: this.maxConnectAttempts,
      errorName: safeErrorNameForLog(lastError),
    });
    return undefined;
  }

  public getProfileContext(): ProfileContext | undefined {
    return this.currentProfileContext;
  }

  public setProfileContext(context?: ProfileContext): void {
    // A detour through another profile retires existing document leases even
    // if the caller restores the original context before an awaited reply.
    if (context !== this.currentProfileContext) {
      const revision = ++this.agentScopeRevision;
      this.pdfDocument = undefined;
      if (this.rendererWaitRetirements.size) {
        this.rendererWaitTransitionRevision = revision;
        void Promise.allSettled([...this.rendererWaitRetirements].map(retire => Promise.resolve().then(retire))).finally(() => {
          if (this.rendererWaitTransitionRevision === revision) this.rendererWaitTransitionRevision = undefined;
        });
      }
    }
    this.currentProfileContext = context;
  }

  /**
   * Attaches debugger directly to a WebContents for in-process CDP automation.
   */
  public async attachToWebContents(webContents: any, tabId: string, hintedUrl?: string): Promise<Client | undefined> {
    if (this.pinnedTaskTabId && this.pinnedTaskTabId !== tabId) return undefined;
    const revision = ++this.agentScopeRevision;
    this.pdfDocument = undefined;
    this.rendererWaitTransitionRevision = revision;
    try {
    const currentUrl = typeof webContents?.getURL === 'function' ? webContents.getURL() : undefined;
    if (isProtectedAuthUrl(hintedUrl) || isProtectedAuthUrl(currentUrl)) {
      await this.disconnect();
      return undefined;
    }
    if (this.client) await this.retirePresentationBeforeDetach(revision);
    if (revision !== this.agentScopeRevision) return undefined;
    this.currentTabId = tabId;
    this.currentProfileContext = webContents
      ? windowContextRegistry.getContextForSender(webContents)
      : undefined;
    const ok = await this.debuggerAdapter.attach(webContents, tabId);
    if (revision !== this.agentScopeRevision) return undefined;
    if (ok) {
      this.client = this.debuggerAdapter as any;
      await this.immunizePageAgainstResizing();
      // A returned document can still contain a hidden presentation lease from
      // an earlier attachment. Only retire older revisions in this manager's
      // isolated world; concurrent captures from the new revision remain owned.
      await this.agentWorld.evaluate(this.client!,
        `${AGENT_PRESENTATION_SOURCE}.retireCapturesBefore(${revision})`,
        () => revision === this.agentScopeRevision && this.client === (this.debuggerAdapter as unknown as Client) &&
          this.currentTabId === tabId && this.debuggerAdapter.getAttachedWebContents() === webContents);
      return revision === this.agentScopeRevision ? this.client : undefined;
    }
    this.client = undefined;
    return undefined;
    } finally {
      if (this.rendererWaitTransitionRevision === revision) this.rendererWaitTransitionRevision = undefined;
    }
  }

  /**
   * Dynamically retargets CDP to a specific tab.
   */
  public async attachToTab(
    tabId: string,
    hint?: TargetHint | TargetDescriptor,
  ): Promise<Client | undefined> {
    if (this.pinnedTaskTabId && this.pinnedTaskTabId !== tabId) return undefined;
    const revision = ++this.agentScopeRevision;
    this.pdfDocument = undefined;
    this.rendererWaitTransitionRevision = revision;
    try {
    const hintedUrl = hint && typeof (hint as any).webSocketDebuggerUrl !== 'string'
      ? (hint as TargetHint).url
      : (hint as TargetDescriptor | undefined)?.url;
    if (isProtectedAuthUrl(hintedUrl)) {
      await this.disconnect();
      return undefined;
    }
    if (hint && (hint as TargetHint).webContents) {
      return this.attachToWebContents((hint as TargetHint).webContents, tabId, hintedUrl);
    }

    if (this.activeTabProvider) {
      const tab = this.activeTabProvider(tabId);
      if (tab?.webContents && !tab.webContents.isDestroyed?.()) {
        return this.attachToWebContents(tab.webContents, tabId, hintedUrl);
      }
    }

    if (this.currentTabId === tabId && this.client) {
      try {
        await this.client.Runtime.evaluate({
          expression: "'ping'",
          awaitPromise: true,
        });
        return this.client;
      } catch {
        this.client = undefined;
      }
    }

    this.currentTabId = tabId;

    if (this.activeTabProvider) {
      console.warn(`[BrowserManager] No matching tab found for tab ${tabId}`);
      return undefined;
    }

    let matchedTarget: TargetDescriptor | undefined;
    const hintedTarget = hint && typeof (hint as any).webSocketDebuggerUrl === 'string'
      ? hint as TargetDescriptor
      : undefined;
    const targetHint = hint && !hintedTarget ? hint as TargetHint : undefined;

    // did-navigate pode chegar alguns ms antes de CDP.List refletir a nova
    // URL. Tentar novamente evita fechar o cliente válido durante essa janela.
    for (let attempt = 0; attempt < 20 && !matchedTarget; attempt += 1) {
      const targets = await this.listTargets();
      if (hintedTarget && this.isAgentPageTarget(hintedTarget)) {
        matchedTarget = targets.find((t) => (t as any).id === (hintedTarget as any).id) ?? hintedTarget;
      } else if (targetHint) {
        if (targetHint.targetId) {
          matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && (t as any).id === targetHint.targetId);
        }
        if (!matchedTarget && targetHint.url) {
          matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && t.url === targetHint.url);
          if (!matchedTarget) {
            const normalize = (u?: string) => {
              if (!u) return '';
              try {
                const parsed = new URL(u);
                return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
              } catch {
                return u.trim().replace(/\/$/, '');
              }
            };
            const normHint = normalize(targetHint.url);
            matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && normalize(t.url) === normHint);
          }
        }
        if (!matchedTarget && targetHint.title) {
          matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && t.title === targetHint.title);
        }
      } else {
        // Nunca escolher outro documento como fallback: isso injeta SoM no
        // BrowserWindow/DevTools quando a aba ainda está carregando.
        const candidates = targets.filter((t) => this.isAgentPageTarget(t));
        if (candidates.length === 1) matchedTarget = candidates[0];
      }
      if (!matchedTarget && attempt < 19) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }

    if (!matchedTarget || !matchedTarget.webSocketDebuggerUrl) {
      console.warn(`[BrowserManager] No matching target found for tab ${tabId}`);
      return undefined;
    }

    if (this.client) {
      await this.retirePresentationBeforeDetach(revision);
      if (revision !== this.agentScopeRevision) return undefined;
      try {
        await this.client.close();
      } catch (err) {
        console.warn('[BrowserManager] Error closing previous tab client:', safeErrorNameForLog(err));
      }
      this.client = undefined;
    }

    this.currentTargetId = (matchedTarget as any).id;

    try {
      this.client = await CDP({
        host: this.host,
        port: this.port,
        target: matchedTarget.webSocketDebuggerUrl,
      });

      this.client.on('disconnect', () => {
        console.warn(t('browserManager.cdp_disconnected'));
        this.client = undefined;
      });

      await this.setupTargetListeners();
      return this.client;
    } catch (error) {
      console.error(`[BrowserManager] Failed to attach to tab ${tabId}:`, safeErrorNameForLog(error));
      this.client = undefined;
      return undefined;
    }
    } finally {
      if (this.rendererWaitTransitionRevision === revision) this.rendererWaitTransitionRevision = undefined;
    }
  }

  private async setupTargetListeners(): Promise<void> {
    if (!this.client) return;

    try {
      const targetApi = this.client.Target as any;
      if (targetApi) {
        if (typeof targetApi.setDiscoverTargets === 'function') {
          await targetApi.setDiscoverTargets({ discover: true });
        }
        if (typeof targetApi.targetDestroyed === 'function') {
          targetApi.targetDestroyed(({ targetId }: { targetId: string }) => {
            if (targetId === this.currentTargetId) {
              console.warn(`[BrowserManager] Target ${targetId} for current tab destroyed`);
              this.client = undefined;
              this.currentTargetId = undefined;
              this.targetLifecycleHandler?.({ type: 'destroyed', tabId: this.currentTabId, targetId });
            }
          });
        }
      }
    } catch {
      // Ignore if Target domain is restricted on sub-targets
    }

    await this.immunizePageAgainstResizing();
  }

  private async immunizePageAgainstResizing(): Promise<void> {
    if (!this.client?.Page) return;

    try {
      if (typeof this.client.Page.enable === 'function') {
        await this.client.Page.enable();
      }
      if (typeof this.client.Page.addScriptToEvaluateOnNewDocument === 'function') {
        await this.client.Page.addScriptToEvaluateOnNewDocument({
          source: `
            (() => {
              const noop = () => {};
              try {
                window.resizeTo = noop;
                window.resizeBy = noop;
                window.moveTo = noop;
                window.moveBy = noop;
                Object.defineProperties(window, {
                  resizeTo: { value: noop, writable: false, configurable: false },
                  resizeBy: { value: noop, writable: false, configurable: false },
                  moveTo: { value: noop, writable: false, configurable: false },
                  moveBy: { value: noop, writable: false, configurable: false },
                });
              } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
              try {
                if (typeof Element !== 'undefined' && Element.prototype) {
                  Element.prototype.requestFullscreen = () => Promise.reject(new Error('Fullscreen disabled'));
                  Element.prototype.webkitRequestFullscreen = noop;
                  (Element.prototype as any).mozRequestFullScreen = noop;
                  (Element.prototype as any).msRequestFullscreen = noop;
                }
                if (typeof document !== 'undefined') {
                  document.exitFullscreen = () => Promise.resolve();
                  (document as any).webkitExitFullscreen = noop;
                }
              } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
            })();
          `,
        });
      }
    } catch {
      // Ignore if Page domain is not supported in mocks or restricted
    }
  }

  public async ensureConnection(): Promise<Client | undefined> {
    return this.connect();
  }

  public getCDP(): Client | undefined {
    return this.client;
  }

  public getClient(): Client | undefined {
    return this.client;
  }

  public async evaluate<T = unknown>(expression: string): Promise<T | undefined> {
    const client = await this.ensureConnection();
    if (!client) {
      const contents = this.debuggerAdapter.getAttachedWebContents();
      if (!contents || isAgentInputFenceCurrent(contents)) console.warn(t('browserManager.evaluate_no_connection'));
      return undefined;
    }
    try {
      const result = await client.Runtime.evaluate({
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      return result.result.value as T;
    } catch (error) {
      console.error('[BrowserManager] evaluate failed:', safeErrorNameForLog(error));
      return undefined;
    }
  }

  public async evaluateAgent<T = unknown>(expression: string, options?: { isCurrent: () => boolean; timeoutMs: number }): Promise<T | undefined> {
    const readIsCurrent = () => { try { return options?.isCurrent() !== false; } catch { return false; } };
    if (!readIsCurrent()) return undefined;
    const client = await this.ensureConnection();
    if (!client || !readIsCurrent()) return undefined;
    const revision = this.agentScopeRevision;
    const tabId = this.currentTabId;
    const profileId = this.currentProfileContext?.id;
    const targetId = this.currentTargetId;
    return this.agentWorld.evaluate<T>(client, expression, () =>
      readIsCurrent() && this.agentScopeRevision === revision && this.client === client && this.currentTabId === tabId && this.currentProfileContext?.id === profileId && this.currentTargetId === targetId, options);
  }

  public async readAgentPdf(url: string): Promise<PdfRead | undefined> {
    const client = this.client;
    const revision = this.agentScopeRevision;
    if (!client) return undefined;
    return this.agentWorld.withContext(client, async (_context, document) => {
      const frame = (await client.Page.getFrameTree()).frameTree.frame;
      if (frame.id !== document.frameId || frame.loaderId !== document.loaderId ||
          frame.mimeType !== 'application/pdf' || frame.url.split('#')[0] !== url.split('#')[0]) return undefined;
      const key = JSON.stringify([revision, document, frame.url]);
      if (this.pdfDocument?.client !== client || this.pdfDocument.key !== key) {
        const result = client.Page.getResourceContent({ frameId: frame.id, url: frame.url })
          .then(resource => resource.base64Encoded ? decodePdf(resource.content) : { status: 'unavailable' } as const)
          .catch((): PdfRead => ({ status: 'unavailable' }));
        this.pdfDocument = { client, key, result };
        void result.then(value => {
          if (value.status === 'unavailable' && this.pdfDocument?.result === result) this.pdfDocument = undefined;
        }, () => { if (this.pdfDocument?.result === result) this.pdfDocument = undefined; });
      }
      return this.pdfDocument.result;
    }, () => this.client === client && this.agentScopeRevision === revision);
  }

  public async captureAgentDocument(client: Client): Promise<AgentDocumentReference | undefined> {
    const revision = this.agentScopeRevision, tab = this.currentTabId, profile = this.currentProfileContext?.id, target = this.currentTargetId;
    const current = () => this.agentScopeRevision === revision && this.client === client && this.currentTabId === tab && this.currentProfileContext?.id === profile && this.currentTargetId === target;
    const identity = await this.agentWorld.withContext(client, async (_contextId, document) => document, current);
    if (!identity || !current()) return undefined;
    const reference = Object.freeze({ ...identity });
    this.agentDocuments.set(reference, { client, current });
    return reference;
  }

  /** Read-only evidence uses the same private document lease as AX targeting. */
  public async isAgentDocumentCurrent(client: Client, document: AgentDocumentReference): Promise<boolean> {
    const lease = this.agentDocuments.get(document);
    if (!lease || lease.client !== client || !lease.current()) return false;
    const current = await this.agentWorld.withContext(client, async (_contextId, actual) =>
      actual.frameId === document.frameId && actual.loaderId === document.loaderId && actual.epoch === document.epoch, lease.current);
    return current === true && lease.current();
  }

  public async captureAgentNodeGraph(): Promise<AgentNodeGraphReference | undefined> {
    const client = this.client;
    const document = client && await this.captureAgentDocument(client);
    if (!client || !document) return undefined;
    return this.agentNodeGraphs.capture(client, () => this.isAgentDocumentCurrent(client, document),
      () => this.evaluateInAgentDocument(client, document, AGENT_NODE_GRAPH_SOURCE));
  }

  public releaseAgentNodeGraph(reference: AgentNodeGraphReference): void { this.agentNodeGraphs.retire(reference); }

  public async isAgentNodeGraphCurrent(reference: AgentNodeGraphReference): Promise<boolean> {
    return Boolean(this.client && await this.agentNodeGraphs.isCurrent(this.client, reference));
  }

  public async captureAgentPointer(client: Client, document: AgentDocumentReference, point: { x: number; y: number }): Promise<AgentPointerReference | undefined> {
    const lease = this.agentDocuments.get(document);
    if (!lease || lease.client !== client || !lease.current()) return undefined;
    return this.agentPointerTargets.capture(client, point, () => this.isAgentDocumentCurrent(client, document), currentPoint =>
      this.agentWorld.withContext(client, async (contextId, actual) => {
        if (actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch) return undefined;
        return readExactPointerHit(client, contextId, actual.frameId, currentPoint);
      }, lease.current));
  }

  public async isAgentPointerCurrent(client: Client, reference: AgentPointerReference): Promise<boolean> {
    return this.agentPointerTargets.isCurrent(client, reference);
  }

  /** Mutations must use the admitted private document, without reconnect or replay. */
  public async evaluateInAgentDocument<T = unknown>(client: Client, document: AgentDocumentReference, expression: string): Promise<T | undefined> {
    const lease = this.agentDocuments.get(document);
    if (!lease || lease.client !== client || !lease.current()) return undefined;
    return this.agentWorld.withContext(client, async (contextId, actual) => {
      if (!lease.current() || actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch) return undefined;
      const result = await client.Runtime.evaluate({ expression, contextId, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) return undefined;
      return result.result.value as T;
    }, lease.current);
  }

  public async isAxTargetCurrent(client: Client, node: AXNodeSnapshot, document: AgentDocumentReference, operation: TargetOperation = 'click'): Promise<boolean> {
    return this.checkAxTarget(client, node, document, operation, false, false);
  }

  public async isAxTextTargetFocused(client: Client, node: AXNodeSnapshot, document: AgentDocumentReference, afterOwnMutation = false): Promise<boolean> {
    return this.checkAxTarget(client, node, document, 'text', true, afterOwnMutation);
  }

  private async checkAxTarget(client: Client, node: AXNodeSnapshot, document: AgentDocumentReference, operation: TargetOperation, requireFocus: boolean, afterOwnMutation: boolean): Promise<boolean> {
    const lease = this.agentDocuments.get(document);
    if (!lease || lease.client !== client || !lease.current() || !node.isActionable || node.disabled || !Number.isSafeInteger(node.backendDOMNodeId) || node.backendDOMNodeId! <= 0 || !node.bounds || !node.center) return false;
    const objectGroup = `oyvyo-ax-${randomUUID()}`;
    const valid = await this.agentWorld.withContext(client, async (contextId, actual) => {
      if (actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch) return false;
      const tree = await client.Accessibility.getPartialAXTree({ backendNodeId: node.backendDOMNodeId, fetchRelatives: false });
      const matches = tree.nodes.filter(candidate => candidate.backendDOMNodeId === node.backendDOMNodeId && !candidate.ignored);
      const candidate = matches[0];
      if (matches.length !== 1 || candidate.role?.value?.toLowerCase() !== node.role.toLowerCase() || (typeof candidate.name?.value === 'string' ? candidate.name.value.trim() : undefined) !== node.name || (!afterOwnMutation && candidate.value?.value !== node.value) || candidate.properties?.some(property => property.name === 'disabled' && property.value.value === true)) return false;
      const resolved = await client.DOM.resolveNode({ backendNodeId: node.backendDOMNodeId, executionContextId: contextId, objectGroup });
      if (!resolved.object.objectId || !lease.current()) return false;
      const result = await client.Runtime.callFunctionOn({ objectId: resolved.object.objectId,
        functionDeclaration: `function(point, bounds, operation, requireFocus) {
          if (!this.isConnected || typeof this.getBoundingClientRect !== 'function' || (requireFocus && ${FOCUSED_CONTROL_SOURCE}() !== this)) return false;
          const rect = this.getBoundingClientRect();
          return ${ACTIONABILITY_SOURCE}({ el: this, rect: { x: rect.x, y: rect.y, width: bounds.width, height: bounds.height }, text: this.innerText, value: this.value }, point, operation);
        }`, arguments: [{ value: node.center }, { value: node.bounds }, { value: operation }, { value: requireFocus }], returnByValue: true });
      return !result.exceptionDetails && result.result.value === true;
    }, lease.current).finally(async () => { try { await client.Runtime.releaseObjectGroup({ objectGroup }); } catch { /* Best-effort release after context destruction. */ } });
    return valid === true && lease.current() && this.agentWorld.isCurrentDocument(client, document);
  }

  public async resolveSelector(selector: string): Promise<{ x: number; y: number } | undefined> {
    const client = await this.ensureConnection();
    if (!client) {
      return undefined;
    }

    try {
      const doc = await client.DOM.getDocument({ depth: 0 });
      const rootNodeId = doc.root.nodeId;

      const { nodeId } = await client.DOM.querySelector({
        nodeId: rootNodeId,
        selector: selector,
      });

      if (!nodeId) {
        console.warn('[BrowserManager] Selector did not match an element.');
        return undefined;
      }

      try {
        await client.Runtime.evaluate({
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (el) {
                el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
                return true;
              }
              return false;
            })()
          `,
          awaitPromise: true,
        });
        await new Promise((r) => setTimeout(r, 50));
      } catch (scrollError) {
        console.warn('[BrowserManager] Failed to scroll element into view:', safeErrorNameForLog(scrollError));
      }

      try {
        const { model } = await client.DOM.getBoxModel({ nodeId });
        const x = (model.content[0] + model.content[4]) / 2;
        const y = (model.content[1] + model.content[5]) / 2;
        return { x, y };
      } catch (boxError) {
        const rect = await client.Runtime.evaluate({
          expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
            })()
          `,
          awaitPromise: true,
          returnByValue: true,
        });

        if (rect && rect.result && rect.result.value) {
          const res = rect.result.value as { x: number; y: number; width: number; height: number };
          if (!res || (res.width === 0 && res.height === 0)) {
            console.warn('[BrowserManager] Element selector has 0 dimensions (hidden/detached).');
            return undefined;
          }
          return { x: res.x, y: res.y };
        }

        throw boxError;
      }
    } catch (error) {
      console.error(t('browserManager.resolve_selector_failed'), safeErrorNameForLog(error));
      return undefined;
    }
  }


  public setScreenshotProvider(provider: ScreenshotProvider): void {
    this.screenshotProvider = provider;
  }

  private readonly screenshotCapture = new BoundedCapture();

  public async captureScreenshot(tabId?: string, options?: ScreenshotCaptureOptions): Promise<string | undefined> {
    const observer = this.onScreenshotMetrics;
    if (!observer) {
      if (this.rendererWaitTransitionRevision === this.agentScopeRevision) return undefined;
      return this.screenshotCapture.run(lease => this.captureScreenshotCurrent(lease, tabId, options), options?.signal, options?.timeoutMs);
    }
    const started = performance.now();
    const record = (outcome: 'captured' | 'unavailable' | 'failed', bytes = 0) => {
      try { observer({ outcome, bytes, durationMs: Math.max(0, performance.now() - started) }); }
      catch { /* Diagnostic observers cannot change capture behavior. */ }
    };
    if (this.rendererWaitTransitionRevision === this.agentScopeRevision) {
      record('unavailable');
      return undefined;
    }
    try {
      const frame = await this.screenshotCapture.run(lease => this.captureScreenshotCurrent(lease, tabId, options), options?.signal, options?.timeoutMs);
      record(frame ? 'captured' : 'unavailable', frame ? Buffer.byteLength(frame, 'base64') : 0);
      return frame;
    } catch (error) {
      record('failed');
      throw error;
    }
  }

  private async captureScreenshotCurrent(lease: CaptureLease, tabId?: string, options?: ScreenshotCaptureOptions): Promise<string | undefined> {
    if (!isValidScreenshotLimit(options?.maxBytes) ||
        !isValidScreenshotLimit(options?.maxWidth) ||
        !isValidScreenshotLimit(options?.maxHeight)) return undefined;
    const targetTabId = tabId ?? this.currentTabId;
    if (targetTabId && this.currentTabId !== targetTabId) {
      const attached = await this.attachToTab(targetTabId);
      if (!attached) return undefined;
    }
    lease.assertCurrent();
    const client = await this.ensureConnection();
    lease.assertCurrent();
    if (this.rendererWaitTransitionRevision === this.agentScopeRevision) return undefined;
    const revision = this.agentScopeRevision, profile = this.currentProfileContext?.id, target = this.currentTargetId;
    const styleEmitter = client as unknown as { on(event:string,listener:()=>void):unknown; off(event:string,listener:()=>void):unknown } | undefined;
    const styleEvents = ['CSS.styleSheetChanged', 'CSS.styleSheetAdded', 'CSS.styleSheetRemoved', 'CSS.fontsUpdated'];
    let styleListeners = false, styleMonitoring = false, styleChanged = false;
    const onStyleChange = () => { if (styleMonitoring) styleChanged = true; };
    const releaseStyleMonitoring = async () => {
      if (!styleListeners || !styleEmitter) return;
      styleListeners = false; styleMonitoring = false;
      for (const event of styleEvents) styleEmitter.off(event, onStyleChange);
    };
    lease.onRetire(releaseStyleMonitoring);
    const assertCurrent = () => {
      lease.assertCurrent();
      if (styleChanged) throw new Error('Capture CSS changed');
      if (revision !== this.agentScopeRevision || this.client !== client || this.currentTabId !== targetTabId ||
          this.currentProfileContext?.id !== profile || this.currentTargetId !== target) throw new Error('Capture scope changed');
    };
    const overlayToken = `capture-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let overlaysHidden = false;
    let overlayDocument: AgentDocumentIdentity | undefined;
    const physicalCurrent = () => this.client === client && this.currentTabId === targetTabId && this.currentTargetId === target;
    let restoring: Promise<unknown> | undefined;
    const restore = () => {
      if (restoring) return restoring;
      if (!overlaysHidden || !client?.Runtime?.evaluate) return Promise.resolve();
      overlaysHidden = false;
      const expression = `${AGENT_PRESENTATION_SOURCE}.restoreCapture(${JSON.stringify(overlayToken)})`;
      restoring = this.agentWorld.withContext(client, async (contextId, document) => {
        if (!overlayDocument || document.frameId !== overlayDocument.frameId || document.loaderId !== overlayDocument.loaderId) return false;
        const result = await client.Runtime.evaluate({ expression, contextId, returnByValue: true, awaitPromise: true });
        return !result.exceptionDetails && result.result.value === true;
      }, physicalCurrent);
      return restoring!;
    };
    lease.onRetire(restore);
    const collect = async (): Promise<string | undefined> => {
      try {
        if (!client || typeof client.CSS?.enable !== 'function' || typeof client.DOM?.enable !== 'function' ||
            typeof styleEmitter?.on !== 'function' || typeof styleEmitter.off !== 'function') return undefined;
        styleListeners = true;
        for (const event of styleEvents) styleEmitter.on(event, onStyleChange);
        await client.DOM.enable(); await client.CSS.enable();
        assertCurrent();
        const hidden = await this.agentWorld.withContext(client, async (contextId, document) => {
          overlayDocument = document;
          overlaysHidden = true;
          const result = await client.Runtime.evaluate({ expression: `(() => { const presentation = ${AGENT_PRESENTATION_SOURCE}; presentation.retireCapturesBefore(${revision}); return presentation.beginCapture(${JSON.stringify(overlayToken)}, ${revision}); })()`, contextId, returnByValue: true, awaitPromise: true });
          if (result.exceptionDetails) return undefined;
          return result.result.value;
        }, () => { try { assertCurrent(); return true; } catch { return false; } });
        if (!Number.isInteger(hidden) || Number(hidden) < 0 || Number(hidden) > 192) return undefined;
        if (lease.signal.aborted) { await restore(); return undefined; }
        // Initial CSS.enable enumeration and owned overlay setup are complete.
        // Retire on any later event, even if CSS returns to its original text.
        // CSS remains enabled for this transport; do not disable another reader.
        styleMonitoring = true;
        if (this.screenshotProvider) {
          try {
            const data = await this.screenshotProvider(targetTabId, { ...options, signal: lease.signal });
            assertCurrent();
            // The configured provider is scoped to the Electron tab and knows
            // how to resize before encoding. If it fails or violates the
            // requested limits, do not fall back to an unbounded CDP capture.
            return data && capturePngFitsLimits(data, options) ? data : undefined;
          } catch (err) {
            console.warn('[BrowserManager] screenshotProvider falhou:', safeErrorNameForLog(err));
            return undefined;
          }
        }
        assertCurrent();
        if (!client) return undefined;
        if (typeof client.Page?.enable === 'function') await client.Page.enable().catch(() => {});
        assertCurrent();
        if (!options) {
          const { data } = await client.Page.captureScreenshot({ format: 'png' });
          assertCurrent();
          return data && capturePngFitsLimits(data) ? data : undefined;
        }
        const viewport = await this.agentWorld.evaluate<{ width: number; height: number }>(client,
          '({ width: Math.ceil(window.innerWidth), height: Math.ceil(window.innerHeight) })',
          () => { try { assertCurrent(); return true; } catch { return false; } });
        assertCurrent();
        const width = Number(viewport?.width);
        const height = Number(viewport?.height);
        if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return undefined;
        const initialScale = Math.min(
          1,
          (options.maxWidth ?? width) / width,
          (options.maxHeight ?? height) / height,
        );
        let scale = initialScale;
        for (let attempt = 0; attempt < 10; attempt += 1) {
          assertCurrent();
          const { data } = await client.Page.captureScreenshot({
            format: 'png',
            captureBeyondViewport: false,
            clip: { x: 0, y: 0, width, height, scale },
          });
          assertCurrent();
          const dimensions = data ? inspectCapturePng(data) : undefined;
          if (!dimensions) return undefined;
          if (capturePngFitsLimits(data, options)) return data;
          scale *= 0.8;
          if (scale < 0.01) break;
        }
        return undefined;
      } catch (error) {
        console.error('[BrowserManager] captureScreenshot failed:', safeErrorNameForLog(error));
        return undefined;
      }
    };
    let image: string | undefined;
    let restored: unknown;
    try { image = await collect(); }
    finally { try { restored = await restore(); } finally { await releaseStyleMonitoring(); } }
    if (restored !== true) return undefined;
    assertCurrent();
    return image;
  }

  /**
   * Waits until pending network requests remain at 0 for idleTimeMs, or timeout occurs.
   */
  private readonly networkIdleCapture = new BoundedCapture();
  public async waitForNetworkIdle(
    options: { idleTimeMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<boolean> {
    const idleTimeMs = options.idleTimeMs ?? 500, timeoutMs = options.timeoutMs ?? 4000;
    if (!Number.isSafeInteger(idleTimeMs) || idleTimeMs < 1 || idleTimeMs > 30000 ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) return false;
    const revision = this.agentScopeRevision;
    return await this.networkIdleCapture.run(async lease => {
      const client = await this.ensureConnection();
      lease.assertCurrent();
      if (!client || revision !== this.agentScopeRevision) return false;
      return observeNetworkIdle(client as unknown as NetworkIdleClient, idleTimeMs, lease, () => {
        try { lease.assertCurrent(); return this.client === client && this.agentScopeRevision === revision; }
        catch { return false; }
      });
    }, options.signal, timeoutMs) === true;
  }

  /**
   * Observes DOM mutations and waits for a period of silence (e.g. 200ms) without mutations.
   */
  private readonly domStabilityCapture = new BoundedCapture();
  private domStabilityGeneration = 0;
  public async waitForDomMutations(
    options: { silenceMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<boolean> {
    const silenceMs = options.silenceMs ?? 200, timeoutMs = options.timeoutMs ?? 3000;
    if (!Number.isSafeInteger(silenceMs) || silenceMs < 1 || silenceMs > 30000 ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) return false;
    return this.waitInAgentDocument(this.domStabilityCapture, () => ++this.domStabilityGeneration,
      DOM_STABILITY_SOURCE, [silenceMs, timeoutMs], timeoutMs, options.signal);
  }

  /** Shared ownership/cleanup protocol for private DOM and layout waiters. */
  private async waitInAgentDocument(capture: BoundedCapture, nextGeneration: () => number,
    source: string, parameters: number[], timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
    const revision = this.agentScopeRevision;
    if (this.rendererWaitTransitionRevision === revision) return false;
    return await capture.run(async lease => {
      const generation = nextGeneration();
      if (!Number.isSafeInteger(generation)) return false;
      const client = await this.ensureConnection();
      lease.assertCurrent();
      if (!client || revision !== this.agentScopeRevision) return false;
      let owner: { contextId: number; document: AgentDocumentIdentity } | undefined;
      let retirement: Promise<boolean> | undefined;
      const retire = (): Promise<boolean> => {
        if (retirement) return retirement;
        if (!owner || this.client !== client || !this.agentWorld.isCurrentDocument(client, owner.document)) return Promise.resolve(false);
        // Never reacquire a context for cleanup. Only the original private
        // document may retire its own generation; late begin stays retired.
        retirement = client.Runtime.evaluate({ contextId: owner.contextId,
          expression: `${source}.retire(${generation})`, awaitPromise: true, returnByValue: true,
        }).then(result => !result.exceptionDetails && result.result.value === true).catch(() => false);
        return retirement;
      };
      lease.onRetire(retire);
      this.rendererWaitRetirements.add(retire);
      let result: boolean | undefined, cleaned = false;
      try {
        result = await this.agentWorld.withContext(client, async (contextId, document) => {
          lease.assertCurrent(); owner = { contextId, document };
          const receipt = await client.Runtime.evaluate({ contextId,
            expression: `${source}.begin(${generation},${parameters.join(',')})`,
            awaitPromise: true, returnByValue: true });
          return !receipt.exceptionDetails && receipt.result.value === true;
        }, () => {
          try { lease.assertCurrent(); return this.client === client && this.agentScopeRevision === revision; }
          catch { return false; }
        });
      } finally {
        try { cleaned = await retire(); }
        finally { this.rendererWaitRetirements.delete(retire); }
      }
      lease.assertCurrent();
      return result === true && cleaned && this.agentScopeRevision === revision;
    }, signal, timeoutMs) === true;
  }

  /**
   * Waits for layout and scroll position stability across consecutive animation frames.
   */
  private readonly layoutCapture = new BoundedCapture();
  private layoutStabilityGeneration = 0;
  public async waitForLayoutStability(timeoutMs = 1000, signal?: AbortSignal): Promise<boolean> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) return false;
    return this.waitInAgentDocument(this.layoutCapture, () => ++this.layoutStabilityGeneration,
      LAYOUT_STABILITY_SOURCE, [timeoutMs], timeoutMs, signal);
  }

  /**
   * Composite stabilization waiter for SPAs.
   */
  public async waitForStability(
    options: StabilityOptions = {},
  ): Promise<boolean> {
    const timeoutMs = options.timeoutMs ?? 3300;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000 || options.signal?.aborted) return false;
    let timeout: NodeJS.Timeout | undefined;
    let completed = false;
    let closed = false;
    const revision = this.agentScopeRevision;
    const deadline = performance.now() + timeoutMs;
    let abort: (() => void) | undefined;
    try {
      await Promise.race([
        (async () => {
          const settled = await Promise.all([
            this.waitForNetworkIdle({ timeoutMs: Math.min(options.networkTimeoutMs ?? 2500, timeoutMs), signal: options.signal }),
            this.waitForDomMutations({ silenceMs: Math.min(options.mutationSilenceMs ?? 200, timeoutMs), timeoutMs, signal: options.signal }),
          ]);
          // A timed-out waiter must not reconnect CDP after its task detached.
          if (closed || options.signal?.aborted || this.agentScopeRevision !== revision || performance.now() >= deadline) return;
          const remaining = Math.floor(deadline - performance.now());
          if (remaining < 1) return;
          const layout = await this.waitForLayoutStability(Math.min(800, remaining), options.signal);
          completed = !closed && !options.signal?.aborted && performance.now() < deadline &&
            this.agentScopeRevision === revision && settled.every(Boolean) && layout;
        })(),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, timeoutMs);
          abort = resolve;
          options.signal?.addEventListener('abort', abort, { once: true });
          if (options.signal?.aborted) resolve();
        }),
      ]);
    } finally {
      closed = true;
      if (timeout) clearTimeout(timeout);
      if (abort) options.signal?.removeEventListener('abort', abort);
    }
    return completed;
  }

  public setExpectedNavigation(url?: string): void {
    this.expectedNavigationUrl = url;
  }

  /**
   * Inicia o monitoramento ativo de mutações estruturais e modais na página web.
   */
  public async startPageStateWatcher(): Promise<boolean> {
    const client = await this.ensureConnection();
    if (!client) return false;

    try {
      this.lastWatchedUrl = await this.evaluate<string>('window.location.href');
      await this.evaluate(`
        (() => {
          try {
            if (window.__oyvyoStateWatcher) {
              window.__oyvyoStateWatcher.disconnect();
            }

            window.__oyvyoPageState = {
              diverged: false,
              reason: null,
              type: null,
              timestamp: Date.now()
            };

            const isModalOrAlert = (el) => {
              if (!el || el.nodeType !== 1) return null;
              const role = el.getAttribute ? el.getAttribute('role') : null;
              if (role === 'dialog' || role === 'alertdialog' || role === 'alert') {
                const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                return 'Novo elemento com role="' + role + '" detectado' + (text ? ': "' + text + '"' : '');
              }
              const ariaModal = el.getAttribute ? el.getAttribute('aria-modal') : null;
              if (ariaModal === 'true') {
                const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                return 'Modal acessível (aria-modal="true") detectado' + (text ? ': "' + text + '"' : '');
              }
              const classList = el.className && typeof el.className === 'string' ? el.className.toLowerCase() : '';
              if (classList.includes('modal') || classList.includes('popup') || classList.includes('toast-error') || classList.includes('swal2') || classList.includes('reactmodal')) {
                if (el.offsetWidth > 40 && el.offsetHeight > 40) {
                  const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                  return 'Possível modal/overlay/popup detectado' + (text ? ': "' + text + '"' : '');
                }
              }
              return null;
            };

            const observer = new MutationObserver((mutations) => {
              for (const m of mutations) {
                for (const node of m.addedNodes) {
                  if (node.nodeType === 1) {
                    const reason = isModalOrAlert(node);
                    if (reason) {
                      window.__oyvyoPageState = {
                        diverged: true,
                        reason: reason,
                        type: reason.includes('alert') ? 'alert_appeared' : 'modal_appeared',
                        timestamp: Date.now()
                      };
                      return;
                    }
                    const modalChild = node.querySelector && node.querySelector('[role="dialog"], [role="alert"], [aria-modal="true"], .modal, .popup');
                    if (modalChild) {
                      const childReason = isModalOrAlert(modalChild);
                      if (childReason) {
                        window.__oyvyoPageState = {
                          diverged: true,
                          reason: childReason,
                          type: childReason.includes('alert') ? 'alert_appeared' : 'modal_appeared',
                          timestamp: Date.now()
                        };
                        return;
                      }
                    }
                  }
                }
              }
            });

            const root = document.documentElement || document.body;
            if (root) {
              observer.observe(root, {
                childList: true,
                subtree: true,
              });
            }

            window.__oyvyoStateWatcher = observer;
            return true;
          } catch {
            return false;
          }
        })()
      `);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Consulta se o estado da página divergiu (novo modal, redirecionamento ou popup).
   */
  public async checkPageStateDivergence(): Promise<PageStateDivergence> {
    const client = await this.ensureConnection();
    if (!client) return { diverged: false };

    try {
      // 1. Checa mudança de URL inesperada
      const currentUrl = await this.evaluate<string>('window.location.href');
      if (currentUrl && this.lastWatchedUrl && currentUrl !== this.lastWatchedUrl) {
        if (!this.expectedNavigationUrl || !currentUrl.includes(this.expectedNavigationUrl)) {
          return {
            diverged: true,
            type: 'navigation_unexpected',
            reason: `Navegação de página não esperada detectada de "${this.lastWatchedUrl}" para "${currentUrl}".`,
            timestamp: Date.now(),
          };
        }
      }

      // 2. Checa mutações críticas no DOM (modais, alertas, popups)
      const pageState = await this.evaluate<PageStateDivergence>('window.__oyvyoPageState || { diverged: false }');
      if (pageState && pageState.diverged) {
        return pageState;
      }

      return { diverged: false };
    } catch {
      return { diverged: false };
    }
  }

  /**
   * Reseta os alertas de divergência para continuar ou recomeçar a execução.
   */
  public async resetPageStateDivergence(): Promise<void> {
    try {
      this.lastWatchedUrl = await this.evaluate<string>('window.location.href');
      this.expectedNavigationUrl = undefined;
      await this.evaluate(`
        if (window.__oyvyoPageState) {
          window.__oyvyoPageState = { diverged: false, reason: null, type: null, timestamp: Date.now() };
        }
      `);
    } catch {
      // ignore
    }
  }

  /**
   * Desconecta o observador de mutações de estado da página.
   */
  public async stopPageStateWatcher(): Promise<void> {
    try {
      this.lastWatchedUrl = undefined;
      this.expectedNavigationUrl = undefined;
      await this.evaluate(`
        if (window.__oyvyoStateWatcher) {
          window.__oyvyoStateWatcher.disconnect();
          delete window.__oyvyoStateWatcher;
        }
        delete window.__oyvyoPageState;
      `);
    } catch {
      // ignore
    }
  }

  /** Best-effort release while the original transport is still attached. The
   * revision floor also rejects a delayed hide from the retired scope. A lost
   * transport must not hold a user tab transition indefinitely. */
  private async retirePresentationBeforeDetach(revision: number): Promise<void> {
    const client = this.client;
    if (!client) return;
    const tab = this.currentTabId, target = this.currentTargetId;
    const contents = this.debuggerAdapter.getAttachedWebContents();
    if (contents && (contents.isDestroyed() || isProtectedAuthUrl(contents.getURL?.()))) return;
    const current = () => revision === this.agentScopeRevision && this.client === client &&
      this.currentTabId === tab && this.currentTargetId === target &&
      this.debuggerAdapter.getAttachedWebContents() === contents;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled([
          this.agentWorld.evaluate(client, `${AGENT_PRESENTATION_SOURCE}.retireCapturesBefore(${revision})`, current),
          ...[...this.rendererWaitRetirements].map(retire => Promise.resolve().then(retire)),
        ]),
        new Promise<void>(resolve => { timer = setTimeout(resolve, 250); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  }

  public async disconnect(): Promise<void> {
    const revision = ++this.agentScopeRevision;
    this.pdfDocument = undefined;
    this.rendererWaitTransitionRevision = revision;
    try {
    const disconnectedTabId = this.currentTabId;
    if (this.client) await this.retirePresentationBeforeDetach(revision);
    if (revision !== this.agentScopeRevision) return;
    await this.debuggerAdapter.detach();
    if (revision !== this.agentScopeRevision) return;
    if (this.client && typeof (this.client as any).close === 'function') {
      try {
        await (this.client as any).close();
      } catch {
        // The connection is already detached; cleanup is best effort.
      }
    }
    if (revision !== this.agentScopeRevision) return;
    this.client = undefined;
    this.currentTabId = undefined;
    this.currentTargetId = undefined;
    if (disconnectedTabId) this.targetLifecycleHandler?.({ type: 'disconnected', tabId: disconnectedTabId });
    } finally {
      if (this.rendererWaitTransitionRevision === revision) this.rendererWaitTransitionRevision = undefined;
    }
  }

  public async detachFromTab(tabId: string): Promise<void> {
    if (this.currentTabId === tabId || this.debuggerAdapter.getAttachedTabId() === tabId) {
      await this.disconnect();
    }
  }
}

export default BrowserManager;
