import { ASSESSMENT_INVALIDATION_REASONS, ASSESSMENT_INVALIDATION_STAGES } from './assessment_invalidation';
import { createHmac, randomBytes } from 'crypto';
import { appendFileSync } from 'fs';

// Correlation survives within this process; raw identifiers and free text never
// enter the diagnostic file. This is separate from user-visible chat/history.
const key = randomBytes(32);
const events = new Set(['planning-activity-observed', 'completion-decision-diagnostic', 'completion-review-step', 'completion-answer-repair', 'chat-intent-assessment', 'completion-source-binding', 'agent-additional-evidence-read-comparison', 'completion-schema-context', 'goal-assessment-retry', 'pre-action-visual-triage', 'visual-evidence-triage', 'visual-frame-capture', 'visual-frame-release', 'visual-provider-assessment', 'completion-assessment-invalidated', 'agent-evidence-accepted', 'agent-guidance-applied', 'rust-recovery-decision', 'rust-recovery-trace-limit', 'agent-action-authorization', 'agent-operational-checkpoint-committed', 'agent-operational-checkpoint-failed', 'agent-additional-evidence-read-requested', 'agent-guidance-received', 'agent-observation-window', 'agent-observation-rejected', 'agent-task-failed', 'agent-task-suspended', 'chat', 'chat-aborted', 'chat-blocked-protected-auth', 'chat-error', 'chat-intent-assessment-failed', 'command-denied', 'command-error', 'command-executed', 'command-verified', 'dom-wait-timeout', 'dom-wait-warning', 'effect-assessment-escalated', 'effect-assessment-invalidated', 'error', 'external-effect-assessment-failed', 'laya-decision', 'laya-lifecycle', 'model-capability-checked', 'navigation-wait-timeout', 'navigation-wait-warning', 'objective-change-classification-unavailable', 'page-state-diverged', 'planner-fallback-local', 'macro-plan-unavailable', 'provider-fallback-local', 'resume-objective-revision-reconciled', 'rust-action-feedback-recorded', 'rust-action-grounding-unavailable', 'rust-action-outcome-uncertain', 'rust-action-replanned-incompatible-target', 'rust-action-selected', 'rust-effect-assessed', 'rust-recovery-context', 'rust-task-completion-assessed', 'rust-task-goal-assessment-inconclusive', 'rust-task-goal-assessment-rejected', 'rust-task-start', 'rust-task-step', 'rust-task-stopped', 'session-end', 'session-start', 'sidecar-intent-route', 'soft-action-budget-review', 'stale-action-discarded', 'status', 'task-objective-revised', 'verification-error', 'verification-evidence-escalated', 'verification-triage-fallback', 'verification-warning', 'visual-capability-unavailable', 'visual-effect-output-repair', 'visual-effect-provider-failed', 'visual-evidence-withheld']);
events.add('visual-completion-escalation-gate');
const numeric = new Set(['controllerTimestampMs', 'diagnosticSequence', 'omitted', 'previousObjectiveRevision', 'repeatedWithoutProgress', 'executionFailures', 'eventSequence', 'generation', 'captureSequence', 'base64Bytes', 'beforeGeneration', 'afterGeneration', 'objectiveRevision', 'stepCount', 'supportedClaims', 'contradictedClaims', 'uncertainClaims', 'attempts',
  'actionCount', 'attempt', 'latencyMs', 'timeoutMs', 'targetId', 'retryCount', 'recoveryRound', 'localAttempts', 'localFailures',
  'externalAttempts', 'externalFailures', 'externalProviderFailures', 'externalProposalRejections', 'actionBudgetUsed', 'actionBudgetLimit', 'providerStatus',
  'verifiedCompletedSteps', 'invalidations', 'received', 'total', 'durationMs', 'retentionMs']);
const booleans = new Set(['requiresIndependentRecovery', 'busy', 'completed', 'stale', 'success', 'helpEligible', 'answerAccurate', 'cacheHit']);
const identifiers = new Set(['expectationId', 'evidenceId', 'beforeEvidenceId', 'afterEvidenceId', 'taskId', 'profileId', 'tabId', 'actionId', 'captureId', 'model', 'lastAction']);
const categories = new Set(['decision', 'lastInferenceFailure', 'assistanceReason', 'effect', 'impact', 'taskStatus', 'permission', 'verificationOutcome', 'reason', 'reasonCode', 'errorName', 'stage', 'trigger', 'source', 'origin', 'assessor', 'phase', 'checkpointPhase', 'risk', 'gate', 'providerErrorCode', 'providerErrorType', 'providerErrorParam', 'captureRole', 'captureReason', 'releasePoint', 'expectedIntent', 'reviewedIntent', 'observedDelivery', 'category', 'service', 'actionOutcome', 'nextStep',
  'actionType', 'commandType', 'route', 'outcome', 'state', 'status', 'mode', 'provider', 'role', 'executionStatus', 'requestStage']);
const codes = new Set<string>(['local_planning', 'external_planning', 'local_assistance_review', 'external_assistance_review', 'source_binding_eligible', 'source_binding_not_read_only', 'source_binding_arrival_missing', 'source_binding_action_unqualified', 'source_binding_visual', 'source_binding_other', 'read_context_changed', 'read_projection_unchanged', 'read_projection_changed', ...ASSESSMENT_INVALIDATION_REASONS, ...ASSESSMENT_INVALIDATION_STAGES, 'start','task_admitted','stop_requested','state_observed','state_unavailable','action_policy_evaluated','operation_reported','operation_failed','operation_result_acknowledged','admission','prepare','commit','scope-transfer','effect_assessment_accepted','goal_assessment_accepted','proactive_goal_reconciliation', 'discard','guidance_changed','accept','observation_acknowledged','escalate','external_planning_requested','repetition_blocked', 'proposed','investigate','reject','retry','suspend','assistance_proposal','safe_current_investigation','verified_human_dependency','unproven_human_dependency','review_unavailable','invalid_investigation','unverified_exhaustion','retain_objective','revise_objective','guidance_applied','diagnostic_limit','rust_controller','human_guidance','action_planning','not_requested','requested','proposal_received','strategy_executed','verified','refuted','provider_unavailable','provider_failed','timeout','invalid_output','empty_output','other','recovery_exhausted','external_provider_unavailable','external_strategy_refuted','human_only_dependency','configuration_required', 'allow', 'deny', 'ask', 'approved', 'requires_adaptation', 'inconclusive', 'passed', 'skipped', 'native_tool', 'nativeTool', 'browser_executor', 'rust_runtime', 'rust_policy', 'human_consent', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError', 'UnknownError',
  'ready', 'warming', 'starting', 'stopping', 'stopped', 'error', 'unavailable', 'downloading', 'verifying', 'loading',
  'Planning', 'Executing', 'WaitingApproval', 'WaitingForHelp', 'Paused', 'Suspended', 'Completed', 'Failed', 'Cancelled', 'Idle',
  'human', 'unknown', 'local_reasoning', 'external_reasoning', 'local', 'remote', 'unverified', 'effect', 'completion', 'goal',
  'read', 'reversible', 'mutating', 'sensitive', 'click', 'type', 'select', 'key', 'scroll', 'navigate', 'back', 'wait', 'visual_ground', 'finish',
  'clickId', 'replaceText', 'typeText', 'selectOption', 'pressKey', 'checkCDP', 'inspectDOM', 'waitFor', 'success', 'failed', 'denied',
  'cancelled', 'succeeded', 'dispatched', 'complete', 'pending', 'uncertain', 'confirmed', 'not_confirmed', 'nonblocking', 'blocking',
  'embedded', 'ollama', 'anthropic', 'gemini', 'openai', 'assistant', 'user', 'system', 'direct_chat', 'direct_local_action', 'complex_cloud_escalation',
  'global_action_budget', 'global_planning_budget', 'resource_unavailable', 'user_requested', 'aborted',
  'privacy_classification_changed', 'browser_scope_changed', 'native_readback_context_changed', 'native_baseline_context_changed',
  'operation_failed', 'sidecar_rejected', 'permission_denied', 'authentication_failed', 'sidecar_unavailable', 'capability_unavailable', 'target_absent', 'target_stale', 'timeout', 'provider_not_configured', 'provider_timeout', 'provider_transport_failure', 'provider_authentication_failed', 'provider_rejected_request', 'provider_server_failure', 'provider_invalid_response', 'completion_json_invalid', 'completion_fields_invalid', 'completion_status_conflict', 'completion_next_invalid', 'completion_next_missing', 'completion_next_status', 'completion_next_uncertain_action', 'completion_next_reference', 'completion_next_shape', 'completion_next_read', 'completion_next_read_invalid', 'completion_next_read_action', 'completion_answer_invalid', 'completion_evidence_invalid', 'completion_contract_other', 'completion_contract_invalid', 'completion_confidence_insufficient', 'completion_quote_unmatched', 'completion_quote_field_projection', 'completion_evidence_unavailable', 'provider_runtime_failure', 'invalid_intent_assessment_json', 'invalid_intent_assessment', 'intent_context_does_not_support_delivery',
  'invalid_json_schema', 'invalid_request_error', 'invalid_api_key', 'model_not_found', 'unsupported_value', 'unsupported_parameter', 'rate_limit_exceeded', 'insufficient_quota', 'context_length_exceeded', 'billing_hard_limit_reached', 'permission_error', 'rate_limit_error', 'server_error', 'response_format', 'model', 'messages', 'max_tokens', 'max_completion_tokens', 'tools', 'input',
  'unexpected_action_response', 'invalid_action_shape', 'invalid_typed_expectation', 'action_scope_mismatch', 'invalid_action_envelope',
  'initialization', 'observation', 'planning', 'planning_failure', 'planning_preparation', 'planning_observation_check', 'planning_request', 'planning_response', 'execution', 'verification', 'recovery', 'provider_request', 'response_validation', 'dispatch',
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
  'goal_assessment_unavailable', 'external_assessment_unavailable', 'target_deferred', 'structured_reasoning_inconclusive', 'completion_assessment',
  'completion_local_reasoning', 'completion_external_reasoning', 'completion_external_vision', 'completion_assessment_unavailable',
  'completion_independent_review', 'completion_review_intent', 'completion_review_evidence', 'completion_review_unqualified', 'completion_review_unavailable', 'completion_review_intent_mismatch', 'completion_review_invalid', 'completion_review_invalid_json', 'completion_review_invalid_fields', 'completion_review_invalid_claims', 'completion_review_evidence_unanchored', 'completion_review_provider_failure', 'completion_review_provider_timeout', 'completion_review_provider_transport_failure', 'completion_review_provider_authentication_failed', 'completion_review_provider_rejected_request', 'completion_review_provider_server_failure', 'completion_review_provider_runtime_failure', 'completion_review_uncertain', 'completion_review_contradicted', 'invalid_json', 'invalid_fields', 'invalid_evidence', 'provider_unavailable', 'provider_rejected', 'not_executed', 'executed', 'suspended', 'retrying', 'reobserve', 'review_configuration', 'unknown', 'openai', 'anthropic', 'gemini', 'ollama', 'browser', 'sidecar', 'obtain_or_change', 'status_report', 'explicit_alternative', 'present', 'absent', 'other', 'supported', 'contradicted', 'uncertain', 'source_binding_answer_not_extract', 'source_binding_presentation_normalized', 'extractive_missing_sentence', 'extractive_order_or_repetition', 'extractive_gap', 'extractive_diagnostic_unavailable', 'before_after', 'structured_or_current', 'pixels_needed', 'structured_or_unavailable', 'captured', 'rejected', 'capture_failed', 'stale', 'started', 'resolved', 'failed', 'invalid_response', 'unavailable', 'planner_hint', 'standalone_triage',
  'three_synthetic_visual_reasoning_probes', 'probe_output_incompatible', 'authorization_required', 'confidence_at_least_threshold', 'confidence_below_threshold',
  'retrying', 'context_changed', 'capture_failed', 'deadline',
  'page_observation_missing', 'page_changed_before_capture', 'page_changed_during_capture', 'browser_scope_changed', 'active_tab_changed',
  'recovery_restricted', 'already_visual', 'already_complete', 'action_pending', 'sensitive_observed_content', 'consent_unavailable', 'provider_unavailable', 'planner_unavailable', 'model_unavailable', 'capability_unavailable', 'eligible', 'provider_evidence', 'local_freshness_check', 'freshness_check_complete', 'provider_assessment_complete', 'capture_discarded']);
for (const stage of ['primary_assessment', 'independent_visual_reading', 'independent_completion_review']) codes.add(stage);
for (const code of ['capability_resolution_failed', 'cached_task_failure', 'not_ready']) codes.add(code);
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
  if (event === 'chat-intent-assessment') {
    const deliveries = ['conversation', 'read_current_page', 'search_web', 'open_source', 'browser_action'];
    const contexts = ['conversation_history', 'current_page', 'external_sources'];
    if (Array.isArray(entry.deliveries) && entry.deliveries.length > 0 && entry.deliveries.length <= 16 && entry.deliveries.every(value => typeof value === 'string' && deliveries.includes(value))) result.deliveries = [...entry.deliveries];
    if (Array.isArray(entry.requiredContext) && entry.requiredContext.length <= 3 && entry.requiredContext.every(value => typeof value === 'string' && contexts.includes(value))) result.requiredContext = [...entry.requiredContext];
    if (typeof entry.needsClarification === 'boolean') result.needsClarification = entry.needsClarification;
  }
  for (const [name, value] of Object.entries(entry)) {
    if (numeric.has(name) && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) result[name] = value;
    else if (booleans.has(name) && typeof value === 'boolean') result[name] = value;
    else if (typeof value === 'string' && identifiers.has(name)) result[name.endsWith('Id') ? name : `${name}Id`] = opaque(value);
    else if (typeof value === 'string' && categories.has(name)) {
      if (codes.has(value)) result[name] = value;
      else if (!(event === 'visual-completion-escalation-gate' && name === 'decision')) result[`${name}Id`] = opaque(value);
    }
  }
  return result;
}
export function appendSanitizedDiagnostic(file: string, entry: Record<string, unknown>): void {
  const payload = { timestamp: new Date().toISOString(), ...sanitizeDiagnosticEntry(entry) };
  appendFileSync(file, `${JSON.stringify(payload)}\n`, { encoding: 'utf8', mode: 0o600 });
}
