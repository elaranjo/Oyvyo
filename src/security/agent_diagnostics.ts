import { ASSESSMENT_INVALIDATION_REASONS, ASSESSMENT_INVALIDATION_STAGES } from './assessment_invalidation';
import { createHmac, randomBytes } from 'crypto';
import { appendFileSync } from 'fs';

// Correlation survives within this process; raw identifiers and free text never
// enter the diagnostic file. This is separate from user-visible chat/history.
const key = randomBytes(32);
const events = new Set(['completion-assessment-invalidated', 'agent-evidence-accepted', 'agent-guidance-applied', 'rust-recovery-decision', 'rust-recovery-trace-limit', 'agent-action-authorization', 'agent-operational-checkpoint-committed', 'agent-additional-evidence-read-requested', 'agent-guidance-received', 'agent-observation-window', 'agent-task-failed', 'agent-task-suspended', 'chat', 'chat-aborted', 'chat-blocked-protected-auth', 'chat-error', 'chat-intent-assessment-failed', 'command-denied', 'command-error', 'command-executed', 'command-verified', 'dom-wait-timeout', 'dom-wait-warning', 'effect-assessment-escalated', 'effect-assessment-invalidated', 'error', 'external-effect-assessment-failed', 'laya-decision', 'laya-lifecycle', 'model-capability-checked', 'navigation-wait-timeout', 'navigation-wait-warning', 'objective-change-classification-unavailable', 'page-state-diverged', 'planner-fallback-local', 'provider-fallback-local', 'resume-objective-revision-reconciled', 'rust-action-feedback-recorded', 'rust-action-grounding-unavailable', 'rust-action-outcome-uncertain', 'rust-action-replanned-incompatible-target', 'rust-action-selected', 'rust-effect-assessed', 'rust-recovery-context', 'rust-task-completion-assessed', 'rust-task-goal-assessment-inconclusive', 'rust-task-goal-assessment-rejected', 'rust-task-start', 'rust-task-step', 'rust-task-stopped', 'session-end', 'session-start', 'sidecar-intent-route', 'soft-action-budget-review', 'stale-action-discarded', 'status', 'task-objective-revised', 'verification-error', 'verification-evidence-escalated', 'verification-triage-fallback', 'verification-warning', 'visual-capability-unavailable', 'visual-effect-output-repair', 'visual-effect-provider-failed', 'visual-evidence-withheld']);
const numeric = new Set(['controllerTimestampMs', 'diagnosticSequence', 'omitted', 'previousObjectiveRevision', 'repeatedWithoutProgress', 'executionFailures', 'eventSequence', 'generation', 'beforeGeneration', 'afterGeneration', 'objectiveRevision', 'stepCount',
  'actionCount', 'attempt', 'latencyMs', 'timeoutMs', 'targetId', 'retryCount', 'recoveryRound', 'localAttempts', 'localFailures',
  'externalAttempts', 'externalFailures', 'externalProviderFailures', 'externalProposalRejections', 'actionBudgetUsed', 'actionBudgetLimit', 'providerStatus',
  'verifiedCompletedSteps', 'invalidations', 'received', 'total', 'durationMs']);
const booleans = new Set(['requiresIndependentRecovery', 'busy', 'completed', 'stale', 'success', 'helpEligible']);
const identifiers = new Set(['expectationId', 'evidenceId', 'beforeEvidenceId', 'afterEvidenceId', 'taskId', 'profileId', 'tabId', 'actionId', 'model', 'lastAction']);
const categories = new Set(['decision', 'lastInferenceFailure', 'assistanceReason', 'effect', 'impact', 'taskStatus', 'permission', 'verificationOutcome', 'reason', 'reasonCode', 'errorName', 'stage', 'trigger', 'source', 'origin', 'assessor', 'phase', 'risk', 'gate', 'providerErrorCode', 'providerErrorType', 'providerErrorParam',
  'actionType', 'commandType', 'route', 'outcome', 'state', 'status', 'mode', 'provider', 'role', 'executionStatus']);
const codes = new Set<string>([...ASSESSMENT_INVALIDATION_REASONS, ...ASSESSMENT_INVALIDATION_STAGES, 'start','task_admitted','stop_requested','state_observed','state_unavailable','action_policy_evaluated','operation_reported','operation_result_acknowledged','effect_assessment_accepted','goal_assessment_accepted','proactive_goal_reconciliation', 'discard','guidance_changed','accept','observation_acknowledged','escalate','external_planning_requested','repetition_blocked', 'proposed','investigate','reject','retry','suspend','assistance_proposal','safe_current_investigation','verified_human_dependency','unproven_human_dependency','review_unavailable','invalid_investigation','unverified_exhaustion','retain_objective','revise_objective','guidance_applied','diagnostic_limit','rust_controller','human_guidance','action_planning','not_requested','requested','proposal_received','strategy_executed','verified','refuted','provider_unavailable','provider_failed','timeout','invalid_output','empty_output','other','recovery_exhausted','external_provider_unavailable','external_strategy_refuted','human_only_dependency','configuration_required', 'allow', 'deny', 'ask', 'approved', 'requires_adaptation', 'inconclusive', 'passed', 'skipped', 'native_tool', 'nativeTool', 'browser_executor', 'rust_runtime', 'rust_policy', 'human_consent', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError', 'UnknownError',
  'ready', 'warming', 'starting', 'stopping', 'stopped', 'error', 'unavailable', 'downloading', 'verifying', 'loading',
  'Planning', 'Executing', 'WaitingApproval', 'WaitingForHelp', 'Paused', 'Suspended', 'Completed', 'Failed', 'Cancelled', 'Idle',
  'human', 'unknown', 'local_reasoning', 'external_reasoning', 'local', 'remote', 'unverified', 'effect', 'completion', 'goal',
  'read', 'reversible', 'mutating', 'sensitive', 'click', 'type', 'select', 'key', 'scroll', 'navigate', 'back', 'wait', 'visual_ground', 'finish',
  'clickId', 'replaceText', 'typeText', 'selectOption', 'pressKey', 'checkCDP', 'inspectDOM', 'waitFor', 'success', 'failed', 'denied',
  'cancelled', 'succeeded', 'dispatched', 'complete', 'pending', 'uncertain', 'confirmed', 'not_confirmed', 'nonblocking', 'blocking',
  'embedded', 'ollama', 'anthropic', 'gemini', 'openai', 'assistant', 'user', 'system', 'direct_chat', 'direct_local_action', 'complex_cloud_escalation',
  'global_action_budget', 'global_planning_budget', 'resource_unavailable', 'user_requested', 'aborted',
  'operation_failed', 'sidecar_rejected', 'permission_denied', 'authentication_failed', 'sidecar_unavailable', 'capability_unavailable', 'target_absent', 'target_stale', 'timeout', 'provider_not_configured', 'provider_timeout', 'provider_transport_failure', 'provider_authentication_failed', 'provider_rejected_request', 'provider_server_failure', 'provider_invalid_response', 'completion_confidence_insufficient', 'completion_quote_unmatched', 'completion_evidence_unavailable', 'provider_runtime_failure', 'invalid_intent_assessment_json', 'invalid_intent_assessment', 'intent_context_does_not_support_delivery',
  'invalid_json_schema', 'invalid_request_error', 'invalid_api_key', 'model_not_found', 'unsupported_value', 'unsupported_parameter', 'rate_limit_exceeded', 'insufficient_quota', 'context_length_exceeded', 'billing_hard_limit_reached', 'permission_error', 'rate_limit_error', 'server_error', 'response_format', 'model', 'messages', 'max_tokens', 'max_completion_tokens', 'tools', 'input',
  'unexpected_action_response', 'invalid_action_shape', 'invalid_typed_expectation', 'action_scope_mismatch', 'invalid_action_envelope',
  'initialization', 'observation', 'planning', 'planning_failure', 'planning_preparation', 'planning_observation_check', 'planning_request', 'planning_response', 'execution', 'verification', 'recovery', 'provider_request', 'response_validation',
  'policy_configured_permission_rule_denied', 'policy_invalid_action_destination', 'policy_unsupported_action_destination',
  'policy_redacted_destination_is_not_authority', 'policy_private_reference_destination_is_not_authority',
  'policy_opaque_action_destination', 'policy_private_input_purpose_unsupported', 'policy_native_tool_denied', 'policy_native_policy_denied',
  'policy_unsupported_action_destination_scheme', 'policy_unsupported_action_destination_scheme_navigate',
  'policy_unsupported_action_destination_scheme_click', 'policy_unsupported_action_destination_scheme_type',
  'policy_unsupported_action_destination_scheme_select', 'policy_unsupported_action_destination_scheme_key',
  'policy_action_destination_host_missing', 'policy_action_destination_credentials_present',
  'policy_action_destination_contains_control_characters',
  'pre-execution', 'post-observation', 'effect-triage', 'completion-triage', 'loop-recovery', 'intent-route', 'obstacle-check',
  'off', 'shadow', 'advisory', 'applied', 'defer', 'invalid', 'not-ready', 'circuit-open',
  'action_json_invalid', 'action_envelope_invalid', 'action_kind_invalid', 'action_effect_invalid', 'finish_shape_invalid', 'help_shape_invalid', 'native_command_invalid', 'alternative_basis_unavailable',
  'malformed_decision', 'empty_decision', 'invalid_finish', 'invalid_enqueue', 'missing_effect_dependency',
  'repeated_action', 'model_error', 'provider_error', 'effect_unconfirmed', 'grounding_unavailable',
  'goal_assessment_unavailable', 'target_deferred', 'structured_reasoning_inconclusive', 'completion_assessment',
  'completion_local_reasoning', 'completion_external_reasoning', 'completion_external_vision', 'completion_assessment_unavailable']);
function opaque(value: string): string {
  return createHmac('sha256', key).update(value).digest('hex').slice(0, 32);
}
/** Opaque references are diagnostic equality hints, never selectors or authority. */
export function opaqueDiagnosticReference(value: string): string { return opaque(value); }
export function sanitizeDiagnosticEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { schemaVersion: 1 };
  const event = typeof entry.event === 'string' ? entry.event : '';
  result.event = events.has(event) ? event : 'diagnostic-event';
  if (event && !events.has(event)) result.eventId = opaque(event);
  for (const [name, value] of Object.entries(entry)) {
    if (numeric.has(name) && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) result[name] = value;
    else if (booleans.has(name) && typeof value === 'boolean') result[name] = value;
    else if (typeof value === 'string' && identifiers.has(name)) result[name.endsWith('Id') ? name : `${name}Id`] = opaque(value);
    else if (typeof value === 'string' && categories.has(name)) {
      if (codes.has(value)) result[name] = value;
      else result[`${name}Id`] = opaque(value);
    }
  }
  return result;
}
export function appendSanitizedDiagnostic(file: string, entry: Record<string, unknown>): void {
  const payload = { timestamp: new Date().toISOString(), ...sanitizeDiagnosticEntry(entry) };
  appendFileSync(file, `${JSON.stringify(payload)}\n`, { encoding: 'utf8', mode: 0o600 });
}
