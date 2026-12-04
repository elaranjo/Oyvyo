import type { AgentActivity, AssistantPhase } from './task_contracts';
const phases: readonly AssistantPhase[] = ['observation', 'planning', 'verification', 'recovery', 'escalation', 'complete'];
const activities: readonly AgentActivity[] = [...phases, 'execution', 'assistance', 'suspended', 'waiting'];
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Closed display vocabulary only: no command, message, target or authority. */
export function activityFromProgress(event: unknown): AgentActivity | undefined {
  if (!record(event)) return undefined;
  if (event.type === 'activity' && activities.includes(event.activity as AgentActivity)) return event.activity as AgentActivity;
  if (event.type === 'phase' && phases.includes(event.phase as AssistantPhase) &&
      Number.isSafeInteger(event.round) && Number(event.round) >= 0) return event.phase as AssistantPhase;
  if (event.type === 'commandStart') return 'execution';
  if (event.type === 'waitingForHelp') return 'assistance';
  if (event.type === 'waitingForRecovery' || (event.type === 'narration' && event.stage === 'waiting')) return 'waiting';
  if (event.type === 'narration' && activities.includes(event.stage as AgentActivity)) return event.stage as AgentActivity;
  if (event.type === 'suspended') return 'suspended';
  return undefined;
}

/** Ask for the missing evidence explicitly after bounded recovery is exhausted. */
export function recoveryQuestionKey(issue: unknown): string | undefined {
  if (issue === 'repeated_action') return 'chat.recovery.waiting.question.repeated_action';
  if (issue === 'effect_not_confirmed') return 'chat.recovery.waiting.question.effect_not_confirmed';
  if (issue === 'effect_uncertain') return 'chat.recovery.waiting.question.effect_uncertain';
  if (issue === 'invalid_model_output') return 'chat.recovery.waiting.question.invalid_model_output';
  return undefined;
}
