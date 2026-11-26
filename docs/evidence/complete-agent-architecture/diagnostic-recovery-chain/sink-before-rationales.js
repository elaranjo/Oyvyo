"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.opaqueDiagnosticReference = opaqueDiagnosticReference;
exports.sanitizeDiagnosticEntry = sanitizeDiagnosticEntry;
exports.appendSanitizedDiagnostic = appendSanitizedDiagnostic;
const crypto_1 = require("crypto");
const fs_1 = require("fs");
// Correlation survives within this process; raw identifiers and free text never
// enter the diagnostic file. This is separate from user-visible chat/history.
const key = (0, crypto_1.randomBytes)(32);
const events = new Set(['agent-evidence-accepted', 'agent-guidance-applied', 'rust-recovery-decision', 'rust-recovery-trace-limit', 'agent-action-authorization', 'agent-operational-checkpoint-committed', 'agent-additional-evidence-read-requested', 'agent-guidance-received', 'agent-observation-window', 'agent-task-suspended', 'chat', 'chat-aborted', 'chat-blocked-protected-auth', 'chat-error', 'command-denied', 'command-error', 'command-executed', 'command-verified', 'dom-wait-timeout', 'dom-wait-warning', 'effect-assessment-escalated', 'effect-assessment-invalidated', 'error', 'external-effect-assessment-failed', 'laya-decision', 'laya-lifecycle', 'model-capability-checked', 'navigation-wait-timeout', 'navigation-wait-warning', 'objective-change-classification-unavailable', 'page-state-diverged', 'planner-fallback-local', 'provider-fallback-local', 'resume-objective-revision-reconciled', 'rust-action-feedback-recorded', 'rust-action-grounding-unavailable', 'rust-action-outcome-uncertain', 'rust-action-replanned-incompatible-target', 'rust-action-selected', 'rust-effect-assessed', 'rust-recovery-context', 'rust-task-completion-assessed', 'rust-task-goal-assessment-inconclusive', 'rust-task-goal-assessment-rejected', 'rust-task-start', 'rust-task-step', 'rust-task-stopped', 'session-end', 'session-start', 'sidecar-intent-route', 'soft-action-budget-review', 'stale-action-discarded', 'status', 'task-objective-revised', 'verification-error', 'verification-evidence-escalated', 'verification-triage-fallback', 'verification-warning', 'visual-capability-unavailable', 'visual-effect-output-repair', 'visual-effect-provider-failed', 'visual-evidence-withheld']);
const numeric = new Set(['controllerTimestampMs', 'diagnosticSequence', 'omitted', 'previousObjectiveRevision', 'repeatedWithoutProgress', 'executionFailures', 'eventSequence', 'generation', 'beforeGeneration', 'afterGeneration', 'objectiveRevision', 'stepCount',
    'actionCount', 'attempt', 'latencyMs', 'timeoutMs', 'targetId', 'retryCount', 'recoveryRound', 'localAttempts', 'localFailures',
    'externalAttempts', 'externalFailures', 'externalProviderFailures', 'externalProposalRejections', 'actionBudgetUsed', 'actionBudgetLimit',
    'verifiedCompletedSteps', 'invalidations', 'received', 'total', 'durationMs']);
const booleans = new Set(['requiresIndependentRecovery', 'busy', 'completed', 'stale', 'success', 'helpEligible']);
const identifiers = new Set(['expectationId', 'evidenceId', 'beforeEvidenceId', 'afterEvidenceId', 'taskId', 'profileId', 'tabId', 'actionId', 'model', 'lastAction']);
const categories = new Set(['decision', 'lastInferenceFailure', 'assistanceReason', 'effect', 'impact', 'taskStatus', 'permission', 'verificationOutcome', 'reason', 'reasonCode', 'errorName', 'trigger', 'source', 'origin', 'assessor', 'phase', 'risk',
    'actionType', 'commandType', 'route', 'outcome', 'state', 'status', 'mode', 'provider', 'role', 'executionStatus']);
const codes = new Set(['discard', 'guidance_changed', 'accept', 'observation_acknowledged', 'escalate', 'external_planning_requested', 'repetition_blocked', 'proposed', 'investigate', 'reject', 'retry', 'suspend', 'assistance_proposal', 'safe_current_investigation', 'verified_human_dependency', 'unproven_human_dependency', 'review_unavailable', 'invalid_investigation', 'unverified_exhaustion', 'retain_objective', 'revise_objective', 'guidance_applied', 'diagnostic_limit', 'rust_controller', 'human_guidance', 'action_planning', 'not_requested', 'requested', 'proposal_received', 'strategy_executed', 'verified', 'refuted', 'provider_unavailable', 'provider_failed', 'timeout', 'invalid_output', 'empty_output', 'other', 'recovery_exhausted', 'external_provider_unavailable', 'external_strategy_refuted', 'human_only_dependency', 'configuration_required', 'allow', 'deny', 'ask', 'approved', 'requires_adaptation', 'inconclusive', 'passed', 'skipped', 'native_tool', 'nativeTool', 'browser_executor', 'rust_runtime', 'rust_policy', 'human_consent', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError', 'UnknownError',
    'ready', 'warming', 'starting', 'stopping', 'stopped', 'error', 'unavailable', 'downloading', 'verifying', 'loading',
    'Planning', 'Executing', 'WaitingApproval', 'WaitingForHelp', 'Paused', 'Suspended', 'Completed', 'Failed', 'Cancelled', 'Idle',
    'human', 'unknown', 'local_reasoning', 'external_reasoning', 'local', 'remote', 'unverified', 'effect', 'completion', 'goal',
    'read', 'reversible', 'mutating', 'sensitive', 'click', 'type', 'select', 'key', 'scroll', 'navigate', 'back', 'wait', 'visual_ground', 'finish',
    'clickId', 'replaceText', 'typeText', 'selectOption', 'pressKey', 'checkCDP', 'inspectDOM', 'waitFor', 'success', 'failed', 'denied',
    'cancelled', 'succeeded', 'dispatched', 'complete', 'pending', 'uncertain', 'confirmed', 'not_confirmed', 'nonblocking', 'blocking',
    'embedded', 'ollama', 'anthropic', 'gemini', 'assistant', 'user', 'system', 'direct_chat', 'direct_local_action', 'complex_cloud_escalation',
    'global_action_budget', 'global_planning_budget', 'resource_unavailable', 'user_requested', 'aborted']);
function opaque(value) {
    return (0, crypto_1.createHmac)('sha256', key).update(value).digest('hex').slice(0, 32);
}
/** Opaque references are diagnostic equality hints, never selectors or authority. */
function opaqueDiagnosticReference(value) { return opaque(value); }
function sanitizeDiagnosticEntry(entry) {
    const result = { schemaVersion: 1 };
    const event = typeof entry.event === 'string' ? entry.event : '';
    result.event = events.has(event) ? event : 'diagnostic-event';
    if (event && !events.has(event))
        result.eventId = opaque(event);
    for (const [name, value] of Object.entries(entry)) {
        if (numeric.has(name) && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
            result[name] = value;
        else if (booleans.has(name) && typeof value === 'boolean')
            result[name] = value;
        else if (typeof value === 'string' && identifiers.has(name))
            result[name.endsWith('Id') ? name : `${name}Id`] = opaque(value);
        else if (typeof value === 'string' && categories.has(name)) {
            if (codes.has(value))
                result[name] = value;
            else
                result[`${name}Id`] = opaque(value);
        }
    }
    return result;
}
function appendSanitizedDiagnostic(file, entry) {
    const payload = { timestamp: new Date().toISOString(), ...sanitizeDiagnosticEntry(entry) };
    (0, fs_1.appendFileSync)(file, `${JSON.stringify(payload)}\n`, { encoding: 'utf8', mode: 0o600 });
}
//# sourceMappingURL=agent_diagnostics.js.map