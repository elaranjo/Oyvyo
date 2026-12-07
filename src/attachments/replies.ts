import type { ChatMessage } from '../main/tabs';

/** Volatile replies can be displayed in the owning chat but never reused as plain history. */
export const attachmentReplies = new WeakSet<ChatMessage>();

export function bindAttachmentReply(
  message: ChatMessage,
  lifetimes: AbortSignal[],
  expiredText: string
): void {
  attachmentReplies.add(message);
  const target = new WeakRef(message);
  const revoked = AbortSignal.any(lifetimes);
  const redact = () => {
    const reply = target.deref();
    if (!reply) return;
    for (const key of Object.keys(reply) as (keyof ChatMessage)[]) {
      if (key !== 'id' && key !== 'role') delete reply[key];
    }
    reply.text = expiredText;
  };
  if (revoked.aborted) redact();
  else revoked.addEventListener('abort', redact, { once: true });
}
