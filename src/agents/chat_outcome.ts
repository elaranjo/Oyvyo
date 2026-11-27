/** Display metadata owned by the host; never a task transition or permission. */
export type ChatTaskOutcome = 'completed' | 'awaiting_clarification' | 'suspended' | 'cancelled' | 'failed' | 'delivery_pending';
export function chatTaskOutcome(result: { success: boolean; suspended?: boolean; cancelled?: boolean; deliveryPending?: boolean }): ChatTaskOutcome {
  if (result.cancelled) return 'cancelled';
  if (result.suspended) return 'suspended';
  if (result.deliveryPending) return 'delivery_pending';
  return result.success ? 'completed' : 'failed';
}

export function visibleChatTaskOutcome(message: { taskOutcome?: ChatTaskOutcome; success?: boolean; recoveredDelivery?: unknown }): ChatTaskOutcome | undefined {
  if (message.recoveredDelivery) return 'delivery_pending';
  switch (message.taskOutcome) {
    case 'awaiting_clarification': case 'suspended': case 'cancelled': case 'failed': case 'delivery_pending': return message.taskOutcome;
    case 'completed': return message.success === true ? 'completed' : undefined;
    default: return undefined;
  }
}
