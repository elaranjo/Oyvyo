import { expect, it, vi } from 'vitest';
import type { AttachmentAccess } from '../attachments/access';
import { finishedBeforeUpdate, receivedUpdate, TaskAttachmentInbox } from '../attachments/task_updates';

it.each(['incorporated', 'finished', 'cancelled'])(
  'reports the actual state of a queued attachment: %s',
  async (outcome) => {
    const cancel = new AbortController();
    const close = vi.fn(() => cancel.abort());
    const access = {
      signal: cancel.signal,
      check: () => cancel.signal.throwIfAborted(),
      close
    } as unknown as AttachmentAccess;
    const messages: string[] = [];
    const revoke = vi.fn();
    const inbox = new TaskAttachmentInbox(revoke);
    expect(inbox.add(access, (message) => messages.push(message))).toBe(true);
    expect(messages).toEqual([receivedUpdate]);
    if (outcome === 'incorporated') {
      await inbox.apply(async () => 'Anexo incorporado à tarefa.');
      expect(inbox.waiting).toBe(false);
      expect(close).not.toHaveBeenCalled();
    } else if (outcome === 'cancelled') cancel.abort();
    inbox.close();
    expect(messages).toEqual([
      receivedUpdate,
      outcome === 'incorporated' ? 'Anexo incorporado à tarefa.' : finishedBeforeUpdate
    ]);
    expect(close).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledTimes(outcome === 'cancelled' ? 1 : 0);
    expect(inbox.add(access, () => {})).toBe(false);
  }
);
