import { randomBytes } from 'crypto';
import type { BrowserWindow } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { isRecoveredTaskDeliveryReference, type RecoveredTaskDeliveryReference } from '../tools/recovered_task_delivery';
import { profileIpcManager } from '../profiles/profile_ipc';
import { resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';

type Entry = {
  context: { id: string; partition: string }; owner: BrowserWindow; reference: RecoveredTaskDeliveryReference;
  current: () => boolean; controller: AbortController; published: boolean; operation?: Promise<boolean>;
  commit: (signal: AbortSignal, isReceiptCurrent: () => boolean) => Promise<void>; finish: (result: boolean) => void;
  beginCommit: () => void;
};
/** A visible renderer commit is delivery evidence, not user consent or proof of
 * the world effect. Native completion must already have been independently assessed. */
export class RecoveredTaskDeliveryStore {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly waitForRendererMs = 10_000) {}
  prepare(options: { context: ProfileContext; owner: BrowserWindow; messageId: string; textSha256: string; signal: AbortSignal;
    isCurrent: () => boolean; commit: (signal: AbortSignal, isReceiptCurrent: () => boolean) => Promise<void> }, timeoutMs = this.waitForRendererMs) {
    if (this.entries.size >= 32 || options.context.status !== 'active' || options.context.partition !== `persist:profile-${options.context.id}` ||
        options.signal.aborted || !options.isCurrent() || !Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new Error('Recovery delivery unavailable');
    const reference: RecoveredTaskDeliveryReference = { messageId: options.messageId, textSha256: options.textSha256, token: randomBytes(32).toString('hex') };
    if (!isRecoveredTaskDeliveryReference(reference)) throw new Error('Invalid recovery delivery reference');
    let resolve!: (value: boolean) => void;
    const done = new Promise<boolean>(r => { resolve = r; });
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined, finished = false;
    const abort = () => { controller.abort(); finish(false); };
    const finish = (result: boolean) => {
      if (finished) return;
      finished = true; clearTimeout(timer); options.signal.removeEventListener('abort', abort);
      this.entries.delete(reference.token); resolve(result);
    };
    const entry: Entry = { context: { id: options.context.id, partition: options.context.partition }, owner: options.owner, reference,
      current: options.isCurrent, controller, published: false, commit: options.commit, finish, beginCommit: () => clearTimeout(timer) };
    this.entries.set(reference.token, entry);
    options.signal.addEventListener('abort', abort, { once: true });
    timer = setTimeout(abort, timeoutMs); timer.unref?.();
    if (options.signal.aborted) abort();
    return { reference: { ...reference }, done,
      published: () => { if (finished || !options.isCurrent() || options.signal.aborted) { abort(); return; } entry.published = true; },
      dispose: abort,
    };
  }
  async confirm(context: ProfileContext, owner: BrowserWindow, reference: RecoveredTaskDeliveryReference, callerCurrent: () => boolean): Promise<boolean> {
    if (!isRecoveredTaskDeliveryReference(reference)) return false;
    const entry = this.entries.get(reference.token);
    const current = () => {
      try { return Boolean(entry && entry.published && !entry.controller.signal.aborted && entry.owner === owner && !owner.isDestroyed() &&
        context.status === 'active' && context.id === entry.context.id && context.partition === entry.context.partition &&
        reference.messageId === entry.reference.messageId && reference.textSha256 === entry.reference.textSha256 && callerCurrent() && entry.current()); }
      catch { return false; }
    };
    if (!entry || !current()) return false;
    if (!entry.operation) {
      entry.beginCommit();
      entry.operation = (async () => {
        // Stop waiting-for-render timeout once a valid renderer has confirmed.
        // Native calls still have their own deadline and parent shutdown signal.
        let result = false;
        try { await entry.commit(entry.controller.signal, current); result = current(); }
        catch { result = false; }
        entry.finish(result); return result;
      })();
    }
    return entry.operation;
  }
  clear(profileId?: string): void { for (const entry of [...this.entries.values()]) if (!profileId || entry.context.id === profileId) { entry.controller.abort(); entry.finish(false); } }
}
export function registerRecoveredTaskDeliveryIpc(store: RecoveredTaskDeliveryStore): void {
  profileIpcManager.registerProfileScopedHandler<unknown, {success: boolean}>('agent-recovered-delivery-confirm', async (context, payload, event, current) => {
    if (!isRecoveredTaskDeliveryReference(payload)) return { success: false };
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller || !current()) return { success: false };
    return { success: await store.confirm(context, caller.window, payload, current) };
  });
}
