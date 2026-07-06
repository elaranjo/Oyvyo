import CDP, { type Client } from 'chrome-remote-interface';
import { t } from '../i18n/i18n';

type TargetDescriptor = Awaited<ReturnType<typeof CDP.List>> extends (infer U)[]
  ? U
  : never;

export interface BrowserManagerOptions {
  host?: string;
  port?: number;
  maxConnectAttempts?: number;
  connectRetryDelayMs?: number;
}

/**
 * BrowserManager wraps chrome-remote-interface to provide a single point of
 * access to the DevTools Protocol target that the agents operate on.
 */
export class BrowserManager {
  private client?: Client;
  private readonly host: string;
  private readonly port: number;
  private readonly maxConnectAttempts: number;
  private readonly connectRetryDelayMs: number;

  constructor(options: BrowserManagerOptions = {}) {
    this.host = options.host ?? 'localhost';
    this.port = options.port ?? 9222;
    this.maxConnectAttempts = options.maxConnectAttempts ?? 20;
    this.connectRetryDelayMs = options.connectRetryDelayMs ?? 250;
  }

  public async connect(): Promise<Client | undefined> {
    // If client exists, check if it's actually alive
    if (this.client) {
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

    // eslint-disable-next-line no-console
    console.warn(
      `[BrowserManager] Failed to connect to CDP at ws://${this.host}:${this.port} after ${this.maxConnectAttempts} attempts`,
      lastError,
    );
    return undefined;
  }

  public async ensureConnection(): Promise<Client | undefined> {
    return this.connect();
  }

  public async targetPage(): Promise<TargetDescriptor | undefined> {
    try {
      const targets = (await CDP.List({
        host: this.host,
        port: this.port,
      })) as TargetDescriptor[];
      return targets.find((target) => target.type === 'page') ?? targets[0];
    } catch (error) {
      console.warn('[BrowserManager] Failed to list targets:', error);
      return undefined;
    }
  }

  public getCDP(): Client | undefined {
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
      // 1. Encontrar o elemento usando DOM.querySelector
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

      // 1.5. Garantir que o elemento seja visível rolando até ele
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
        // Pequeno atraso para o layout estabilizar se necessário
        await new Promise(r => setTimeout(r, 50));
      } catch (scrollError) {
        console.warn('[BrowserManager] Failed to scroll element into view:', scrollError);
      }

      // 2. Tentar obter o modelo de caixa via CDP
      try {
        const { model } = await client.DOM.getBoxModel({ nodeId });
        // content é [x1, y1, x2, y2, x3, y3, x4, y4]
        const x = (model.content[0] + model.content[4]) / 2;
        const y = (model.content[1] + model.content[5]) / 2;
        return { x, y };
      } catch (boxError) {
        console.warn('[BrowserManager] CDP getBoxModel failed, falling back to JS:', boxError);

        // 3. Fallback: Obter coordenadas via JS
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
          returnByValue: true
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

  /**
   * Captura screenshot da página atual via CDP.
   * Retorna PNG em base64 (sem prefixo data:), ou undefined sem conexão.
   */
  public async captureScreenshot(): Promise<string | undefined> {
    const client = await this.ensureConnection();
    if (!client) {
      return undefined;
    }
    try {
      const { data } = await client.Page.captureScreenshot({ format: 'png' });
      return data;
    } catch (error) {
      console.error('[BrowserManager] captureScreenshot failed:', error);
      return undefined;
    }
  }

  public async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = undefined;
    }
  }
}

export default BrowserManager;
