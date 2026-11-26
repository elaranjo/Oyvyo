import type { ProfileContext } from '../profiles/schemas';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import { isTerminalContinuationContext, type TerminalContinuationContext } from '../tools/terminal_task_continuation';
import { isTerminalResultAcknowledgement, type TerminalResultAcknowledgement, type TerminalContinuationSummary } from '../tools/terminal_task_results';
import { projectTerminalJournalResult, terminalJournalResultId } from './terminal_task_journal';

type Entry = { owner: ProfileContext; receipt: TerminalReconciliationReceipt; context: TerminalContinuationContext; claim?: symbol; adopted: boolean; capturedAtMs: number };
export interface TerminalContinuationLease {
  readonly receipt: TerminalReconciliationReceipt;
  readonly context: TerminalContinuationContext;
  current(): boolean;
  adopt(): void;
  release(): void;
}
/** Volatile host-only context. Captured only after committed receipt delivery, never serialized. */
export class TerminalContinuationStore {
  #entries = new Map<string, Entry>();
  #closed = false;
  constructor(private isCurrent: (context: ProfileContext) => boolean, private changed: (context: ProfileContext) => void = () => {}) {}
  toJSON(): undefined { return undefined; }
  #key(context: ProfileContext, id: string): string { return JSON.stringify([context.id, context.partition, id]); }
  #assert(context: ProfileContext): void {
    if (this.#closed || context.status !== 'active' || !/^(persist:|private:).+/.test(context.partition) || !this.isCurrent(context)) throw new Error('Terminal continuation context unavailable');
  }
  #notify(context: ProfileContext): void { try { this.changed(context); } catch { /* Mount/focus fetch can recover a missed empty notification. */ } }
  assertCapacity(context: ProfileContext): void {
    this.#assert(context);
    let own = 0;
    for (const entry of this.#entries.values()) if (entry.owner.id === context.id && entry.owner.partition === context.partition) own++;
    if (own >= 128 || this.#entries.size >= 256) throw new Error('Terminal continuation capacity reached');
  }
  capture(context: ProfileContext, receipt: TerminalReconciliationReceipt, checkpoint: unknown, signal: AbortSignal): boolean {
    this.#assert(context);
    if (signal.aborted) throw new Error('Terminal continuation capture expired');
    const safe = projectTerminalJournalResult(context.id, receipt);
    if (safe.goal === 'complete' || !isTerminalContinuationContext(checkpoint, safe.scope.task_id, safe.scope.objective_revision)) return false;
    const key = this.#key(context, terminalJournalResultId(safe)), prior = this.#entries.get(key);
    if (prior) {
      if (prior.claim || JSON.stringify(prior.receipt) !== JSON.stringify(safe) ||
          Object.keys(checkpoint).some(field => checkpoint[field as keyof TerminalContinuationContext] !== prior.context[field as keyof TerminalContinuationContext])) throw new Error('Terminal continuation already captured');
      return true;
    }
    this.assertCapacity(context);
    this.#entries.set(key, { owner: structuredClone(context), receipt: safe, context: structuredClone(checkpoint), adopted: false, capturedAtMs: Date.now() });
    this.#notify(context);
    return true;
  }
  available(context: ProfileContext, reference: TerminalResultAcknowledgement): boolean {
    try { this.#assert(context); } catch { return false; }
    if (!isTerminalResultAcknowledgement(reference)) return false;
    const entry = this.#entries.get(this.#key(context, reference.id));
    return Boolean(entry && !entry.claim && entry.receipt.evidenceSha256 === reference.evidenceSha256);
  }
  list(context: ProfileContext): TerminalContinuationSummary[] {
    this.#assert(context);
    return [...this.#entries.values()].filter(entry => entry.owner.id === context.id && entry.owner.partition === context.partition && !entry.claim)
      .map(entry => ({ id: terminalJournalResultId(entry.receipt), evidenceSha256: entry.receipt.evidenceSha256,
        goal: entry.receipt.goal as 'pending' | 'uncertain', capturedAtMs: entry.capturedAtMs }))
      .sort((a,b) => b.capturedAtMs-a.capturedAtMs);
  }
  claim(context: ProfileContext, reference: TerminalResultAcknowledgement): TerminalContinuationLease {
    this.#assert(context);
    if (!this.available(context, reference)) throw new Error('Terminal continuation unavailable');
    const key = this.#key(context, reference.id), entry = this.#entries.get(key)!, token = Symbol();
    entry.claim = token; this.#notify(context);
    let released = false;
    const current = () => !released && !this.#closed && this.isCurrent(entry.owner) && this.#entries.get(key) === entry && entry.claim === token;
    return {
      receipt: structuredClone(entry.receipt), context: structuredClone(entry.context), current,
      adopt: () => { if (!current()) throw new Error('Terminal continuation retired'); entry.adopted = true; },
      release: () => {
        if (released) return; released = true;
        if (this.#entries.get(key) !== entry || entry.claim !== token) return;
        if (entry.adopted) this.#entries.delete(key); else entry.claim = undefined;
        this.#notify(entry.owner);
      },
    };
  }
  discardPrivate(context: ProfileContext): void {
    if (!context.partition.startsWith('private:')) throw new Error('Expected private continuation context');
    for (const [key, entry] of this.#entries) if (entry.owner.id === context.id && entry.owner.partition === context.partition) this.#entries.delete(key);
  }
  discardProfile(profileId: string): void { for (const [key, entry] of this.#entries) if (entry.owner.id === profileId) this.#entries.delete(key); }
  clear(): void {
    const owners = new Map<string,ProfileContext>();
    for (const entry of this.#entries.values()) owners.set(JSON.stringify([entry.owner.id,entry.owner.partition]),entry.owner);
    this.#entries.clear();for (const owner of owners.values()) this.#notify(owner);
  }
  close(): void { this.#closed = true; this.clear(); }
}
