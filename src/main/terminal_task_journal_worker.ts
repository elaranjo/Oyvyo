import type { TerminalResultAcknowledgement } from '../tools/terminal_task_results';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { TerminalTaskJournal, TerminalJournalVersionError, TerminalJournalPathError } from './terminal_task_journal';
import type { ProfileContext } from '../profiles/schemas';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';

export type TerminalJournalRequest = { id: number; context: ProfileContext } & (
  { operation: 'prepare'; receipt: TerminalWindowCloseReceipt } |
  { operation: 'finalize'; receipt: TerminalReconciliationReceipt } |
  { operation: 'acknowledge'; reference: TerminalResultAcknowledgement } |
  { operation: 'list' | 'deleteAll' }
);
export type TerminalJournalReply = { id: number; operation: TerminalJournalRequest['operation'] } & (
  { ok: true; value: ReturnType<TerminalTaskJournal['list']> | null } |
  { ok: false; code: 'version' | 'path' | 'transaction' }
);
// The backend is synchronous inside this dedicated thread, so messages commit in order.
// No raw error strings or receipt bodies are reflected to the host on failure.
if (!isMainThread && parentPort) {
  const journal = new TerminalTaskJournal(workerData.rootDirectory);
  const port = parentPort;
  port.on('message', (request: TerminalJournalRequest) => {
    let reply: TerminalJournalReply;
    try {
      if (!Number.isSafeInteger(request.id) || request.id < 1 || !request.context.partition.startsWith('persist:')) throw new Error();
      let value: ReturnType<TerminalTaskJournal['list']> | null = null;
      switch (request.operation) {
        case 'prepare': journal.prepare(request.context, request.receipt); break;
        case 'finalize': journal.finalize(request.context, request.receipt); break;
        case 'acknowledge': journal.acknowledge(request.context,request.reference);break;
        case 'list': value = journal.list(request.context); break;
        case 'deleteAll': journal.deleteAll(request.context); break;
        default: throw new Error();
      }
      reply = { id: request.id, operation: request.operation, ok: true, value };
    } catch (error) {
      reply = { id: request.id, operation: request.operation, ok: false,
        code: error instanceof TerminalJournalVersionError ? 'version' : error instanceof TerminalJournalPathError ? 'path' : 'transaction' };
    }
    port.postMessage(reply);
  });
}
