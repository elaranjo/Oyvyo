import type { AssistantPhase } from '../agents/task_contracts';
import { parseInteractionWaitProgress } from './interaction_wait';

export type AgentActivity = AssistantPhase | 'execution' | 'assistance' | 'suspended';
const phases: readonly AssistantPhase[] = ['observation', 'planning', 'verification', 'recovery', 'complete'];
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Presentation only: a phase, including complete, is never a delivery receipt. */
export function reduceAgentActivity(current: AgentActivity | null, envelope: unknown): AgentActivity | null {
  if (!record(envelope)) return current;
  if (envelope.busy === false) return null;
  if (envelope.busy !== true || !record(envelope.progress)) return current;
  const event = envelope.progress;
  if (event.type === 'phase' && phases.includes(event.phase as AssistantPhase) &&
      Number.isSafeInteger(event.round) && Number(event.round) >= 0) return event.phase as AssistantPhase;
  if (event.type === 'commandStart') return 'execution';
  if (event.type === 'waitingForHelp') return 'assistance';
  if (event.type === 'suspended') return 'suspended';
  const wait = parseInteractionWaitProgress(event);
  if (wait && !wait.waiting) return 'observation';
  return current;
}

type ActivityLabelKey = `chat.activity.${AgentActivity | 'idle' | 'permission' | 'processing'}` |
  'chat.interaction.status.task_tab_inactive' | 'chat.interaction.status.native_input_active';

export function agentActivityLabelKey(input: {
  busy: boolean; activity?: AgentActivity | null; waiting?: boolean; waitReason?: string;
  permissionPending?: boolean; hasAction?: boolean;
}): ActivityLabelKey {
  if (!input.busy) return 'chat.activity.idle';
  if (input.waiting && (input.waitReason === 'task_tab_inactive' || input.waitReason === 'native_input_active')) {
    return `chat.interaction.status.${input.waitReason}`;
  }
  if (input.permissionPending) return 'chat.activity.permission';
  if (input.activity) return `chat.activity.${input.activity}`;
  return input.hasAction ? 'chat.activity.execution' : 'chat.activity.processing';
}
