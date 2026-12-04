/** Display metadata owned by the host; never a task transition or permission. */
export type ChatTaskOutcome = 'completed' | 'awaiting_clarification' | 'awaiting_user' | 'waiting' | 'suspended' | 'cancelled' | 'permission_denied' | 'failed' | 'delivery_pending';
export function chatTaskOutcome(result: { success: boolean; suspended?: boolean; cancelled?: boolean; authorizationDenied?: boolean; deliveryPending?: boolean }): ChatTaskOutcome {
  if (result.cancelled) return 'cancelled';
  if (result.authorizationDenied) return 'permission_denied';
  if (result.suspended) return 'suspended';
  if (result.deliveryPending) return 'delivery_pending';
  return result.success ? 'completed' : 'failed';
}

export function visibleChatTaskOutcome(message: { taskOutcome?: ChatTaskOutcome; success?: boolean; recoveredDelivery?: unknown }): ChatTaskOutcome | undefined {
  if (message.recoveredDelivery) return 'delivery_pending';
  switch (message.taskOutcome) {
    case 'awaiting_clarification': case 'awaiting_user': case 'waiting': case 'suspended': case 'cancelled': case 'permission_denied': case 'failed': case 'delivery_pending': return message.taskOutcome;
    case 'completed': return message.success === true ? 'completed' : undefined;
    default: return undefined;
  }
}
