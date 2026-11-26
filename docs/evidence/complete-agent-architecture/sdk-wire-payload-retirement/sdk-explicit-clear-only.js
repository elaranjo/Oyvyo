"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RustSidecarClient = exports.DEFAULT_EFFECT_VERIFICATION_LIMITS = exports.AGENT_PROTOCOL_VERSION = void 0;
exports.validateEffectVerificationLimits = validateEffectVerificationLimits;
exports.providerModelFingerprint = providerModelFingerprint;
const completion_answer_1 = require("./completion_answer");
const operational_recovery_inputs_1 = require("./operational_recovery_inputs");
const model_abort_1 = require("../ai/model_abort");
const operational_recovery_1 = require("./operational_recovery");
const operational_recovery_assessment_1 = require("./operational_recovery_assessment");
const operational_recovery_2 = require("./operational_recovery");
const terminal_task_continuation_1 = require("../tools/terminal_task_continuation");
const terminal_window_assessment_1 = require("../tools/terminal_window_assessment");
const terminal_window_close_1 = require("../tools/terminal_window_close");
const native_tool_observation_1 = require("../tools/native_tool_observation");
const agent_failure_1 = require("../security/agent_failure");
const operational_checkpoint_1 = require("./operational_checkpoint");
const browser_task_contracts_1 = require("../tools/browser_task_contracts");
const before_frame_witness_1 = require("./before_frame_witness");
const agent_observation_window_1 = require("./agent_observation_window");
const agent_target_identity_1 = require("./agent_target_identity");
const agent_page_content_1 = require("./agent_page_content");
const recovery_context_1 = require("./recovery_context");
const task_acknowledgement_1 = require("./task_acknowledgement");
const goal_reconciliation_1 = require("./goal_reconciliation");
const crypto_1 = require("crypto");
const child_process_1 = require("child_process");
function recoveryGoalDigest(a) {
    const next = a.next_requirement;
    const canonical = { task_id: a.task_id, objective_revision: a.objective_revision, action_id: a.action_id ?? null,
        generation: a.generation, observation_fingerprint: a.observation_fingerprint, completed: a.completed, status: a.status ?? null,
        reconciliation_version: a.reconciliation_version ?? null, next_requirement: next ? { kind: next.kind, missing_delivery: next.missing_delivery, next_step: next.next_step, ...(next.read ? { read: next.read } : {}) } : null,
        assessor: a.assessor, evidence: a.evidence.map((e) => ({ generation: e.generation, source: e.source, fingerprint: e.fingerprint })), quote: a.quote ?? null, explanation: a.explanation,
        ...(a.answer ? { answer: { schema_version: a.answer.schema_version, text: a.answer.text } } : {}) };
    return (0, crypto_1.createHash)('sha256').update(JSON.stringify(canonical)).digest('hex');
}
exports.AGENT_PROTOCOL_VERSION = 2;
const MAX_PROTOCOL_LINE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
const MODEL_LOAD_TIMEOUT_MS = 180_000;
const INFERENCE_TIMEOUT_MS = 90_000;
const MAX_PENDING_REQUESTS = 32;
// Native planning may use Qwen for retries/review, including when an external
// planner was supplied. Guard the public transport as well as model APIs.
const VERIFIED_LOCAL_MODEL_OPERATIONS = new Set(['model_load', 'model_chat', 'vision_analyze', 'agent_next_action']);
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TIMEOUT_MS = 3_000;
const MAX_MISSED_HEARTBEATS = 2;
const RESTART_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000];
const AGENT_RESPONSE_FIELDS = {
    agent_recovery_finalization: ['selection', 'result', 'state'],
    agent_recovery_assessment_context: ['context', 'state'],
    agent_recovery_effect_assessed: ['recovery', 'generation', 'observation_fingerprint', 'assessment_sha256', 'effect', 'impact', 'state'],
    agent_recovery_goal_assessed: ['binding', 'generation', 'observation_fingerprint', 'assessment_sha256', 'status', 'state'],
    agent_recovery_observed: ['binding', 'generation', 'observation_fingerprint', 'observed_at_ms', 'accepted_nodes', 'state'],
    agent_recovery_admitted: ['receipt', 'state'],
    agent_checkpoint_result: ['result', 'recovered_delivery'],
    agent_window_close_assessed: ['schema_version', 'scope', 'action_id', 'command_sha256', 'evidence_sha256', 'assessment_sha256', 'stage', 'effect', 'impact', 'status', 'operational_status', 'state'],
    agent_window_close_recorded: ['schema_version', 'scope', 'action_id', 'command_sha256', 'evidence_sha256', 'stage', 'closed', 'state'],
    agent_tab_transitioned: ['before', 'action_id', 'command_sha256', 'tab_id'],
    agent_native_tool_dispatch_started: ['schema_version', 'scope', 'action_id', 'command_sha256', 'dispatch_authorized'],
    agent_browser_tool_reviewed: ['schema_version', 'scope', 'tool', 'command_sha256', 'risk', 'permission', 'execution_authorized'],
    agent_started: ['route', 'state', 'storage_scope', 'completion_delivery'], agent_state: ['state'], agent_state_not_found: ['task_id'],
    agent_observed: ['generation', 'observation_fingerprint', 'observed_at_ms', 'accepted_nodes', 'native_tool_fingerprint'],
    agent_planning_reconciled: ['planning_request_id', 'disposition', 'action_id', 'proposal_generation', 'state'],
    agent_strategy_accepted: [], agent_objective_updated: ['objective_revision', 'changed', 'state'],
    agent_action: ['action', 'expected_outcome', 'objective_revision', 'profile_id', 'tab_id', 'generation', 'page_origin', 'observed_at_ms', 'observation_fingerprint', 'latency_ms', 'risk', 'permission'],
    agent_permission_resolved: ['authorized', 'state', 'reason'], agent_action_discarded: ['state'],
    agent_action_result_accepted: ['state'], agent_effect_assessment_accepted: ['correlation', 'state'],
    agent_completion_assessed: ['correlation', 'completed', 'status', 'state'],
    agent_help_required: ['message', 'state'], agent_suspended: ['state'],
    agent_resumed: ['state', 'objective_revision', 'observation_generation', 'terminal_binding'], agent_rejected: ['code', 'message'],
};
// A known response is not necessarily a response to the requested operation.
// Check this before accepting ACKs, recovery metadata or attached events.
const AGENT_OPERATION_RESPONSES = {
    agent_recovery_admit: ['agent_recovery_admitted'],
    agent_checkpoint: ['agent_checkpoint_result', 'agent_recovery_finalization'],
    agent_start: ['agent_started'],
    agent_get_state: ['agent_state', 'agent_state_not_found', 'agent_recovery_assessment_context'],
    agent_review_browser_tool: ['agent_browser_tool_reviewed'],
    agent_begin_native_tool: ['agent_native_tool_dispatch_started'],
    agent_transition_tab: ['agent_tab_transitioned'],
    agent_record_window_close: ['agent_window_close_recorded'],
    agent_assess_window_close: ['agent_window_close_assessed'],
    agent_set_strategy: ['agent_strategy_accepted'],
    agent_update_objective: ['agent_objective_updated'],
    agent_pause: ['agent_action_result_accepted', 'agent_suspended'],
    agent_intervention: ['agent_action_result_accepted'],
    agent_request_help: ['agent_help_required'],
    agent_resume: ['agent_resumed'],
    agent_observe: ['agent_observed', 'agent_recovery_observed'],
    agent_next_action: ['agent_action', 'agent_help_required', 'agent_suspended'],
    agent_reconcile_planning_request: ['agent_planning_reconciled'],
    agent_action_result: ['agent_action_result_accepted'],
    agent_effect_assessment: ['agent_effect_assessment_accepted', 'agent_recovery_effect_assessed'],
    agent_completion_assessment: ['agent_completion_assessed', 'agent_recovery_goal_assessed'],
    agent_permission_resolve: ['agent_permission_resolved'],
    agent_discard_action: ['agent_action_discarded'],
    agent_cancel: ['agent_action_result_accepted'],
};
// Retain correlation primitives only, never page text, quotes or images.
function assessmentReplyExpectation(operation, wire) {
    if (!['agent_effect_assessment', 'agent_completion_assessment'].includes(operation))
        return undefined;
    const effect = operation === 'agent_effect_assessment';
    const evidence = Array.isArray(wire?.evidence) ? wire.evidence : [];
    return {
        kind: effect ? 'effect' : 'completion',
        correlation: {
            task_id: wire?.task_id, objective_revision: wire?.objective_revision,
            action_id: wire?.action_id ?? null, before_generation: effect ? wire?.before_generation : null,
            generation: effect ? wire?.after_generation : wire?.generation,
            observation_fingerprint: effect
                ? evidence.find(item => item?.generation === wire?.after_generation && item?.source === 'page_observation')?.fingerprint
                : wire?.observation_fingerprint,
        },
        ...(effect ? {} : { completed: wire?.completed, status: wire?.status ?? (wire?.completed ? 'complete' : 'pending') }),
    };
}
exports.DEFAULT_EFFECT_VERIFICATION_LIMITS = {
    maxCaptureBytes: 3 * 1024 * 1024,
    maxPayloadBytes: 5 * 1024 * 1024,
    maxCaptureWidth: 1920,
    maxCaptureHeight: 1200,
    inferenceTimeoutMs: 30_000,
    stabilizationWindowMs: 800,
};
function validateEffectVerificationLimits(limits = exports.DEFAULT_EFFECT_VERIFICATION_LIMITS) {
    const integer = (value) => Number.isSafeInteger(value);
    const base64Payload = Math.ceil(limits.maxCaptureBytes / 3) * 4 + 1024;
    if (!integer(limits.maxCaptureBytes) || limits.maxCaptureBytes < 64 * 1024 || limits.maxCaptureBytes > 4 * 1024 * 1024 ||
        !integer(limits.maxPayloadBytes) || limits.maxPayloadBytes < 128 * 1024 || limits.maxPayloadBytes > 6 * 1024 * 1024 || limits.maxPayloadBytes < base64Payload ||
        !integer(limits.maxCaptureWidth) || limits.maxCaptureWidth < 320 || limits.maxCaptureWidth > 3840 ||
        !integer(limits.maxCaptureHeight) || limits.maxCaptureHeight < 240 || limits.maxCaptureHeight > 2160 ||
        !integer(limits.inferenceTimeoutMs) || limits.inferenceTimeoutMs < 1_000 || limits.inferenceTimeoutMs > 90_000 ||
        !integer(limits.stabilizationWindowMs) || limits.stabilizationWindowMs < 0 || limits.stabilizationWindowMs > 5_000) {
        throw new Error('Effect verification limits are outside the supported resource bounds');
    }
    return { ...limits };
}
function providerModelFingerprint(provider, model, endpoint) {
    if (provider === 'embedded')
        return (0, crypto_1.createHash)('sha256').update(`embedded\0${model}`).digest('hex');
    const fallback = { ollama: 'http://localhost:11434', anthropic: 'https://api.anthropic.com', gemini: 'https://generativelanguage.googleapis.com' }[provider];
    if (!fallback || (provider !== 'ollama' && endpoint !== undefined))
        throw new Error('Unsupported provider endpoint');
    if (endpoint !== undefined && (Buffer.byteLength(endpoint) > 2048 || hasControlCharacters(endpoint)))
        throw new Error('Invalid provider endpoint');
    const url = new URL(endpoint ?? fallback);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        throw new Error('Invalid provider endpoint');
    return (0, crypto_1.createHash)('sha256').update(`${provider}\0${url.toString().replace(/\/+$/, '')}\0${model}`).digest('hex');
}
function hasControlCharacters(value) {
    return [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}
class RustSidecarClient {
    options;
    protocolFault = false;
    nativeTabTransitions = new Map();
    nativeObservationContexts = new Map();
    taskContexts = new Map();
    recoveryAdmissions = new Map();
    recoveryFinalizationReceipts = new Map();
    // Sanitized exact commits only; no raw source texts, model quotes or commands.
    recoveryDeliveryCommits = new Map();
    recoveredTaskWindows = new Map();
    recoveryAttempts = new Map();
    recoveryInputCatalogs = new Map();
    recoveryInputCatalogEpoch = 0;
    taskOwnerTokens = new Map();
    recoveredDeliveryReleases = new Map();
    ordinaryTaskWindows = new Map();
    recoveredCompletionReceipts = new Map();
    taskStorageScopes = new Map();
    terminalStages = new Map();
    interruptedPlanning = new Set();
    recoveryContexts = new Map();
    beforeFrameWitnesses = new Map();
    modelCapabilityCache = new Map();
    child = null;
    pending = new Map();
    sequence = 0;
    lastEventSequence = 0;
    currentStatus = { state: 'stopped', capabilities: [] };
    spawnProcess;
    outputBuffer = Buffer.alloc(0);
    droppingOversizedFrame = false;
    heartbeatTimer;
    heartbeatInFlight = false;
    missedHeartbeats = 0;
    everReady = false;
    stopRequested = false;
    restartAttempt = 0;
    restartTimer;
    constructor(options) {
        this.options = options;
        this.spawnProcess = options.spawnProcess ?? child_process_1.spawn;
    }
    get status() {
        return { ...this.currentStatus, capabilities: [...this.currentStatus.capabilities] };
    }
    async start() {
        if (this.child && !this.child.killed)
            return this.status;
        this.stopRequested = false;
        this.protocolFault = false;
        this.outputBuffer = Buffer.alloc(0);
        this.droppingOversizedFrame = false;
        this.lastEventSequence = 0;
        if (this.restartTimer)
            clearTimeout(this.restartTimer);
        this.restartTimer = undefined;
        this.setStatus({ state: 'starting', capabilities: [] });
        try {
            const child = this.spawnProcess(this.options.executablePath, this.options.args ?? [], {
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true,
                env: this.options.env ?? process.env,
            });
            this.child = child;
            child.stdout.on('data', (chunk) => { if (this.child === child)
                this.consumeOutput(chunk); });
            child.stderr.on('data', (chunk) => {
                // stdout is protocol-only; stderr is reduced to closed metadata, never logged as raw text.
                const message = chunk.toString('utf8').trim();
                if (message) {
                    const failure = (0, agent_failure_1.safeAgentFailure)(message);
                    console.warn('[RustSidecar] diagnostic output', { bytes: chunk.length,
                        code: failure.code === 'operation_failed' ? 'native_diagnostic' : failure.code });
                }
            });
            child.on('error', (error) => { if (this.child === child)
                this.fail(error); });
            child.on('exit', (code, signal) => {
                if (this.child !== child)
                    return;
                this.stopHeartbeat();
                this.child = null;
                const reason = `sidecar exited (code=${code ?? 'null'}, signal=${signal ?? 'none'})`;
                const expectedExit = this.stopRequested || this.currentStatus.state === 'stopping';
                if (expectedExit && code === 0 && signal === null) {
                    this.fail(new Error('Rust sidecar stopped cleanly'));
                    this.setStatus({ state: 'stopped', capabilities: [] });
                    return;
                }
                const shouldRestart = this.everReady && !this.stopRequested && this.currentStatus.state !== 'stopping';
                this.fail(new Error(reason));
                this.setStatus({ state: 'error', error: reason, capabilities: [] });
                if (shouldRestart)
                    this.scheduleRestart();
            });
            const response = await this.request('hello', { supported_versions: [exports.AGENT_PROTOCOL_VERSION] });
            const hello = response?.payload;
            if (response?.type !== 'hello' || !this.isHelloPayload(hello)) {
                throw new Error('Sidecar returned an incompatible handshake');
            }
            const status = {
                state: hello.readiness === 'ready' ? 'ready' : 'warming',
                capabilities: Array.isArray(hello.capabilities) ? hello.capabilities : [],
                buildVersion: typeof hello.build_version === 'string' ? hello.build_version : undefined,
            };
            this.everReady = true;
            this.restartAttempt = 0;
            this.setStatus(status);
            this.startHeartbeat();
            return this.status;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const failedChild = this.child;
            this.child = null;
            if (failedChild && !failedChild.killed) {
                try {
                    failedChild.kill();
                }
                catch {
                    // A failed spawn or handshake must not leave a process behind.
                }
            }
            this.fail(new Error(`Rust sidecar startup failed: ${message}`));
            this.setStatus({ state: 'error', error: message, capabilities: [] });
            return this.status;
        }
    }
    async request(type, payload, timeoutMs = REQUEST_TIMEOUT_MS, signal) {
        if (this.protocolFault && type !== 'shutdown')
            throw new Error('Rust sidecar protocol is invalid; restart the service before new requests');
        if (signal?.aborted)
            throw new DOMException("Request cancelled", "AbortError");
        const child = this.child;
        if (!child || child.killed || !child.stdin.writable)
            throw new Error('Rust sidecar is not running');
        if (VERIFIED_LOCAL_MODEL_OPERATIONS.has(type)) {
            for (const capability of ['models.verified-load.v1', 'models.verified-runtime.v1']) {
                if (!this.status.capabilities.includes(capability))
                    throw new Error(`Rust sidecar does not provide ${capability}`);
            }
        }
        // Reserve bounded control capacity so a saturated data queue cannot block
        // cancellation of its own requests or one final shutdown request.
        const queueLimit = type === 'shutdown' ? MAX_PENDING_REQUESTS * 2 + 1
            : type === 'cancel' ? MAX_PENDING_REQUESTS * 2 : MAX_PENDING_REQUESTS;
        if (this.pending.size >= queueLimit)
            throw new Error('Rust sidecar request queue is full');
        const attemptId = typeof payload?.task_id === 'string' ? payload.task_id : undefined;
        const attempt = attemptId ? this.recoveryAttempts.get(attemptId) : undefined;
        if (attempt && attempt.phase !== 'abandoned' && type.startsWith('agent_')) {
            const dedicated = type === 'agent_recovery_admit' && (0, operational_recovery_1.sameRecoveryAdmission)(payload?.admission, attempt.admission) ||
                ['agent_observe', 'agent_completion_assessment', 'agent_effect_assessment', 'agent_checkpoint'].includes(type) && payload?.recovery !== undefined;
            if (attempt.phase === 'abandoning' || attempt.phase === 'active' && type !== 'agent_get_state' && !dedicated)
                throw new Error('Recovery attempt must hand off or retire before ordinary mutation');
        }
        if (attempt && attempt.phase !== 'abandoned' && ['operational_recovery_release', 'operational_recovery_delivery_release'].includes(type))
            throw new Error('Recovery attempt still owns cleanup');
        let recoveryAbandon;
        if (type === 'operational_recovery_abandon') {
            if (!attempt || attempt.phase !== 'abandoning' || !this.attemptIsCurrent(attempt) || !this.status.capabilities.includes('profile.operational-recovery-abandon.v1') || !payload || Object.keys(payload).length !== 2 || !(0, operational_recovery_1.sameRecoveryAdmission)(payload.admission, attempt.admission))
                throw new Error('The original active recovery attempt is required');
            recoveryAbandon = { ...attempt.handle };
        }
        let storageRelease;
        if (type === 'operational_storage_release') {
            if (!this.status.capabilities.includes('profile.operational-release.v1') || !payload || Object.keys(payload).some(key => key !== 'storage') || !(0, operational_checkpoint_1.isCheckpointStorage)(payload.storage))
                throw new Error('Invalid or unsupported operational storage release');
            storageRelease = structuredClone(payload.storage);
        }
        if (type === 'agent_start' && payload?.completion_delivery !== undefined) {
            if (payload.completion_delivery !== true || !this.status.capabilities.includes('agent.operational-completion-delivery.v1') || !(0, operational_checkpoint_1.isCheckpointStorage)(payload.storage_scope) || payload.storage_scope.kind !== 'normal' || payload.storage_scope.profile_id !== payload.profile_id || !(0, operational_recovery_2.isRecoveryProfile)(payload.window_id) || !['direct_local_action', 'complex_cloud_escalation'].includes(String(payload.route_override)) || this.ordinaryTaskWindows.size >= 32 && !this.ordinaryTaskWindows.has(String(payload.task_id)))
                throw new Error('Invalid or unsupported operational completion delivery');
        }
        let recoveredDeliveryRelease;
        if (type === 'operational_recovery_delivery_release') {
            if (!this.status.capabilities.includes('profile.recovered-delivery-release.v1') || !payload || Object.keys(payload).length !== 1 || !(0, operational_checkpoint_1.isRecoveryDeliverySelection)(payload.selection) || !this.deliveryReleaseIsCurrent(payload.selection))
                throw new Error('Invalid or unsupported completed recovery owner release');
            recoveredDeliveryRelease = structuredClone(payload.selection);
        }
        let recoveryRelease;
        if (type === 'operational_recovery_release') {
            const receipt = typeof payload?.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
            const b = payload?.binding;
            if (!receipt || !this.gatedReleaseIsCurrent(receipt) || !this.status.capabilities.includes('profile.operational-recovery-release.v1') || !payload || Object.keys(payload).length !== 2 || !(0, operational_recovery_2.isRecoveryObservationBinding)(b) ||
                b.window_id !== receipt.source.target.window_id || b.objective_revision !== receipt.source.objective_revision || b.claimed_revision !== receipt.claimed_revision || b.claimed_sha256 !== receipt.claimed_sha256)
                throw new Error('Invalid or unsupported recovery owner release');
            recoveryRelease = { taskId: payload.task_id, binding: structuredClone(b), receipt: structuredClone(receipt) };
        }
        let recoveryAdmission;
        if (type === 'agent_recovery_admit') {
            if (this.recoveredTaskWindows.size >= 32 && !this.recoveredTaskWindows.has(payload?.task_id))
                throw new Error('Recovered task lineage capacity unavailable');
            if ((typeof payload?.task_id === 'string' && !this.recoveryAdmissions.has(payload.task_id) && this.recoveryAdmissions.size >= 32) || !this.status.capabilities.includes('agent.operational-recovery-admission.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !payload ||
                Object.keys(payload).length !== 2 || !(0, operational_recovery_2.isRecoveryProfile)(payload.task_id) || !(0, operational_recovery_2.isRecoveryAdmissionRequest)(payload.admission) ||
                payload.admission.reentry !== undefined && !this.status.capabilities.includes(payload.admission.reentry.fields === undefined ? 'agent.recovery-input-reference.v1' : 'agent.recovery-input-fields.v1'))
                throw new Error('Invalid or unsupported recovery admission');
            recoveryAdmission = structuredClone(payload.admission);
        }
        let recoveryObservation;
        if (type === 'agent_observe' && payload?.recovery !== undefined) {
            const receipt = typeof payload.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
            const b = payload.recovery;
            if (!receipt || !this.status.capabilities.includes('agent.operational-recovery-observation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !(0, operational_recovery_2.isRecoveryObservationBinding)(b) ||
                b.claimed_revision !== receipt.claimed_revision || b.claimed_sha256 !== receipt.claimed_sha256 || b.objective_revision !== receipt.source.objective_revision || b.window_id !== receipt.source.target.window_id ||
                payload.profile_id !== receipt.source.profile_id || payload.tab_id !== receipt.source.target.tab_id || !Number.isSafeInteger(payload.generation) || payload.generation <= receipt.observation_floor || payload.native_tool !== undefined) {
                throw new Error('Invalid or unsupported recovered task observation');
            }
            recoveryObservation = { binding: structuredClone(b), receipt: structuredClone(receipt) };
        }
        let recoveryGoal;
        if (type === 'agent_completion_assessment' && payload?.recovery !== undefined) {
            const receipt = typeof payload.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
            const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
            const b = payload.recovery, a = payload.assessment;
            if (!receipt || !known || !this.status.capabilities.includes('agent.operational-recovery-goal-assessment.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !(0, operational_recovery_2.isRecoveryObservationBinding)(b) ||
                b.claimed_revision !== receipt.claimed_revision || b.claimed_sha256 !== receipt.claimed_sha256 || b.objective_revision !== receipt.source.objective_revision || b.window_id !== receipt.source.target.window_id ||
                !a || a.task_id !== payload.task_id || a.objective_revision !== known.objective_revision || a.action_id !== null || a.generation !== known.observation_generation || a.generation <= receipt.observation_floor || a.observation_fingerprint !== known.observation_fingerprint ||
                a.reconciliation_version !== 1 || !['complete', 'pending', 'uncertain'].includes(a.status) || (a.status === 'complete') !== a.completed ||
                !['local_reasoning', 'external_reasoning'].includes(a.assessor) || typeof a.explanation !== 'string' || !a.explanation.trim() || a.explanation.length > 4096 ||
                (a.completed && (receipt.needs_user_input || typeof a.quote !== 'string' || !a.quote.trim())) || (!a.completed && !a.next_requirement) ||
                !Array.isArray(a.evidence) || !a.evidence.length || a.evidence.length > 32 || a.evidence.some((e) => e.source !== 'page_observation' || e.generation !== a.generation || e.fingerprint !== a.observation_fingerprint)) {
                throw new Error('Invalid or unsupported recovered task goal assessment');
            }
            if (Object.hasOwn(a, 'answer')) {
                const answer = a.answer;
                if (!answer || Object.keys(answer).length !== 2 || !Object.hasOwn(answer, 'schema_version') || !Object.hasOwn(answer, 'text'))
                    throw new Error('Invalid recovered completion answer');
                (0, completion_answer_1.completionAnswerWire)({ schemaVersion: answer.schema_version, text: answer.text }, a.completed, this.status.capabilities);
            }
            (0, goal_reconciliation_1.parseNextRequirement)(a.next_requirement, a.status);
            recoveryGoal = { binding: structuredClone(b), receipt: structuredClone(receipt), generation: a.generation, fingerprint: a.observation_fingerprint, digest: recoveryGoalDigest(a), status: a.status };
        }
        let recoveryInspection;
        let recoveryEffect;
        if (['agent_get_state', 'agent_effect_assessment'].includes(type) && payload?.recovery !== undefined) {
            const receipt = typeof payload.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
            const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
            const r = payload.recovery;
            const binding = type === 'agent_get_state' ? r : (0, operational_recovery_assessment_1.isRecoveryEffectBinding)(r) ? r.binding : undefined;
            if (!receipt || !known || !this.status.capabilities.includes('agent.operational-recovery-effect-assessment.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !(0, operational_recovery_2.isRecoveryObservationBinding)(binding) ||
                binding.window_id !== receipt.source.target.window_id || binding.objective_revision !== receipt.source.objective_revision || binding.claimed_revision !== receipt.claimed_revision || binding.claimed_sha256 !== receipt.claimed_sha256 ||
                known.observation_generation <= receipt.observation_floor || !known.observation_fingerprint)
                throw new Error('Invalid or unsupported recovery assessment scope');
            if (type === 'agent_get_state')
                recoveryInspection = { binding: structuredClone(binding), receipt: structuredClone(receipt), known: { ...known } };
            else {
                const a = payload.assessment;
                if (!(0, operational_recovery_assessment_1.isRecoveryEffectBinding)(r) || !a || a.task_id !== known.task_id || a.objective_revision !== known.objective_revision || a.after_generation !== known.observation_generation || a.effect !== 'uncertain' ||
                    !['nonblocking', 'requires_adaptation', 'error_or_blocked', 'uncertain'].includes(a.impact) || !['local_reasoning', 'external_reasoning'].includes(a.assessor) || typeof a.uncertainty !== 'string' || !a.uncertainty.trim() || Buffer.byteLength(a.uncertainty) > 4096 ||
                    !Number.isSafeInteger(a.before_generation) || a.before_generation < 1 || a.before_generation > receipt.observation_floor || typeof a.action_id !== 'string' || !a.action_id ||
                    !Array.isArray(a.evidence) || !a.evidence.length || a.evidence.length > 32 || a.evidence.some((e) => e.source !== 'page_observation' || ![a.before_generation, a.after_generation].includes(e.generation) || typeof e.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(e.fingerprint) || e.generation === a.after_generation && e.fingerprint !== known.observation_fingerprint))
                    throw new Error('Invalid historical effect assessment');
                recoveryEffect = { recovery: structuredClone(r), receipt: structuredClone(receipt), generation: a.after_generation, fingerprint: known.observation_fingerprint, digest: (0, operational_recovery_assessment_1.recoveryEffectDigest)(a), impact: a.impact };
            }
        }
        let recoveryFinalization;
        if (type === 'agent_checkpoint' && payload?.recovery !== undefined) {
            const r = payload.recovery;
            const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
            const receipt = typeof payload.task_id === 'string' ? (this.recoveryAdmissions.get(payload.task_id) ?? this.recoveryFinalizationReceipts.get(payload.task_id)) : undefined;
            const cp = payload.checkpoint;
            if (!known || !receipt || !this.status.capabilities.includes('agent.operational-recovery-finalization.v1') || !(0, operational_recovery_assessment_1.isRecoveryFinalizationSelection)(r) || receipt.claimed_revision >= Number.MAX_SAFE_INTEGER || receipt.needs_user_input ||
                r.binding.claimed_revision !== receipt.claimed_revision || r.binding.claimed_sha256 !== receipt.claimed_sha256 || r.binding.objective_revision !== receipt.source.objective_revision || r.binding.window_id !== receipt.source.target.window_id ||
                known.profile_id !== receipt.source.profile_id || known.tab_id !== receipt.source.target.tab_id || r.generation !== known.observation_generation || r.generation <= receipt.observation_floor || r.observation_fingerprint !== known.observation_fingerprint ||
                payload.dispatch_action_id !== undefined || !cp || !['prepare', 'commit'].includes(cp.phase ?? '') || !(0, operational_checkpoint_1.isCheckpointStorage)(cp.storage) || cp.storage.kind !== 'normal' || cp.storage.profile_id !== receipt.source.profile_id ||
                (!this.recoveryAdmissions.has(payload.task_id) && cp.phase !== 'commit') || this.recoveryFinalizationReceipts.size >= 32 && !this.recoveryFinalizationReceipts.has(payload.task_id))
                throw new Error('Invalid or unsupported recovery finalization');
            recoveryFinalization = { selection: structuredClone(r), receipt: structuredClone(receipt), phase: cp.phase };
        }
        let terminalContinuation;
        if (type === 'agent_resume' && payload?.terminal !== undefined) {
            const packet = payload.terminal;
            const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
            const recovery = typeof payload.task_id === 'string' ? this.recoveryContexts.get(payload.task_id) : undefined;
            if (!this.status.capabilities.includes('agent.terminal-task-continuation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
                !(0, terminal_task_continuation_1.isTerminalTaskContinuation)(packet) || !known || !recovery || payload.additional_steps !== 0 || packet.before.task_id !== payload.task_id ||
                packet.target.profile_id !== payload.profile_id || packet.target.tab_id !== payload.tab_id || known.profile_id !== packet.before.profile_id ||
                ![packet.before.tab_id, packet.target.tab_id].includes(known.tab_id) || known.objective_revision !== packet.before.objective_revision ||
                known.observation_generation !== packet.before.generation || known.observation_fingerprint !== packet.before.observation_fingerprint) {
                throw new Error('Terminal continuation requires negotiated capability and its current correlated task context');
            }
            terminalContinuation = { packet: structuredClone(packet), budget: { used: recovery.action_budget_used, limit: recovery.action_budget_limit } };
        }
        if (typeof payload?.task_id === 'string' && this.terminalStages.get(payload.task_id)?.stage === 'awaiting_observation' &&
            !['agent_get_state', 'agent_cancel', 'agent_observe', 'agent_checkpoint'].includes(type) && !terminalContinuation) {
            throw new Error('Terminal continuation requires a fresh observation before further operations');
        }
        const requestId = `electron-${++this.sequence}`;
        if (type === 'agent_pause' && payload?.operational_failure !== undefined && (typeof payload.operational_failure !== 'boolean' || payload.operational_failure && !this.status.capabilities.includes('agent.operational-capture.v1')))
            throw new Error('Invalid or unsupported operational suspension');
        let checkpoint;
        let recoveryDelivery;
        if (type === 'agent_checkpoint') {
            const known = typeof payload?.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
            if (!known || !this.status.capabilities.includes('agent.checkpoint-write.v1') || !this.status.capabilities.includes('agent.operation-ack.v1'))
                throw new Error('Operational checkpoint capability and task scope required');
            if (payload?.dispatch_action_id !== undefined && !this.status.capabilities.includes('agent.checkpoint-dispatch.v1'))
                throw new Error('Durable dispatch checkpoint capability required');
            checkpoint = (0, operational_checkpoint_1.checkpointExpectation)(payload?.checkpoint, known, payload?.dispatch_action_id);
            if (payload?.recovery_delivery !== undefined) {
                const proof = payload.recovery_delivery;
                const finalized = this.recoveredCompletionReceipts.get(known.task_id)?.proof ?? this.recoveryDeliveryCommits.get(known.task_id)?.proof;
                if (!this.status.capabilities.includes('agent.operational-recovery-delivery.v1') || !(0, operational_checkpoint_1.isRecoveryDeliverySelection)(proof) ||
                    !finalized || proof.window_id !== finalized.window_id || proof.revision !== finalized.revision || proof.record_sha256 !== finalized.record_sha256 || !(0, operational_checkpoint_1.sameCheckpointScope)(proof.scope, finalized.scope) ||
                    payload.recovery !== undefined || payload.dispatch_action_id !== undefined || known.action_id !== null ||
                    !(0, operational_checkpoint_1.sameCheckpointScope)(proof.scope, (0, operational_checkpoint_1.checkpointScope)(known)) || checkpoint.storage.kind !== 'normal' ||
                    checkpoint.phase === 'commit' && checkpoint.revision !== proof.revision)
                    throw new Error('Invalid or unsupported recovery delivery receipt');
                recoveryDelivery = structuredClone(proof);
            }
        }
        let acknowledgement;
        if (type.startsWith('agent_') && typeof payload?.task_id === 'string' && this.status.capabilities.includes('agent.operation-ack.v1')) {
            const known = this.taskContexts.get(payload.task_id);
            if (!known && !['agent_start', 'agent_resume', 'agent_get_state', 'agent_recovery_admit'].includes(type))
                throw new Error('Establish task scope before requesting an operation');
            const assessment = payload.assessment;
            const recoveryFailure = payload.recovery_failure;
            const action = payload.action;
            const dispatch = payload.dispatch;
            const tabReadback = payload.readback;
            const terminal = payload.evidence;
            const actionId = recoveryEffect ? null : terminalContinuation ? terminalContinuation.packet.action_id : type === 'agent_checkpoint' ? payload.dispatch_action_id : type === 'agent_record_window_close' ? terminal?.action_id : type === 'agent_transition_tab' ? tabReadback?.action_id : type === 'agent_begin_native_tool' ? dispatch?.action_id : ['agent_permission_resolve', 'agent_discard_action'].includes(type) ? payload.action_id :
                type === 'agent_action_result' ? action?.action_id : recoveryFailure?.action_id ?? assessment?.action_id;
            const actionGeneration = actionId == null ? null : type === 'agent_checkpoint' ? known?.observation_generation : terminalContinuation ? terminalContinuation.packet.before.generation : type === 'agent_assess_window_close' ? assessment?.before?.generation : type === 'agent_record_window_close' ? terminal?.before.generation : type === 'agent_transition_tab' ? tabReadback?.before.generation : type === 'agent_begin_native_tool' ? dispatch?.context?.scope.generation : type === 'agent_effect_assessment' ? assessment?.before_generation :
                type === 'agent_completion_assessment' ? assessment?.generation : recoveryFailure?.generation ?? payload.generation;
            acknowledgement = { operation: type, taskId: payload.task_id,
                profileId: recoveryAdmission?.profile_id ?? (typeof payload.profile_id === 'string' ? payload.profile_id : known?.profile_id),
                tabId: recoveryAdmission?.target.tab_id ?? (type === 'agent_transition_tab' && (tabReadback?.state.kind === 'tabs' || tabReadback?.state.kind === 'tab_creation' || tabReadback?.state.kind === 'tab_close_handover') ? tabReadback.state.active_tab_id ?? undefined : typeof payload.tab_id === 'string' ? payload.tab_id : known?.tab_id),
                transitionFromTabId: terminalContinuation?.packet.before.tab_id ?? (type === 'agent_transition_tab' ? tabReadback?.before.tab_id : undefined),
                terminalTransition: terminalContinuation ? true : undefined,
                recoveryAdmissionReset: recoveryAdmission ? true : undefined,
                known, actionId: (actionId ?? null), actionGeneration: actionGeneration,
                requestedGeneration: recoveryAdmission ? 0 : type === 'agent_observe' ? payload.generation : undefined,
                requestedRevision: (recoveryAdmission?.objective_revision ?? terminalContinuation?.packet.before.objective_revision ?? payload.objective_revision ?? recoveryFailure?.objective_revision ?? assessment?.objective_revision) };
        }
        const capabilityExpectation = type === 'provider_model_capabilities' ? {
            provider: payload?.provider, model: payload?.model, profileId: payload?.profile_id,
            revision: payload?.image_exposure?.revision ?? '',
            fingerprint: providerModelFingerprint(payload?.provider, payload?.model, payload?.endpoint),
        } : undefined;
        const recoveryCounters = Boolean(acknowledgement && this.status.capabilities.includes('agent.recovery-context.v1') && this.status.capabilities.includes('agent.recovery-counters.v1'));
        const recoveryDiagnostics = recoveryCounters && type === 'agent_next_action' && this.status.capabilities.includes('agent.recovery-diagnostics.v1');
        const interruptedPlanningTaskId = type === 'agent_next_action' && typeof payload?.task_id === 'string' ? payload.task_id : undefined;
        let envelope = { protocol_version: exports.AGENT_PROTOCOL_VERSION, request_id: requestId, type, ...(recoveryDiagnostics ? { include_recovery_diagnostics: true } : {}), ...(recoveryCounters ? { include_recovery_counters: true } : {}), ...(acknowledgement ? { include_task_acknowledgement: true } : {}), ...(acknowledgement && this.status.capabilities.includes('agent.recovery-context.v1') ? { include_recovery_context: true } : {}), ...(payload === undefined ? {} : { payload }) };
        let raw = `${JSON.stringify(envelope)}\n`;
        envelope = undefined;
        if (Buffer.byteLength(raw, 'utf8') > MAX_PROTOCOL_LINE_BYTES)
            throw new Error('Sidecar request exceeds protocol limit');
        let localModelInterrupted = false;
        const interrupt = (error) => {
            const pending = this.pending.get(requestId);
            if (!pending)
                return;
            if ((type === 'model_chat' || type === 'vision_analyze') && this.status.capabilities.includes('models.request-cancellation.v1') || type === 'model_load' && this.status.capabilities.includes('models.load-cancellation.v1') || type === 'laya_decide' && this.status.capabilities.includes('laya.request-cancellation.v1')) {
                // Keep the original entry until a terminal reply or exact cancellation
                // ACK. A lost/malformed ACK alone cannot prove local inference settled.
                if (localModelInterrupted)
                    return;
                localModelInterrupted = true;
                pending.localModelInterruption = error;
                clearTimeout(pending.timeout);
                pending.resolve = () => pending.reject(error);
                void this.request('cancel', { target_request_id: requestId }, 1_000).then(reply => {
                    if (this.child !== child || this.protocolFault || reply?.type !== 'cancel_accepted' || reply.payload?.target_request_id !== requestId)
                        return;
                    if (this.pending.get(requestId) === pending)
                        this.pending.delete(requestId);
                    pending.reject(error);
                }, () => { });
                return;
            }
            clearTimeout(pending.timeout);
            this.pending.delete(requestId);
            const taskId = interruptedPlanningTaskId;
            if (taskId)
                this.interruptedPlanning.add(taskId);
            const supportsCancel = this.status.capabilities.includes('agent.request-cancellation.v1');
            const cancel = (error.name === 'AbortError' && type !== 'agent_next_action') ||
                supportsCancel && ((type === 'agent_observe' && recoveryObservation !== undefined) || recoveryGoal !== undefined || recoveryEffect !== undefined || recoveryFinalization !== undefined || ['agent_next_action', 'agent_recovery_admit', 'operational_recovery_release', 'operational_recovery_delivery_release', 'operational_recovery_abandon', 'agent_begin_native_tool', 'provider_vision_assessment', 'provider_model_capabilities'].includes(type));
            void (async () => {
                try {
                    if (this.child !== child || this.protocolFault)
                        throw new Error('Interrupted request connection changed');
                    if (cancel) {
                        const reply = await this.request('cancel', { target_request_id: requestId }, 1_000);
                        if (taskId && this.status.capabilities.includes('agent.undelivered-planning.v1')) {
                            if (reply?.type !== 'cancel_accepted' || reply.payload?.target_request_id !== requestId)
                                throw new Error('Invalid request cancellation acknowledgement');
                            if (this.child !== child || this.protocolFault)
                                throw new Error('Interrupted request connection changed');
                            if (!acknowledgement?.known)
                                throw new Error('Interrupted planning has no accepted task scope');
                            await this.reconcileUndeliveredPlanningRequest(taskId, requestId, acknowledgement.known);
                            if (this.child !== child || this.protocolFault)
                                throw new Error('Interrupted request connection changed');
                            this.interruptedPlanning.delete(taskId);
                        }
                    }
                    pending.reject(error);
                }
                catch {
                    const failure = new Error('Interrupted planning has not been safely reconciled; new planning for this task is blocked.');
                    failure.name = 'PlanningReconciliationError';
                    pending.reject(failure);
                }
            })();
        };
        const responsePromise = new Promise((resolve, reject) => {
            const timeout = setTimeout(() => interrupt(new Error(`Sidecar request timed out: ${type}`)), timeoutMs);
            this.pending.set(requestId, {
                localLoadModelId: type === 'model_load' && typeof payload?.model_id === 'string' ? payload.model_id : undefined,
                recoveryAbandon, storageRelease, recoveryAdmission, recoveryObservation, recoveryGoal, recoveryInspection, recoveryEffect, recoveryFinalization, recoveryRelease, recoveryDelivery, recoveredDeliveryRelease,
                recoveryAdmissionOwner: recoveryAdmission && typeof payload?.task_id === 'string' ? this.taskOwnerTokens.get(payload.task_id) : undefined,
                operationalFailure: type === 'agent_pause' && payload?.operational_failure === true,
                taskStorageExpectation: type === 'agent_start' ? { completionWindow: payload?.completion_delivery === true ? payload.window_id : undefined, storage: (0, operational_checkpoint_1.isCheckpointStorage)(payload?.storage_scope) ? structuredClone(payload.storage_scope) : undefined } : undefined,
                checkpointExpectation: checkpoint,
                recoveredCompletionWindow: checkpoint ? (this.recoveredTaskWindows.get(checkpoint.scope.task_id) ?? this.ordinaryTaskWindows.get(checkpoint.scope.task_id))?.windowId : undefined,
                terminalAssessmentExpectation: type === 'agent_assess_window_close' && (0, terminal_window_assessment_1.isTerminalWindowAssessment)(payload?.assessment) ? this.terminalAssessmentExpectation(payload.assessment) : undefined,
                terminalCloseExpectation: type === 'agent_record_window_close' && (0, terminal_window_close_1.isTerminalWindowCloseEvidence)(payload?.evidence) ? this.terminalCloseExpectation(payload.evidence) : undefined,
                nativeTabTransitionExpectation: type === 'agent_transition_tab' && (0, native_tool_observation_1.isNativeToolObservation)(payload?.readback) && (payload.readback.state.kind === 'tabs' || payload.readback.state.kind === 'tab_creation' || payload.readback.state.kind === 'tab_close_handover') && payload.readback.state.active_tab_id ? {
                    before: { ...payload.readback.before }, actionId: payload.readback.action_id, digest: payload.readback.command_sha256, targetTabId: payload.readback.state.active_tab_id,
                } : undefined,
                nativeDispatchExpectation: type === 'agent_begin_native_tool' && (0, browser_task_contracts_1.isBrowserToolPlanningContext)(payload?.dispatch?.context) ? {
                    scope: { ...payload.dispatch.context.scope }, actionId: payload.dispatch.action_id, digest: payload.dispatch.command_sha256,
                } : undefined,
                nativeToolContext: type === 'agent_next_action' && (0, browser_task_contracts_1.isBrowserToolPlanningContext)(payload?.native_tools) ? structuredClone(payload.native_tools) : undefined,
                nativeToolExpectation: type === 'agent_review_browser_tool' && (0, browser_task_contracts_1.isBrowserToolProposal)(payload?.proposal) ? {
                    scope: { ...payload.proposal.scope }, tool: payload.proposal.command.tool,
                    digest: (0, browser_task_contracts_1.browserToolCommandDigest)(payload.proposal.command), policy: (0, browser_task_contracts_1.browserToolPolicy)(payload.proposal.command),
                } : undefined,
                operation: type, capabilityExpectation, terminalContinuation,
                cancelTarget: type === 'cancel' && typeof payload?.target_request_id === 'string' ? payload.target_request_id : undefined,
                permissionApproved: type === 'agent_permission_resolve' && typeof payload?.approved === 'boolean' ? payload.approved : undefined,
                observationExpectation: type === 'agent_observe' ? {
                    ...((0, native_tool_observation_1.isNativeToolObservation)(payload?.native_tool) ? { native: { fingerprint: (0, native_tool_observation_1.nativeToolObservationDigest)(payload.native_tool), actionId: payload.native_tool.action_id,
                            beforeGeneration: payload.native_tool.before.generation, revision: payload.native_tool.before.objective_revision } } : {}),
                    generation: typeof payload?.generation === 'number' ? payload.generation : undefined,
                    nodeCount: Array.isArray(payload?.nodes) ? payload.nodes.length : 0,
                } : undefined,
                assessmentExpectation: (recoveryGoal || recoveryEffect) ? undefined : assessmentReplyExpectation(type, payload?.assessment),
                resolve, reject, timeout,
                planningRequestId: type === 'agent_reconcile_planning_request' && typeof payload?.planning_request_id === 'string' ? payload.planning_request_id : undefined,
                acknowledgement, recoveryCounters, recoveryDiagnostics,
                recoveryContext: Boolean(acknowledgement && this.status.capabilities.includes('agent.recovery-context.v1')),
                taskId: type.startsWith('agent_') && typeof payload?.task_id === 'string' ? payload.task_id : undefined,
            });
        });
        // All response/cancellation expectations above own only their required
        // correlation data. Retire the raw request before awaiting transport/model.
        payload = undefined;
        const abort = () => interrupt(type === 'model_chat' || type === 'vision_analyze' || type === 'model_load' || type === 'laya_decide'
            ? (0, model_abort_1.modelAbortError)(signal) : new DOMException('Request cancelled', 'AbortError'));
        signal?.addEventListener('abort', abort, { once: true });
        const cleanupAbort = () => signal?.removeEventListener('abort', abort);
        void responsePromise.then(cleanupAbort, cleanupAbort);
        const acceptResponse = (response) => {
            if (type !== 'shutdown' && (this.protocolFault || this.child !== child || this.currentStatus.state === 'error')) {
                throw new Error('Rust sidecar connection became unavailable before response acceptance');
            }
            return response;
        };
        const canWrite = child.stdin.write(raw, (error) => {
            if (error) {
                const pending = this.pending.get(requestId);
                if (pending) {
                    clearTimeout(pending.timeout);
                    this.pending.delete(requestId);
                    pending.reject(error);
                }
            }
        });
        raw = ''; // The stream now owns any bytes still waiting for write/drain.
        if (!canWrite) {
            let cleanup = () => { };
            const drainPromise = new Promise((resolve, reject) => {
                const onDrain = () => { cleanup(); resolve(); };
                const onError = (error) => { cleanup(); reject(error); };
                cleanup = () => {
                    child.stdin.removeListener('drain', onDrain);
                    child.stdin.removeListener('error', onError);
                };
                child.stdin.once('drain', onDrain);
                child.stdin.once('error', onError);
            });
            try {
                const outcome = await Promise.race([
                    drainPromise.then(() => ({ kind: 'drained' })),
                    responsePromise.then((response) => ({ kind: 'response', response })),
                ]);
                if (outcome.kind === 'response')
                    return acceptResponse(outcome.response);
            }
            finally {
                cleanup();
            }
        }
        return acceptResponse(await responsePromise);
    }
    async classifyInstruction(instruction, cloudEnabled) {
        if (!this.status.capabilities.includes('agent.intent-routing')) {
            throw new Error('Rust sidecar does not provide agent.intent-routing');
        }
        const result = await this.request('classify_instruction', {
            instruction,
            cloud_enabled: cloudEnabled,
        }, 150);
        const route = result?.payload?.route;
        if (result?.type !== 'intent_classification' || ![
            'direct_local_action', 'complex_cloud_escalation', 'direct_chat',
        ].includes(route)) {
            throw new Error('Rust sidecar returned an invalid intent classification');
        }
        return route;
    }
    async startTask(taskId, instruction, cloudEnabled, profileId, tabId, routeOverride, maxSteps = 40, permissionRules = [], verificationLimits, windowId, storageScope) {
        if (storageScope !== undefined && (!(0, operational_checkpoint_1.isCheckpointStorage)(storageScope) || storageScope.profile_id !== profileId || !this.status.capabilities.includes('agent.task-storage.v1')))
            throw new Error('Task storage scope is invalid or unsupported');
        const storage = storageScope ? structuredClone(storageScope) : undefined;
        if (!profileId.trim() || !tabId.trim())
            throw new Error('Agent tasks require a browser profile and tab');
        if (!this.status.capabilities.includes('agent.task-state')) {
            throw new Error('Rust sidecar does not provide agent.task-state');
        }
        const checkedLimits = verificationLimits ? validateEffectVerificationLimits(verificationLimits) : undefined;
        if (windowId !== undefined && (!this.status.capabilities.includes('agent.native-tool-contract.v1') ||
            !(0, browser_task_contracts_1.isBrowserToolScope)({ task_id: taskId, profile_id: profileId, tab_id: tabId, window_id: windowId, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) }))) {
            throw new Error('Invalid or unsupported native tool window scope');
        }
        if (checkedLimits && !this.status.capabilities.includes('agent.effect-verification.v1')) {
            throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
        }
        const completionDelivery = storage?.kind === 'normal' && windowId !== undefined && ['direct_local_action', 'complex_cloud_escalation'].includes(routeOverride ?? '') && this.status.capabilities.includes('agent.operational-completion-delivery.v1');
        const result = await this.request('agent_start', {
            ...(completionDelivery ? { completion_delivery: true } : {}),
            ...(storage ? { storage_scope: storage } : {}),
            task_id: taskId,
            instruction,
            cloud_enabled: cloudEnabled,
            profile_id: profileId,
            tab_id: tabId,
            ...(windowId !== undefined ? { window_id: windowId } : {}),
            ...(routeOverride ? { route_override: routeOverride } : {}),
            max_steps: maxSteps,
            permission_rules: permissionRules.map(rule => ({
                action_type: rule.actionType,
                host: rule.host,
                decision: rule.decision,
                reason: rule.reason,
            })),
            ...(checkedLimits ? { verification_limits: {
                    max_capture_bytes: checkedLimits.maxCaptureBytes,
                    max_payload_bytes: checkedLimits.maxPayloadBytes,
                    max_capture_width: checkedLimits.maxCaptureWidth,
                    max_capture_height: checkedLimits.maxCaptureHeight,
                    inference_timeout_ms: checkedLimits.inferenceTimeoutMs,
                    stabilization_window_ms: checkedLimits.stabilizationWindowMs,
                } } : {}),
        });
        const payload = result?.payload;
        if (result?.type !== 'agent_started' || !['direct_local_action', 'complex_cloud_escalation', 'direct_chat', 'existing_task'].includes(payload?.route) || !this.isTaskState(payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid task-start response');
        }
        if (payload.route !== 'existing_task' && payload.state.status !== (payload.route === 'direct_chat' ? 'Completed' : 'Planning'))
            throw new Error('Rust sidecar returned an inconsistent task-start state');
        if (storage ? !(0, operational_checkpoint_1.isCheckpointStorage)(payload.storage_scope) || !(0, operational_checkpoint_1.sameCheckpointStorage)(storage, payload.storage_scope) : Object.hasOwn(payload, 'storage_scope'))
            throw new Error('Rust sidecar returned an inconsistent task storage scope');
        return { route: payload.route, state: payload.state };
    }
    /** Trusted host query. A catalog entry never admits or resumes a task. */
    async listOperationalRecovery(profileId) {
        if (!(0, operational_recovery_2.isRecoveryProfile)(profileId) || !this.status.capabilities.includes('profile.operational-recovery-catalog.v1')) {
            throw new Error('Invalid or unsupported operational recovery catalog');
        }
        const result = await this.request('operational_recovery_list', { profile_id: profileId }, 10000);
        if (result?.type !== 'operational_recovery_catalog' || !result.payload || Object.keys(result.payload).length !== 1 || !Object.hasOwn(result.payload, 'catalog')) {
            throw new Error('Operational recovery catalog unavailable; retain journal');
        }
        return (0, operational_recovery_2.parseOperationalRecoveryCatalog)(result.payload.catalog, profileId);
    }
    /** Exact minimized templates only; this cannot claim or resume the source. */
    async getOperationalRecoveryInputs(profileId, entry) {
        if (!(0, operational_recovery_2.isRecoveryProfile)(profileId) || !this.status.capabilities.includes('profile.operational-recovery-inputs.v1'))
            throw new Error('Invalid or unsupported recovery input catalog');
        const checked = (0, operational_recovery_2.parseOperationalRecoveryCatalog)({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
        if (checked.active_owner)
            throw new Error('Recovery input source is already owned');
        const selection = { profile_id: profileId, task_id: checked.task_id, objective_revision: checked.objective_revision, revision: checked.revision, record_sha256: checked.record_sha256 };
        const connection = this.child, epoch = this.recoveryInputCatalogEpoch;
        const result = await this.request('operational_recovery_inputs', { selection: { ...selection } }, 10000);
        if (connection !== this.child || epoch !== this.recoveryInputCatalogEpoch || this.status.state !== 'ready' || !this.status.capabilities.includes('profile.operational-recovery-inputs.v1'))
            throw new Error('Recovery input catalog scope changed');
        if (result?.type !== 'operational_recovery_inputs' || !result.payload || Object.keys(result.payload).length !== 1 || !Object.hasOwn(result.payload, 'inputs'))
            throw new Error('Recovery input catalog unavailable; retain journal');
        const parsed = (0, operational_recovery_inputs_1.parseRecoveryInputCatalog)(result.payload.inputs, profileId, checked), key = this.recoveryInputSourceKey(profileId, checked);
        if (!this.recoveryInputCatalogs.has(key) && this.recoveryInputCatalogs.size >= 32)
            this.recoveryInputCatalogs.delete(this.recoveryInputCatalogs.keys().next().value);
        this.recoveryInputCatalogs.set(key, structuredClone(parsed));
        return parsed;
    }
    recoveryInputSourceKey(profileId, entry) {
        return JSON.stringify([profileId, entry.task_id, entry.objective_revision, entry.revision, entry.record_sha256]);
    }
    validateRecoveryReentry(profileId, entry, reentry) {
        if (!entry.needs_user_input || !(0, operational_recovery_2.isRecoveryReentryReferences)(reentry) || !this.status.capabilities.includes(reentry.fields === undefined ? 'agent.recovery-input-reference.v1' : 'agent.recovery-input-fields.v1'))
            throw new Error('Invalid or unsupported recovery input references');
        const matches = reentry.fields === undefined ? (0, operational_recovery_1.recoveryReentryMatchesObjective)(entry.objective, reentry)
            : (0, operational_recovery_inputs_1.recoveryReentryMatchesCatalog)(profileId, entry, reentry, this.recoveryInputCatalogs.get(this.recoveryInputSourceKey(profileId, entry)));
        if (!matches)
            throw new Error('Recovery input references require their exact source catalog');
    }
    /** At most one exact metadata retry, never a browser action or approval.
     * Connection/owner/context guards are checked again after a real timeout. */
    async recoveryMetadataRequest(type, payload, timeoutMs, signal, current) {
        const connection = this.child, frozen = structuredClone(payload);
        const send = () => { current(); if (!connection || this.child !== connection || this.protocolFault || this.status.state !== 'ready')
            throw new Error('Recovery metadata connection changed'); return this.request(type, structuredClone(frozen), timeoutMs, signal); };
        try {
            return await send();
        }
        catch (error) {
            if (!(error instanceof Error) || error.message !== `Sidecar request timed out: ${type}` || signal?.aborted)
                throw error;
            return send();
        }
    }
    gatedReleaseIsCurrent(admission) {
        const current = this.recoveryAdmissions.get(admission.task_id), id = admission.task_id;
        if (!current || !(0, operational_recovery_1.sameRecoveryAdmission)(current.source, admission.source) || current.claimed_revision !== admission.claimed_revision || current.claimed_sha256 !== admission.claimed_sha256 || current.source.profile_id !== admission.source.profile_id ||
            current.source.objective_revision !== admission.source.objective_revision || current.source.target.window_id !== admission.source.target.window_id || current.source.target.tab_id !== admission.source.target.tab_id)
            return false;
        return ![...this.pending.values()].some(p => p.taskId === id && !['agent_checkpoint', 'agent_get_state'].includes(p.operation));
    }
    attemptIsCurrent(attempt) {
        return this.recoveryAttempts.get(attempt.handle.taskId) === attempt && this.child === attempt.connection && this.status.state === 'ready' && !this.protocolFault &&
            this.taskOwnerTokens.get(attempt.handle.taskId) === attempt.owner;
    }
    validateAttemptRetirement(attempt, value) {
        const receipt = (0, operational_recovery_1.validateRecoveryAbandonReceipt)(value, attempt.handle.taskId, attempt.admission);
        const minimum = this.recoveryFinalizationReceipts.has(attempt.handle.taskId) ? 2 : this.recoveryAdmissions.has(attempt.handle.taskId) ? 1 : 0;
        if (({ not_admitted: 0, admitted: 1, finalized: 2 }[receipt.stage]) < minimum)
            throw new Error('Recovery attempt retirement contradicts accepted ownership');
        return receipt;
    }
    createOperationalRecoveryAttempt(profileId, entry, target, cloudEnabled = false, reentry) {
        const item = (0, operational_recovery_2.parseOperationalRecoveryCatalog)({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
        if (reentry !== undefined)
            this.validateRecoveryReentry(profileId, item, reentry);
        const token = (0, crypto_1.randomUUID)();
        const admission = { attempt_id: token, profile_id: profileId, objective_revision: item.objective_revision, revision: item.revision, record_sha256: item.record_sha256, target: structuredClone(target), cloud_enabled: cloudEnabled, decision: 'recover', expected_budget: structuredClone(item.budget), expected_stage: item.stage, expected_missing_input: item.needs_user_input, ...(reentry !== undefined ? { reentry: structuredClone(reentry) } : {}) };
        const prior = this.recoveryAttempts.get(item.task_id);
        if (!this.child || this.status.state !== 'ready' || this.protocolFault || !this.status.capabilities.includes('profile.operational-recovery-abandon.v1') || !this.status.capabilities.includes('agent.operational-recovery-attempt-id.v1') || item.active_owner || this.taskOwnerTokens.has(item.task_id) || this.taskContexts.has(item.task_id) || !(0, operational_recovery_2.isRecoveryAdmissionRequest)(admission) || prior && prior.phase !== 'abandoned' || [...this.pending.values()].some(p => p.taskId === item.task_id && p.operation !== 'agent_get_state'))
            throw new Error('Recovery attempt cannot be established');
        if (!prior && this.recoveryAttempts.size >= 32) {
            const retired = [...this.recoveryAttempts].find(([, a]) => a.phase === 'abandoned');
            if (!retired)
                throw new Error('Recovery attempt capacity unavailable');
            this.recoveryAttempts.delete(retired[0]);
        }
        const handle = { taskId: item.task_id, token };
        this.recoveryAttempts.set(item.task_id, { handle, admission, connection: this.child, owner: this.taskOwnerTokens.get(item.task_id), phase: 'active' });
        return { ...handle };
    }
    recoveryAttempt(handle) {
        const attempt = this.recoveryAttempts.get(handle?.taskId);
        if (!attempt || attempt.handle.token !== handle.token || !this.attemptIsCurrent(attempt))
            throw new Error('Recovery attempt no longer owns this connection/task');
        return attempt;
    }
    async admitOperationalRecoveryAttempt(handle, signal) {
        const attempt = this.recoveryAttempt(handle);
        if (attempt.phase !== 'active')
            throw new Error('Recovery attempt is retiring');
        return this.admitRecoverySource(handle.taskId, structuredClone(attempt.admission), signal);
    }
    /** Retire cleanup authority synchronously before entering the ordinary loop. */
    finishOperationalRecoveryAttempt(handle) {
        const attempt = this.recoveryAttempt(handle);
        if (attempt.phase !== 'active' || !this.recoveryFinalizationReceipts.has(handle.taskId))
            throw new Error('Recovery attempt is not ready for handoff');
        this.recoveryAttempts.delete(handle.taskId);
    }
    async abandonOperationalRecoveryAttempt(handle) {
        const attempt = this.recoveryAttempt(handle), taskId = attempt.handle.taskId;
        if (attempt.receipt)
            return structuredClone(attempt.receipt);
        if (attempt.cleanup)
            return attempt.cleanup;
        if ([...this.pending.values()].some(p => p.taskId === taskId))
            throw new Error('Recovery attempt still has an in-flight operation');
        attempt.phase = 'abandoning';
        const cleanup = (async () => {
            const reply = await this.request('operational_recovery_abandon', { task_id: taskId, admission: structuredClone(attempt.admission) }, REQUEST_TIMEOUT_MS);
            if (!this.attemptIsCurrent(attempt) || reply?.type !== 'operational_recovery_abandoned')
                throw new Error('Recovery attempt retirement unconfirmed');
            const receipt = this.validateAttemptRetirement(attempt, reply.payload.receipt);
            // Do not silently reject another pending operation as part of cleanup.
            if ([...this.pending.values()].some(p => p.taskId === taskId))
                throw new Error('Recovery attempt has pending readback');
            this.taskContexts.delete(taskId);
            this.taskOwnerTokens.delete(taskId);
            this.taskStorageScopes.delete(taskId);
            this.recoveryAdmissions.delete(taskId);
            this.recoveryFinalizationReceipts.delete(taskId);
            this.recoveryDeliveryCommits.delete(taskId);
            this.recoveredTaskWindows.delete(taskId);
            this.ordinaryTaskWindows.delete(taskId);
            this.recoveredCompletionReceipts.delete(taskId);
            this.recoveryContexts.delete(taskId);
            this.nativeObservationContexts.delete(taskId);
            this.nativeTabTransitions.delete(taskId);
            this.terminalStages.delete(taskId);
            this.interruptedPlanning.delete(taskId);
            for (const [key, witness] of this.beforeFrameWitnesses)
                if (witness.task_id === taskId)
                    this.beforeFrameWitnesses.delete(key);
            attempt.owner = undefined;
            attempt.phase = 'abandoned';
            attempt.receipt = structuredClone(receipt);
            return receipt;
        })();
        attempt.cleanup = cleanup;
        try {
            return await cleanup;
        }
        catch (error) {
            if (this.recoveryAttempts.get(taskId) === attempt) {
                attempt.phase = 'active';
                attempt.cleanup = undefined;
            }
            throw error;
        }
    }
    /** Host-selected admission only: execution stays gated until fresh reconciliation. */
    async admitOperationalRecovery(profileId, entry, target, cloudEnabled = false, signal, reentry) {
        const item = (0, operational_recovery_2.parseOperationalRecoveryCatalog)({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
        if (item.active_owner)
            throw new Error('Recovery task already has an owner');
        if (reentry !== undefined)
            this.validateRecoveryReentry(profileId, item, reentry);
        const admission = { profile_id: profileId, objective_revision: item.objective_revision, revision: item.revision, record_sha256: item.record_sha256,
            target: structuredClone(target), cloud_enabled: cloudEnabled, decision: 'recover', expected_budget: structuredClone(item.budget), expected_stage: item.stage, expected_missing_input: item.needs_user_input, ...(reentry !== undefined ? { reentry: structuredClone(reentry) } : {}) };
        return this.admitRecoverySource(item.task_id, admission, signal);
    }
    async admitRecoverySource(taskId, admission, signal) {
        const owner = this.taskOwnerTokens.get(taskId), prior = this.taskContexts.get(taskId);
        const current = () => {
            const known = this.taskContexts.get(taskId);
            if (signal?.aborted)
                throw new DOMException('Recovery admission cancelled', 'AbortError');
            if (this.taskOwnerTokens.get(taskId) !== owner || (prior ? !known || !(0, operational_checkpoint_1.sameCheckpointScope)((0, operational_checkpoint_1.checkpointScope)(prior), (0, operational_checkpoint_1.checkpointScope)(known)) || prior.action_id !== known.action_id || prior.action_generation !== known.action_generation : known !== undefined))
                throw new Error('Recovery admission owner changed');
        };
        const result = await this.recoveryMetadataRequest('agent_recovery_admit', { task_id: taskId, admission }, 10000, signal, current);
        if (result?.type !== 'agent_recovery_admitted')
            throw new Error('Operational recovery admission unconfirmed; retain journal');
        return (0, operational_recovery_2.validateRecoveryAdmissionReply)(result.payload.receipt, result.payload.state, taskId, admission);
    }
    /** Detach a gated recovery owner while preserving its journal and counters. */
    async releaseOperationalRecovery(admission, signal) {
        const taskId = admission?.task_id, receipt = this.recoveryAdmissions.get(taskId);
        if (!receipt || !admission || !(0, operational_recovery_1.sameRecoveryAdmission)(receipt.source, admission.source) || !this.gatedReleaseIsCurrent(admission) || admission.claimed_revision !== receipt.claimed_revision || admission.claimed_sha256 !== receipt.claimed_sha256 || admission.source.objective_revision !== receipt.source.objective_revision || admission.source.target.window_id !== receipt.source.target.window_id)
            throw new Error('The original accepted recovery admission is required');
        const binding = { schema_version: 1, window_id: admission.source.target.window_id, objective_revision: admission.source.objective_revision, claimed_revision: admission.claimed_revision, claimed_sha256: admission.claimed_sha256 };
        const result = await this.request('operational_recovery_release', { task_id: taskId, binding }, REQUEST_TIMEOUT_MS, signal);
        if (result?.type !== 'operational_recovery_released' || !this.gatedReleaseIsCurrent(admission))
            throw new Error('Recovery owner release unconfirmed; preserve journal');
        for (const [id, pending] of this.pending)
            if (pending.taskId === taskId) {
                clearTimeout(pending.timeout);
                this.pending.delete(id);
                pending.reject(new Error('Recovery owner released'));
            }
        this.taskContexts.delete(taskId);
        this.taskOwnerTokens.delete(taskId);
        this.taskStorageScopes.delete(taskId);
        this.recoveryAdmissions.delete(taskId);
        this.recoveryFinalizationReceipts.delete(taskId);
        this.recoveryDeliveryCommits.delete(taskId);
        this.recoveredTaskWindows.delete(taskId);
        this.ordinaryTaskWindows.delete(taskId);
        this.recoveredCompletionReceipts.delete(taskId);
        this.recoveryContexts.delete(taskId);
        this.nativeObservationContexts.delete(taskId);
        this.nativeTabTransitions.delete(taskId);
        this.terminalStages.delete(taskId);
        this.interruptedPlanning.delete(taskId);
        for (const [key, witness] of this.beforeFrameWitnesses)
            if (witness.task_id === taskId)
                this.beforeFrameWitnesses.delete(key);
    }
    /** Trusted main-process teardown barrier. No model tool or renderer endpoint. */
    async releaseOperationalStorage(storage) {
        if (!(0, operational_checkpoint_1.isCheckpointStorage)(storage))
            throw new Error('Invalid operational storage release');
        const result = await this.request('operational_storage_release', { storage: structuredClone(storage) }, 30000);
        if (result?.type !== 'operational_storage_released')
            throw new Error('Operational storage release incomplete; retain host data and retry cleanup');
    }
    forgetReleasedStorage(storage) {
        for (const [id, context] of this.taskContexts) {
            if (storage.kind === 'normal' ? context.profile_id === storage.profile_id :
                this.taskStorageScopes.has(id) && (0, operational_checkpoint_1.sameCheckpointStorage)(this.taskStorageScopes.get(id), storage)) {
                this.taskContexts.delete(id);
                this.taskOwnerTokens.delete(id);
                this.taskStorageScopes.delete(id);
                this.recoveryAdmissions.delete(id);
                this.recoveryFinalizationReceipts.delete(id);
                this.recoveryDeliveryCommits.delete(id);
                this.recoveredTaskWindows.delete(id);
                this.ordinaryTaskWindows.delete(id);
                this.recoveredCompletionReceipts.delete(id);
                this.terminalStages.delete(id);
                this.nativeTabTransitions.delete(id);
                this.nativeObservationContexts.delete(id);
                this.recoveryContexts.delete(id);
                this.interruptedPlanning.delete(id);
                for (const [key, witness] of this.beforeFrameWitnesses)
                    if (witness.task_id === id)
                        this.beforeFrameWitnesses.delete(key);
            }
        }
        if (storage.kind === 'normal')
            for (const [id, receipt] of this.recoveryAdmissions)
                if (receipt.source.profile_id === storage.profile_id)
                    this.recoveryAdmissions.delete(id);
        if (storage.kind === 'normal')
            for (const [id, receipt] of this.recoveryFinalizationReceipts)
                if (receipt.source.profile_id === storage.profile_id) {
                    this.recoveryFinalizationReceipts.delete(id);
                    this.recoveryDeliveryCommits.delete(id);
                }
        if (storage.kind === 'normal') {
            this.recoveryInputCatalogEpoch++;
            for (const [id, owner] of this.ordinaryTaskWindows)
                if (owner.profileId === storage.profile_id)
                    this.ordinaryTaskWindows.delete(id);
        }
        if (storage.kind === 'normal')
            for (const [key, catalog] of this.recoveryInputCatalogs)
                if (catalog.selection.profile_id === storage.profile_id)
                    this.recoveryInputCatalogs.delete(key);
        if (storage.kind === 'normal')
            for (const [id, attempt] of this.recoveryAttempts)
                if (attempt.admission.profile_id === storage.profile_id)
                    this.recoveryAttempts.delete(id);
        if (storage.kind === 'normal')
            for (const [id, release] of this.recoveredDeliveryReleases)
                if (release.selection.scope.profile_id === storage.profile_id)
                    this.recoveredDeliveryReleases.delete(id);
        if (storage.kind === 'normal')
            for (const [id, origin] of this.recoveredTaskWindows)
                if (origin.profileId === storage.profile_id) {
                    this.recoveredTaskWindows.delete(id);
                    this.ordinaryTaskWindows.delete(id);
                    this.recoveredCompletionReceipts.delete(id);
                    this.recoveryDeliveryCommits.delete(id);
                }
        // Also retire metadata retained without a task ACK in older negotiated modes.
        for (const [id, scope] of this.taskStorageScopes)
            if (storage.kind === 'normal' ? scope.profile_id === storage.profile_id : (0, operational_checkpoint_1.sameCheckpointStorage)(scope, storage))
                this.taskStorageScopes.delete(id);
    }
    /** Metadata write only. The caller supplies live minimization and a physical
     * profile/partition ownership guard; this never restores or replays a task. */
    async finalizeOperationalRecovery(taskId, windowId, goal, effectSha256, minimize, options) {
        const receipt = this.recoveryAdmissions.get(taskId), known = this.taskContexts.get(taskId);
        if (!receipt || !known || windowId !== receipt.source.target.window_id || typeof minimize !== 'function' || typeof options?.isCurrent !== 'function')
            throw new Error('Recovery owner, minimizer and current context required');
        const selection = { binding: { schema_version: 1, window_id: windowId, objective_revision: receipt.source.objective_revision, claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 },
            generation: known.observation_generation, observation_fingerprint: known.observation_fingerprint, goal_assessment_sha256: goal.assessmentSha256, goal_status: goal.status, effect_assessment_sha256: effectSha256 };
        const original = (0, operational_checkpoint_1.checkpointScope)(known), storage = { kind: 'normal', profile_id: receipt.source.profile_id };
        const owner = this.taskOwnerTokens.get(taskId);
        const current = () => { const state = this.taskContexts.get(taskId); if (options.signal?.aborted)
            throw new DOMException('Recovery finalization cancelled', 'AbortError'); if (this.taskOwnerTokens.get(taskId) !== owner || !state || !(0, operational_checkpoint_1.sameCheckpointScope)(original, (0, operational_checkpoint_1.checkpointScope)(state)) || options.isCurrent() !== true)
            throw new Error('Recovery finalization context changed'); };
        current();
        const prepare = { phase: 'prepare', storage };
        const reply = await this.recoveryMetadataRequest('agent_checkpoint', { task_id: taskId, checkpoint: prepare, recovery: selection }, REQUEST_TIMEOUT_MS, options.signal, current);
        if (reply?.type !== 'agent_recovery_finalization')
            throw new Error(reply?.payload?.message ?? 'Recovery finalization preparation rejected');
        const prepared = (0, operational_checkpoint_1.validateCheckpointReply)(reply.payload.result, (0, operational_checkpoint_1.checkpointExpectation)(prepare, known));
        if (prepared.phase !== 'prepared')
            throw new Error('Invalid recovery preparation');
        current();
        const texts = prepared.texts.map(value => { current(); const text = (0, operational_checkpoint_1.minimizeCheckpointText)(value, minimize(value)); current(); return text; });
        const commit = { phase: 'commit', storage, source_sha256: prepared.source_sha256, expected_revision: prepared.expected_revision, texts };
        current();
        const result = await this.recoveryMetadataRequest('agent_checkpoint', { task_id: taskId, checkpoint: commit, recovery: selection }, REQUEST_TIMEOUT_MS, options.signal, current);
        if (result?.type !== 'agent_recovery_finalization')
            throw new Error(result?.payload?.message ?? 'Recovery finalization rejected; reconcile metadata before retry');
        const committed = (0, operational_checkpoint_1.validateCheckpointReply)(result.payload.result, (0, operational_checkpoint_1.checkpointExpectation)(commit, known));
        if (committed.phase !== 'committed')
            throw new Error('Invalid recovery finalization receipt');
        current();
        return { receipt: committed, state: result.payload.state };
    }
    async writeTaskCheckpoint(taskId, storage, minimize, options) {
        if (!(0, operational_checkpoint_1.isCheckpointStorage)(storage) || typeof minimize !== 'function' || typeof options?.isCurrent !== 'function')
            throw new Error('Checkpoint minimizer and ownership guard required');
        const owner = structuredClone(storage);
        const dispatchActionId = options.dispatchActionId;
        const dispatch = dispatchActionId !== undefined ? { dispatch_action_id: dispatchActionId } : {};
        const delivery = options.recoveryDelivery === undefined ? {} : { recovery_delivery: structuredClone(options.recoveryDelivery) };
        if (delivery.recovery_delivery && this.recoveryDeliveryCommits.size >= 32 && !this.recoveryDeliveryCommits.has(taskId)) {
            const retired = [...this.recoveryDeliveryCommits].find(([, entry]) => entry.confirmed);
            if (retired)
                this.recoveryDeliveryCommits.delete(retired[0]);
            else
                throw new Error('Recovery delivery retry capacity unavailable');
        }
        const known = this.taskContexts.get(taskId);
        if (!known || owner.profile_id !== known.profile_id)
            throw new Error('Checkpoint task scope unavailable');
        (0, operational_checkpoint_1.checkpointExpectation)({ phase: 'prepare', storage: owner }, known, dispatchActionId);
        if (dispatchActionId !== undefined && !this.status.capabilities.includes('agent.checkpoint-dispatch.v1'))
            throw new Error('Durable dispatch checkpoint capability required');
        const original = (0, operational_checkpoint_1.checkpointScope)(known);
        let preparedActionBound = false;
        const current = () => {
            const state = this.taskContexts.get(taskId);
            if (options.signal?.aborted)
                throw new DOMException('Checkpoint cancelled', 'AbortError');
            if (!state || !(0, operational_checkpoint_1.sameCheckpointScope)(original, (0, operational_checkpoint_1.checkpointScope)(state)) || dispatchActionId !== undefined && ((preparedActionBound || state.action_id !== null) && (state.action_id !== dispatchActionId || state.action_generation !== original.generation)) || options.isCurrent() !== true)
                throw new Error('Checkpoint owner or task scope changed');
        };
        current();
        const prepareRequest = { phase: 'prepare', storage: owner };
        const preparedReply = await this.request('agent_checkpoint', { task_id: taskId, ...dispatch, ...delivery, checkpoint: prepareRequest }, REQUEST_TIMEOUT_MS, options.signal);
        if (preparedReply?.type !== 'agent_checkpoint_result')
            throw new Error('Checkpoint preparation rejected');
        const prepared = (0, operational_checkpoint_1.validateCheckpointReply)(preparedReply.payload?.result, (0, operational_checkpoint_1.checkpointExpectation)(prepareRequest, known, dispatchActionId));
        if (prepared.phase !== 'prepared')
            throw new Error('Checkpoint preparation phase mismatch');
        preparedActionBound = dispatchActionId !== undefined;
        current();
        const texts = prepared.texts.map(value => {
            current();
            const text = (0, operational_checkpoint_1.minimizeCheckpointText)(value, minimize(value));
            current();
            return text;
        });
        const commit = { phase: 'commit', storage: owner, source_sha256: prepared.source_sha256, expected_revision: prepared.expected_revision, texts };
        current();
        if (delivery.recovery_delivery)
            this.recoveryDeliveryCommits.set(taskId, { proof: structuredClone(delivery.recovery_delivery), commit: structuredClone(commit), confirmed: false });
        const committedReply = await this.request('agent_checkpoint', { task_id: taskId, ...dispatch, ...delivery, checkpoint: commit }, REQUEST_TIMEOUT_MS, options.signal);
        if (committedReply?.type !== 'agent_checkpoint_result')
            throw new Error('Checkpoint commit rejected; reconcile metadata before retry');
        const receipt = (0, operational_checkpoint_1.validateCheckpointReply)(committedReply.payload?.result, (0, operational_checkpoint_1.checkpointExpectation)(commit, known, dispatchActionId));
        current();
        if (receipt.phase !== 'committed')
            throw new Error('Checkpoint commit phase mismatch');
        if (delivery.recovery_delivery) {
            const retry = this.recoveryDeliveryCommits.get(taskId);
            if (retry)
                retry.confirmed = true;
        }
        if (delivery.recovery_delivery) {
            this.recoveredCompletionReceipts.delete(taskId);
            this.recoveredTaskWindows.delete(taskId);
            this.ordinaryTaskWindows.delete(taskId);
        }
        return receipt;
    }
    async confirmRecoveredTaskDelivery(receipt, windowId, minimize, options) {
        const proof = { window_id: windowId, scope: structuredClone(receipt.scope), revision: receipt.revision, record_sha256: receipt.record_sha256 };
        if (receipt.phase !== 'committed' || receipt.schema_version !== 1 || receipt.dispatch_action_id !== undefined || receipt.storage.kind !== 'normal' ||
            receipt.storage.profile_id !== receipt.scope.profile_id || !(0, operational_checkpoint_1.isRecoveryDeliverySelection)(proof))
            throw new Error('Original committed normal recovery receipt required');
        const cached = this.recoveryDeliveryCommits.get(proof.scope.task_id);
        if (cached) {
            const current = () => {
                const known = this.taskContexts.get(proof.scope.task_id);
                if (options.signal?.aborted)
                    throw new DOMException('Recovery delivery cancelled', 'AbortError');
                if (!known || !(0, operational_checkpoint_1.sameCheckpointScope)(proof.scope, (0, operational_checkpoint_1.checkpointScope)(known)) || options.isCurrent() !== true || cached.proof.window_id !== proof.window_id ||
                    cached.proof.revision !== proof.revision || cached.proof.record_sha256 !== proof.record_sha256 || !(0, operational_checkpoint_1.sameCheckpointScope)(cached.proof.scope, proof.scope))
                    throw new Error('Recovery delivery retry scope changed');
                return known;
            };
            const known = current();
            const commit = structuredClone(cached.commit);
            const reply = await this.request('agent_checkpoint', { task_id: proof.scope.task_id, checkpoint: commit, recovery_delivery: proof }, REQUEST_TIMEOUT_MS, options.signal);
            current();
            if (reply?.type !== 'agent_checkpoint_result')
                throw new Error('Recovery delivery retry rejected');
            const result = (0, operational_checkpoint_1.validateCheckpointReply)(reply.payload.result, (0, operational_checkpoint_1.checkpointExpectation)(commit, known));
            if (result.phase !== 'committed')
                throw new Error('Recovery delivery retry phase changed');
            cached.confirmed = true;
            this.recoveredCompletionReceipts.delete(proof.scope.task_id);
            this.recoveredTaskWindows.delete(proof.scope.task_id);
            this.ordinaryTaskWindows.delete(proof.scope.task_id);
            return result;
        }
        return this.writeTaskCheckpoint(proof.scope.task_id, receipt.storage, minimize, { ...options, recoveryDelivery: proof });
    }
    deliveryReleaseIsCurrent(selection) {
        const id = selection.scope.task_id, known = this.taskContexts.get(id);
        if ([...this.pending.values()].some(p => p.taskId === id && !['agent_checkpoint', 'agent_get_state'].includes(p.operation)))
            return false;
        if (known) {
            const current = this.recoveredCompletionReceipts.get(id)?.proof ?? this.recoveryDeliveryCommits.get(id)?.proof;
            return Boolean(current && (0, operational_checkpoint_1.sameRecoveryDeliverySelection)(current, selection) && (0, operational_checkpoint_1.sameCheckpointScope)((0, operational_checkpoint_1.checkpointScope)(known), selection.scope));
        }
        const settled = this.recoveredDeliveryReleases.get(id);
        return !this.recoveryAdmissions.has(id) && !this.recoveredTaskWindows.has(id) && Boolean(settled && (0, operational_checkpoint_1.sameRecoveryDeliverySelection)(settled.selection, selection));
    }
    /** Administrative, metadata-only retirement of the exact completed owner.
     * The native read determines delivered vs recoverable; no journal write. */
    async releaseRecoveredTaskDelivery(receipt, windowId, signal) {
        if (receipt?.phase !== 'committed' || receipt.schema_version !== 1 || receipt.dispatch_action_id !== undefined || receipt.storage.kind !== 'normal' || receipt.storage.profile_id !== receipt.scope.profile_id)
            throw new Error('Committed normal recovery receipt required');
        const selection = { window_id: windowId, scope: structuredClone(receipt.scope), revision: receipt.revision, record_sha256: receipt.record_sha256 };
        const reply = await this.request('operational_recovery_delivery_release', { selection }, REQUEST_TIMEOUT_MS, signal);
        if (reply?.type !== 'operational_recovery_delivery_released' || !this.deliveryReleaseIsCurrent(selection))
            throw new Error('Completed recovery owner release unconfirmed; preserve journal');
        const result = (0, operational_checkpoint_1.validateRecoveryDeliveryRelease)(reply.payload.release, selection), id = selection.scope.task_id;
        for (const [requestId, pending] of this.pending)
            if (pending.taskId === id) {
                clearTimeout(pending.timeout);
                this.pending.delete(requestId);
                pending.reject(new Error('Completed recovery owner released'));
            }
        this.taskContexts.delete(id);
        this.taskOwnerTokens.delete(id);
        this.taskStorageScopes.delete(id);
        this.recoveryAdmissions.delete(id);
        this.recoveryFinalizationReceipts.delete(id);
        this.recoveryDeliveryCommits.delete(id);
        this.recoveredTaskWindows.delete(id);
        this.ordinaryTaskWindows.delete(id);
        this.recoveredCompletionReceipts.delete(id);
        this.recoveryContexts.delete(id);
        this.nativeObservationContexts.delete(id);
        this.nativeTabTransitions.delete(id);
        this.terminalStages.delete(id);
        this.interruptedPlanning.delete(id);
        for (const [key, witness] of this.beforeFrameWitnesses)
            if (witness.task_id === id)
                this.beforeFrameWitnesses.delete(key);
        if (!this.recoveredDeliveryReleases.has(id) && this.recoveredDeliveryReleases.size >= 32)
            this.recoveredDeliveryReleases.delete(this.recoveredDeliveryReleases.keys().next().value);
        this.recoveredDeliveryReleases.set(id, structuredClone(result));
        return result;
    }
    hasRecoveredTaskLineage(taskId) { return this.recoveredTaskWindows.has(taskId); }
    getRecoveredTaskDeliveryReceipt(taskId) {
        const known = this.taskContexts.get(taskId), candidate = this.recoveredCompletionReceipts.get(taskId);
        return known && candidate && (0, operational_checkpoint_1.sameCheckpointScope)(candidate.proof.scope, (0, operational_checkpoint_1.checkpointScope)(known)) ? structuredClone(candidate.receipt) : undefined;
    }
    async reviewBrowserTool(proposal, availableTools, scopedTabs) {
        if (!this.status.capabilities.includes('agent.native-tool-contract.v1') || !this.status.capabilities.includes('agent.operation-ack.v1'))
            throw new Error('Rust sidecar does not provide scoped native tool contract review');
        if (!(0, browser_task_contracts_1.isBrowserToolProposal)(proposal) || availableTools.length > 13 || new Set(availableTools).size !== availableTools.length ||
            availableTools.some(tool => !browser_task_contracts_1.BROWSER_TOOL_IDS.includes(tool)) || scopedTabs.length > 128 || new Set(scopedTabs).size !== scopedTabs.length ||
            scopedTabs.some(tab => !(0, browser_task_contracts_1.isBrowserToolScope)({ ...proposal.scope, tab_id: tab })))
            throw new Error('Invalid native tool proposal or capabilities');
        const known = this.taskContexts.get(proposal.scope.task_id);
        if (!known || known.profile_id !== proposal.scope.profile_id || known.tab_id !== proposal.scope.tab_id || known.objective_revision !== proposal.scope.objective_revision ||
            known.observation_generation !== proposal.scope.generation || known.observation_fingerprint !== proposal.scope.observation_fingerprint)
            throw new Error('Stale native tool proposal scope');
        const expected = { scope: { ...proposal.scope }, tool: proposal.command.tool, digest: (0, browser_task_contracts_1.browserToolCommandDigest)(proposal.command), policy: (0, browser_task_contracts_1.browserToolPolicy)(proposal.command) };
        const result = await this.request('agent_review_browser_tool', { task_id: proposal.scope.task_id, proposal, available_tools: availableTools, scoped_tabs: scopedTabs });
        if (result?.type === 'agent_rejected')
            throw new Error('Native tool review rejected: ' + result.payload.code);
        if (result?.type !== 'agent_browser_tool_reviewed' || !(0, browser_task_contracts_1.isBrowserToolReview)(result.payload, expected))
            throw new Error('Invalid native tool contract review');
        return structuredClone(result.payload);
    }
    async beginNativeToolAction(context, action, signal) {
        const command = (0, browser_task_contracts_1.browserToolActionCommand)({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
        if (!this.status.capabilities.includes('agent.native-tool-dispatch.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
            !(0, browser_task_contracts_1.isBrowserToolPlanningContext)(context) || !command || !action.actionId || Buffer.byteLength(action.actionId, 'utf8') > 128 || /\p{Cc}|[\uD800-\uDFFF]/u.test(action.actionId))
            throw new Error('Invalid or unsupported native tool dispatch');
        const known = this.taskContexts.get(context.scope.task_id);
        if (!known || known.profile_id !== context.scope.profile_id || known.tab_id !== context.scope.tab_id || known.objective_revision !== context.scope.objective_revision ||
            known.observation_generation !== context.scope.generation || known.observation_fingerprint !== context.scope.observation_fingerprint)
            throw new Error('Stale native tool dispatch scope');
        (0, browser_task_contracts_1.admitBrowserToolProposal)({ schema_version: 1, scope: context.scope, command }, context.scope, context.available_tools, context.scoped_tabs);
        const expected = { scope: { ...context.scope }, actionId: action.actionId, digest: (0, browser_task_contracts_1.browserToolCommandDigest)(command) };
        const result = await this.request('agent_begin_native_tool', { task_id: context.scope.task_id,
            dispatch: { context: structuredClone(context), action_id: action.actionId, command_sha256: expected.digest } }, 5000, signal);
        if (result?.type === 'agent_rejected')
            throw new Error('Native tool dispatch rejected: ' + result.payload.code);
        if (result?.type !== 'agent_native_tool_dispatch_started' || !(0, browser_task_contracts_1.isBrowserToolDispatchReceipt)(result.payload, expected))
            throw new Error('Invalid native tool dispatch receipt');
        return structuredClone(result.payload);
    }
    terminalCloseExpectation(evidence) {
        return { scope: { ...evidence.before }, actionId: evidence.action_id, commandSha256: evidence.command_sha256, evidenceSha256: (0, terminal_window_close_1.terminalWindowCloseDigest)(evidence),
            stage: evidence.state.kind === 'window_close_prepared' ? 'prepared' : 'observed',
            closed: evidence.state.kind === 'window_close_observed' && evidence.state.window_destroyed && evidence.state.closing_tab_destroyed && evidence.state.tab_ids.length === 0 && evidence.state.active_tab_id === null };
    }
    validateTerminalCloseReceipt(payload, expected) {
        const fields = ['schema_version', 'scope', 'action_id', 'command_sha256', 'evidence_sha256', 'stage', 'closed', 'state'];
        const prior = this.terminalStages.get(expected?.scope.task_id ?? '');
        const late = prior && (['effect', 'goal', 'cancelled'].includes(prior.stage) || prior.stage === 'observed' && (expected?.stage !== 'observed' || prior.evidenceSha256 !== expected.evidenceSha256));
        if (late || !this.status.capabilities.includes('agent.terminal-window-close.v1') || !expected || !payload || typeof payload !== 'object' || Array.isArray(payload) ||
            Object.keys(payload).length !== fields.length || fields.some(key => !Object.hasOwn(payload, key)) || payload.schema_version !== 1 || !(0, browser_task_contracts_1.isBrowserToolScope)(payload.scope) ||
            Object.keys(expected.scope).some(key => expected.scope[key] !== payload.scope[key]) ||
            payload.action_id !== expected.actionId || payload.command_sha256 !== expected.commandSha256 || payload.evidence_sha256 !== expected.evidenceSha256 || payload.stage !== expected.stage || payload.closed !== expected.closed ||
            !this.isTaskState(payload.state, expected.scope.task_id) || payload.state.status !== 'Executing')
            throw new Error('Invalid terminal window acknowledgement');
    }
    terminalAssessmentExpectation(a) {
        return { scope: { ...a.before }, actionId: a.action_id, commandSha256: a.command_sha256, evidenceSha256: a.evidence_sha256, assessmentSha256: (0, terminal_window_assessment_1.terminalWindowAssessmentDigest)(a),
            stage: a.decision.kind, effect: a.decision.kind === 'effect' ? a.decision.effect : null, impact: a.decision.kind === 'effect' ? a.decision.impact : null,
            status: a.decision.kind === 'goal' ? a.decision.status : null, operationalStatus: a.closed ? 'succeeded' : 'unknown' };
    }
    validateTerminalAssessmentReceipt(p, e) {
        const fields = ['schema_version', 'scope', 'action_id', 'command_sha256', 'evidence_sha256', 'assessment_sha256', 'stage', 'effect', 'impact', 'status', 'operational_status', 'state'];
        const prior = this.terminalStages.get(e?.scope.task_id ?? '');
        const late = prior && (prior.stage === 'cancelled' || prior.stage === 'prepared' || e?.stage === 'goal' && prior.stage === 'observed' || prior.evidenceSha256 !== e?.evidenceSha256 ||
            prior.stage === 'goal' && (e?.stage !== 'goal' || prior.assessmentSha256 !== e.assessmentSha256) ||
            prior.stage === 'effect' && e?.stage === 'effect' && prior.assessmentSha256 !== e.assessmentSha256);
        const status = e?.stage === 'effect' ? 'Executing' : e?.status === 'complete' ? 'Completed' : 'Suspended';
        if (!this.status.capabilities.includes('agent.terminal-window-assessment.v1') || !e || late || !p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length !== fields.length || fields.some(key => !Object.hasOwn(p, key)) ||
            p.schema_version !== 1 || !(0, browser_task_contracts_1.isBrowserToolScope)(p.scope) || Object.keys(e.scope).some(key => e.scope[key] !== p.scope[key]) || p.action_id !== e.actionId || p.command_sha256 !== e.commandSha256 ||
            p.evidence_sha256 !== e.evidenceSha256 || p.assessment_sha256 !== e.assessmentSha256 || p.stage !== e.stage || p.effect !== e.effect || p.impact !== e.impact || p.status !== e.status || p.operational_status !== e.operationalStatus ||
            !this.isTaskState(p.state, e.scope.task_id) || p.state.status !== status || status === 'Suspended' && p.state.suspension_reason !== 'native_scope_reconciliation')
            throw new Error('Invalid terminal assessment acknowledgement');
    }
    async assessTerminalWindowClose(action, evidence, decision, signal) {
        evidence = structuredClone(evidence);
        decision = structuredClone(decision);
        const command = (0, browser_task_contracts_1.browserToolActionCommand)({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
        if (!this.status.capabilities.includes('agent.terminal-window-assessment.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !(0, terminal_window_close_1.isTerminalWindowCloseEvidence)(evidence) || evidence.state.kind !== 'window_close_observed' ||
            command?.tool !== 'tab_close' || command.tab_id !== evidence.before.tab_id || evidence.action_id !== action.actionId || evidence.command_sha256 !== (0, browser_task_contracts_1.browserToolCommandDigest)(command))
            throw new Error('Invalid or unsupported terminal assessment');
        const assessment = { schema_version: 1, before: { ...evidence.before }, action_id: evidence.action_id, command_sha256: evidence.command_sha256,
            evidence_sha256: (0, terminal_window_close_1.terminalWindowCloseDigest)(evidence), closed: evidence.state.window_destroyed && evidence.state.closing_tab_destroyed && evidence.state.tab_ids.length === 0 && evidence.state.active_tab_id === null, decision };
        if (!(0, terminal_window_assessment_1.isTerminalWindowAssessment)(assessment))
            throw new Error('Invalid terminal assessment decision');
        const known = this.taskContexts.get(evidence.before.task_id);
        if (!known || known.profile_id !== evidence.before.profile_id || known.tab_id !== evidence.before.tab_id || known.objective_revision !== evidence.before.objective_revision ||
            known.observation_generation !== evidence.before.generation || known.observation_fingerprint !== evidence.before.observation_fingerprint)
            throw new Error('Stale terminal assessment scope');
        const phase = this.terminalStages.get(evidence.before.task_id);
        if (!phase || (decision.kind === 'effect' ? !['observed', 'effect'].includes(phase.stage) : !['effect', 'goal'].includes(phase.stage)))
            throw new Error('Terminal assessment phase is not established');
        const expected = this.terminalAssessmentExpectation(assessment);
        const result = await this.request('agent_assess_window_close', { task_id: evidence.before.task_id, assessment }, 5000, signal);
        if (result?.type === 'agent_rejected')
            throw new Error('Terminal assessment rejected: ' + result.payload.code);
        if (result?.type !== 'agent_window_close_assessed')
            throw new Error('Invalid terminal assessment acknowledgement');
        this.validateTerminalAssessmentReceipt(result.payload, expected);
        return structuredClone(result.payload);
    }
    async recordTerminalWindowClose(action, evidence, signal) {
        evidence = structuredClone(evidence);
        const command = (0, browser_task_contracts_1.browserToolActionCommand)({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
        if (!this.status.capabilities.includes('agent.terminal-window-close.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
            !(0, terminal_window_close_1.isTerminalWindowCloseEvidence)(evidence) || command?.tool !== 'tab_close' || command.tab_id !== evidence.before.tab_id || evidence.action_id !== action.actionId || evidence.command_sha256 !== (0, browser_task_contracts_1.browserToolCommandDigest)(command))
            throw new Error('Invalid or unsupported terminal window evidence');
        const known = this.taskContexts.get(evidence.before.task_id);
        if (!known || known.profile_id !== evidence.before.profile_id || known.tab_id !== evidence.before.tab_id || known.objective_revision !== evidence.before.objective_revision ||
            known.observation_generation !== evidence.before.generation || known.observation_fingerprint !== evidence.before.observation_fingerprint)
            throw new Error('Stale terminal window scope');
        const expected = this.terminalCloseExpectation(evidence);
        const result = await this.request('agent_record_window_close', { task_id: evidence.before.task_id, evidence }, 5000, signal);
        if (result?.type === 'agent_rejected')
            throw new Error('Terminal window record rejected: ' + result.payload.code);
        if (result?.type !== 'agent_window_close_recorded')
            throw new Error('Invalid terminal window acknowledgement');
        this.validateTerminalCloseReceipt(result.payload, expected);
        return structuredClone(result.payload);
    }
    async transitionTaskTab(action, readback) {
        const command = (0, browser_task_contracts_1.browserToolActionCommand)({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
        const targetTabId = (0, native_tool_observation_1.isNativeToolObservation)(readback) &&
            (readback.state.kind === 'tabs' && command?.tool === 'tab_activate' && readback.state.active_tab_id === command.tab_id ? command.tab_id :
                readback.state.kind === 'tab_creation' && command?.tool === 'tab_create' && this.status.capabilities.includes('agent.native-tab-creation.v1') ? readback.state.created_tab_id :
                    readback.state.kind === 'tab_close_handover' && command?.tool === 'tab_close' && command.tab_id === readback.before.tab_id && this.status.capabilities.includes('agent.native-tab-self-close.v1') ? readback.state.active_tab_id : undefined);
        if (!this.status.capabilities.includes('agent.native-tab-transition.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
            !(0, native_tool_observation_1.isNativeToolObservation)(readback) || !command || !targetTabId || targetTabId === readback.before.tab_id ||
            readback.action_id !== action.actionId || readback.command_sha256 !== (0, browser_task_contracts_1.browserToolCommandDigest)(command) ||
            !('tab_ids' in readback.state) || !readback.state.tab_ids.includes(readback.before.tab_id) || !readback.state.tab_ids.includes(targetTabId))
            throw new Error('Invalid or unsupported tab transition');
        const known = this.taskContexts.get(readback.before.task_id);
        if (!known || known.profile_id !== readback.before.profile_id || known.tab_id !== readback.before.tab_id ||
            known.objective_revision !== readback.before.objective_revision || known.observation_generation !== readback.before.generation ||
            known.observation_fingerprint !== readback.before.observation_fingerprint)
            throw new Error('Stale tab transition scope');
        const expected = { before: { ...readback.before }, actionId: action.actionId, digest: readback.command_sha256, targetTabId };
        const result = await this.request('agent_transition_tab', { task_id: readback.before.task_id, readback: structuredClone(readback) }, 5000);
        if (result?.type === 'agent_rejected')
            throw new Error('Tab transition rejected: ' + result.payload.code);
        if (result?.type !== 'agent_tab_transitioned' || !(0, browser_task_contracts_1.isBrowserTabTransitionReceipt)(result.payload, expected))
            throw new Error('Invalid tab transition receipt');
        return structuredClone(result.payload);
    }
    hasKnownTaskScope(taskId, scope) {
        const known = this.taskContexts.get(taskId);
        return Boolean(known && known.profile_id === scope.profileId && known.tab_id === scope.tabId);
    }
    async getTaskState(taskId) {
        if (!this.status.capabilities.includes('agent.task-state')) {
            throw new Error('Rust sidecar does not provide agent.task-state');
        }
        const result = await this.request('agent_get_state', { task_id: taskId });
        if (result?.type === 'agent_state_not_found') {
            if (result.payload?.task_id !== taskId)
                throw new Error('Rust sidecar returned a mismatched task-state lookup');
            return null;
        }
        if (result?.type !== 'agent_state' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid task-state response');
        }
        return result.payload.state;
    }
    async readProfileStore(profileId, kind) {
        if (!this.status.capabilities.includes('profile.storage'))
            throw new Error('Rust sidecar does not provide profile.storage');
        const result = await this.request('profile_store_read', { profile_id: profileId, kind }, 1500);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not read profile storage');
        if (result?.type !== 'profile_store_data' || result.payload?.profile_id !== profileId || result.payload?.kind !== kind) {
            throw new Error('Rust sidecar returned an invalid profile store response');
        }
        if (result.payload.data === null)
            return null;
        if (!Number.isSafeInteger(result.payload.schema_version) || result.payload.schema_version < 1) {
            throw new Error('Rust sidecar returned an invalid profile store version');
        }
        return { schemaVersion: result.payload.schema_version, data: result.payload.data };
    }
    async writeProfileStore(profileId, kind, schemaVersion, data) {
        if (!this.status.capabilities.includes('profile.storage'))
            throw new Error('Rust sidecar does not provide profile.storage');
        const result = await this.request('profile_store_write', { profile_id: profileId, kind, schema_version: schemaVersion, data }, 1500);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not write profile storage');
        if (result?.type !== 'profile_store_written' || result.payload?.profile_id !== profileId || result.payload?.kind !== kind) {
            throw new Error('Rust sidecar returned an invalid profile store write acknowledgement');
        }
    }
    async readBrowserImport(browser, profilePath) {
        if (!this.status.capabilities.includes('browser.import'))
            throw new Error('Rust sidecar does not provide browser.import');
        const result = await this.request('browser_import_read', { browser: browser.toLowerCase(), profile_path: profilePath }, 10_000);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not read the browser import source');
        const payload = result?.payload?.data;
        if (result?.type !== 'browser_import_data' || result.payload?.browser !== browser.toLowerCase() ||
            !Array.isArray(payload?.bookmarks) || !Array.isArray(payload?.history)) {
            throw new Error('Rust sidecar returned an invalid browser import payload');
        }
        return { bookmarks: payload.bookmarks, history: payload.history };
    }
    async setTaskStrategy(taskId, strategy, recoveryFailure) {
        this.requireAgentLoop();
        if (recoveryFailure && (!this.status.capabilities.includes('agent.common-recovery.v1') || !this.status.capabilities.includes('agent.operation-ack.v1')))
            throw new Error('Rust sidecar does not provide correlated common recovery');
        if (recoveryFailure) {
            if (['goal_assessment_unavailable', 'target_deferred'].includes(recoveryFailure.kind) && !this.status.capabilities.includes('agent.common-recovery.v2'))
                throw new Error('Rust sidecar does not provide common recovery v2');
            const known = this.taskContexts.get(taskId);
            const validActionReference = recoveryFailure.kind === 'goal_assessment_unavailable'
                ? recoveryFailure.actionId === undefined
                : typeof recoveryFailure.actionId === 'string' && Boolean(recoveryFailure.actionId.trim()) && Buffer.byteLength(recoveryFailure.actionId, 'utf8') <= 128;
            if (recoveryFailure.dispatched !== false || !['completion_unavailable', 'grounding_unavailable', 'incompatible_target', 'target_deferred', 'goal_assessment_unavailable'].includes(recoveryFailure.kind) || !validActionReference || !known || recoveryFailure.objectiveRevision !== known.objective_revision || recoveryFailure.generation !== known.observation_generation ||
                recoveryFailure.observationFingerprint !== known.observation_fingerprint)
                throw new Error('Recovery failure report does not match the accepted task observation');
        }
        const result = await this.request('agent_set_strategy', { task_id: taskId, strategy, ...(recoveryFailure ? { recovery_failure: {
                    kind: recoveryFailure.kind, dispatched: false, action_id: recoveryFailure.actionId ?? null, objective_revision: recoveryFailure.objectiveRevision, generation: recoveryFailure.generation, observation_fingerprint: recoveryFailure.observationFingerprint
                } } : {}) });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the task strategy');
        if (result?.type !== 'agent_strategy_accepted')
            throw new Error('Rust sidecar returned an invalid strategy acknowledgement');
    }
    async updateTaskObjective(taskId, objective) {
        this.requireAgentLoop();
        if (!this.status.capabilities.includes('agent.objective-revision.v1')) {
            throw new Error('Rust sidecar does not provide agent.objective-revision.v1');
        }
        if (!objective.trim() || Buffer.byteLength(objective, 'utf8') > 16 * 1024) {
            throw new Error('Agent objective must contain 1..=16384 UTF-8 bytes');
        }
        const result = await this.request('agent_update_objective', { task_id: taskId, objective });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the task objective update');
        const payload = result?.payload;
        if (result?.type !== 'agent_objective_updated' ||
            !Number.isSafeInteger(payload?.objective_revision) || payload.objective_revision < 1 ||
            typeof payload.changed !== 'boolean' || !this.isTaskState(payload.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid objective-update acknowledgement');
        }
        return { objectiveRevision: payload.objective_revision, changed: payload.changed, state: payload.state };
    }
    async pauseTask(taskId, reason, operationalFailure = false) {
        this.requireAgentLoop();
        const result = await this.request('agent_pause', { task_id: taskId, reason, ...(operationalFailure ? { operational_failure: true } : {}) });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not pause the task');
        if (result?.type !== (operationalFailure ? 'agent_suspended' : 'agent_action_result_accepted') || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid task-pause acknowledgement');
        }
        if (result.payload.state.status !== (operationalFailure ? 'Suspended' : 'Paused'))
            throw new Error('Rust sidecar returned an inconsistent pauseTask state');
        return result.payload.state;
    }
    async recordTaskIntervention(taskId, source, effect) {
        this.requireAgentLoop();
        const result = await this.request('agent_intervention', { task_id: taskId, source, effect });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not record the intervention');
        if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid intervention acknowledgement');
        }
        return result.payload.state;
    }
    async requestTaskHelp(taskId, message) {
        this.requireAgentLoop();
        const result = await this.request('agent_request_help', { task_id: taskId, message });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not request task assistance');
        if (result?.type !== 'agent_help_required' || typeof result.payload?.message !== 'string' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid help request');
        }
        if (result.payload.state.status !== 'WaitingForHelp')
            throw new Error('Rust sidecar returned an inconsistent requestTaskHelp state');
        return { message: result.payload.message, state: result.payload.state };
    }
    async resumeTask(taskId, scope, additionalSteps = 1_000) {
        this.requireAgentLoop();
        if (!this.status.capabilities.includes('agent.task-suspension.v1')) {
            throw new Error('Rust sidecar does not provide agent.task-suspension.v1');
        }
        if (!Number.isSafeInteger(additionalSteps) || additionalSteps < 1 || additionalSteps > 1_000) {
            throw new Error('Resume step extension must be within 1..=1000');
        }
        const result = await this.request('agent_resume', {
            task_id: taskId,
            profile_id: scope.profileId,
            tab_id: scope.tabId,
            additional_steps: additionalSteps,
        });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected task resumption');
        const payload = result?.payload;
        if (result?.type !== 'agent_resumed' || !this.isTaskState(payload?.state, taskId) ||
            payload.state.status !== 'Planning' || !Number.isSafeInteger(payload.objective_revision) || payload.objective_revision < 1 ||
            !Number.isSafeInteger(payload.observation_generation) || payload.observation_generation < 0) {
            throw new Error('Rust sidecar returned an invalid task-resumption acknowledgement');
        }
        return {
            state: payload.state,
            objectiveRevision: payload.objective_revision,
            observationGeneration: payload.observation_generation,
        };
    }
    async continueTerminalTask(packet, signal) {
        this.requireAgentLoop();
        if (!(0, terminal_task_continuation_1.isTerminalTaskContinuation)(packet))
            throw new Error('Invalid terminal continuation');
        const result = await this.request('agent_resume', {
            task_id: packet.before.task_id, profile_id: packet.target.profile_id, tab_id: packet.target.tab_id,
            additional_steps: 0, terminal: packet,
        }, REQUEST_TIMEOUT_MS, signal);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected terminal continuation');
        if (result?.type !== 'agent_resumed' || !result.payload.terminal_binding)
            throw new Error('Invalid terminal continuation acknowledgement');
        return { state: result.payload.state, binding: result.payload.terminal_binding };
    }
    async observeRecoveredTask(taskId, windowId, observation, signal) {
        const receipt = this.recoveryAdmissions.get(taskId);
        if (!receipt || windowId !== receipt.source.target.window_id)
            throw new Error('No accepted recovery admission for this window');
        const binding = { schema_version: 1, window_id: windowId, objective_revision: receipt.source.objective_revision,
            claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 };
        return this.submitTaskObservation(taskId, structuredClone(observation), binding, signal);
    }
    async observeTask(taskId, observation) { return this.submitTaskObservation(taskId, observation); }
    async submitTaskObservation(taskId, observation, recovery, signal) {
        this.requireAgentLoop();
        if (observation.protectedData !== undefined && typeof observation.protectedData !== 'boolean')
            throw new Error('Invalid protected data indicator');
        const protectedDataCapability = this.status.capabilities.includes('agent.protected-data.v1');
        if (observation.protectedData && !protectedDataCapability)
            throw new Error('Rust sidecar does not provide protected data transfer consent');
        if ((0, agent_target_identity_1.validateTargetIdentities)(observation.nodes, observation.content) && !this.status.capabilities.includes('agent.target-identity.v1')) {
            throw new Error('Rust sidecar does not provide scoped target correlation identities');
        }
        if (observation.content) {
            if (!this.status.capabilities.includes('agent.page-content.v1'))
                throw new Error('Rust sidecar does not provide rendered text selection provenance');
            if (observation.content.structure && !this.status.capabilities.includes('agent.page-structure.v1'))
                throw new Error('Rust sidecar does not provide read-only page structure');
            if (observation.content.window) {
                if (!this.status.capabilities.includes('agent.observation-window.v1'))
                    throw new Error('Rust sidecar does not provide observation acquisition windows');
                (0, agent_observation_window_1.validateObservationWindow)(observation.content.window, observation.nodes.length);
            }
            if (observation.content.structure?.read && !this.status.capabilities.includes('agent.structure-read.v1'))
                throw new Error('Rust sidecar does not provide structural reference reads');
            if (observation.content.structure?.read && Object.hasOwn(observation.content.structure.read, 'source_partial') && !this.status.capabilities.includes('agent.structure-read-expansion.v1'))
                throw new Error('Rust sidecar does not provide expanded structural reads');
            (0, agent_page_content_1.validatePageContent)(observation.content, observation.pageText);
        }
        const native = observation.nativeTool === undefined ? undefined : structuredClone(observation.nativeTool);
        if (native !== undefined) {
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'clipboard_url' && !this.status.capabilities.includes('agent.native-clipboard-observation.v1'))
                throw new Error('Native clipboard observation is not negotiated');
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'page_file' && !this.status.capabilities.includes('agent.native-page-observation.v1'))
                throw new Error('Native page file observation is not negotiated');
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'pdf_file' && !this.status.capabilities.includes('agent.native-pdf-observation.v1'))
                throw new Error('Native PDF observation is not negotiated');
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'tabs' && !this.status.capabilities.includes('agent.native-tab-observation.v1'))
                throw new Error('Native tab observation is not negotiated');
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'tab_creation' && !this.status.capabilities.includes('agent.native-tab-creation.v1'))
                throw new Error('Native tab creation is not negotiated');
            if ((0, native_tool_observation_1.isNativeToolObservation)(native) && native.state.kind === 'tab_self_close' && !this.status.capabilities.includes('agent.native-tab-self-close.v1'))
                throw new Error('Native self-close observation is not negotiated');
            const known = this.taskContexts.get(taskId);
            const transition = this.nativeTabTransitions.get(taskId);
            const transitioned = (0, native_tool_observation_1.isNativeToolObservation)(native) && transition && (native.state.kind === 'unavailable' || ((native.state.kind === 'tabs' || native.state.kind === 'tab_creation' || native.state.kind === 'tab_self_close') && native.state.active_tab_id === observation.tabId)) &&
                (0, browser_task_contracts_1.isBrowserTabTransitionReceipt)(transition, { before: native.before, actionId: native.action_id, digest: native.command_sha256, targetTabId: observation.tabId });
            if (!this.status.capabilities.includes('agent.native-tool-observation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
                !(0, native_tool_observation_1.isNativeToolObservation)(native) || !known || native.before.task_id !== taskId || native.before.profile_id !== observation.profileId || (native.before.tab_id !== observation.tabId && !transitioned) ||
                native.before.objective_revision !== known.objective_revision || observation.generation <= native.before.generation ||
                (native.before.generation === known.observation_generation && native.before.observation_fingerprint !== known.observation_fingerprint))
                throw new Error('Invalid, stale or unsupported native tool observation');
        }
        const nodes = observation.nodes.map((node) => ({ target_id: node.targetId, node_id: node.nodeId,
            role: node.role, name: node.name ?? null, description: node.description ?? null,
            value: node.value ?? null, is_actionable: node.isActionable,
            interaction_context: node.interactionContext ?? null,
            bounding_box: node.boundingBox ? { x: node.boundingBox.x, y: node.boundingBox.y,
                width: node.boundingBox.width, height: node.boundingBox.height,
                center_x: node.boundingBox.centerX, center_y: node.boundingBox.centerY } : null }));
        const result = await this.request('agent_observe', { ...(recovery ? { recovery } : {}), task_id: taskId, profile_id: observation.profileId, tab_id: observation.tabId, generation: observation.generation,
            url: observation.url, title: observation.title, page_text: observation.pageText,
            ...(protectedDataCapability && observation.protectedData !== undefined ? { protected_data: observation.protectedData } : {}),
            ...(observation.content ? { content: observation.content } : {}), ...(native ? { native_tool: native } : {}), fields: observation.fields, nodes }, REQUEST_TIMEOUT_MS, signal);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the page observation');
        const payload = result?.payload;
        if (result?.type !== (recovery ? 'agent_recovery_observed' : 'agent_observed') || payload.generation !== observation.generation || (!Number.isSafeInteger(payload.accepted_nodes) || payload.accepted_nodes < 0 || payload.accepted_nodes > nodes.length) ||
            typeof payload.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(payload.observation_fingerprint) ||
            (!Number.isSafeInteger(payload.observed_at_ms) || payload.observed_at_ms < 0)) {
            throw new Error('Rust sidecar returned an invalid observation acknowledgement');
        }
        return { generation: payload.generation, acceptedNodes: payload.accepted_nodes,
            observationFingerprint: payload.observation_fingerprint, observedAtMs: payload.observed_at_ms,
            ...(payload.native_tool_fingerprint ? { nativeToolFingerprint: payload.native_tool_fingerprint } : {}) };
    }
    getTaskRecoveryContext(taskId) {
        const context = this.recoveryContexts.get(taskId);
        return context ? structuredClone(context) : undefined;
    }
    async reconcileUndeliveredPlanningRequest(taskId, requestId, scope) {
        if (!this.status.capabilities.includes('agent.operation-ack.v1'))
            throw new Error('Reconciliation needs correlated task operations');
        const result = await this.request('agent_reconcile_planning_request', {
            task_id: taskId, profile_id: scope.profile_id, tab_id: scope.tab_id, objective_revision: scope.objective_revision,
            planning_request_id: requestId, response_delivered: false, dispatched: false,
        }, 3_000);
        if (result?.type !== 'agent_planning_reconciled' || !this.isPlanningReconciliation(result.payload, taskId, requestId)) {
            throw new Error('Rust returned an invalid undelivered planning reconciliation');
        }
    }
    isPlanningReconciliation(value, taskId, requestId) {
        const fields = ['planning_request_id', 'disposition', 'action_id', 'proposal_generation', 'state'];
        return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === fields.length &&
            fields.every(field => Object.hasOwn(value, field)) && value.planning_request_id === requestId &&
            ['no_proposal', 'discarded', 'already_reconciled'].includes(value.disposition) && this.isTaskState(value.state, taskId) &&
            (value.disposition === 'no_proposal' ? value.action_id === null && value.proposal_generation === null :
                typeof value.action_id === 'string' && Boolean(value.action_id.trim()) && Buffer.byteLength(value.action_id, 'utf8') <= 128 &&
                    Number.isSafeInteger(value.proposal_generation) && value.proposal_generation >= 1 &&
                    value.proposal_generation <= (this.taskContexts.get(taskId)?.observation_generation ?? 0)) &&
            (value.disposition !== 'discarded' || ['Planning', 'Paused'].includes(value.state.status)));
    }
    async nextTaskAction(taskId, scope, actionPlanner, timeoutMs = INFERENCE_TIMEOUT_MS, signal, recoveryImage, nativeTools) {
        this.requireAgentLoop();
        if (this.interruptedPlanning.has(taskId))
            throw new Error('Task has interrupted planning requiring safe reconciliation before another decision.');
        if (actionPlanner && !this.status.capabilities.includes('providers.action-planning')) {
            throw new Error('Rust sidecar does not provide providers.action-planning');
        }
        if (signal && !this.status.capabilities.includes('agent.request-cancellation.v1'))
            throw new Error('Rust sidecar does not provide request-scoped action cancellation');
        if (nativeTools !== undefined) {
            const context = this.taskContexts.get(taskId);
            if (!this.status.capabilities.includes('agent.native-tool-actions.v1') || !this.status.capabilities.includes('agent.action-result.v2') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
                !(0, browser_task_contracts_1.isBrowserToolPlanningContext)(nativeTools) || !context || nativeTools.scope.task_id !== taskId || nativeTools.scope.profile_id !== scope.profileId ||
                nativeTools.scope.tab_id !== scope.tabId || nativeTools.scope.objective_revision !== context.objective_revision ||
                nativeTools.scope.generation !== context.observation_generation || nativeTools.scope.observation_fingerprint !== context.observation_fingerprint) {
                throw new Error('Invalid, stale or unsupported native tool planning context');
            }
        }
        let imagePayload;
        if (recoveryImage) {
            if (!this.status.capabilities.includes('agent.recovery-image.v1') ||
                !this.status.capabilities.includes('agent.undelivered-planning.v1') || !signal || !actionPlanner) {
                throw new Error('Recovery image requires negotiated image and cancellation reconciliation capabilities');
            }
            if (recoveryImage.reason !== undefined && (!['grounding_unavailable', 'effect_inconclusive', 'goal_inconclusive', 'assessment_unavailable'].includes(recoveryImage.reason) ||
                (recoveryImage.reason !== 'grounding_unavailable' && !this.status.capabilities.includes('agent.recovery-evidence.v1')))) {
                throw new Error('Unsupported recovery evidence reason');
            }
            const context = this.taskContexts.get(taskId);
            const model = actionPlanner.recoveryModel ?? actionPlanner.model;
            const capability = this.getCachedModelCapabilities(actionPlanner.provider, model, scope.profileId, recoveryImage.imageExposure, actionPlanner.endpoint);
            const bytes = Buffer.from(recoveryImage.imageBase64, 'base64');
            if (!context || context.profile_id !== scope.profileId || context.tab_id !== scope.tabId ||
                context.objective_revision !== recoveryImage.objectiveRevision || context.observation_generation !== recoveryImage.generation ||
                context.observation_fingerprint !== recoveryImage.observationFingerprint ||
                !capability?.available || !capability.image_input || !capability.visual_reasoning || !capability.proof_id ||
                !/^[a-f\d]{64}$/.test(recoveryImage.observationFingerprint) ||
                !recoveryImage.imageExposure.allowRemoteScreenshots || recoveryImage.imageExposure.profileId !== scope.profileId ||
                bytes.length < 33 || bytes.length > 4 * 1024 * 1024 || bytes.toString('base64') !== recoveryImage.imageBase64 ||
                bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.subarray(12, 16).toString() !== 'IHDR' ||
                (0, crypto_1.createHash)('sha256').update(bytes).digest('hex') !== recoveryImage.imageFingerprint) {
                throw new Error('Invalid or stale authorized recovery frame');
            }
            const previous = recoveryImage.previous;
            if (previous) {
                const previousBytes = Buffer.from(previous.imageBase64, 'base64');
                if (!this.status.capabilities.includes('agent.recovery-image-pair.v1') ||
                    !previous.actionId || previous.actionId.length > 256 || Array.from(previous.actionId).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
                    !Number.isSafeInteger(previous.generation) || previous.generation < 1 || previous.generation >= recoveryImage.generation ||
                    !/^[a-f\d]{64}$/.test(previous.observationFingerprint) ||
                    previousBytes.length < 33 || previousBytes.length > 4 * 1024 * 1024 ||
                    previousBytes.toString('base64') !== previous.imageBase64 ||
                    previousBytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || previousBytes.subarray(12, 16).toString() !== 'IHDR' ||
                    (0, crypto_1.createHash)('sha256').update(previousBytes).digest('hex') !== previous.imageFingerprint ||
                    previous.imageBase64.length + recoveryImage.imageBase64.length + 256 * 1024 > 6 * 1024 * 1024) {
                    throw new Error('Invalid or unsupported previous recovery frame');
                }
            }
            imagePayload = {
                ...(recoveryImage.reason && recoveryImage.reason !== 'grounding_unavailable' ? { reason: recoveryImage.reason } : {}),
                ...(previous ? { previous: { action_id: previous.actionId, generation: previous.generation,
                        observation_fingerprint: previous.observationFingerprint, image_base64: previous.imageBase64,
                        image_sha256: previous.imageFingerprint } } : {}),
                image_base64: recoveryImage.imageBase64, image_sha256: recoveryImage.imageFingerprint,
                profile_id: scope.profileId, tab_id: scope.tabId, objective_revision: recoveryImage.objectiveRevision,
                generation: recoveryImage.generation, observation_fingerprint: recoveryImage.observationFingerprint,
                capability_proof_id: capability.proof_id,
                image_exposure: { profile_id: recoveryImage.imageExposure.profileId, revision: recoveryImage.imageExposure.revision,
                    allow_remote_screenshots: recoveryImage.imageExposure.allowRemoteScreenshots }
            };
        }
        const result = await this.request('agent_next_action', {
            task_id: taskId,
            ...(nativeTools ? { native_tools: structuredClone(nativeTools) } : {}),
            ...(imagePayload ? { recovery_image: imagePayload } : {}),
            ...(actionPlanner ? { action_planner: {
                    provider: actionPlanner.provider,
                    endpoint: actionPlanner.endpoint,
                    model: actionPlanner.model,
                    ...(actionPlanner.recoveryModel ? { recovery_model: actionPlanner.recoveryModel } : {}),
                } } : {}),
        }, timeoutMs, signal);
        if (result?.type === 'agent_help_required') {
            if (typeof result.payload?.message !== 'string' || !this.isTaskState(result.payload?.state, taskId) || result.payload.state.status !== 'WaitingForHelp') {
                throw new Error('Rust sidecar returned an invalid recovery-help state');
            }
            return { kind: 'help', recovery: this.getTaskRecoveryContext(taskId), message: result.payload.message, state: result.payload.state };
        }
        if (result?.type === 'agent_suspended') {
            if (!this.isTaskState(result.payload?.state, taskId) || result.payload.state.status !== 'Suspended' ||
                !result.payload.state.suspension_reason) {
                throw new Error('Rust sidecar returned an invalid task-suspension state');
            }
            return { kind: 'suspended', recovery: this.getTaskRecoveryContext(taskId), state: result.payload.state };
        }
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust could not choose a browser action');
        const payload = result?.payload;
        const raw = payload?.action;
        if (result?.type !== 'agent_action' || !this.isBrowserActionPayload(payload) || payload.profile_id !== scope.profileId || payload.tab_id !== scope.tabId) {
            throw new Error('Rust sidecar returned an invalid browser action');
        }
        return { kind: 'action', recovery: this.getTaskRecoveryContext(taskId), action: { actionId: raw.action_id, actionType: raw.action_type, targetId: raw.target_id ?? undefined,
                x: raw.x ?? undefined, y: raw.y ?? undefined, value: raw.value ?? undefined, thought: raw.thought ?? undefined,
                effectDependency: raw.effect_dependency ?? undefined },
            expectedOutcome: typeof payload.expected_outcome === 'string' ? payload.expected_outcome : undefined,
            objectiveRevision: payload.objective_revision,
            profileId: payload.profile_id, tabId: payload.tab_id,
            pageOrigin: payload.page_origin, observedAtMs: payload.observed_at_ms, observationFingerprint: payload.observation_fingerprint,
            generation: payload.generation, latencyMs: payload.latency_ms, risk: payload.risk, permission: payload.permission };
    }
    async resolveTaskActionPermission(taskId, generation, actionId, approved, reason) {
        this.requireAgentLoop();
        const result = await this.request('agent_permission_resolve', { task_id: taskId, generation, action_id: actionId, approved, reason });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the permission response');
        if (result?.type !== 'agent_permission_resolved' || result.payload?.authorized !== approved || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid permission response');
        }
        if (result.payload.state.status !== (approved ? 'Executing' : 'Failed'))
            throw new Error('Rust sidecar returned an inconsistent resolveTaskActionPermission state');
        return result.payload.state;
    }
    async discardTaskAction(taskId, generation, actionId, reason) {
        this.requireAgentLoop();
        const result = await this.request('agent_discard_action', { task_id: taskId, generation, action_id: actionId, reason });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the stale action discard');
        if (result?.type !== 'agent_action_discarded' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid action-discard response');
        }
        if (result.payload.state.status !== 'Planning')
            throw new Error('Rust sidecar returned an inconsistent discardTaskAction state');
        return result.payload.state;
    }
    async recordTaskActionResult(taskId, generation, action, summary, url, success, executionStatus) {
        this.requireAgentLoop();
        const strictResult = this.status.capabilities.includes('agent.action-result.v2');
        if (strictResult && (!executionStatus || !['dispatched', 'succeeded', 'failed', 'unknown'].includes(executionStatus) || success !== (executionStatus === 'succeeded')))
            throw new Error('Action success must agree with its explicit operational status');
        const result = await this.request('agent_action_result', { task_id: taskId, generation,
            action: { action_id: action.actionId, action_type: action.actionType, target_id: action.targetId ?? null,
                x: action.x ?? null, y: action.y ?? null, value: action.value ?? null, thought: action.thought ?? null, ...(action.effectDependency !== undefined ? { effect_dependency: action.effectDependency } : {}) },
            ...(strictResult ? { result_version: 2 } : {}), summary, url, success, ...(executionStatus ? { execution_status: executionStatus } : {}) });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the action result');
        if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid action-result acknowledgement');
        }
        if (result.payload.state.status !== 'Planning')
            throw new Error('Rust sidecar returned an inconsistent recordTaskActionResult state');
        return result.payload.state;
    }
    async assessTaskEffect(assessment) {
        this.requireAgentLoop();
        if (!this.status.capabilities.includes('agent.effect-verification.v1')) {
            throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
        }
        if (assessment.evidence.some(item => !['page_observation', 'visual_reasoning_model', 'native_tool_observation'].includes(item.source)))
            throw new Error('Effect assessment uses an unsupported evidence source');
        this.validateNativeEvidence(assessment.taskId, assessment.objectiveRevision, assessment.afterGeneration, assessment.evidence, assessment.actionId, assessment.beforeGeneration);
        const wireAssessment = {
            task_id: assessment.taskId,
            objective_revision: assessment.objectiveRevision,
            action_id: assessment.actionId,
            before_generation: assessment.beforeGeneration,
            after_generation: assessment.afterGeneration,
            effect: assessment.effect,
            impact: assessment.impact,
            evidence: assessment.evidence.map((item) => ({ generation: item.generation, source: item.source, fingerprint: item.fingerprint })),
            assessor: assessment.assessor,
            uncertainty: assessment.uncertainty ?? null,
        };
        const result = await this.request('agent_effect_assessment', { task_id: assessment.taskId, assessment: wireAssessment });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the effect assessment');
        this.validateAssessmentReply(result, assessment.taskId, assessmentReplyExpectation('agent_effect_assessment', wireAssessment));
        return result.payload.state;
    }
    validateNativeEvidence(taskId, revision, generation, evidence, actionId, beforeGeneration) {
        const citations = evidence.filter(item => item.source === 'native_tool_observation');
        if (!citations.length)
            return;
        const current = this.nativeObservationContexts.get(taskId), known = this.taskContexts.get(taskId);
        if (!this.status.capabilities.includes('agent.native-tool-observation.v1') || !current || !known || current.revision !== revision || current.generation !== generation ||
            known.objective_revision !== revision || known.observation_generation !== generation || citations.some(item => item.generation !== generation || item.fingerprint !== current.fingerprint) ||
            (actionId !== undefined && current.actionId !== actionId) || (beforeGeneration !== undefined && current.beforeGeneration !== beforeGeneration))
            throw new Error('Stale or unsupported native tool evidence');
    }
    isHelloPayload(hello) {
        return Boolean(hello && typeof hello === 'object' && !Array.isArray(hello) && hello.protocol_version === exports.AGENT_PROTOCOL_VERSION &&
            Object.keys(hello).every(key => ['protocol_version', 'build_version', 'readiness', 'capabilities'].includes(key)) &&
            typeof hello.build_version === 'string' && hello.build_version.trim() && ['ready', 'warming'].includes(hello.readiness) &&
            Array.isArray(hello.capabilities) && hello.capabilities.every((capability) => typeof capability === 'string' && capability.trim()) &&
            new Set(hello.capabilities).size === hello.capabilities.length);
    }
    // Validate operation-specific decisions before accepting metadata or lifecycle.
    // Request expectations contain only booleans/counts/generations, never page data.
    validateTaskReplySemantics(result, pending) {
        const payload = result.payload;
        const invalid = () => { throw new Error('Rust sidecar returned an invalid task acknowledgement or inconsistent operation state'); };
        if (result.type === 'agent_rejected') {
            if (typeof payload?.code !== 'string' || !payload.code || typeof payload?.message !== 'string')
                invalid();
            return;
        }
        if (pending.operation === 'agent_checkpoint') {
            const finalization = pending.recoveryFinalization;
            if (finalization) {
                const e = finalization.selection;
                if (result.type !== 'agent_recovery_finalization' || !(0, operational_recovery_assessment_1.isRecoveryFinalizationSelection)(payload.selection) || !(0, operational_recovery_assessment_1.sameRecoveryBinding)(payload.selection.binding, e.binding) ||
                    ['generation', 'observation_fingerprint', 'goal_assessment_sha256', 'goal_status', 'effect_assessment_sha256'].some(key => payload.selection[key] !== e[key]) ||
                    !this.isTaskState(payload.state, pending.taskId) || payload.state.status !== (finalization.phase === 'prepare' ? 'Suspended' : e.goal_status === 'complete' ? 'Completed' : 'Planning') || payload.state.step_count !== finalization.receipt.budget.action_used || payload.state.active_url !== '' || payload.state.last_action !== null ||
                    (finalization.phase === 'prepare' ? payload.result?.expected_revision : payload.result?.revision) !== finalization.receipt.claimed_revision + (finalization.phase === 'prepare' ? 0 : 1))
                    invalid();
            }
            else if (result.type !== 'agent_checkpoint_result')
                invalid();
            if (!pending.checkpointExpectation)
                invalid();
            const receipt = (0, operational_checkpoint_1.validateCheckpointReply)(payload?.result, pending.checkpointExpectation);
            const lineage = this.recoveredTaskWindows.get(pending.taskId);
            if (lineage && (receipt.phase === 'prepared' ? receipt.expected_revision < lineage.minimumRevision : receipt.revision < lineage.minimumRevision || receipt.revision === lineage.minimumRevision && receipt.record_sha256 !== lineage.recordSha256))
                invalid();
            if (pending.recoveryDelivery && (receipt.phase === 'prepared' ? receipt.expected_revision : receipt.revision - 1) !== pending.recoveryDelivery.revision)
                invalid();
            if (!finalization && Object.keys(payload).some(key => !['result', 'recovered_delivery'].includes(key)))
                invalid();
            if (payload.recovered_delivery !== undefined) {
                const proof = payload.recovered_delivery, known = this.taskContexts.get(pending.taskId), origin = this.recoveredTaskWindows.get(pending.taskId) ?? (this.status.capabilities.includes('agent.operational-completion-delivery.v1') ? this.ordinaryTaskWindows.get(pending.taskId) : undefined);
                if (finalization || pending.recoveryDelivery || !this.status.capabilities.includes('agent.recovered-completion-delivery.v1') || receipt.phase !== 'committed' || receipt.storage.kind !== 'normal' ||
                    !(0, operational_checkpoint_1.isRecoveryDeliverySelection)(proof) || proof.window_id !== pending.recoveredCompletionWindow || !origin || origin.windowId !== proof.window_id || origin.profileId !== receipt.scope.profile_id || !known || !(0, operational_checkpoint_1.sameCheckpointScope)(receipt.scope, (0, operational_checkpoint_1.checkpointScope)(known)) ||
                    !(0, operational_checkpoint_1.sameCheckpointScope)(proof.scope, receipt.scope) || proof.revision !== receipt.revision || proof.record_sha256 !== receipt.record_sha256)
                    invalid();
            }
            return;
        }
        if (pending.operation === 'agent_assess_window_close')
            this.validateTerminalAssessmentReceipt(payload, pending.terminalAssessmentExpectation);
        if (pending.operation === 'agent_record_window_close')
            this.validateTerminalCloseReceipt(payload, pending.terminalCloseExpectation);
        if (pending.operation === 'agent_transition_tab' &&
            (!pending.nativeTabTransitionExpectation || !(0, browser_task_contracts_1.isBrowserTabTransitionReceipt)(payload, pending.nativeTabTransitionExpectation)))
            invalid();
        if (pending.operation === 'agent_begin_native_tool' &&
            (!pending.nativeDispatchExpectation || !(0, browser_task_contracts_1.isBrowserToolDispatchReceipt)(payload, pending.nativeDispatchExpectation)))
            invalid();
        if (pending.operation === 'agent_review_browser_tool' &&
            (!pending.nativeToolExpectation || !(0, browser_task_contracts_1.isBrowserToolReview)(payload, pending.nativeToolExpectation)))
            invalid();
        if (result.type === 'agent_action' && payload.action?.action_type === 'native_tool') {
            const context = pending.nativeToolContext;
            const command = (0, browser_task_contracts_1.browserToolActionCommand)(payload.action);
            if (!this.status.capabilities.includes('agent.native-tool-actions.v1') || !context || !command)
                invalid();
            const checkedContext = context;
            const checkedCommand = command;
            try {
                (0, browser_task_contracts_1.admitBrowserToolProposal)({ schema_version: 1, scope: checkedContext.scope, command: checkedCommand }, checkedContext.scope, checkedContext.available_tools, checkedContext.scoped_tabs);
            }
            catch {
                invalid();
            }
            const policy = (0, browser_task_contracts_1.browserToolPolicy)(checkedCommand);
            if (payload.risk !== policy.risk || (payload.permission !== policy.permission && payload.permission !== 'ask') ||
                payload.profile_id !== checkedContext.scope.profile_id || payload.tab_id !== checkedContext.scope.tab_id ||
                payload.objective_revision !== checkedContext.scope.objective_revision || payload.generation !== checkedContext.scope.generation ||
                payload.observation_fingerprint !== checkedContext.scope.observation_fingerprint)
                invalid();
        }
        if (result.type === 'agent_started') {
            const storage = pending.taskStorageExpectation?.storage;
            if (pending.taskStorageExpectation?.completionWindow ? payload.completion_delivery !== true : Object.hasOwn(payload, 'completion_delivery'))
                invalid();
            if (storage ? !(0, operational_checkpoint_1.isCheckpointStorage)(payload.storage_scope) || !(0, operational_checkpoint_1.sameCheckpointStorage)(storage, payload.storage_scope) : Object.hasOwn(payload, 'storage_scope'))
                invalid();
            if (!['direct_local_action', 'complex_cloud_escalation', 'direct_chat', 'existing_task'].includes(payload?.route) ||
                (payload.route !== 'existing_task' && payload.state.status !== (payload.route === 'direct_chat' ? 'Completed' : 'Planning')))
                invalid();
        }
        if (result.type === 'agent_objective_updated' &&
            (!Number.isSafeInteger(payload?.objective_revision) || payload.objective_revision < 1 || typeof payload.changed !== 'boolean'))
            invalid();
        if (result.type === 'agent_help_required' &&
            (typeof payload?.message !== 'string' || payload.state.status !== 'WaitingForHelp'))
            invalid();
        if (result.type === 'agent_suspended' &&
            (payload.state.status !== 'Suspended' || !payload.state.suspension_reason))
            invalid();
        if (result.type === 'agent_resumed' && (payload.state.status !== 'Planning' ||
            !Number.isSafeInteger(payload.objective_revision) || payload.objective_revision < 1 ||
            !Number.isSafeInteger(payload.observation_generation) || payload.observation_generation < 0))
            invalid();
        if (result.type === 'agent_resumed') {
            const expected = pending.terminalContinuation;
            if (expected ? (!(0, terminal_task_continuation_1.isTerminalBindingReceipt)(payload.terminal_binding, expected.packet, expected.budget) ||
                payload.state.step_count !== expected.budget.used || payload.objective_revision !== expected.packet.before.objective_revision ||
                payload.observation_generation !== expected.packet.before.generation) : Object.hasOwn(payload, 'terminal_binding'))
                invalid();
        }
        if (pending.operation === 'agent_pause' && pending.operationalFailure && payload.state.suspension_reason !== 'resource_unavailable')
            invalid();
        if (pending.operation === 'agent_pause' && result.type !== (pending.operationalFailure ? 'agent_suspended' : 'agent_action_result_accepted'))
            invalid();
        const expectedPhase = pending.operation === 'agent_pause' ? pending.operationalFailure ? 'Suspended' : 'Paused'
            : ['agent_action_result', 'agent_discard_action'].includes(pending.operation) ? 'Planning' : undefined;
        if (expectedPhase && payload.state.status !== expectedPhase)
            invalid();
        if (pending.operation === 'agent_cancel' && !['Cancelled', 'Completed', 'Failed'].includes(payload.state.status))
            invalid();
        if (pending.operation === 'agent_permission_resolve' && (typeof pending.permissionApproved !== 'boolean' ||
            payload.authorized !== pending.permissionApproved || payload.state.status !== (pending.permissionApproved ? 'Executing' : 'Failed')))
            invalid();
        if (pending.operation === 'agent_get_state' && !pending.recoveryInspection && !['agent_state', 'agent_state_not_found'].includes(result.type))
            invalid();
        if (pending.recoveryInspection || pending.recoveryEffect) {
            const expected = pending.recoveryInspection ?? pending.recoveryEffect;
            const current = this.recoveryAdmissions.get(pending.taskId);
            if (!current || current.claimed_revision !== expected.receipt.claimed_revision || current.claimed_sha256 !== expected.receipt.claimed_sha256 || payload.state.status !== 'Suspended' || payload.state.step_count !== expected.receipt.budget.action_used || payload.state.active_url !== '' || payload.state.last_action !== null)
                invalid();
            if (pending.recoveryInspection) {
                const e = pending.recoveryInspection;
                if (result.type !== 'agent_recovery_assessment_context')
                    invalid();
                (0, operational_recovery_assessment_1.validateRecoveryAssessmentContext)(payload.context, e.receipt, e.known, e.binding);
            }
            if (pending.recoveryEffect) {
                const e = pending.recoveryEffect;
                if (result.type !== 'agent_recovery_effect_assessed' || !(0, operational_recovery_assessment_1.isRecoveryEffectBinding)(payload.recovery) || !(0, operational_recovery_assessment_1.sameRecoveryBinding)(payload.recovery.binding, e.recovery.binding) || payload.recovery.historical_expectation_sha256 !== e.recovery.historical_expectation_sha256 ||
                    payload.generation !== e.generation || payload.observation_fingerprint !== e.fingerprint || payload.assessment_sha256 !== e.digest || payload.effect !== 'uncertain' || payload.impact !== e.impact)
                    invalid();
            }
        }
        if (pending.operation === 'agent_completion_assessment' && pending.recoveryGoal) {
            const expected = pending.recoveryGoal, current = this.recoveryAdmissions.get(pending.taskId);
            if (result.type !== 'agent_recovery_goal_assessed' || !(0, operational_recovery_2.isRecoveryObservationBinding)(payload.binding) || !current ||
                current.claimed_revision !== expected.receipt.claimed_revision || current.claimed_sha256 !== expected.receipt.claimed_sha256 ||
                Object.keys(expected.binding).some(key => payload.binding[key] !== expected.binding[key]) ||
                payload.generation !== expected.generation || payload.observation_fingerprint !== expected.fingerprint || payload.assessment_sha256 !== expected.digest || payload.status !== expected.status ||
                payload.state.status !== 'Suspended' || payload.state.step_count !== expected.receipt.budget.action_used || payload.state.active_url !== '' || payload.state.last_action !== null)
                invalid();
        }
        if (pending.operation === 'agent_observe') {
            const recovery = pending.recoveryObservation;
            if (recovery) {
                const current = this.recoveryAdmissions.get(pending.taskId);
                if (result.type !== 'agent_recovery_observed' || !(0, operational_recovery_2.isRecoveryObservationBinding)(payload.binding) || !current || current.claimed_sha256 !== recovery.receipt.claimed_sha256 || current.claimed_revision !== recovery.receipt.claimed_revision ||
                    Object.keys(recovery.binding).some(key => payload.binding[key] !== recovery.binding[key]) || payload.state.status !== 'Suspended' || payload.state.step_count !== recovery.receipt.budget.action_used ||
                    payload.state.active_url !== '' || payload.state.last_action !== null)
                    invalid();
            }
            else if (result.type !== 'agent_observed')
                invalid();
            const expected = pending.observationExpectation;
            if ((expected?.native ? payload?.native_tool_fingerprint !== expected.native.fingerprint : payload?.native_tool_fingerprint !== undefined))
                invalid();
            if (!expected || payload?.generation !== expected.generation ||
                !Number.isSafeInteger(payload.accepted_nodes) || payload.accepted_nodes < 0 || payload.accepted_nodes > expected.nodeCount ||
                typeof payload.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(payload.observation_fingerprint) ||
                !Number.isSafeInteger(payload.observed_at_ms) || payload.observed_at_ms < 0)
                invalid();
        }
    }
    validateAssessmentReply(result, taskId, expected) {
        const effect = expected.kind === 'effect';
        if (result?.type !== (effect ? 'agent_effect_assessment_accepted' : 'agent_completion_assessed') ||
            !this.isTaskState(result.payload?.state, taskId))
            throw new Error('Rust sidecar returned an invalid assessment acknowledgement');
        const payload = result.payload;
        if (effect) {
            if (payload.state.status !== 'Planning')
                throw new Error('Rust sidecar returned an inconsistent effect acknowledgement');
        }
        else {
            if (typeof payload.completed !== 'boolean' || payload.completed !== expected.completed ||
                payload.state.status !== (expected.completed ? 'Completed' : 'Planning'))
                throw new Error('Rust sidecar returned an inconsistent completion acknowledgement');
            const supportsV2 = this.status.capabilities.includes('agent.completion-assessment.v2');
            if (supportsV2 && !['complete', 'pending', 'uncertain'].includes(payload.status))
                throw new Error('Rust sidecar returned an invalid proactive completion status');
            if (supportsV2 && payload.status !== expected.status)
                throw new Error('Rust sidecar returned a mismatched completion status');
        }
        this.validateAssessmentCorrelation(payload.correlation, expected.correlation);
        const fields = effect ? ['state', 'correlation'] : ['state', 'correlation', 'completed', 'status'];
        if (this.status.capabilities.includes('agent.assessment-correlation.v1') && Object.keys(payload).some(key => !fields.includes(key))) {
            throw new Error('Rust sidecar returned unknown assessment acknowledgement fields');
        }
    }
    validateAssessmentCorrelation(value, expected) {
        if (!this.status.capabilities.includes('agent.assessment-correlation.v1'))
            return;
        if (!value || typeof value !== 'object' || Array.isArray(value) ||
            Object.keys(value).length !== Object.keys(expected).length ||
            Object.entries(expected).some(([key, item]) => !Object.hasOwn(value, key) || value[key] !== item)) {
            throw new Error('Rust sidecar returned a mismatched assessment correlation');
        }
    }
    async getRecoveryAssessmentContext(taskId, windowId) {
        const receipt = this.recoveryAdmissions.get(taskId);
        if (!receipt || windowId !== receipt.source.target.window_id)
            throw new Error('No accepted recovery admission for this window');
        const binding = { schema_version: 1, window_id: windowId, objective_revision: receipt.source.objective_revision, claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 };
        const result = await this.request('agent_get_state', { task_id: taskId, recovery: binding });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Recovery context rejected');
        if (result?.type !== 'agent_recovery_assessment_context')
            throw new Error('Invalid recovery context response');
        return structuredClone(result.payload.context);
    }
    async assessRecoveredTaskEffect(context, assessment, signal) {
        const receipt = this.recoveryAdmissions.get(assessment.taskId), known = this.taskContexts.get(assessment.taskId);
        if (!receipt || !known)
            throw new Error('Recovery admission and observation required');
        const frozen = (0, operational_recovery_assessment_1.validateRecoveryAssessmentContext)(context, receipt, known, { schema_version: 1, window_id: receipt.source.target.window_id, objective_revision: receipt.source.objective_revision, claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 });
        const history = frozen.historical_expectation;
        if (!history || !frozen.awaiting_historical_effect || !frozen.historical_expectation_sha256 || assessment.actionId !== history.action_id || assessment.beforeGeneration !== history.observation_generation ||
            !assessment.evidence.some(e => e.generation === history.observation_generation && e.source === 'page_observation' && e.fingerprint === history.observation_fingerprint))
            throw new Error('Historical expectation and its evidence reference required');
        const a = structuredClone(assessment);
        const wire = { task_id: a.taskId, objective_revision: a.objectiveRevision, action_id: a.actionId, before_generation: a.beforeGeneration, after_generation: a.afterGeneration, effect: a.effect, impact: a.impact,
            evidence: a.evidence.map(e => ({ generation: e.generation, source: e.source, fingerprint: e.fingerprint })), assessor: a.assessor, uncertainty: a.uncertainty ?? null };
        const result = await this.request('agent_effect_assessment', { task_id: a.taskId, assessment: wire, recovery: { binding: frozen.binding, historical_expectation_sha256: frozen.historical_expectation_sha256 } }, REQUEST_TIMEOUT_MS, signal);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Recovery effect assessment rejected');
        if (result?.type !== 'agent_recovery_effect_assessed')
            throw new Error('Invalid recovery effect assessment response');
        return { effect: result.payload.effect, impact: result.payload.impact, assessmentSha256: result.payload.assessment_sha256, state: result.payload.state };
    }
    async assessRecoveredTaskGoal(windowId, assessment, signal) {
        this.requireAgentLoop();
        const receipt = this.recoveryAdmissions.get(assessment.taskId);
        if (!receipt || windowId !== receipt.source.target.window_id)
            throw new Error('No accepted recovery admission for this window');
        const frozen = structuredClone(assessment);
        if (frozen.nextRequirement?.read && !this.status.capabilities.includes('agent.structure-read.v1'))
            throw new Error('Rust sidecar does not provide structural reference reads');
        const status = frozen.status ?? (frozen.completed ? 'complete' : 'pending');
        const wire = { task_id: frozen.taskId, objective_revision: frozen.objectiveRevision, action_id: frozen.actionId ?? null,
            generation: frozen.generation, observation_fingerprint: frozen.observationFingerprint, completed: frozen.completed, status,
            reconciliation_version: 1, next_requirement: (0, goal_reconciliation_1.parseNextRequirement)(frozen.nextRequirement ?? null, status) ?? null,
            assessor: frozen.assessor, evidence: frozen.evidence.map(e => ({ generation: e.generation, source: e.source, fingerprint: e.fingerprint })),
            quote: frozen.quote ?? null, explanation: frozen.explanation,
            ...(0, completion_answer_1.completionAnswerWire)(frozen.answer, frozen.completed, this.status.capabilities) };
        const binding = { schema_version: 1, window_id: windowId, objective_revision: receipt.source.objective_revision,
            claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 };
        const result = await this.request('agent_completion_assessment', { task_id: frozen.taskId, assessment: wire, recovery: binding }, REQUEST_TIMEOUT_MS, signal);
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the recovery goal assessment');
        if (result?.type !== 'agent_recovery_goal_assessed')
            throw new Error('Invalid recovery goal assessment response');
        return { status: result.payload.status, assessmentSha256: result.payload.assessment_sha256, state: result.payload.state };
    }
    async assessTaskCompletion(assessment) {
        this.requireAgentLoop();
        this.validateNativeEvidence(assessment.taskId, assessment.objectiveRevision, assessment.generation, assessment.evidence);
        const supportsV1 = this.status.capabilities.includes('agent.completion-assessment.v1');
        const supportsV2 = this.status.capabilities.includes('agent.completion-assessment.v2');
        if (!supportsV1 && !supportsV2) {
            throw new Error('Rust sidecar does not provide agent.completion-assessment.v1');
        }
        if (!assessment.actionId && !supportsV2) {
            throw new Error('Rust sidecar does not provide proactive agent.completion-assessment.v2');
        }
        const completionStatus = assessment.status ?? (assessment.completed ? 'complete' : 'pending');
        if ((completionStatus === 'complete') !== assessment.completed) {
            throw new Error('Completion status disagrees with the completed flag');
        }
        const wireAssessment = {
            task_id: assessment.taskId,
            objective_revision: assessment.objectiveRevision,
            action_id: assessment.actionId ?? null,
            generation: assessment.generation,
            observation_fingerprint: assessment.observationFingerprint,
            completed: assessment.completed,
            assessor: assessment.assessor,
            evidence: assessment.evidence.map((item) => ({ generation: item.generation, source: item.source, fingerprint: item.fingerprint })),
            quote: assessment.quote ?? null,
            explanation: assessment.explanation,
            ...(0, completion_answer_1.completionAnswerWire)(assessment.answer, assessment.completed, this.status.capabilities),
        };
        if (this.status.capabilities.includes('agent.goal-reconciliation.v1')) {
            const next = (0, goal_reconciliation_1.parseNextRequirement)(assessment.nextRequirement ?? null, completionStatus);
            if (next?.read && !this.status.capabilities.includes('agent.structure-read.v1'))
                throw new Error('Rust sidecar does not provide structural reference reads');
            wireAssessment.reconciliation_version = 1;
            wireAssessment.next_requirement = next ?? null;
        }
        if (supportsV2)
            wireAssessment.status = completionStatus;
        const result = await this.request('agent_completion_assessment', {
            task_id: assessment.taskId,
            assessment: wireAssessment,
        });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected the completion assessment');
        this.validateAssessmentReply(result, assessment.taskId, assessmentReplyExpectation('agent_completion_assessment', wireAssessment));
        const status = result.payload?.status;
        return {
            completed: result.payload.completed,
            status: status === 'complete' || status === 'pending' || status === 'uncertain'
                ? status
                : result.payload.completed ? 'complete' : 'pending',
            state: result.payload.state
        };
    }
    async cancelTask(taskId, reason) {
        this.requireAgentLoop();
        const result = await this.request('agent_cancel', { task_id: taskId, reason });
        if (result?.type === 'agent_rejected')
            throw new Error(result.payload?.message ?? 'Rust rejected task cancellation');
        if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
            throw new Error('Rust sidecar returned an invalid task-cancellation response');
        }
        if (!['Cancelled', 'Completed', 'Failed'].includes(result.payload.state.status))
            throw new Error('Rust sidecar returned an inconsistent cancelTask state');
        return result.payload.state;
    }
    requireAgentLoop() {
        if (!this.status.capabilities.includes('agent.action-loop'))
            throw new Error('Rust sidecar does not provide agent.action-loop');
    }
    async loadModel(modelId, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (options.signal && !this.status.capabilities.includes('models.load-cancellation.v1'))
            throw new Error('Cancelable local load capability required');
        const capability = modelId === 'showui-2b' ? 'models.showui-vision' : 'models.qwen-chat';
        if (!this.status.capabilities.includes(capability))
            throw new Error(`Rust sidecar does not provide ${capability}`);
        const result = await this.request('model_load', { model_id: modelId }, MODEL_LOAD_TIMEOUT_MS, options.signal);
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Rust model runtime failed to load the model');
        if (result?.type !== 'model_loaded' || result.payload?.model_id !== modelId) {
            throw new Error('Rust sidecar returned an invalid model-load response');
        }
    }
    async unloadModel(modelId) {
        const result = await this.request('model_unload', { model_id: modelId });
        if (result?.type !== 'model_unloaded' || result.payload?.model_id !== modelId) {
            throw new Error('Rust sidecar returned an invalid model-unload response');
        }
    }
    async getModelDownloadStatus(modelId) {
        const result = await this.request('model_get_download_status', { model_id: modelId });
        const status = result?.payload?.status;
        if (result?.type !== 'model_download_status' || status?.model_id !== modelId ||
            !['missing', 'partial', 'downloading', 'verifying', 'installed', 'error', 'unavailable'].includes(status.status)) {
            throw new Error('Rust sidecar returned an invalid model download status');
        }
        return status;
    }
    async startModelDownload(modelId) {
        const result = await this.request('model_download_start', { model_id: modelId });
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Rust model download could not start');
        const status = result?.payload?.status;
        if (result?.type !== 'model_download_status' || status?.model_id !== modelId) {
            throw new Error('Rust sidecar returned an invalid model download response');
        }
        return status;
    }
    async cancelModelDownload(modelId) {
        const result = await this.request('model_download_cancel', { model_id: modelId });
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Rust model download could not be cancelled');
        const status = result?.payload?.status;
        if (result?.type !== 'model_download_status' || status?.model_id !== modelId) {
            throw new Error('Rust sidecar returned an invalid model cancellation response');
        }
        return status;
    }
    requireReasoningAuthority() {
        if (!this.status.capabilities.includes('agent.reasoning-authority.v1')) {
            throw new Error('Rust sidecar does not provide agent.reasoning-authority.v1');
        }
    }
    async chatWithModel(messages, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (options.signal && !this.status.capabilities.includes('models.request-cancellation.v1'))
            throw new Error('Cancelable local model capability required');
        if (!this.status.capabilities.includes('models.qwen-chat'))
            throw new Error('Rust sidecar does not provide models.qwen-chat');
        this.requireReasoningAuthority();
        const { signal, ...inference } = options;
        const result = await this.request('model_chat', { messages, ...inference }, INFERENCE_TIMEOUT_MS, signal);
        if (signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Rust reasoning inference failed');
        const text = result?.payload?.text;
        if (result?.type !== 'model_output' || result.payload?.model_id !== 'qwen2.5-0.5b' || typeof text !== 'string' || !text.trim()) {
            throw new Error('Rust sidecar returned an invalid reasoning response');
        }
        return text;
    }
    async planWithProvider(provider, model, messages, options = {}) {
        if (options.signal && !this.status.capabilities.includes('providers.text-cancellation.v1'))
            throw new Error('Cancelable provider text capability required');
        if (!this.status.capabilities.includes('providers.macro-planning')) {
            throw new Error('Rust sidecar does not provide macro-planning adapters');
        }
        this.requireReasoningAuthority();
        const result = await this.request('macro_plan', {
            provider,
            endpoint: options.endpoint,
            model,
            messages,
            schema: options.schema,
        }, options.timeoutMs ?? 90_000, options.signal);
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Macro-planning provider failed');
        const text = result?.payload?.text;
        if (result?.type !== 'macro_plan_output' || result.payload?.provider !== provider || result.payload?.model !== model || typeof text !== 'string' || !text.trim()) {
            throw new Error('Rust sidecar returned an invalid macro-planning response');
        }
        return text;
    }
    getCachedModelCapabilities(provider, model, profileId, exposure, endpoint) {
        if (provider !== 'embedded' && (!exposure?.allowRemoteScreenshots || exposure.profileId !== profileId))
            return undefined;
        const key = `${providerModelFingerprint(provider, model, endpoint)}:${profileId}:${exposure?.revision ?? ''}`;
        const cached = this.modelCapabilityCache.get(key);
        return cached && cached.expires_at_ms > Date.now() + 1000 ? structuredClone(cached) : undefined;
    }
    async resolveModelCapabilities(provider, model, profileId, exposure, options = {}) {
        if (!this.status.capabilities.includes('models.effective-capabilities.v1'))
            throw new Error('Rust sidecar does not provide effective model capabilities');
        if (options.signal?.aborted)
            throw new DOMException('Capability request cancelled', 'AbortError');
        const fingerprint = providerModelFingerprint(provider, model, options.endpoint);
        const revision = exposure?.revision ?? '';
        const key = `${fingerprint}:${profileId}:${revision}`;
        const cached = this.modelCapabilityCache.get(key);
        if (cached && cached.expires_at_ms > Date.now() + 1000 && (provider === 'embedded' || exposure?.allowRemoteScreenshots === true))
            return structuredClone(cached);
        const timeoutMs = options.timeoutMs ?? 60_000;
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 90_000 || !profileId || Buffer.byteLength(profileId) > 192 || hasControlCharacters(profileId) || !model.trim() || Buffer.byteLength(model) > 256 || hasControlCharacters(model) ||
            (exposure && exposure.profileId !== profileId))
            throw new Error('Invalid model capability request');
        const response = await this.request('provider_model_capabilities', { provider, endpoint: options.endpoint, model, profile_id: profileId,
            image_exposure: exposure ? { profile_id: exposure.profileId, revision: exposure.revision, allow_remote_screenshots: exposure.allowRemoteScreenshots } : undefined,
            timeout_ms: timeoutMs }, timeoutMs + 1000, options.signal);
        if (response?.type === 'model_failed')
            throw new Error(response.payload?.message ?? 'Capability resolution failed');
        const caps = this.validateCapabilityReply(response, { provider, model, profileId, revision, fingerprint });
        const safe = Object.freeze({ ...caps, roles: [...caps.roles] });
        for (const [id, record] of this.modelCapabilityCache)
            if (record.expires_at_ms <= Date.now())
                this.modelCapabilityCache.delete(id);
        if (this.modelCapabilityCache.size >= 64)
            this.modelCapabilityCache.delete(this.modelCapabilityCache.keys().next().value);
        if (caps.evidence !== 'authorization_required')
            this.modelCapabilityCache.set(key, safe);
        return structuredClone(safe);
    }
    validateCapabilityReply(response, expected) {
        const caps = response?.payload?.capabilities;
        const fields = ['provider', 'model', 'endpoint_fingerprint', 'profile_id', 'authorization_revision', 'available', 'availability',
            'roles', 'text', 'image_input', 'grounding', 'visual_reasoning', 'processing', 'transport', 'evidence', 'checked_at_ms', 'expires_at_ms', 'proof_id'];
        if (response?.type !== 'provider_model_capabilities_output' || !caps || typeof caps !== 'object' || Array.isArray(caps) || Object.keys(caps).some(key => !fields.includes(key)) || caps.provider !== expected.provider || caps.model !== expected.model ||
            caps.endpoint_fingerprint !== expected.fingerprint || caps.profile_id !== expected.profileId || caps.authorization_revision !== expected.revision ||
            !['ready', 'not_ready', 'unknown'].includes(caps.availability) || caps.available !== (caps.availability === 'ready') || !['local', 'remote', 'unverified'].includes(caps.processing) ||
            !['loopback', 'remote', 'private_native_worker'].includes(caps.transport) ||
            (expected.provider !== 'embedded' && caps.processing === 'local') ||
            (expected.provider === 'embedded' && (caps.processing !== 'local' || caps.transport !== 'private_native_worker' || caps.visual_reasoning)) ||
            ['available', 'text', 'image_input', 'grounding', 'visual_reasoning'].some(field => typeof caps[field] !== 'boolean') ||
            !Array.isArray(caps.roles) || new Set(caps.roles).size !== caps.roles.length || caps.roles.some(role => !['text_output', 'text_reasoning', 'grounding', 'structured_triage', 'visual_reasoning'].includes(role)) ||
            typeof caps.evidence !== 'string' ||
            !(caps.proof_id === null || (typeof caps.proof_id === 'string' && /^[a-f\d]{64}$/i.test(caps.proof_id))) ||
            caps.visual_reasoning !== (caps.proof_id !== null) || (caps.visual_reasoning && !caps.roles.includes('visual_reasoning')) ||
            (caps.grounding && (!caps.image_input || !caps.roles.includes('grounding'))) || !Number.isSafeInteger(caps.checked_at_ms) || !Number.isSafeInteger(caps.expires_at_ms) ||
            caps.checked_at_ms < 0 || caps.checked_at_ms > Date.now() + 1000 || caps.expires_at_ms < caps.checked_at_ms || caps.expires_at_ms - caps.checked_at_ms > 120_000 ||
            (caps.visual_reasoning && (!caps.available || !caps.image_input || typeof caps.proof_id !== 'string' || !/^[a-f\d]{64}$/i.test(caps.proof_id) || caps.expires_at_ms <= Date.now()))) {
            throw new Error('Rust returned stale or incompatible model capabilities');
        }
        if (Object.keys(response.payload).some(key => key !== 'capabilities'))
            throw new Error('Rust returned stale or incompatible model capabilities');
        return caps;
    }
    getTaskBeforeFrameWitness(taskId, actionId) {
        const value = this.beforeFrameWitnesses.get(JSON.stringify([taskId, actionId]));
        const current = this.taskContexts.get(taskId);
        return value && current && value.objective_revision === current.objective_revision && value.profile_id === current.profile_id && value.tab_id === current.tab_id
            ? structuredClone(value) : undefined;
    }
    async assessWithProviderVision(provider, model, provenance, prompt, imageBase64, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        const started = performance.now();
        for (const capability of ['agent.request-cancellation.v1', 'providers.vision-assessment.v2', 'providers.image-exposure.v1', 'providers.image-egress.v2']) {
            if (!this.status.capabilities.includes(capability))
                throw new Error(`Rust sidecar does not provide ${capability}`);
        }
        this.requireReasoningAuthority();
        const exposure = options.imageExposure;
        if (!exposure || exposure.profileId !== provenance.profileId || !exposure.revision || !exposure.allowRemoteScreenshots) {
            throw new Error('Screenshot transmission is not authorized for this profile');
        }
        const bindBeforeFrame = options.bindBeforeFrame === true;
        if (bindBeforeFrame) {
            const context = this.taskContexts.get(provenance.taskId);
            if (!this.status.capabilities.includes('agent.before-frame-witness.v1') || !context || context.profile_id !== provenance.profileId || context.tab_id !== provenance.tabId ||
                context.objective_revision !== provenance.objectiveRevision || context.observation_generation !== provenance.generation ||
                !options.beforeImageBase64 || !/^[a-f\d]{64}$/.test(provenance.beforeObservationFingerprint ?? '') ||
                !Number.isSafeInteger(provenance.beforeGeneration) || provenance.beforeGeneration >= provenance.generation ||
                (0, crypto_1.createHash)('sha256').update(Buffer.from(options.beforeImageBase64, 'base64')).digest('hex') !== provenance.beforeFingerprint) {
                throw new Error('Before-frame witness requires negotiated current task scope and original paired evidence');
            }
        }
        const timeoutMs = options.timeoutMs ?? 30_000;
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 90_000 ||
            !Number.isSafeInteger(provenance.objectiveRevision) || provenance.objectiveRevision < 1 ||
            !Number.isSafeInteger(provenance.generation) || provenance.generation < 1 ||
            !model.trim() || !provenance.taskId.trim() || !provenance.profileId.trim() || !provenance.tabId.trim() || !provenance.actionId.trim() || !prompt.trim() ||
            Buffer.byteLength(imageBase64, 'base64') > 4 * 1024 * 1024 ||
            (options.beforeImageBase64 !== undefined &&
                (Buffer.byteLength(options.beforeImageBase64, 'base64') > 4 * 1024 * 1024 ||
                    Buffer.byteLength(options.beforeImageBase64, 'utf8') + Buffer.byteLength(imageBase64, 'utf8') + Buffer.byteLength(prompt, 'utf8') > 5 * 1024 * 1024 ||
                    !Number.isSafeInteger(provenance.beforeGeneration) || (provenance.beforeGeneration ?? 0) < 1 ||
                    !/^[a-f\d]{64}$/i.test(provenance.beforeFingerprint ?? ''))) ||
            (options.beforeImageBase64 === undefined && (provenance.beforeGeneration !== undefined || provenance.beforeFingerprint !== undefined))) {
            throw new Error('Provider vision assessment exceeds its provenance or resource bounds');
        }
        const controller = new AbortController();
        const deadline = started + timeoutMs;
        const expire = () => controller.abort(new DOMException('Model request deadline exceeded', 'TimeoutError'));
        const forwardAbort = () => controller.abort((0, model_abort_1.modelAbortError)(options.signal));
        const timer = setTimeout(expire, Math.max(0, deadline - performance.now()));
        options.signal?.addEventListener('abort', forwardAbort, { once: true });
        if (options.signal?.aborted)
            forwardAbort();
        const checkDeadline = () => {
            if (!controller.signal.aborted && performance.now() >= deadline)
                expire();
            if (controller.signal.aborted)
                throw (0, model_abort_1.modelAbortError)(controller.signal);
        };
        try {
            checkDeadline();
            const capability = await this.resolveModelCapabilities(provider, model, provenance.profileId, exposure, { endpoint: options.endpoint, signal: controller.signal, timeoutMs });
            checkDeadline();
            if (!capability.available || !capability.image_input || !capability.visual_reasoning || !capability.proof_id) {
                throw new Error(`Model cannot verify pixels: ${capability.evidence}`);
            }
            const remainingMs = Math.max(1, Math.ceil(deadline - performance.now()));
            const result = await this.request('provider_vision_assessment', {
                ...(bindBeforeFrame ? { bind_before_frame: true } : {}),
                capability_proof_id: capability.proof_id,
                provider,
                endpoint: options.endpoint,
                model,
                task_id: provenance.taskId,
                profile_id: provenance.profileId,
                tab_id: provenance.tabId,
                objective_revision: provenance.objectiveRevision,
                action_id: provenance.actionId,
                generation: provenance.generation,
                before_generation: provenance.beforeGeneration,
                before_fingerprint: provenance.beforeFingerprint,
                prompt,
                image_base64: imageBase64,
                before_image_base64: options.beforeImageBase64,
                schema: options.schema,
                // Native requests have a 1s minimum. The shared signal still aborts at
                // the earlier absolute deadline when less than 1s remains.
                timeout_ms: Math.max(1_000, remainingMs),
                image_exposure: { profile_id: exposure.profileId, revision: exposure.revision, allow_remote_screenshots: exposure.allowRemoteScreenshots },
            }, remainingMs + 1_000, controller.signal);
            checkDeadline();
            if (result?.type === 'model_failed')
                throw new Error(result.payload?.message ?? 'External vision assessment failed');
            const payload = result?.payload;
            if (result?.type !== 'provider_vision_assessment_output' || payload.provider !== provider ||
                payload.model !== model || payload.capability_proof_id !== capability.proof_id || payload.task_id !== provenance.taskId ||
                payload.profile_id !== provenance.profileId || payload.tab_id !== provenance.tabId ||
                payload.objective_revision !== provenance.objectiveRevision || payload.action_id !== provenance.actionId ||
                payload.generation !== provenance.generation ||
                payload.before_generation !== (provenance.beforeGeneration ?? null) ||
                payload.before_fingerprint !== (provenance.beforeFingerprint ?? null) ||
                typeof payload.text !== 'string' || !payload.text.trim()) {
                throw new Error('Rust sidecar returned a stale or invalid external vision assessment');
            }
            if (bindBeforeFrame) {
                const witness = (0, before_frame_witness_1.validateBeforeFrameWitness)(payload.before_frame_witness, { schema_version: 1, task_id: provenance.taskId, profile_id: provenance.profileId, tab_id: provenance.tabId,
                    objective_revision: provenance.objectiveRevision, action_id: provenance.actionId, generation: provenance.beforeGeneration, observation_fingerprint: provenance.beforeObservationFingerprint,
                    image_sha256: provenance.beforeFingerprint, capability_proof_id: capability.proof_id, policy_revision: exposure.revision });
                const key = JSON.stringify([provenance.taskId, provenance.actionId]);
                if (!this.beforeFrameWitnesses.has(key) && this.beforeFrameWitnesses.size >= 32)
                    this.beforeFrameWitnesses.delete(this.beforeFrameWitnesses.keys().next().value);
                this.beforeFrameWitnesses.set(key, witness);
            }
            else if (payload.before_frame_witness !== undefined)
                throw new Error('Unsolicited native before-frame witness');
            return payload.text;
        }
        catch (error) {
            if (controller.signal.aborted)
                throw (0, model_abort_1.modelAbortError)(controller.signal);
            throw error;
        }
        finally {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', forwardAbort);
        }
    }
    async listProviderModels(provider, endpoint) {
        if (!this.status.capabilities.includes('providers.macro-planning')) {
            throw new Error('Rust sidecar does not provide provider adapters');
        }
        const result = await this.request('provider_list_models', { provider, endpoint }, 50_000);
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Provider model listing failed');
        if (result?.type !== 'provider_models' || result.payload?.provider !== provider || !Array.isArray(result.payload?.models) || result.payload.models.some((model) => typeof model !== 'string')) {
            throw new Error('Rust sidecar returned an invalid provider model list');
        }
        return result.payload.models;
    }
    async analyzeWithVision(imageBase64, prompt, mode = 'answer', options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (options.signal && !this.status.capabilities.includes('models.request-cancellation.v1'))
            throw new Error('Cancelable local model capability required');
        if (!this.status.capabilities.includes('models.showui-vision'))
            throw new Error('Rust sidecar does not provide models.showui-vision');
        this.requireReasoningAuthority();
        const result = await this.request('vision_analyze', { image_base64: imageBase64, prompt, mode }, INFERENCE_TIMEOUT_MS, options.signal);
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (result?.type === 'model_failed')
            throw new Error(result.payload?.message ?? 'Rust visual inference failed');
        const text = result?.payload?.text;
        if (result?.type !== 'model_output' || result.payload?.model_id !== 'showui-2b' || typeof text !== 'string' || !text.trim()) {
            throw new Error('Rust sidecar returned an invalid visual response');
        }
        return text;
    }
    async getLayaStatus() {
        if (!this.status.capabilities.includes('laya.permanent-decision'))
            throw new Error('Rust sidecar does not provide Laya');
        const result = await this.request('laya_status');
        const payload = result?.payload;
        if (result?.type !== 'laya_status' || typeof payload?.state !== 'string' || typeof payload?.model !== 'string' || typeof payload?.version !== 'string') {
            throw new Error('Rust sidecar returned an invalid Laya status');
        }
        if (!['unavailable', 'downloading', 'verifying', 'loading', 'ready', 'error'].includes(payload.state)) {
            throw new Error('Rust sidecar returned an unknown Laya state');
        }
        return payload;
    }
    async prepareLaya() {
        const result = await this.request('laya_prepare');
        if (result?.type !== 'laya_status')
            throw new Error('Rust sidecar returned an invalid Laya prepare response');
        return this.getLayaStatusFromPayload(result.payload);
    }
    async decideWithLaya(state, questions, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (options.signal && !this.status.capabilities.includes('laya.request-cancellation.v1'))
            throw new Error('Cancelable Laya capability required');
        const result = await this.request('laya_decide', { state, questions }, INFERENCE_TIMEOUT_MS, options.signal);
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (result?.type === 'laya_failed')
            throw new Error(result.payload?.message ?? 'Rust Laya inference failed');
        if (result?.type !== 'laya_decision' || !result.payload?.result || typeof result.payload.result !== 'object') {
            throw new Error('Rust sidecar returned an invalid Laya decision');
        }
        return result.payload.result;
    }
    getLayaStatusFromPayload(payload) {
        if (typeof payload?.state !== 'string' || typeof payload?.model !== 'string' || typeof payload?.version !== 'string') {
            throw new Error('Rust sidecar returned an invalid Laya status');
        }
        return payload;
    }
    isAgentState(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return false;
        const state = value;
        const fields = ['task_id', 'status', 'step_count', 'active_url', 'last_action', 'error_message', 'help_message', 'suspension_reason'];
        return Object.keys(value).every(key => fields.includes(key)) &&
            typeof state.task_id === 'string' && Boolean(state.task_id.trim()) &&
            ['Idle', 'Planning', 'Executing', 'WaitingApproval', 'Paused', 'WaitingForHelp', 'Suspended', 'Completed', 'Failed', 'Cancelled'].includes(state.status) &&
            Number.isSafeInteger(state.step_count) && state.step_count >= 0 && state.step_count <= 0xffff_ffff &&
            typeof state.active_url === 'string' && Object.hasOwn(value, 'last_action') &&
            (state.last_action === null || this.isAgentAction(state.last_action, true)) &&
            (state.error_message === null || typeof state.error_message === 'string') &&
            (state.help_message == null || typeof state.help_message === 'string') &&
            (state.suspension_reason == null || ['global_action_budget', 'global_planning_budget', 'native_scope_reconciliation', 'resource_unavailable', 'user_requested'].includes(state.suspension_reason)) &&
            (state.suspension_reason !== 'global_planning_budget' || this.status.capabilities.includes('agent.planning-budget.v1')) &&
            (state.suspension_reason !== 'native_scope_reconciliation' || this.status.capabilities.includes('agent.terminal-window-assessment.v1')) &&
            (state.status === 'Suspended' ? state.suspension_reason != null : state.suspension_reason == null);
    }
    isAgentAction(value, sanitizedHistory = false) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return false;
        const action = value;
        return Object.keys(action).every(key => ['action_id', 'action_type', 'target_id', 'x', 'y', 'value', 'thought', 'effect_dependency'].includes(key)) &&
            typeof action.action_id === 'string' && Boolean(action.action_id.trim()) &&
            ['click', 'type', 'select', 'key', 'scroll', 'navigate', 'back', 'wait', 'visual_ground', 'finish', 'native_tool'].includes(action.action_type) &&
            (action.target_id == null || (Number.isSafeInteger(action.target_id) && action.target_id >= 0 && action.target_id <= 0xffff_ffff)) &&
            (sanitizedHistory || !['type', 'select'].includes(action.action_type) || Number.isSafeInteger(action.target_id) && Number(action.target_id) > 0) &&
            ['x', 'y'].every(key => action[key] == null || (typeof action[key] === 'number' && Number.isFinite(action[key]))) &&
            ['value', 'thought'].every(key => action[key] == null || typeof action[key] === 'string') &&
            (action.effect_dependency == null || ['independent', 'requires_previous_effect'].includes(action.effect_dependency)) &&
            (action.action_type !== 'native_tool' || (sanitizedHistory
                ? action.value === null && action.thought === null && action.target_id === null && action.x === null && action.y === null
                : (0, browser_task_contracts_1.browserToolActionCommand)(action) !== undefined));
    }
    isBrowserActionPayload(payload) {
        const uint = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
        return Boolean(payload && typeof payload === 'object' && !Array.isArray(payload) &&
            typeof payload.profile_id === 'string' && payload.profile_id.trim() &&
            typeof payload.tab_id === 'string' && payload.tab_id.trim() &&
            typeof payload.page_origin === 'string' && payload.page_origin.trim() &&
            uint(payload.observed_at_ms) && uint(payload.objective_revision, 1) && uint(payload.generation, 1) && uint(payload.latency_ms) &&
            typeof payload.observation_fingerprint === 'string' && /^[a-f\d]{64}$/i.test(payload.observation_fingerprint) &&
            this.isAgentAction(payload.action) &&
            (payload.action.effect_dependency === undefined || ['independent', 'requires_previous_effect'].includes(payload.action.effect_dependency)) &&
            ['read', 'reversible', 'mutating', 'sensitive'].includes(payload.risk) &&
            ['deny', 'allow', 'ask'].includes(payload.permission) &&
            (!this.status.capabilities.includes('agent.effect-verification.v1') || payload.action.action_type === 'finish' ||
                (typeof payload.expected_outcome === 'string' && payload.expected_outcome.trim() && Array.from(payload.expected_outcome).length <= 160)));
    }
    isTaskState(value, taskId) {
        return this.isAgentState(value) && value.task_id === taskId;
    }
    async stop(timeoutMs = 1_500) {
        this.stopRequested = true;
        if (this.restartTimer)
            clearTimeout(this.restartTimer);
        this.restartTimer = undefined;
        const child = this.child;
        if (!child) {
            this.setStatus({ state: 'stopped', capabilities: [] });
            return;
        }
        this.stopHeartbeat();
        this.setStatus({ state: 'stopping', capabilities: this.currentStatus.capabilities });
        let exited = false;
        const processExit = new Promise((resolve) => {
            child.once('exit', () => {
                exited = true;
                resolve();
            });
        });
        void this.request('shutdown').catch(() => undefined);
        await Promise.race([
            processExit,
            new Promise((resolve) => setTimeout(resolve, timeoutMs)),
        ]);
        if (!exited) {
            child.kill();
            await Promise.race([processExit, new Promise((resolve) => setTimeout(resolve, 250))]);
        }
        this.child = null;
        this.setStatus({ state: 'stopped', capabilities: [] });
    }
    async restartWithEnvironment(values) {
        const env = { ...(this.options.env ?? process.env) };
        for (const [key, value] of Object.entries(values)) {
            if (value)
                env[key] = value;
            else
                delete env[key];
        }
        this.options.env = env;
        await this.stop();
        return this.start();
    }
    scheduleRestart() {
        if (this.restartTimer || this.restartAttempt >= RESTART_BACKOFF_MS.length || this.stopRequested)
            return;
        const delay = RESTART_BACKOFF_MS[this.restartAttempt++];
        this.restartTimer = setTimeout(() => {
            this.restartTimer = undefined;
            if (this.stopRequested || this.child)
                return;
            void this.start();
        }, delay);
        this.restartTimer.unref?.();
    }
    receiveLine(line) {
        let envelope;
        try {
            envelope = JSON.parse(line);
        }
        catch {
            this.protocolFailure(new Error('Sidecar emitted malformed JSON on protocol stdout'));
            return;
        }
        if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
            envelope.protocol_version !== exports.AGENT_PROTOCOL_VERSION ||
            (envelope.request_id !== null && typeof envelope.request_id !== 'string') ||
            (typeof envelope.request_id === 'string' && (!envelope.request_id || Buffer.byteLength(envelope.request_id, 'utf8') > 128)) ||
            Object.keys(envelope).some(key => !['protocol_version', 'request_id', 'response', 'error', 'events', 'task_acknowledgement', 'recovery_context'].includes(key)) ||
            (Object.hasOwn(envelope, 'error') === Object.hasOwn(envelope, 'response')) ||
            (Object.hasOwn(envelope, 'response') && (typeof envelope.request_id !== 'string' || !envelope.response || typeof envelope.response !== 'object' || Array.isArray(envelope.response) || !Array.isArray(envelope.events) || typeof envelope.response.type !== 'string' || !envelope.response.type ||
                Object.keys(envelope.response).some(key => !['type', 'payload'].includes(key)))) ||
            (Object.hasOwn(envelope, 'error') && (Object.hasOwn(envelope, 'events') || Object.hasOwn(envelope, 'task_acknowledgement') || Object.hasOwn(envelope, 'recovery_context') || !envelope.error || typeof envelope.error !== 'object' || Array.isArray(envelope.error) ||
                typeof envelope.error.code !== 'string' || typeof envelope.error.message !== 'string' || typeof envelope.error.retryable !== 'boolean' ||
                Object.keys(envelope.error).some(key => !['code', 'message', 'retryable'].includes(key))))) {
            this.protocolFailure(new Error('Sidecar emitted an invalid response envelope'));
            return;
        }
        const correlatedRequest = typeof envelope.request_id === 'string' ? this.pending.get(envelope.request_id) : undefined;
        if (correlatedRequest?.cancelTarget && !envelope.error) {
            const reply = envelope.response;
            if (reply.type !== 'cancel_accepted' || reply.payload?.target_request_id !== correlatedRequest.cancelTarget ||
                Object.keys(reply.payload ?? {}).some(key => key !== 'target_request_id') || envelope.events.length ||
                envelope.task_acknowledgement !== undefined || envelope.recovery_context !== undefined) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Invalid request cancellation acknowledgement'));
                return;
            }
        }
        if (correlatedRequest?.localModelInterruption) {
            const reply = envelope.response;
            const expected = correlatedRequest.operation === 'model_load' ? correlatedRequest.localLoadModelId : correlatedRequest.operation === 'model_chat' ? 'qwen2.5-0.5b' : 'showui-2b';
            const layaTerminal = correlatedRequest.operation === 'laya_decide' &&
                (reply.type === 'laya_failed' && typeof reply.payload?.message === 'string' && Object.keys(reply.payload).every(key => key === 'message') ||
                    reply.type === 'laya_decision' && reply.payload?.result && typeof reply.payload.result === 'object' && !Array.isArray(reply.payload.result) && Object.keys(reply.payload).every(key => key === 'result'));
            const terminal = envelope.error || (envelope.events.length === 0 && envelope.task_acknowledgement === undefined && envelope.recovery_context === undefined &&
                (layaTerminal || correlatedRequest.operation !== 'laya_decide' &&
                    (reply.type === 'model_failed' && typeof reply.payload?.message === 'string' && Object.keys(reply.payload).every(key => key === 'message') ||
                        correlatedRequest.operation === 'model_load' && reply.type === 'model_loaded' && reply.payload?.model_id === expected && Object.keys(reply.payload).every(key => key === 'model_id') ||
                        correlatedRequest.operation !== 'model_load' && reply.type === 'model_output' && reply.payload?.model_id === expected && typeof reply.payload?.text === 'string' && Object.keys(reply.payload).every(key => ['model_id', 'text'].includes(key)))));
            if (terminal) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(correlatedRequest.localModelInterruption);
            }
            // Interrupted output, foreign families and side effects are never promoted.
            // Without a terminal reply or exact ACK, settlement remains unconfirmed.
            return;
        }
        // Late replies cannot change lifecycle state through their attached events.
        if (typeof envelope.request_id === 'string' && !correlatedRequest)
            return;
        if (correlatedRequest?.storageRelease) {
            const response = envelope.response, payload = response?.payload;
            const rejected = response?.type === 'agent_rejected' && payload && typeof payload.code === 'string' && payload.code.length > 0 && typeof payload.message === 'string' && Object.keys(payload).every(key => ['code', 'message'].includes(key));
            const released = response?.type === 'operational_storage_released' && payload && payload.schema_version === 1 &&
                Object.keys(payload).every(key => ['schema_version', 'storage'].includes(key)) && (0, operational_checkpoint_1.isCheckpointStorage)(payload.storage) && (0, operational_checkpoint_1.sameCheckpointStorage)(payload.storage, correlatedRequest.storageRelease);
            if (envelope.events.length || envelope.task_acknowledgement !== undefined || envelope.recovery_context !== undefined || (!envelope.error && !rejected && !released)) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Invalid or uncorrelated operational storage release response'));
                return;
            }
        }
        if (correlatedRequest?.operation === 'hello' && envelope.response &&
            (envelope.response?.type !== 'hello' || !this.isHelloPayload(envelope.response.payload))) {
            clearTimeout(correlatedRequest.timeout);
            this.pending.delete(envelope.request_id);
            correlatedRequest.reject(new Error('Sidecar returned an incompatible handshake'));
            return;
        }
        if (correlatedRequest?.capabilityExpectation && envelope.response?.type === 'model_failed' &&
            (typeof envelope.response.payload?.message !== 'string' || Object.keys(envelope.response.payload).some(key => key !== 'message'))) {
            clearTimeout(correlatedRequest.timeout);
            this.pending.delete(envelope.request_id);
            correlatedRequest.reject(new Error('Rust returned stale or incompatible model capabilities'));
            return;
        }
        if (correlatedRequest?.capabilityExpectation && envelope.response?.type !== 'model_failed' && !envelope.error) {
            try {
                this.validateCapabilityReply(envelope.response, correlatedRequest.capabilityExpectation);
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid model capability reply'));
                return;
            }
        }
        if (correlatedRequest?.taskId && envelope.response) {
            const accepted = AGENT_OPERATION_RESPONSES[correlatedRequest.operation];
            if (!accepted || (envelope.response.type !== 'agent_rejected' && !accepted.includes(envelope.response.type))) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Rust sidecar returned a response incompatible with the requested task operation'));
                return;
            }
            if (envelope.response.type === 'agent_state_not_found' && envelope.response.payload?.task_id !== correlatedRequest.taskId) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Rust sidecar returned a foreign missing-task acknowledgement'));
                return;
            }
            const fields = Object.hasOwn(AGENT_RESPONSE_FIELDS, envelope.response.type) ? AGENT_RESPONSE_FIELDS[envelope.response.type] : undefined;
            const payload = envelope.response.payload;
            if (!fields || (payload !== undefined && (!payload || typeof payload !== 'object' || Array.isArray(payload))) ||
                Object.keys(payload ?? {}).some(key => !fields.includes(key))) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Rust sidecar returned invalid task acknowledgement fields'));
                return;
            }
        }
        if (correlatedRequest?.taskId && envelope.response?.type === 'agent_action' && !this.isBrowserActionPayload(envelope.response.payload)) {
            clearTimeout(correlatedRequest.timeout);
            this.pending.delete(envelope.request_id);
            correlatedRequest.reject(new Error('Rust sidecar returned an invalid browser action contract or effect expectation'));
            return;
        }
        if (correlatedRequest?.taskId && envelope.response && AGENT_RESPONSE_FIELDS[envelope.response.type]?.includes('state') &&
            !this.isTaskState(envelope.response.payload?.state, correlatedRequest.taskId)) {
            clearTimeout(correlatedRequest.timeout);
            this.pending.delete(envelope.request_id);
            correlatedRequest.reject(new Error('Rust sidecar returned an invalid task-state acknowledgement'));
            return;
        }
        if (correlatedRequest?.taskId && envelope.response) {
            try {
                this.validateTaskReplySemantics(envelope.response, correlatedRequest);
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid task reply'));
                return;
            }
        }
        if (correlatedRequest?.planningRequestId && correlatedRequest.taskId && envelope.response && envelope.response.type !== 'agent_rejected' &&
            (envelope.response.type !== 'agent_planning_reconciled' || !this.isPlanningReconciliation(envelope.response.payload, correlatedRequest.taskId, correlatedRequest.planningRequestId))) {
            clearTimeout(correlatedRequest.timeout);
            this.pending.delete(envelope.request_id);
            correlatedRequest.reject(new Error('Invalid undelivered planning reconciliation'));
            return;
        }
        if (correlatedRequest?.taskId && correlatedRequest.assessmentExpectation && envelope.response && envelope.response.type !== 'agent_rejected') {
            try {
                this.validateAssessmentReply(envelope.response, correlatedRequest.taskId, correlatedRequest.assessmentExpectation);
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid assessment reply'));
                return;
            }
        }
        if (correlatedRequest?.recoveryAdmission && envelope.response?.type === 'agent_recovery_admitted') {
            try {
                (0, operational_recovery_2.validateRecoveryAdmissionReply)(envelope.response.payload.receipt, envelope.response.payload.state, correlatedRequest.taskId, correlatedRequest.recoveryAdmission);
                const current = this.taskContexts.get(correlatedRequest.taskId), prior = correlatedRequest.acknowledgement?.known;
                if (this.taskOwnerTokens.get(correlatedRequest.taskId) !== correlatedRequest.recoveryAdmissionOwner ||
                    (prior ? !current || !(0, operational_checkpoint_1.sameCheckpointScope)((0, operational_checkpoint_1.checkpointScope)(prior), (0, operational_checkpoint_1.checkpointScope)(current)) || current.action_id !== prior.action_id || current.action_generation !== prior.action_generation : current !== undefined))
                    throw new Error('Recovery admission reply arrived after the cached owner changed');
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid recovery admission'));
                return;
            }
        }
        let nextTaskContext;
        if (correlatedRequest?.acknowledgement && envelope.response && !['agent_rejected', 'agent_state_not_found'].includes(envelope.response.type)) {
            try {
                nextTaskContext = (0, task_acknowledgement_1.validateTaskAcknowledgement)(envelope.task_acknowledgement, correlatedRequest.acknowledgement, envelope.response, this.taskContexts.get(correlatedRequest.acknowledgement.taskId));
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid operation acknowledgement'));
                return;
            }
        }
        if (correlatedRequest?.recoveryAbandon) {
            try {
                const attempt = this.recoveryAttempt(correlatedRequest.recoveryAbandon), p = envelope.response?.payload;
                if (attempt.phase !== 'abandoning' || envelope.response?.type !== 'operational_recovery_abandoned' || !p || Object.keys(p).length !== 1 ||
                    envelope.task_acknowledgement != null || envelope.recovery_context != null || (envelope.events ?? []).length)
                    throw new Error('Invalid recovery attempt retirement envelope');
                this.validateAttemptRetirement(attempt, p.receipt);
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid recovery attempt retirement'));
                return;
            }
        }
        if (correlatedRequest?.recoveredDeliveryRelease) {
            try {
                const proof = correlatedRequest.recoveredDeliveryRelease, p = envelope.response?.payload;
                if (envelope.response?.type !== 'operational_recovery_delivery_released' || !p || Object.keys(p).length !== 1 || !this.deliveryReleaseIsCurrent(proof) ||
                    envelope.task_acknowledgement !== undefined && envelope.task_acknowledgement !== null || envelope.recovery_context !== undefined && envelope.recovery_context !== null || (envelope.events ?? []).length)
                    throw new Error('Invalid completed recovery owner release acknowledgement');
                (0, operational_checkpoint_1.validateRecoveryDeliveryRelease)(p.release, proof);
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid completed recovery owner release'));
                return;
            }
        }
        if (correlatedRequest?.recoveryRelease) {
            const expected = correlatedRequest.recoveryRelease, p = envelope.response?.payload;
            if (envelope.response?.type !== 'operational_recovery_released' || !this.gatedReleaseIsCurrent(expected.receipt) || !p || Object.keys(p).length !== 3 || p.task_id !== expected.taskId || p.released !== true || !(0, operational_recovery_2.isRecoveryObservationBinding)(p.binding) || !(0, operational_recovery_assessment_1.sameRecoveryBinding)(p.binding, expected.binding) || envelope.task_acknowledgement !== undefined && envelope.task_acknowledgement !== null || envelope.recovery_context !== undefined && envelope.recovery_context !== null || (envelope.events ?? []).length) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(new Error('Invalid recovery owner release acknowledgement'));
                return;
            }
        }
        let nextRecoveryContext;
        if (correlatedRequest?.recoveryContext && nextTaskContext) {
            try {
                nextRecoveryContext = (0, recovery_context_1.validateRecoveryContext)(envelope.recovery_context, nextTaskContext, envelope.response?.payload?.state, this.recoveryContexts.get(nextTaskContext.task_id), correlatedRequest.recoveryCounters === true, correlatedRequest.recoveryDiagnostics === true);
                const recoveryBudget = correlatedRequest.recoveryFinalization?.receipt.budget ?? correlatedRequest.recoveryEffect?.receipt.budget ?? correlatedRequest.recoveryInspection?.receipt.budget ?? correlatedRequest.recoveryGoal?.receipt.budget ?? correlatedRequest.recoveryObservation?.receipt.budget ?? correlatedRequest.recoveryAdmission?.expected_budget;
                if (recoveryBudget && (nextRecoveryContext.action_budget_used !== recoveryBudget.action_used || nextRecoveryContext.action_budget_limit !== recoveryBudget.action_limit || nextRecoveryContext.requires_independent_recovery !== (correlatedRequest.recoveryFinalization?.phase === 'commit' ? false : true))) {
                    throw new Error('Recovery metadata altered its preserved budget or independent-reconciliation requirement');
                }
                const priorRecovery = (correlatedRequest.recoveryObservation || correlatedRequest.recoveryGoal || correlatedRequest.recoveryEffect || correlatedRequest.recoveryInspection || correlatedRequest.recoveryFinalization) ? this.recoveryContexts.get(nextTaskContext.task_id) : undefined;
                if (priorRecovery && (nextRecoveryContext.recovery_round !== priorRecovery.recovery_round ||
                    Object.keys(priorRecovery.total_inference).some(key => nextRecoveryContext.total_inference[key] !== priorRecovery.total_inference[key]))) {
                    throw new Error('Recovery observation changed planning counters without inference');
                }
                if (correlatedRequest.terminalContinuation && (nextRecoveryContext.action_budget_used !== correlatedRequest.terminalContinuation.budget.used ||
                    nextRecoveryContext.action_budget_limit !== correlatedRequest.terminalContinuation.budget.limit))
                    throw new Error('Terminal continuation altered the execution budget');
            }
            catch (error) {
                clearTimeout(correlatedRequest.timeout);
                this.pending.delete(envelope.request_id);
                correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid recovery context'));
                return;
            }
        }
        if (Array.isArray(envelope.events) && !this.protocolFault) {
            let nextSequence = this.lastEventSequence;
            for (const event of envelope.events) {
                if (!event || typeof event !== 'object' || Array.isArray(event) ||
                    Object.keys(event).some(key => !['protocol_version', 'event_sequence', 'event'].includes(key)) ||
                    event.protocol_version !== exports.AGENT_PROTOCOL_VERSION ||
                    !Number.isSafeInteger(event.event_sequence) || event.event_sequence <= nextSequence ||
                    !event.event || typeof event.event !== 'object' || Array.isArray(event.event) ||
                    Object.keys(event.event).some(key => !['type', 'payload'].includes(key)) ||
                    !['lifecycle', 'agent_task_state'].includes(event.event.type) ||
                    !event.event.payload || typeof event.event.payload !== 'object' || Array.isArray(event.event.payload) ||
                    (event.event.type === 'lifecycle' && (!['warming', 'ready', 'error'].includes(event.event.payload.state) ||
                        Object.keys(event.event.payload).some(key => key !== 'state'))) ||
                    (event.event.type === 'agent_task_state' && (Object.keys(event.event.payload).some(key => !['task_id', 'profile_id', 'tab_id', 'objective_revision', 'observation_generation', 'status', 'step_count', 'suspension_reason'].includes(key)) ||
                        ['task_id', 'profile_id', 'tab_id'].some(key => typeof event.event.payload[key] !== 'string' || !event.event.payload[key].trim()) ||
                        !Number.isSafeInteger(event.event.payload.objective_revision) || event.event.payload.objective_revision < 1 ||
                        !Number.isSafeInteger(event.event.payload.observation_generation) || event.event.payload.observation_generation < 0 ||
                        !this.isAgentState({ task_id: event.event.payload.task_id, status: event.event.payload.status,
                            step_count: event.event.payload.step_count, active_url: '', last_action: null, error_message: null,
                            suspension_reason: event.event.payload.suspension_reason }) ||
                        (correlatedRequest?.taskId && event.event.payload.task_id !== correlatedRequest.taskId) ||
                        (nextTaskContext && (event.event.payload.profile_id !== nextTaskContext.profile_id ||
                            event.event.payload.tab_id !== nextTaskContext.tab_id || event.event.payload.objective_revision !== nextTaskContext.objective_revision ||
                            event.event.payload.observation_generation !== nextTaskContext.observation_generation))))) {
                    this.protocolFailure(new Error('Sidecar emitted an invalid event envelope'));
                    return;
                }
                nextSequence = event.event_sequence;
            }
            if (envelope.events.some((event) => event.event.type === 'lifecycle' && event.event.payload.state === 'error')) {
                this.protocolFailure(new Error('Rust sidecar reported an unavailable lifecycle'));
                return;
            }
            this.lastEventSequence = nextSequence;
            for (const event of envelope.events) {
                if (event.event.type === 'lifecycle') {
                    this.setStatus({ ...this.currentStatus, state: event.event.payload.state });
                }
            }
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && envelope.response.payload.route !== 'existing_task')
            this.taskOwnerTokens.set(nextTaskContext.task_id, Symbol());
        if (nextTaskContext && ['agent_cancel', 'agent_update_objective', 'agent_observe', 'agent_transition_tab', 'agent_start', 'agent_recovery_admit'].includes(correlatedRequest?.operation ?? '')) {
            this.recoveredCompletionReceipts.delete(nextTaskContext.task_id);
            if (correlatedRequest?.operation === 'agent_cancel' || correlatedRequest?.operation === 'agent_start' && envelope.response.payload.route !== 'existing_task')
                this.recoveredTaskWindows.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.recoveryAdmission) {
            const id = nextTaskContext.task_id;
            this.recoveryFinalizationReceipts.delete(id);
            this.recoveryDeliveryCommits.delete(id);
            this.recoveredDeliveryReleases.delete(id);
            this.nativeObservationContexts.delete(id);
            this.nativeTabTransitions.delete(id);
            this.terminalStages.delete(id);
            this.interruptedPlanning.delete(id);
            for (const [key, witness] of this.beforeFrameWitnesses)
                if (witness.task_id === id)
                    this.beforeFrameWitnesses.delete(key);
            this.taskOwnerTokens.set(id, Symbol());
            const attempt = this.recoveryAttempts.get(id);
            if (attempt && attempt.phase === 'active' && (0, operational_recovery_1.sameRecoveryAdmission)(attempt.admission, correlatedRequest.recoveryAdmission))
                attempt.owner = this.taskOwnerTokens.get(id);
            this.recoveryAdmissions.set(id, structuredClone(envelope.response.payload.receipt));
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && correlatedRequest.taskStorageExpectation?.completionWindow)
            this.ordinaryTaskWindows.set(nextTaskContext.task_id, { profileId: nextTaskContext.profile_id, windowId: correlatedRequest.taskStorageExpectation.completionWindow });
        if (nextTaskContext && correlatedRequest?.operation === 'agent_cancel')
            this.ordinaryTaskWindows.delete(nextTaskContext.task_id);
        if (nextTaskContext && ['Failed', 'Cancelled'].includes(String(envelope.response.payload?.state?.status))) {
            this.ordinaryTaskWindows.delete(nextTaskContext.task_id);
            this.recoveredCompletionReceipts.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.recoveryAdmission)
            this.recoveredTaskWindows.set(nextTaskContext.task_id, { profileId: correlatedRequest.recoveryAdmission.profile_id, windowId: correlatedRequest.recoveryAdmission.target.window_id, minimumRevision: envelope.response.payload.receipt.claimed_revision, recordSha256: envelope.response.payload.receipt.claimed_sha256 });
        if (nextTaskContext && correlatedRequest?.checkpointExpectation && envelope.response.payload.result?.phase === 'committed') {
            const lineage = this.recoveredTaskWindows.get(nextTaskContext.task_id), receipt = envelope.response.payload.result;
            if (lineage) {
                lineage.minimumRevision = receipt.revision;
                lineage.recordSha256 = receipt.record_sha256;
            }
        }
        if (nextTaskContext && correlatedRequest?.recoveryFinalization?.phase === 'commit' && correlatedRequest.recoveryFinalization.selection.goal_status === 'complete') {
            const receipt = structuredClone(envelope.response.payload.result);
            this.recoveredCompletionReceipts.set(nextTaskContext.task_id, { receipt, proof: { window_id: correlatedRequest.recoveryFinalization.receipt.source.target.window_id, scope: structuredClone(receipt.scope), revision: receipt.revision, record_sha256: receipt.record_sha256 } });
        }
        if (nextTaskContext && correlatedRequest?.checkpointExpectation && envelope.response.type === 'agent_checkpoint_result' && envelope.response.payload.recovered_delivery) {
            this.recoveredCompletionReceipts.set(nextTaskContext.task_id, { proof: structuredClone(envelope.response.payload.recovered_delivery), receipt: structuredClone(envelope.response.payload.result) });
        }
        if (nextTaskContext && correlatedRequest?.recoveryFinalization?.phase === 'commit') {
            this.recoveryFinalizationReceipts.set(nextTaskContext.task_id, structuredClone(correlatedRequest.recoveryFinalization.receipt));
            this.recoveryAdmissions.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.recoveryAdmission)
            this.taskStorageScopes.set(nextTaskContext.task_id, { kind: 'normal', profile_id: correlatedRequest.recoveryAdmission.profile_id });
        if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && envelope.response.type === 'agent_started' && envelope.response.payload.route !== 'existing_task')
            this.terminalStages.delete(nextTaskContext.task_id);
        if (nextTaskContext && correlatedRequest?.operation === 'agent_resume' && envelope.response.type === 'agent_resumed') {
            if (correlatedRequest.terminalContinuation) {
                this.terminalStages.set(nextTaskContext.task_id, { stage: 'awaiting_observation' });
                this.nativeObservationContexts.delete(nextTaskContext.task_id);
                this.nativeTabTransitions.delete(nextTaskContext.task_id);
                for (const [key, witness] of this.beforeFrameWitnesses)
                    if (witness.task_id === nextTaskContext.task_id)
                        this.beforeFrameWitnesses.delete(key);
            }
            else
                this.terminalStages.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_observe' && envelope.response.type === 'agent_observed' && this.terminalStages.get(nextTaskContext.task_id)?.stage === 'awaiting_observation')
            this.terminalStages.delete(nextTaskContext.task_id);
        if (nextTaskContext && correlatedRequest?.operation === 'agent_cancel')
            this.terminalStages.set(nextTaskContext.task_id, { stage: 'cancelled' });
        if (nextTaskContext && correlatedRequest?.operation === 'agent_record_window_close' && envelope.response.type === 'agent_window_close_recorded') {
            const e = correlatedRequest.terminalCloseExpectation;
            this.terminalStages.set(nextTaskContext.task_id, { stage: e.stage, evidenceSha256: e.evidenceSha256 });
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_assess_window_close' && envelope.response.type === 'agent_window_close_assessed') {
            const e = correlatedRequest.terminalAssessmentExpectation;
            this.terminalStages.set(nextTaskContext.task_id, { stage: e.stage, evidenceSha256: e.evidenceSha256, assessmentSha256: e.assessmentSha256 });
            this.nativeObservationContexts.delete(nextTaskContext.task_id);
            this.nativeTabTransitions.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_observe') {
            const native = correlatedRequest.observationExpectation?.native;
            if (native)
                this.nativeObservationContexts.set(nextTaskContext.task_id, { ...native, generation: nextTaskContext.observation_generation });
            else
                this.nativeObservationContexts.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && ['agent_cancel', 'agent_update_objective', 'agent_transition_tab'].includes(correlatedRequest?.operation ?? ''))
            this.nativeObservationContexts.delete(nextTaskContext.task_id);
        if (nextTaskContext && ['agent_cancel', 'agent_update_objective', 'agent_observe', 'agent_transition_tab', 'agent_start', 'agent_recovery_admit'].includes(correlatedRequest?.operation ?? '')) {
            this.recoveryFinalizationReceipts.delete(nextTaskContext.task_id);
            this.recoveryDeliveryCommits.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && ['Completed', 'Failed', 'Cancelled'].includes(envelope.response?.payload?.state?.status)) {
            this.nativeObservationContexts.delete(nextTaskContext.task_id);
            this.nativeTabTransitions.delete(nextTaskContext.task_id);
            this.recoveryAdmissions.delete(nextTaskContext.task_id);
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_transition_tab')
            this.nativeTabTransitions.set(nextTaskContext.task_id, structuredClone(envelope.response.payload));
        if (nextTaskContext && (['agent_cancel', 'agent_update_objective'].includes(correlatedRequest?.operation ?? '') ||
            (envelope.response?.type === 'agent_action' && envelope.response.payload.action.action_type !== 'finish')))
            this.nativeTabTransitions.delete(nextTaskContext.task_id);
        if (nextTaskContext && (correlatedRequest?.acknowledgement?.operation !== 'agent_get_state' || this.taskContexts.has(nextTaskContext.task_id))) {
            this.taskContexts.set(nextTaskContext.task_id, nextTaskContext);
            if (nextRecoveryContext)
                this.recoveryContexts.set(nextTaskContext.task_id, nextRecoveryContext);
        }
        if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && correlatedRequest.taskStorageExpectation?.storage)
            this.taskStorageScopes.set(nextTaskContext.task_id, structuredClone(correlatedRequest.taskStorageExpectation.storage));
        if (correlatedRequest?.checkpointExpectation && envelope.response?.type === 'agent_checkpoint_result')
            this.taskStorageScopes.set(correlatedRequest.checkpointExpectation.scope.task_id, structuredClone(correlatedRequest.checkpointExpectation.storage));
        if (correlatedRequest?.storageRelease && envelope.response?.type === 'operational_storage_released')
            this.forgetReleasedStorage(correlatedRequest.storageRelease);
        if (envelope.request_id) {
            const pending = this.pending.get(envelope.request_id);
            if (!pending)
                return;
            clearTimeout(pending.timeout);
            this.pending.delete(envelope.request_id);
            if (envelope.error)
                pending.reject(new Error(`${envelope.error.code}: ${envelope.error.message}`));
            else
                pending.resolve(envelope.response);
        }
    }
    startHeartbeat() {
        this.stopHeartbeat();
        this.missedHeartbeats = 0;
        this.heartbeatTimer = setInterval(() => { void this.heartbeat(); }, HEARTBEAT_INTERVAL_MS);
        this.heartbeatTimer.unref?.();
    }
    stopHeartbeat() {
        if (this.heartbeatTimer)
            clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = undefined;
        this.heartbeatInFlight = false;
    }
    async heartbeat() {
        // Inference/model loading already has its own bounded request. Do not queue
        // a ping behind it and mistake a slow model for a dead sidecar.
        if (this.heartbeatInFlight || this.pending.size > 0 || !this.child || this.child.killed)
            return;
        this.heartbeatInFlight = true;
        try {
            const response = await this.request('ping', undefined, HEARTBEAT_TIMEOUT_MS);
            if (response?.type !== 'pong')
                throw new Error('Sidecar returned an invalid heartbeat response');
            this.missedHeartbeats = 0;
            if (this.currentStatus.state === 'error') {
                this.setStatus({ ...this.currentStatus, state: 'ready', lastHeartbeatAt: Date.now(), error: undefined });
            }
            else if (this.currentStatus.state === 'ready') {
                this.setStatus({ ...this.currentStatus, lastHeartbeatAt: Date.now() });
            }
        }
        catch (error) {
            this.missedHeartbeats += 1;
            if (this.missedHeartbeats >= MAX_MISSED_HEARTBEATS && this.currentStatus.state !== 'stopping') {
                this.setStatus({
                    ...this.currentStatus,
                    state: 'error',
                    error: `Rust sidecar missed ${this.missedHeartbeats} heartbeats: ${error instanceof Error ? error.message : String(error)}`,
                });
            }
        }
        finally {
            this.heartbeatInFlight = false;
        }
    }
    consumeOutput(chunk) {
        let frameStart = 0;
        for (let index = 0; index < chunk.length; index += 1) {
            if (this.droppingOversizedFrame) {
                if (chunk[index] === 0x0a) {
                    this.droppingOversizedFrame = false;
                    frameStart = index + 1;
                }
                continue;
            }
            if (chunk[index] !== 0x0a)
                continue;
            const frame = Buffer.concat([this.outputBuffer, chunk.subarray(frameStart, index)]);
            this.outputBuffer = Buffer.alloc(0);
            frameStart = index + 1;
            if (frame.length > MAX_PROTOCOL_LINE_BYTES) {
                this.protocolFailure(new Error('Sidecar response exceeds protocol limit'));
            }
            else {
                this.receiveLine(frame.toString('utf8'));
            }
        }
        if (this.droppingOversizedFrame)
            return;
        const tail = chunk.subarray(frameStart);
        if (this.outputBuffer.length + tail.length > MAX_PROTOCOL_LINE_BYTES) {
            this.outputBuffer = Buffer.alloc(0);
            this.droppingOversizedFrame = true;
            this.protocolFailure(new Error('Sidecar response exceeds protocol limit'));
            return;
        }
        if (tail.length > 0)
            this.outputBuffer = Buffer.concat([this.outputBuffer, tail]);
    }
    protocolFailure(error) {
        this.protocolFault = true;
        this.stopHeartbeat();
        this.fail(error);
        this.setStatus({ state: 'error', error: error.message, capabilities: [] });
    }
    fail(error) {
        for (const [id, pending] of this.pending) {
            clearTimeout(pending.timeout);
            pending.reject(error);
            this.pending.delete(id);
        }
    }
    setStatus(status) {
        if (['starting', 'stopping', 'stopped', 'error'].includes(status.state)) {
            this.beforeFrameWitnesses.clear();
            this.modelCapabilityCache.clear();
            this.taskContexts.clear();
            this.taskOwnerTokens.clear();
            this.recoveryAttempts.clear();
            this.recoveryInputCatalogs.clear();
            this.recoveryInputCatalogEpoch++;
            this.taskStorageScopes.clear();
            this.recoveryAdmissions.clear();
            this.recoveryFinalizationReceipts.clear();
            this.recoveryDeliveryCommits.clear();
            this.recoveredTaskWindows.clear();
            this.ordinaryTaskWindows.clear();
            this.recoveredCompletionReceipts.clear();
            this.recoveredDeliveryReleases.clear();
            this.terminalStages.clear();
            this.nativeTabTransitions.clear();
            this.nativeObservationContexts.clear();
            this.recoveryContexts.clear();
            this.interruptedPlanning.clear();
        }
        this.currentStatus = status;
        this.options.onStatus?.(this.status);
    }
}
exports.RustSidecarClient = RustSidecarClient;
//# sourceMappingURL=rust_sidecar_client.js.map