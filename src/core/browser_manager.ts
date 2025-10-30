import CDP from 'chrome-remote-interface';
import type { Client } from 'chrome-remote-interface';

type TargetDescriptor = Awaited<ReturnType<typeof CDP.List>> extends (infer U)[]
  ? U
  : never;

export interface BrowserManagerOptions {
  host?: string;
  port?: number;
}

/**
 * BrowserManager wraps chrome-remote-interface to provide a single point of
 * access to the DevTools Protocol target that the agents operate on.
 */
export class BrowserManager {
  private client?: Client;
  private readonly host: string;
  private readonly port: number;

  constructor(options: BrowserManagerOptions = {}) {
    this.host = options.host ?? 'localhost';
    this.port = options.port ?? 9222;
  }

  public async connect(): Promise<Client | undefined> {
    if (this.client) {
      return this.client;
    }
    try {
      const target = await this.targetPage();
      if (!target) {
        // eslint-disable-next-line no-console
        console.warn('[BrowserManager] No inspectable targets found.');
        return undefined;
      }
      const endpoint = target.webSocketDebuggerUrl;
      if (!endpoint) {
        // eslint-disable-next-line no-console
        console.warn(
          '[BrowserManager] Target missing webSocketDebuggerUrl, cannot attach.',
        );
        return undefined;
      }
      this.client = await CDP({
        host: this.host,
        port: this.port,
        target: endpoint,
      });
      return this.client;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(
        `[BrowserManager] Failed to connect to CDP at ws://${this.host}:${this.port}`,
        error,
      );
      return undefined;
    }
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

  public async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = undefined;
    }
  }
}

export default BrowserManager;
