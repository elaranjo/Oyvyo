import type { AgentActivity, AssistantPhase } from './task_contracts';
const phases: readonly AssistantPhase[] = ['observation', 'planning', 'verification', 'recovery', 'escalation', 'complete'];
const activities: readonly AgentActivity[] = [...phases, 'execution', 'assistance', 'suspended'];
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Closed display vocabulary only: no command, message, target or authority. */
export function activityFromProgress(event: unknown): AgentActivity | undefined {
  if (!record(event)) return undefined;
  if (event.type === 'activity' && activities.includes(event.activity as AgentActivity)) return event.activity as AgentActivity;
  if (event.type === 'phase' && phases.includes(event.phase as AssistantPhase) &&
      Number.isSafeInteger(event.round) && Number(event.round) >= 0) return event.phase as AssistantPhase;
  if (event.type === 'commandStart') return 'execution';
  if (event.type === 'waitingForHelp') return 'assistance';
  if (event.type === 'suspended') return 'suspended';
  return undefined;
}
