export interface RecoveryDiagnosticTrace {
  schema_version: 1;
  events: Array<{ sequence: number; at_ms: number; decision: 'proposed' | 'investigate' | 'ask' | 'reject' | 'retry' | 'suspend' | 'escalate';
    reason: 'assistance_proposal' | 'safe_current_investigation' | 'verified_human_dependency' | 'unproven_human_dependency' | 'review_unavailable' | 'invalid_investigation' | 'unverified_exhaustion' | 'repetition_blocked' | 'external_planning_requested' |
      'action_json_invalid' | 'action_envelope_invalid' | 'action_kind_invalid' | 'action_effect_invalid' | 'finish_shape_invalid' | 'help_shape_invalid' | 'native_command_invalid' | 'alternative_basis_unavailable' |
      'malformed_decision' | 'empty_decision' | 'invalid_finish' | 'invalid_enqueue' | 'missing_effect_dependency' | 'repeated_action' | 'model_error' | 'provider_error' |
      'effect_unconfirmed' | 'grounding_unavailable' | 'goal_assessment_unavailable' | 'target_deferred' }>;
  omitted: number;
}
/** Attribute a rejected repeated action only when the complete bounded trace
 * ends with that diagnosis. Older or truncated entries cannot explain the
 * current suspension. */
export function latestFailureIsRepeatedAction(trace: RecoveryDiagnosticTrace | undefined): boolean {
  if (!trace || trace.omitted !== 0 || trace.events.length === 0) return false;
  const latest = trace.events[trace.events.length - 1];
  return latest.sequence === trace.events.length && latest.decision === 'reject' && latest.reason === 'repeated_action';
}
import type { TaskAcknowledgement } from './task_acknowledgement';

export interface RecoveryFailureBreakdown {
  diagnostic_trace?: RecoveryDiagnosticTrace;
  schema_version: 1;
  total_provider_failures: number;
  round_provider_failures: number;
  total_proposal_rejections: number;
  round_proposal_rejections: number;
}
export interface SidecarRecoveryContext {
  failure_breakdown?: RecoveryFailureBreakdown;
  schema_version: 1;
  task_id: string;
  objective_revision: number;
  observation_generation: number;
  counter_scope: 'action_planning';
  recovery_round: number;
  round_local_failures: number;
  round_external_attempts: number;
  round_external_failures: number;
  total_inference: { local_attempts: number; local_failures: number; external_attempts: number; external_failures: number; invalid_outputs: number };
  external_status: 'not_requested' | 'requested' | 'proposal_received' | 'strategy_executed' | 'verified' | 'refuted' | 'provider_unavailable' | 'provider_failed';
  last_inference_failure: 'provider_unavailable' | 'timeout' | 'invalid_output' | 'empty_output' | 'cancelled' | 'other' | null;
  assistance_reason: 'recovery_exhausted' | 'external_provider_unavailable' | 'external_strategy_refuted' | 'human_only_dependency' | 'configuration_required' | null;
  requires_independent_recovery: boolean;
  repeated_without_progress: number;
  execution_failures: number;
  action_budget_used: number;
  action_budget_limit: number;
  help_eligible: boolean;
}

export function validateRecoveryContext(value: unknown, ack: TaskAcknowledgement, state: any, prior?: SidecarRecoveryContext, expectFailureBreakdown = false, expectDiagnosticTrace = false): SidecarRecoveryContext {
  const invalid = (): never => { throw new Error('Rust sidecar returned an invalid recovery context'); };
  const fields = ['schema_version', 'task_id', 'objective_revision', 'observation_generation', 'counter_scope', 'recovery_round',
    'round_local_failures', 'round_external_attempts', 'round_external_failures', 'total_inference', 'external_status',
    'last_inference_failure', 'assistance_reason', 'requires_independent_recovery', 'repeated_without_progress',
    'execution_failures', 'action_budget_used', 'action_budget_limit', 'help_eligible'];
  if (expectFailureBreakdown) fields.push('failure_breakdown');
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      fields.some(key => !Object.hasOwn(value, key))) return invalid();
  const context = value as SidecarRecoveryContext;
  if (expectDiagnosticTrace && (!expectFailureBreakdown || ack.operation !== 'agent_next_action')) return invalid();
  const uint = (number: unknown, max: number): boolean => Number.isSafeInteger(number) && (number as number) >= 0 && (number as number) <= max;
  const totals = ['local_attempts', 'local_failures', 'external_attempts', 'external_failures', 'invalid_outputs'] as const;
  if (context.schema_version !== 1 || context.counter_scope !== 'action_planning' || context.task_id !== ack.task_id ||
      context.objective_revision !== ack.objective_revision || context.observation_generation !== ack.observation_generation ||
      !uint(context.recovery_round, 0xffff_ffff) || !uint(context.action_budget_used, 0xffff_ffff) ||
      !uint(context.action_budget_limit, 0xffff_ffff) || context.action_budget_limit < 1 ||
      !['round_local_failures', 'round_external_attempts', 'round_external_failures'].every(key => uint(context[key as keyof SidecarRecoveryContext], 0xffff)) ||
      !uint(context.repeated_without_progress, 0xff) || !uint(context.execution_failures, 0xff) ||
      !context.total_inference || typeof context.total_inference !== 'object' || Array.isArray(context.total_inference) ||
      Object.keys(context.total_inference).length !== totals.length || totals.some(key => !Object.hasOwn(context.total_inference, key) || !uint(context.total_inference[key], 0xffff)) ||
      !['not_requested', 'requested', 'proposal_received', 'strategy_executed', 'verified', 'refuted', 'provider_unavailable', 'provider_failed'].includes(context.external_status) ||
      !(context.last_inference_failure === null || ['provider_unavailable', 'timeout', 'invalid_output', 'empty_output', 'cancelled', 'other'].includes(context.last_inference_failure)) ||
      !(context.assistance_reason === null || ['recovery_exhausted', 'external_provider_unavailable', 'external_strategy_refuted', 'human_only_dependency', 'configuration_required'].includes(context.assistance_reason)) ||
      typeof context.requires_independent_recovery !== 'boolean' || typeof context.help_eligible !== 'boolean' ||
      (context.help_eligible && context.assistance_reason === null) ||
      (state && context.action_budget_used !== state.step_count) ||
      context.round_local_failures > context.total_inference.local_failures ||
      context.round_external_attempts > context.total_inference.external_attempts ||
      context.round_external_failures > context.total_inference.external_failures) return invalid();
  if (prior && (context.recovery_round < prior.recovery_round || context.action_budget_used < prior.action_budget_used ||
      context.action_budget_limit < prior.action_budget_limit || totals.some(key => context.total_inference[key] < prior.total_inference[key]) ||
      (context.recovery_round === prior.recovery_round && ['round_local_failures', 'round_external_attempts', 'round_external_failures'].some(key =>
        (context[key as keyof SidecarRecoveryContext] as number) < (prior[key as keyof SidecarRecoveryContext] as number))))) return invalid();
  if (expectFailureBreakdown) {
    const split = context.failure_breakdown;
    const keys = ['schema_version', 'total_provider_failures', 'round_provider_failures', 'total_proposal_rejections', 'round_proposal_rejections'];
    const expectedKeys = [...keys, ...(expectDiagnosticTrace ? ['diagnostic_trace'] : [])];
    if (!split || typeof split !== 'object' || Array.isArray(split) || Object.keys(split).length !== expectedKeys.length ||
        expectedKeys.some(key => !Object.hasOwn(split, key)) || split.schema_version !== 1 ||
        keys.slice(1).some(key => !uint(split[key as keyof RecoveryFailureBreakdown], 0xffff)) ||
        split.round_provider_failures > split.total_provider_failures || split.round_proposal_rejections > split.total_proposal_rejections ||
        Math.min(0xffff, split.total_provider_failures + split.total_proposal_rejections) !== context.total_inference.external_failures ||
        Math.min(0xffff, split.round_provider_failures + split.round_proposal_rejections) !== context.round_external_failures) return invalid();
    if (expectDiagnosticTrace) {
      const trace = split.diagnostic_trace;
      const pairs: Record<string, string[]> = { proposed: ['assistance_proposal'], investigate: ['safe_current_investigation'],
        ask: ['verified_human_dependency'], reject: ['unproven_human_dependency', 'invalid_investigation', 'unverified_exhaustion', 'repetition_blocked',
          'action_json_invalid', 'action_envelope_invalid', 'action_kind_invalid', 'action_effect_invalid', 'finish_shape_invalid', 'help_shape_invalid', 'native_command_invalid', 'alternative_basis_unavailable',
          'malformed_decision', 'empty_decision', 'invalid_finish', 'invalid_enqueue', 'missing_effect_dependency', 'repeated_action'],
        escalate: ['external_planning_requested'], retry: ['review_unavailable', 'model_error', 'provider_error', 'effect_unconfirmed', 'grounding_unavailable',
          'goal_assessment_unavailable', 'target_deferred'], suspend: ['unproven_human_dependency', 'review_unavailable'] };
      if (!trace || typeof trace !== 'object' || Array.isArray(trace) || Object.keys(trace).length !== 3 ||
          !['schema_version', 'events', 'omitted'].every(key => Object.hasOwn(trace, key)) || trace.schema_version !== 1 ||
          !Array.isArray(trace.events) || trace.events.length > 32 || !uint(trace.omitted, 0xffff) || (trace.omitted > 0 && trace.events.length !== 32) ||
          trace.events.some((event, index) => !event || typeof event !== 'object' || Array.isArray(event) || Object.keys(event).length !== 4 ||
            !['sequence','at_ms','decision','reason'].every(key => Object.hasOwn(event,key)) || event.sequence !== index + 1 || !uint(event.at_ms, Number.MAX_SAFE_INTEGER) ||
            !Object.hasOwn(pairs,event.decision) || !pairs[event.decision].includes(event.reason))) return invalid();
    }
    const old = prior?.failure_breakdown;
    if (old && (split.total_provider_failures < old.total_provider_failures || split.total_proposal_rejections < old.total_proposal_rejections ||
        (context.recovery_round === prior!.recovery_round && (split.round_provider_failures < old.round_provider_failures ||
          split.round_proposal_rejections < old.round_proposal_rejections)))) return invalid();
  } else if (prior?.failure_breakdown) return invalid();
  return structuredClone(context);
}
