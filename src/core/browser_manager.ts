import CDP, { type Client } from 'chrome-remote-interface';
import { t } from '../i18n/i18n';
import { WebContentsDebuggerAdapter } from './debugger_adapter';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isProtectedAuthUrl } from '../security/protected_auth';

export type TargetDescriptor = Awaited<ReturnType<typeof CDP.List>> extends (infer U)[]
  ? U
  : never;

export interface BrowserManagerOptions {
  host?: string;
  port?: number;
  maxConnectAttempts?: number;
  connectRetryDelayMs?: number;
}

export interface TargetHint {
  url?: string;
  title?: string;
  targetId?: string;
  webContents?: any;
}

export type TabInfoProvider = (tabId?: string) => { webContents: any; tabId: string } | undefined;
export interface ScreenshotCaptureOptions {
  maxBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isValidScreenshotLimit(value: number | undefined): boolean {
  return value === undefined || (Number.isSafeInteger(value) && value > 0);
}

function inspectPngBase64(data: string): { bytes: number; width: number; height: number } | undefined {
  if (!data || data.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
    return undefined;
  }
  const png = Buffer.from(data, 'base64');
  if (png.length < 24 || !png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return undefined;
  return { bytes: png.length, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function screenshotFitsLimits(
  data: string,
  options?: ScreenshotCaptureOptions,
): boolean {
  const dimensions = inspectPngBase64(data);
  return Boolean(
    dimensions &&
    (!options?.maxBytes || dimensions.bytes <= options.maxBytes) &&
    (!options?.maxWidth || dimensions.width <= options.maxWidth) &&
    (!options?.maxHeight || dimensions.height <= options.maxHeight)
  );
}

export type ScreenshotProvider = (tabId?: string, options?: ScreenshotCaptureOptions) => Promise<string | undefined>;
export type FocusCropProvider = (center: { x: number; y: number }, size?: number, tabId?: string) => Promise<string | undefined>;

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
  private debuggerAdapter: WebContentsDebuggerAdapter = new WebContentsDebuggerAdapter();
  private currentTabId?: string;
  private currentTargetId?: string;
  private currentProfileContext?: ProfileContext;
  private screenshotProvider?: ScreenshotProvider;
  private activeTabProvider?: TabInfoProvider;
  private readonly host: string;
  private readonly port: number;
  private readonly maxConnectAttempts: number;
  private readonly connectRetryDelayMs: number;
  private lastWatchedUrl?: string;
  private expectedNavigationUrl?: string;
  private targetLifecycleHandler?: (event: { type: 'destroyed' | 'disconnected'; tabId?: string; targetId?: string }) => void;

  constructor(options: BrowserManagerOptions = {}) {
    this.host = options.host ?? 'localhost';
    this.port = options.port ?? 9222;
    this.maxConnectAttempts = options.maxConnectAttempts ?? 20;
    this.connectRetryDelayMs = options.connectRetryDelayMs ?? 250;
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
      console.warn('[BrowserManager] Failed to list targets:', error);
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
        console.warn('[BrowserManager] Existing client unresponsive, reconnecting...', err);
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
        console.warn('[BrowserManager] Failed to attach in-process debugger via activeTabProvider:', error);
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

    console.warn(
      `[BrowserManager] Failed to connect to CDP at ws://${this.host}:${this.port} after ${this.maxConnectAttempts} attempts`,
      lastError,
    );
    return undefined;
  }

  public getProfileContext(): ProfileContext | undefined {
    return this.currentProfileContext;
  }

  public setProfileContext(context?: ProfileContext): void {
    this.currentProfileContext = context;
  }

  /**
   * Attaches debugger directly to a WebContents for in-process CDP automation.
   */
  public async attachToWebContents(webContents: any, tabId: string, hintedUrl?: string): Promise<Client | undefined> {
    const currentUrl = typeof webContents?.getURL === 'function' ? webContents.getURL() : undefined;
    if (isProtectedAuthUrl(hintedUrl) || isProtectedAuthUrl(currentUrl)) {
      await this.disconnect();
      return undefined;
    }
    this.currentTabId = tabId;
    this.currentProfileContext = webContents
      ? windowContextRegistry.getContextForSender(webContents)
      : undefined;
    const ok = await this.debuggerAdapter.attach(webContents, tabId);
    if (ok) {
      this.client = this.debuggerAdapter as any;
      await this.immunizePageAgainstResizing();
      return this.client;
    }
    this.client = undefined;
    return undefined;
  }

  /**
   * Dynamically retargets CDP to a specific tab.
   */
  public async attachToTab(
    tabId: string,
    hint?: TargetHint | TargetDescriptor,
  ): Promise<Client | undefined> {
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
      try {
        await this.client.close();
      } catch (err) {
        console.warn('[BrowserManager] Error closing previous tab client:', err);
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
      console.error(`[BrowserManager] Failed to attach to tab ${tabId}:`, error);
      this.client = undefined;
      return undefined;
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
      console.warn(t('browserManager.evaluate_no_connection'));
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
      console.error('[BrowserManager] evaluate failed:', error);
      return undefined;
    }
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
        console.warn(`[BrowserManager] Selector not found: ${selector}`);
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
        console.warn('[BrowserManager] Failed to scroll element into view:', scrollError);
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
            console.warn(`[BrowserManager] Element "${selector}" has 0 dimensions (hidden/detached).`);
            return undefined;
          }
          return { x: res.x, y: res.y };
        }

        throw boxError;
      }
    } catch (error) {
      console.error(t('browserManager.resolve_selector_failed'), error);
      return undefined;
    }
  }

  private focusCropProvider?: FocusCropProvider;

  public setScreenshotProvider(provider: ScreenshotProvider): void {
    this.screenshotProvider = provider;
  }

  public setFocusCropProvider(provider: FocusCropProvider): void {
    this.focusCropProvider = provider;
  }

  /**
   * Captures a high-resolution zoomed/cropped region around the specified coordinates (Lupa Visual).
   * Useful for pinpointing cursor offsets and micro-adjustments on small UI controls.
   */
  public async captureFocusCrop(center: { x: number; y: number }, size = 320): Promise<string | undefined> {
    const targetTabId = this.currentTabId;
    if (this.focusCropProvider) {
      try {
        const data = await this.focusCropProvider(center, size, targetTabId);
        if (data && data.length > 0) {
          return data;
        }
      } catch (err) {
        console.warn('[BrowserManager] focusCropProvider falhou; tentando fallback CDP:', err);
      }
    }

    const client = await this.ensureConnection();
    if (!client) {
      return undefined;
    }
    try {
      if (typeof client.Page?.enable === 'function') {
        await client.Page.enable().catch(() => {});
      }
      const half = Math.round(size / 2);
      const clipX = Math.max(0, Math.round(center.x - half));
      const clipY = Math.max(0, Math.round(center.y - half));
      const { data } = await client.Page.captureScreenshot({
        format: 'png',
        clip: {
          x: clipX,
          y: clipY,
          width: size,
          height: size,
          scale: 1,
        },
      });
      return data;
    } catch (error) {
      console.error('[BrowserManager] captureFocusCrop failed:', error);
      return undefined;
    }
  }

  public async captureScreenshot(tabId?: string, options?: ScreenshotCaptureOptions): Promise<string | undefined> {
    if (!isValidScreenshotLimit(options?.maxBytes) ||
        !isValidScreenshotLimit(options?.maxWidth) ||
        !isValidScreenshotLimit(options?.maxHeight)) return undefined;
    const targetTabId = tabId ?? this.currentTabId;
    if (targetTabId && this.currentTabId !== targetTabId) {
      const attached = await this.attachToTab(targetTabId);
      if (!attached) return undefined;
    }
    const client = await this.ensureConnection();
    const overlayToken = `capture-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let overlaysHidden = false;
    try {
      // Exclude only the agent's own presentation markers. Site dialogs and
      // overlays remain visible because they are part of the page being assessed.
      if (client?.Runtime?.evaluate) {
        const expression = `(() => {
          const token = ${JSON.stringify(overlayToken)};
          const stores = window.__oyvyoCaptureOverlayStates || (window.__oyvyoCaptureOverlayStates = new Map());
          const nodes = Array.from(document.querySelectorAll('[id^="oyvyo-som-container"], #oyvyo-virtual-cursor'));
          stores.set(token, nodes.map(node => ({ node, value: node.style.getPropertyValue('visibility'), priority: node.style.getPropertyPriority('visibility') })));
          for (const { node } of stores.get(token)) node.style.setProperty('visibility', 'hidden', 'important');
          return nodes.length;
        })()`;
        const result = await client.Runtime.evaluate({ expression, returnByValue: true, awaitPromise: false });
        overlaysHidden = !result?.exceptionDetails;
      }
      if (this.screenshotProvider) {
        try {
          const data = await this.screenshotProvider(targetTabId, options);
          // The configured provider is scoped to the Electron tab and knows
          // how to resize before encoding. If it fails or violates the
          // requested limits, do not fall back to an unbounded CDP capture.
          return data && screenshotFitsLimits(data, options) ? data : undefined;
        } catch (err) {
          console.warn('[BrowserManager] screenshotProvider falhou:', err);
          return undefined;
        }
      }
      if (!client) return undefined;
      if (typeof client.Page?.enable === 'function') await client.Page.enable().catch(() => {});
      if (!options) {
        const { data } = await client.Page.captureScreenshot({ format: 'png' });
        return data && screenshotFitsLimits(data) ? data : undefined;
      }
      const viewport = await client.Runtime.evaluate({
        expression: '({ width: Math.ceil(window.innerWidth), height: Math.ceil(window.innerHeight) })',
        returnByValue: true,
        awaitPromise: false,
      });
      const width = Number(viewport?.result?.value?.width);
      const height = Number(viewport?.result?.value?.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return undefined;
      const initialScale = Math.min(
        1,
        (options.maxWidth ?? width) / width,
        (options.maxHeight ?? height) / height,
      );
      let scale = initialScale;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const { data } = await client.Page.captureScreenshot({
          format: 'png',
          captureBeyondViewport: false,
          clip: { x: 0, y: 0, width, height, scale },
        });
        const dimensions = data ? inspectPngBase64(data) : undefined;
        if (!dimensions) return undefined;
        if (screenshotFitsLimits(data, options)) return data;
        scale *= 0.8;
        if (scale < 0.01) break;
      }
      return undefined;
    } catch (error) {
      console.error('[BrowserManager] captureScreenshot failed:', error);
      return undefined;
    } finally {
      if (overlaysHidden && client?.Runtime?.evaluate) {
        const expression = `(() => {
          const token = ${JSON.stringify(overlayToken)};
          const stores = window.__oyvyoCaptureOverlayStates;
          const states = stores?.get(token) || [];
          for (const { node, value, priority } of states) {
            if (!node?.isConnected) continue;
            if (value) node.style.setProperty('visibility', value, priority);
            else node.style.removeProperty('visibility');
          }
          stores?.delete(token);
          if (stores?.size === 0) delete window.__oyvyoCaptureOverlayStates;
          return true;
        })()`;
        await client.Runtime.evaluate({ expression, returnByValue: true, awaitPromise: false }).catch(() => undefined);
      }
    }
  }

  /**
   * Waits until pending network requests remain at 0 for idleTimeMs, or timeout occurs.
   */
  public async waitForNetworkIdle(
    options: { idleTimeMs?: number; timeoutMs?: number } = {},
  ): Promise<boolean> {
    const client = await this.ensureConnection();
    if (!client) return false;

    const idleTimeMs = options.idleTimeMs ?? 500;
    const timeoutMs = options.timeoutMs ?? 4000;

    try {
      await client.Network.enable();
    } catch {
      // Network domain may already be enabled
    }

    return new Promise<boolean>((resolve) => {
      let pendingRequests = 0;
      let idleTimer: NodeJS.Timeout | null = null;
      let settled = false;

      const onRequest = () => {
        if (settled) return;
        pendingRequests += 1;
        checkIdle();
      };

      const onFinished = () => {
        if (settled) return;
        pendingRequests = Math.max(0, pendingRequests - 1);
        checkIdle();
      };

      const cleanup = () => {
        if (idleTimer) clearTimeout(idleTimer);
        settled = true;
        if (this.debuggerAdapter && typeof (this.debuggerAdapter as any).off === 'function') {
          (this.debuggerAdapter as any).off('Network.requestWillBeSent', onRequest);
          (this.debuggerAdapter as any).off('Network.loadingFinished', onFinished);
          (this.debuggerAdapter as any).off('Network.loadingFailed', onFinished);
        }
      };

      const overallTimeout = setTimeout(() => {
        cleanup();
        resolve(false);
      }, timeoutMs);

      const checkIdle = () => {
        if (settled) return;
        if (pendingRequests === 0) {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            cleanup();
            clearTimeout(overallTimeout);
            resolve(true);
          }, idleTimeMs);
        } else {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
          }
        }
      };

      if (this.debuggerAdapter && typeof (this.debuggerAdapter as any).on === 'function') {
        (this.debuggerAdapter as any).on('Network.requestWillBeSent', onRequest);
        (this.debuggerAdapter as any).on('Network.loadingFinished', onFinished);
        (this.debuggerAdapter as any).on('Network.loadingFailed', onFinished);
      } else if (client.Network?.requestWillBeSent && typeof client.Network.requestWillBeSent === 'function') {
        try {
          client.Network.requestWillBeSent(onRequest);
          client.Network.loadingFinished?.(onFinished);
          client.Network.loadingFailed?.(onFinished);
        } catch {
          // ignore proxy sendCommand errors
        }
      }

      checkIdle();
    });
  }

  /**
   * Observes DOM mutations and waits for a period of silence (e.g. 200ms) without mutations.
   */
  public async waitForDomMutations(
    options: { silenceMs?: number; timeoutMs?: number } = {},
  ): Promise<boolean> {
    const client = await this.ensureConnection();
    if (!client) return false;

    const silenceMs = options.silenceMs ?? 200;
    const timeoutMs = options.timeoutMs ?? 3000;

    try {
      const evaluation = await client.Runtime.evaluate({
        expression: `
          new Promise((resolve) => {
            let timer = null;
            const timeout = setTimeout(() => {
              if (observer) observer.disconnect();
              resolve(false);
            }, ${timeoutMs});

            const resetTimer = () => {
              if (timer) clearTimeout(timer);
              timer = setTimeout(() => {
                clearTimeout(timeout);
                if (observer) observer.disconnect();
                resolve(true);
              }, ${silenceMs});
            };

            const observer = new MutationObserver(() => {
              resetTimer();
            });

            observer.observe(document.documentElement || document.body, {
              childList: true,
              subtree: true,
              attributes: true,
              characterData: true,
            });

            resetTimer();
          })
        `,
        awaitPromise: true,
        returnByValue: true,
      });

      return Boolean(evaluation?.result?.value);
    } catch {
      return false;
    }
  }

  /**
   * Waits for layout and scroll position stability across consecutive animation frames.
   */
  public async waitForLayoutStability(timeoutMs = 1000): Promise<boolean> {
    const client = await this.ensureConnection();
    if (!client) return false;

    try {
      const result = await client.Runtime.evaluate({
        expression: `
          new Promise((resolve) => {
            let frames = 0;
            const check = () => {
              frames++;
              if (frames >= 3) {
                resolve(true);
                return;
              }
              requestAnimationFrame(check);
            };
            requestAnimationFrame(check);
            setTimeout(() => resolve(false), ${timeoutMs});
          })
        `,
        awaitPromise: true,
        returnByValue: true,
      });
      return Boolean(result?.result?.value);
    } catch {
      return false;
    }
  }

  /**
   * Composite stabilization waiter for SPAs.
   */
  public async waitForStability(
    options: { timeoutMs?: number; networkTimeoutMs?: number; mutationSilenceMs?: number } = {},
  ): Promise<boolean> {
    const timeoutMs = Math.max(0, options.timeoutMs ?? 3300);
    if (timeoutMs === 0) return false;
    let timeout: NodeJS.Timeout | undefined;
    let completed = false;
    try {
      await Promise.race([
        (async () => {
          await Promise.all([
            this.waitForNetworkIdle({ timeoutMs: Math.min(options.networkTimeoutMs ?? 2500, timeoutMs) }),
            this.waitForDomMutations({ silenceMs: Math.min(options.mutationSilenceMs ?? 200, timeoutMs) }),
          ]);
          await this.waitForLayoutStability(Math.min(800, timeoutMs));
          completed = true;
        })(),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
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

  public async disconnect(): Promise<void> {
    const disconnectedTabId = this.currentTabId;
    await this.debuggerAdapter.detach();
    if (this.client && typeof (this.client as any).close === 'function') {
      try {
        await (this.client as any).close();
      } catch {
        // The connection is already detached; cleanup is best effort.
      }
    }
    this.client = undefined;
    this.currentTabId = undefined;
    this.currentTargetId = undefined;
    if (disconnectedTabId) this.targetLifecycleHandler?.({ type: 'disconnected', tabId: disconnectedTabId });
  }

  public async detachFromTab(tabId: string): Promise<void> {
    if (this.currentTabId === tabId || this.debuggerAdapter.getAttachedTabId() === tabId) {
      await this.disconnect();
    }
  }
}

export default BrowserManager;
