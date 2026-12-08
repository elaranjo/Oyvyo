import { createHash, randomUUID } from 'node:crypto';
import { AttachmentClarification } from './task';
import type { AttachmentAccess } from './access';

type Receipt = { success: boolean; error?: string; queued?: boolean };
export const receivedUpdate = 'Anexo recebido. Aguardando a próxima decisão da tarefa.';
export const finishedBeforeUpdate =
  'A tarefa terminou ou foi cancelada antes de incorporar o anexo. O arquivo continua disponível nesta conversa.';

/** Retransmission belongs to the original conversation, even after the task has ended. */
const deliveries = new WeakMap<object, Map<string, { digest: string; result: Promise<Receipt> }>>();
export function deliverAttachmentOnce(
  conversation: object,
  requestId: string,
  ids: string[],
  question: string,
  deliver: () => Promise<Receipt>
): Promise<Receipt> {
  const requests = deliveries.get(conversation) ?? new Map();
  const digest = createHash('sha256')
    .update(JSON.stringify([ids, question]))
    .digest('hex');
  const existing = requests.get(requestId);
  if (existing)
    return existing.digest === digest
      ? existing.result
      : Promise.resolve({ success: false, error: 'Identificador de envio já utilizado para outro pedido.' });
  const result = Promise.resolve().then(deliver);
  requests.set(requestId, { digest, result });
  deliveries.set(conversation, requests);
  return result;
}

/** Order independent chat turns so a follower sees the evidence committed by its
 * predecessor. Live browser-task updates bypass this queue and use its inbox. */
export class AttachmentChatQueue {
  private tails = new WeakMap<object, Promise<void>>();
  private cancellations = new Map<string, Set<AbortController>>();

  submit<T>(conversation: object, windowId: string, activeTask: boolean, config: AbortSignal,
    run: (signal: AbortSignal, waited: boolean) => Promise<T>): Promise<T> {
    const previous = activeTask ? undefined : this.tails.get(conversation);
    const cancel = new AbortController();
    const group = this.cancellations.get(windowId) ?? new Set();
    group.add(cancel);
    this.cancellations.set(windowId,group);
    const signal = AbortSignal.any([cancel.signal, config, AbortSignal.timeout(10 * 60_000)]);
    const delivery = (async () => {
      if (previous) await previous;
      signal.throwIfAborted();
      return run(signal, !!previous);
    })();
    const settled = delivery.then(()=>{},()=>{});
    if (!activeTask) this.tails.set(conversation,settled);
    void settled.then(() => {
      group.delete(cancel);
      if (!group.size && this.cancellations.get(windowId) === group) this.cancellations.delete(windowId);
      if (this.tails.get(conversation) === settled) this.tails.delete(conversation);
    });
    return delivery;
  }

  abort(windowId: string): boolean {
    const group = this.cancellations.get(windowId);
    if (!group?.size) return false;
    for (const controller of group) controller.abort();
    return true;
  }
}

/** Private queue. The wakeup can invalidate an unexecuted plan without exposing the file to it. */
export class TaskAttachmentInbox {
  readonly wakeup = 'attachment-update-' + randomUUID();
  private pending: { access: AttachmentAccess; report: (message: string) => void }[] = [];
  private retained = new Set<AttachmentAccess>();
  private closed = false;
  get waiting() {
    return this.pending.length > 0;
  }
  get hasSources() {
    return this.retained.size > 0;
  }

  constructor(private revoke: () => void) {}

  add(access: AttachmentAccess, report: (message: string) => void): boolean {
    if (this.closed || access.signal.aborted) return false;
    this.retained.add(access);
    access.signal.addEventListener('abort', this.revoke, { once: true });
    this.pending.push({ access, report });
    report(receivedUpdate);
    return true;
  }

  async apply(incorporate: (access: AttachmentAccess) => Promise<string>): Promise<void> {
    for (const item of [...this.pending]) {
      if (this.closed) return;
      item.access.check();
      let message: string;
      try {
        message = await incorporate(item.access);
      } catch (error) {
        if (!this.closed && error instanceof AttachmentClarification) {
          this.pending.shift();
          item.report('Anexo incorporado. ' + error.message);
        }
        throw error;
      }
      if (this.closed) return;
      item.access.check();
      this.pending.shift();
      item.report(message);
    }
  }

  close(): void {
    this.closed = true;
    for (const item of this.pending.splice(0)) item.report(finishedBeforeUpdate);
    for (const access of this.retained) {
      access.signal.removeEventListener('abort', this.revoke);
      access.close();
    }
    this.retained.clear();
  }
}
