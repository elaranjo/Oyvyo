import { randomUUID } from 'node:crypto';
import type { Client } from 'chrome-remote-interface';
import { isProtectedAuthUrl } from '../security/protected_auth';

export interface AgentDocumentIdentity { frameId: string; loaderId: string; epoch: number; }

/** Host-only evaluator. Never retries a script or falls back to the page world. */
export class AgentWorld {
  private readonly unavailable = new WeakSet<Client>();
  private readonly epochs = new WeakMap<Client, { revision: number }>();
  private readonly name = `oyvyo-agent-${randomUUID()}`;

  public async evaluate<T>(client: Client, expression: string, scopeIsCurrent: () => boolean, options?: { timeoutMs?: number }): Promise<T | undefined> {
    if (options?.timeoutMs !== undefined && (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0 || options.timeoutMs > 5000)) return undefined;
    return this.withContext(client, async contextId => {
      const result = await client.Runtime.evaluate({ expression, contextId, awaitPromise: true, returnByValue: true,
        ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }) });
      if (result.exceptionDetails) throw new Error('Isolated evaluation failed');
      return result.result.value as T;
    }, scopeIsCurrent);
  }

  public isCurrentDocument(client: Client, document: AgentDocumentIdentity): boolean {
    return !this.unavailable.has(client) && this.epochs.get(client)?.revision === document.epoch;
  }

  public async withContext<T>(client: Client, operation: (contextId: number, document: AgentDocumentIdentity) => Promise<T>, scopeIsCurrent: () => boolean): Promise<T | undefined> {
    try {
      if (this.unavailable.has(client) || !scopeIsCurrent()) return undefined;
      let epoch = this.epochs.get(client);
      if (!epoch) {
        epoch = { revision: 0 };
        const tracked = epoch;
        try {
          for (const event of ['Runtime.executionContextsCleared', 'Page.frameNavigated', 'Page.frameDetached', 'disconnect']) {
            client.on(event, () => { ++tracked.revision; });
          }
        } catch {
          this.unavailable.add(client);
          return undefined;
        }
        this.epochs.set(client, epoch);
      }
      await client.Page.enable();
      const revision = epoch.revision;
      const current = () => epoch.revision === revision && scopeIsCurrent();
      const before = (await client.Page.getFrameTree()).frameTree.frame;
      if (!before.id || !before.loaderId || isProtectedAuthUrl(before.url) || !current()) return undefined;
      const world = await client.Page.createIsolatedWorld({ frameId: before.id, worldName: this.name, grantUniveralAccess: false });
      if (!Number.isSafeInteger(world.executionContextId) || world.executionContextId <= 0 || !current()) return undefined;
      const value = await operation(world.executionContextId, { frameId: before.id, loaderId: before.loaderId, epoch: revision });
      if (!current()) return undefined;
      const after = (await client.Page.getFrameTree()).frameTree.frame;
      if (!current() || before.id !== after.id || before.loaderId !== after.loaderId || isProtectedAuthUrl(after.url)) return undefined;
      return value;
    } catch {
      // Transport/context destruction is unavailable evidence, not permission
      // to repeat the script against another document or expose raw errors.
      return undefined;
    }
  }
}
