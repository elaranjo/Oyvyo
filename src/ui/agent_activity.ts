import { activityFromProgress } from '../agents/agent_activity';
import type { AgentActivity } from '../agents/task_contracts';
export type { AgentActivity } from '../agents/task_contracts';
import { parseInteractionWaitProgress } from './interaction_wait';

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Presentation only: a phase, including complete, is never a delivery receipt. */
export function reduceAgentActivity(current: AgentActivity | null, envelope: unknown): AgentActivity | null {
  if (!record(envelope)) return current;
  if (envelope.busy === false) return null;
  if (envelope.busy !== true || !record(envelope.progress)) return current;
  const event = envelope.progress;
  const activity = activityFromProgress(event);
  if (activity) return activity;
  const wait = parseInteractionWaitProgress(event);
  if (wait && !wait.waiting) return 'observation';
  return current;
}

type ActivityLabelKey = `chat.activity.${AgentActivity | 'idle' | 'permission' | 'processing'}` |
  'chat.interaction.status.task_tab_inactive' | 'chat.interaction.status.native_input_active' | 'chat.interaction.status.document_unavailable';

export function agentActivityLabelKey(input: {
  busy: boolean; activity?: AgentActivity | null; waiting?: boolean; waitReason?: string;
  permissionPending?: boolean; hasAction?: boolean;
}): ActivityLabelKey {
  if (!input.busy) return 'chat.activity.idle';
  if (input.waiting && (input.waitReason === 'task_tab_inactive' || input.waitReason === 'native_input_active' || input.waitReason === 'document_unavailable')) {
    return `chat.interaction.status.${input.waitReason}`;
  }
  if (input.permissionPending) return 'chat.activity.permission';
  if (input.activity) return `chat.activity.${input.activity}`;
  return input.hasAction ? 'chat.activity.execution' : 'chat.activity.processing';
}
