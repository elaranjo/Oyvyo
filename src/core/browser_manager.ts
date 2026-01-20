import CDP, { type Client } from 'chrome-remote-interface';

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
    if (this.client) {
      return this.client;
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

  public async targetPage(): Promise<TargetDescriptor | undefined> {
    const targets = (await CDP.List({
      host: this.host,
      port: this.port,
    })) as TargetDescriptor[];
    return targets.find((target) => target.type === 'page') ?? targets[0];
  }

  public getCDP(): Client | undefined {
    return this.client;
  }

  public async evaluate<T = unknown>(expression: string): Promise<T | undefined> {
    if (!this.client) {
      return undefined;
    }
    const result = await this.client.Runtime.evaluate({
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return result.result.value as T;
  }

  public async resolveSelector(selector: string): Promise<{ x: number; y: number } | undefined> {
    if (!this.client) {
      return undefined;
    }

    try {
      // 1. Encontrar o elemento usando DOM.querySelector
      const doc = await this.client.DOM.getDocument({ depth: 0 });
      const rootNodeId = doc.root.nodeId;

      const { nodeId } = await this.client.DOM.querySelector({
        nodeId: rootNodeId,
        selector: selector,
      });

      if (!nodeId) {
        console.warn(`[BrowserManager] Selector not found: ${selector}`);
        return undefined;
      }

      // 1.5. Garantir que o elemento seja visível rolando até ele
      try {
        await this.client.Runtime.evaluate({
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

      // 2. Obter o modelo de caixa (bounding box) atualizado
      const { model } = await this.client.DOM.getBoxModel({ nodeId });

      // content é [x1, y1, x2, y2, x3, y3, x4, y4]
      // Pegar o centro
      const x = (model.content[0] + model.content[4]) / 2;
      const y = (model.content[1] + model.content[5]) / 2;

      return { x, y };
    } catch (error) {
      console.error('[BrowserManager] Failed to resolve selector:', error);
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
