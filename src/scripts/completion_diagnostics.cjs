/* Project only closed diagnostic codes; never copy model or page content. */
const events = new Set(['completion-decision-diagnostic', 'completion-review-step', 'completion-answer-repair', 'chat-intent-assessment', 'model-capability-checked', 'completion-source-binding', 'agent-additional-evidence-read-comparison', 'completion-schema-context', 'verification-error', 'goal-assessment-retry', 'completion-assessment-invalidated', 'rust-task-completion-assessed']);
events.add('visual-completion-escalation-gate');
const deliveries = new Set(['conversation', 'read_current_page', 'search_web', 'open_source', 'browser_action']);
const contexts = new Set(['conversation_history', 'current_page', 'external_sources']);
const completionStatuses = new Set(['complete', 'pending', 'uncertain']);
const completionIntents = new Set(['obtain_or_change', 'status_report', 'explicit_alternative', 'other']);
const deliveryStates = new Set(['present', 'absent', 'unknown']);
const completionAssessors = new Set(['local_reasoning', 'external_reasoning']);
const failureCategories = new Set(['invalid_json', 'invalid_fields', 'invalid_evidence', 'provider_unavailable', 'provider_rejected', 'timeout', 'unknown']);
const failureServices = new Set(['openai', 'anthropic', 'gemini', 'ollama', 'browser', 'sidecar', 'unknown']);
const actionOutcomes = new Set(['executed', 'not_executed', 'uncertain']);
const failureNextSteps = new Set(['suspended', 'retrying', 'reobserve', 'review_configuration', 'unknown']);
const capabilityStatuses = new Set(['ready', 'not_ready', 'unknown']);
const capabilitySources = new Set(['local', 'remote', 'unverified', 'cached_task_failure', 'unavailable']);
const recoveryDecisions = new Set(['proposed', 'investigate', 'ask', 'reject', 'retry', 'suspend', 'escalate']);
const planningPhases = new Set(['local_planning', 'external_planning', 'local_assistance_review', 'external_assistance_review']);
const taskFailurePhases = new Set(['initialization', 'observation', 'planning', 'navigation', 'execution', 'verification', 'recovery']);
const taskFailureStages = new Set(['planning_preparation', 'planning_observation_check', 'planning_request', 'planning_response']);
const taskFailureReasons = new Set(['operation_failed', 'permission_denied', 'target_absent', 'target_not_editable', 'target_disabled',
  'target_stale', 'timeout', 'sidecar_unavailable', 'capability_unavailable', 'authentication_failed', 'private_input_unavailable',
  'observation_privacy_unavailable', 'provider_not_configured', 'provider_timeout', 'provider_transport_failure',
  'provider_authentication_failed', 'provider_rejected_request', 'provider_server_failure', 'provider_invalid_response',
  'provider_runtime_failure', 'sidecar_rejected', 'unexpected_action_response', 'invalid_action_shape', 'invalid_typed_expectation',
  'action_scope_mismatch', 'invalid_action_envelope', 'cancelled']);
// Kept in sync with the closed host codes in security/assessment_invalidation.ts.
const invalidationReasons = new Set(['assessment_parent_aborted', 'assessment_cancelled', 'assessment_tab_changed',
  'assessment_recovery_changed', 'assessment_objective_changed', 'assessment_generation_changed',
  'assessment_activity_changed', 'assessment_scope_changed', 'assessment_check_failed', 'assessment_context_changed',
  'assessment_structure_changed', 'assessment_page_unavailable', 'assessment_viewport_changed', 'assessment_document_changed',
  'assessment_identity_changed', 'assessment_content_changed', 'assessment_fields_changed', 'assessment_page_changed', 'assessment_native_changed']);
const invalidationStages = new Set(['assessment_before_request', 'assessment_during_request', 'assessment_before_dispatch', 'assessment_after_response']);
const recoveryReasons = new Set(['assistance_proposal', 'safe_current_investigation', 'verified_human_dependency',
  'unproven_human_dependency', 'review_unavailable', 'invalid_investigation', 'unverified_exhaustion', 'repetition_blocked',
  'external_planning_requested', 'malformed_decision', 'action_json_invalid', 'action_envelope_invalid', 'action_kind_invalid',
  'action_effect_invalid', 'finish_shape_invalid', 'help_shape_invalid', 'native_command_invalid', 'alternative_basis_unavailable',
  'empty_decision', 'invalid_finish', 'invalid_enqueue', 'missing_effect_dependency', 'repeated_action', 'model_error',
  'provider_error', 'effect_unconfirmed', 'grounding_unavailable', 'goal_assessment_unavailable', 'target_deferred']);
const stages = new Set(['completion_external_reasoning', 'completion_assessment_unavailable', 'completion_independent_review', 'completion_assessment']);
const reviewStages = new Set(['completion_review_intent', 'completion_review_evidence']);
const reviewOutcomes = new Set(['resolved', 'supported', 'contradicted', 'uncertain', 'failed']);
const reasons = new Set(['source_binding_eligible', 'source_binding_not_read_only', 'source_binding_arrival_missing', 'source_binding_action_unqualified', 'source_binding_visual', 'source_binding_answer_not_extract', 'source_binding_presentation_normalized', 'source_binding_other', 'extractive_missing_sentence', 'extractive_order_or_repetition', 'extractive_gap', 'extractive_diagnostic_unavailable', 'read_context_changed', 'read_projection_unchanged', 'read_projection_changed', 'external_assessment_unavailable', 'completion_confidence_insufficient', 'completion_quote_unmatched', 'completion_quote_field_projection',
  'completion_json_invalid', 'completion_fields_invalid', 'completion_status_conflict', 'completion_next_invalid', 'completion_next_missing', 'completion_next_status', 'completion_next_uncertain_action', 'completion_next_reference', 'completion_next_shape', 'completion_next_read', 'completion_next_read_invalid', 'completion_next_read_action', 'completion_answer_invalid', 'completion_evidence_invalid', 'completion_contract_other', 'completion_evidence_unavailable', 'completion_contract_invalid', 'operation_failed', 'provider_invalid_response', 'provider_timeout', 'provider_transport_failure',
  'provider_authentication_failed', 'provider_rejected_request', 'provider_server_failure', 'provider_runtime_failure',
  'completion_review_unqualified', 'completion_review_unavailable', 'completion_review_intent_mismatch', 'completion_review_invalid', 'completion_review_invalid_json', 'completion_review_invalid_fields', 'completion_review_invalid_claims', 'completion_review_evidence_unanchored', 'completion_review_provider_failure', 'completion_review_provider_timeout', 'completion_review_provider_transport_failure', 'completion_review_provider_authentication_failed', 'completion_review_provider_rejected_request', 'completion_review_provider_server_failure', 'completion_review_provider_runtime_failure', 'completion_review_uncertain', 'goal_assessment_accepted',
  'three_synthetic_visual_reasoning_probes', 'probe_output_incompatible', 'authorization_required', 'confidence_at_least_threshold', 'confidence_below_threshold']);
for (const reason of ['recovery_restricted', 'already_visual', 'already_complete', 'action_pending', 'consent_unavailable', 'planner_unavailable', 'model_unavailable', 'capability_unavailable', 'capability_resolution_failed', 'eligible']) reasons.add(reason);
function selectCompletionDiagnostics(rows) {
  return rows.filter(row => row && events.has(row.event) &&
    (row.event !== 'completion-answer-repair' || (['resolved', 'failed'].includes(row.outcome) && row.attempt === 1 &&
      Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000 && reasons.has(row.reasonCode))) &&
    (row.event !== 'rust-task-completion-assessed' || (completionStatuses.has(row.decision) && completionStatuses.has(row.status) &&
      row.decision === row.status && typeof row.completed === 'boolean' && row.completed === (row.status === 'complete') && completionAssessors.has(row.assessor))) &&
    (row.event !== 'visual-completion-escalation-gate' || reasons.has(row.decision)) &&
    (row.phase === 'completion' || row.event === 'rust-task-completion-assessed' || row.event === 'chat-intent-assessment' || row.event === 'model-capability-checked'))
    .map(row => ({ event: row.event,
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}),
      ...(row.event === 'chat-intent-assessment' && Array.isArray(row.deliveries) && row.deliveries.length > 0 && row.deliveries.length <= 16 && row.deliveries.every(item => deliveries.has(item)) ? { deliveries: row.deliveries } : {}),
      ...(row.event === 'chat-intent-assessment' && Array.isArray(row.requiredContext) && row.requiredContext.length <= 3 && row.requiredContext.every(item => contexts.has(item)) ? { requiredContext: row.requiredContext } : {}),
      ...(row.event === 'chat-intent-assessment' && typeof row.needsClarification === 'boolean' ? { needsClarification: row.needsClarification } : {}),
      ...(row.event === 'model-capability-checked' && capabilityStatuses.has(row.status) ? { status: row.status } : {}),
      ...(row.event === 'model-capability-checked' && capabilitySources.has(row.source) ? { source: row.source } : {}),
      ...(row.event === 'model-capability-checked' && typeof row.cacheHit === 'boolean' ? { cacheHit: row.cacheHit } : {}),
      ...(row.event === 'model-capability-checked' && Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000 ? { latencyMs: row.latencyMs } : {}),
      ...(Number.isSafeInteger(row.generation) && row.generation >= 0 ? { generation: row.generation } : {}),
      ...(row.event === 'completion-decision-diagnostic' && ['complete','pending','uncertain'].includes(row.decision) ? { decision: row.decision } : {}),
      ...(row.event === 'rust-task-completion-assessed' && completionStatuses.has(row.decision) ? { decision: row.decision } : {}),
      ...(row.event === 'rust-task-completion-assessed' && completionStatuses.has(row.status) ? { status: row.status } : {}),
      ...(row.event === 'rust-task-completion-assessed' && typeof row.completed === 'boolean' ? { completed: row.completed } : {}),
      ...(row.event === 'rust-task-completion-assessed' && completionAssessors.has(row.assessor) ? { assessor: row.assessor } : {}),
      ...(row.event === 'visual-completion-escalation-gate' && reasons.has(row.decision) ? { decision: row.decision } : {}),
      ...(row.event === 'completion-decision-diagnostic' && Number.isSafeInteger(row.total) && row.total >= 0 && row.total <= 12 ? { total: row.total } : {}),
      ...(row.event === 'completion-schema-context' && Number.isSafeInteger(row.total) && row.total >= 0 && row.total <= 16 ? { total: row.total } : {}),
      ...(stages.has(row.stage) ? { stage: row.stage } : {}),
      ...(row.event === 'completion-review-step' && reviewStages.has(row.stage) ? { stage: row.stage } : {}),
      ...(row.event === 'completion-review-step' && reviewOutcomes.has(row.outcome) ? { outcome: row.outcome } : {}),
      ...(row.event === 'completion-review-step' && completionIntents.has(row.expectedIntent) ? { expectedIntent: row.expectedIntent } : {}),
      ...(row.event === 'completion-review-step' && completionIntents.has(row.reviewedIntent) ? { reviewedIntent: row.reviewedIntent } : {}),
      ...(row.event === 'completion-review-step' && deliveryStates.has(row.observedDelivery) ? { observedDelivery: row.observedDelivery } : {}),
      ...(row.event === 'completion-review-step' && typeof row.answerAccurate === 'boolean' ? { answerAccurate: row.answerAccurate } : {}),
      ...(row.event === 'completion-review-step' && Number.isSafeInteger(row.supportedClaims) && row.supportedClaims >= 0 && row.supportedClaims <= 16 ? { supportedClaims: row.supportedClaims } : {}),
      ...(row.event === 'completion-review-step' && Number.isSafeInteger(row.contradictedClaims) && row.contradictedClaims >= 0 && row.contradictedClaims <= 16 ? { contradictedClaims: row.contradictedClaims } : {}),
      ...(row.event === 'completion-review-step' && Number.isSafeInteger(row.uncertainClaims) && row.uncertainClaims >= 0 && row.uncertainClaims <= 16 ? { uncertainClaims: row.uncertainClaims } : {}),
      ...(row.event === 'completion-review-step' && Number.isSafeInteger(row.attempt) && row.attempt >= 1 && row.attempt <= 2 ? { attempt: row.attempt } : {}),
      ...(row.event === 'verification-error' && row.stage === 'completion_independent_review' && Number.isSafeInteger(row.attempts) && row.attempts >= 1 && row.attempts <= 2 ? { attempts: row.attempts } : {}),
      ...(row.event === 'verification-error' && row.stage === 'completion_independent_review' && failureCategories.has(row.category) ? { category: row.category } : {}),
      ...(row.event === 'verification-error' && row.stage === 'completion_independent_review' && failureServices.has(row.service) ? { service: row.service } : {}),
      ...(row.event === 'verification-error' && row.stage === 'completion_independent_review' && actionOutcomes.has(row.actionOutcome) ? { actionOutcome: row.actionOutcome } : {}),
      ...(row.event === 'verification-error' && row.stage === 'completion_independent_review' && failureNextSteps.has(row.nextStep) ? { nextStep: row.nextStep } : {}),
      ...(row.event === 'completion-review-step' && Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000 ? { latencyMs: row.latencyMs } : {}),
      ...(row.event === 'completion-answer-repair' && ['resolved', 'failed'].includes(row.outcome) ? { outcome: row.outcome } : {}),
      ...(row.event === 'completion-answer-repair' && Number.isSafeInteger(row.attempt) && row.attempt === 1 ? { attempt: 1 } : {}),
      ...(row.event === 'completion-answer-repair' && Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000 ? { latencyMs: row.latencyMs } : {}),
      ...(row.event === 'completion-answer-repair' && reasons.has(row.reasonCode) ? { reasonCode: row.reasonCode } : {}),
      ...(row.event === 'completion-assessment-invalidated' && invalidationStages.has(row.trigger) ? { trigger: row.trigger } : {}),
      ...(row.event === 'completion-assessment-invalidated' && invalidationReasons.has(row.reason) ? { reason: row.reason } : {}),
      ...(reasons.has(row.reason) ? { reason: row.reason } : {}),
      ...(reasons.has(row.reasonCode) ? { reasonCode: row.reasonCode } : {}) }));
}
function selectRecoveryDiagnostics(rows) {
  return rows.filter(row => row?.event === 'rust-recovery-decision' && recoveryDecisions.has(row.decision) &&
    recoveryReasons.has(row.reason) && Number.isSafeInteger(row.diagnosticSequence) && row.diagnosticSequence >= 1 && row.diagnosticSequence <= 32 &&
    Number.isSafeInteger(row.controllerTimestampMs) && row.controllerTimestampMs >= 0 && row.controllerTimestampMs <= 8640000000000000)
    .map(row => ({ decision: row.decision, reason: row.reason, sequence: row.diagnosticSequence, controllerTimestampMs: row.controllerTimestampMs }));
}
function selectTaskFailureDiagnostics(rows) {
  return rows.filter(row => row?.event === 'agent-task-failed' && taskFailurePhases.has(row.phase) &&
    taskFailureReasons.has(row.reasonCode))
    .map(row => ({ phase: row.phase, reasonCode: row.reasonCode,
      ...(taskFailureStages.has(row.stage) ? { stage: row.stage } : {}),
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}) }));
}
function selectPlanningActivity(rows) {
  return rows.filter(row => row?.event === 'planning-activity-observed' && planningPhases.has(row.phase) &&
    typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) &&
    Number.isSafeInteger(row.generation) && row.generation > 0)
    .map(row => ({ phase: row.phase, timestamp: row.timestamp, generation: row.generation }));
}
function shouldCollectCompletionDiagnostics({ explicitlyEnabled, reportPath, chatScenario }) {
  return explicitlyEnabled === true || (typeof reportPath === 'string' && reportPath.length > 0 && typeof chatScenario === 'string' && chatScenario.length > 0);
}
function selectVisualFrameCaptures(rows) {
  const outcomes = new Set(['captured', 'rejected', 'stale', 'capture_failed']);
  return rows.filter(row => row?.event === 'visual-frame-capture' && outcomes.has(row.outcome) &&
    ['effect', 'completion', 'recovery'].includes(row.phase) && Number.isSafeInteger(row.generation) && row.generation > 0 &&
    Number.isSafeInteger(row.captureSequence) && row.captureSequence > 0 &&
    Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000 &&
    (row.base64Bytes === undefined || Number.isSafeInteger(row.base64Bytes) && row.base64Bytes >= 0 && row.base64Bytes <= 100_000_000))
    .map(row => ({ phase: row.phase, generation: row.generation, captureSequence: row.captureSequence,
      ...(typeof row.captureId === 'string' && /^[a-f\d]{32}$/.test(row.captureId) ? { captureId: row.captureId } : {}),
      ...(row.captureRole === 'provider_evidence' || row.captureRole === 'local_freshness_check' ? { captureRole: row.captureRole } : {}),
      ...(['page_observation_missing', 'page_changed_before_capture', 'page_changed_during_capture', 'browser_scope_changed', 'active_tab_changed'].includes(row.captureReason)
        ? { captureReason: row.captureReason } : {}),
      outcome: row.outcome, latencyMs: row.latencyMs,
      ...(Number.isSafeInteger(row.base64Bytes) ? { base64Bytes: row.base64Bytes } : {}),
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}) }));
}
function selectVisualProviderAssessments(rows) {
  const outcomes = new Set(['started', 'resolved', 'failed']);
  const requestStages = new Set(['primary_assessment', 'independent_visual_reading', 'independent_completion_review']);
  return rows.filter(row => row?.event === 'visual-provider-assessment' && outcomes.has(row.outcome) &&
    ['effect', 'completion', 'recovery'].includes(row.phase) && Number.isSafeInteger(row.generation) && row.generation > 0 &&
    Number.isSafeInteger(row.captureSequence) && row.captureSequence > 0 &&
    Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000)
    .map(row => ({ phase: row.phase, generation: row.generation, captureSequence: row.captureSequence,
      ...(typeof row.captureId === 'string' && /^[a-f\d]{32}$/.test(row.captureId) ? { captureId: row.captureId } : {}),
      ...(requestStages.has(row.requestStage) ? { requestStage: row.requestStage } : {}),
      outcome: row.outcome, latencyMs: row.latencyMs,
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}) }));
}
function selectVisualFrameReleases(rows) {
  const releasePoints = new Set(['freshness_check_complete', 'provider_assessment_complete', 'capture_discarded']);
  return rows.filter(row => row?.event === 'visual-frame-release' && ['effect', 'completion', 'recovery'].includes(row.phase) &&
    Number.isSafeInteger(row.generation) && row.generation > 0 && Number.isSafeInteger(row.captureSequence) && row.captureSequence > 0 &&
    typeof row.captureId === 'string' && /^[a-f\d]{32}$/.test(row.captureId) &&
    ['provider_evidence', 'local_freshness_check'].includes(row.captureRole) && releasePoints.has(row.releasePoint) &&
    Number.isSafeInteger(row.base64Bytes) && row.base64Bytes >= 0 && row.base64Bytes <= 100_000_000 &&
    Number.isSafeInteger(row.retentionMs) && row.retentionMs >= 0 && row.retentionMs <= 300_000)
    .map(row => ({ phase: row.phase, generation: row.generation, captureSequence: row.captureSequence, captureId: row.captureId,
      captureRole: row.captureRole, releasePoint: row.releasePoint, base64Bytes: row.base64Bytes, retentionMs: row.retentionMs,
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}) }));
}
function selectVisualEvidenceTriage(rows) {
  const decisions = new Set(['pixels_needed', 'structured_or_unavailable', 'uncertain', 'invalid', 'unavailable']);
  const reasons = new Set(['applied', 'invalid_response', 'unavailable']);
  return rows.filter(row => row?.event === 'visual-evidence-triage' && decisions.has(row.decision) && reasons.has(row.reason) &&
    ['effect', 'completion'].includes(row.phase) && Number.isSafeInteger(row.latencyMs) && row.latencyMs >= 0 && row.latencyMs <= 300000)
    .map(row => ({ phase: row.phase, decision: row.decision, reason: row.reason, latencyMs: row.latencyMs,
      ...(Number.isSafeInteger(row.generation) && row.generation > 0 ? { generation: row.generation } : {}),
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {}) }));
}
function selectVisualEvidenceWithheld(rows) {
  const reasons = new Set(['sensitive_observed_content', 'consent_unavailable', 'provider_unavailable', 'planner_unavailable', 'model_unavailable', 'capability_unavailable']);
  return rows.filter(row => row?.event === 'visual-evidence-withheld' && reasons.has(row.reason) &&
    (row.phase === undefined || ['effect', 'completion'].includes(row.phase)) &&
    (row.generation === undefined || Number.isSafeInteger(row.generation) && row.generation > 0))
    .map(row => ({
      ...(row.phase ? { phase: row.phase } : {}), reason: row.reason,
      ...(Number.isSafeInteger(row.generation) && row.generation > 0 ? { generation: row.generation } : {}),
      ...(typeof row.timestamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.timestamp) ? { timestamp: row.timestamp } : {})
    }));
}
module.exports = { selectCompletionDiagnostics, selectRecoveryDiagnostics, selectTaskFailureDiagnostics, selectPlanningActivity, shouldCollectCompletionDiagnostics, selectVisualEvidenceTriage, selectVisualEvidenceWithheld, selectVisualFrameCaptures, selectVisualProviderAssessments, selectVisualFrameReleases };
