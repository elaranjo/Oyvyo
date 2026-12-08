import type { ChatMessage } from '../main/tabs';

/** Volatile replies can be displayed in the owning chat but never reused as plain history. */
export const attachmentReplies = new WeakSet<ChatMessage>();

const replyRevocations = new WeakMap<ChatMessage, AbortController>();

export function inheritReplyLifetime(child: ChatMessage, parent: ChatMessage): void {
  const lifetime = replyRevocations.get(parent);
  if (lifetime) bindAttachmentReply(child, [lifetime.signal], 'Anexo retirado desta conversa.');
}

export function bindAttachmentReply(
  message: ChatMessage,
  lifetimes: AbortSignal[],
  expiredText: string
): void {
  attachmentReplies.add(message);
  const lifetime = replyRevocations.get(message) ?? new AbortController();
  replyRevocations.set(message, lifetime);
  const target = new WeakRef(message);
  const revoked = AbortSignal.any(lifetimes);
  const redact = () => {
    lifetime.abort();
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
