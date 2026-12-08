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

it.each(['cancel','timeout'])('keeps an interrupted read out of the next request on %s', async outcome => {
  const {AttachmentChatQueue} = await import('../attachments/task_updates.js');
  const queue = new AttachmentChatQueue();
  const owner = {}, config = new AbortController();
  const dispatch = vi.fn();
  const first = queue.submit(owner,'window',false,config.signal,async signal => {
    dispatch('first');
    await new Promise<void>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const waiting = queue.submit(owner,'window',false,config.signal,async ()=>dispatch('obsolete'));
  if (outcome === 'cancel') expect(queue.abort('window')).toBe(true);
  else config.abort(new DOMException('deadline','TimeoutError'));
  expect((await Promise.allSettled([first,waiting])).map(result=>result.status)).toEqual(['rejected','rejected']);
  await queue.submit(owner,'window',false,new AbortController().signal,async ()=>dispatch('retry'));
  expect(dispatch.mock.calls.flat()).toEqual(['first','retry']);
});
