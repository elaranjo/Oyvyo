import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '../ui/ChatPanel';
import { confirmTranscriptDelivery } from '../ui/chat_delivery';

function pendingAnswer(): ChatMessage {
  const text = 'Horário da exposição — 14h às 18h.';
  return { id: 'answer-13', role: 'assistant', text, success: true, taskOutcome: 'delivery_pending',
    recoveredDelivery: { messageId: 'answer-13', token: 'f'.repeat(64),
      textSha256: createHash('sha256').update(text).digest('hex') } };
}

describe('delivery to the owning chat transcript', () => {
  it('acknowledges the exact published reply without a mounted or focused chat panel', async () => {
    const message = pendingAnswer();
    const confirm = vi.fn(async () => ({ success: true }));
    await confirmTranscriptDelivery([{ id: 'user-1', role: 'user', text: 'Qual é o horário?' }, message], confirm);
    expect(confirm).toHaveBeenCalledExactlyOnceWith(message.recoveredDelivery);
    expect(message.taskOutcome).toBe('delivery_pending');
  });

  it.each<Partial<ChatMessage>>([
    { id: 'different' }, { role: 'user' }, { text: 'Different edition' }, { success: false },
    { taskOutcome: 'suspended' }, { recoveredDelivery: undefined },
  ])('withholds confirmation for an unbound or incomplete reply', async patch => {
    const confirm = vi.fn();
    await confirmTranscriptDelivery([{ ...pendingAnswer(), ...patch }], confirm);
    expect(confirm).not.toHaveBeenCalled();
  });
});
