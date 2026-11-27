import { isRecoveredTaskDeliveryReference, type RecoveredTaskDeliveryReference } from '../tools/recovered_task_delivery';
import type { ChatMessage } from './ChatPanel';

type Confirm = (reference: RecoveredTaskDeliveryReference) => Promise<{ success: boolean }>;

/** The host retains each tab's conversation. Its owning shell confirms the
 * exact answer it received, including updates for chats outside the viewport. */
export async function confirmTranscriptDelivery(messages: readonly ChatMessage[], confirm: Confirm): Promise<void> {
  await Promise.all(messages.map(async message => {
    const reference = message.recoveredDelivery;
    if (message.role !== 'assistant' || message.success !== true || message.taskOutcome !== 'delivery_pending' ||
        !isRecoveredTaskDeliveryReference(reference) || reference.messageId !== message.id || !message.text) return;
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message.text));
    const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash === reference.textSha256) await confirm(reference);
  }));
}
