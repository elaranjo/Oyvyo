import type { AttachmentDestination, AttachmentCapability, AttachmentMode, AttachmentPart, AttachmentEgressGrant } from '../attachments/contracts';
import { TYPED_EFFECT_CAPABILITY, validateBoundEffectExpectation, type BoundEffectExpectation } from './typed_effect_expectation';
import { CONTROL_FACTS_CAPABILITY, validateControlFacts } from './agent_control_facts';
import { observePlanningActivity, type PlanningActivity } from './planning_activity';
import { completionAnswerWire, type CompletionAnswer } from './completion_answer';
import { parseRecoveryInputCatalog, recoveryReentryMatchesCatalog, type RecoveryInputCatalog } from './operational_recovery_inputs';
import { modelAbortError } from '../ai/model_abort';
import type { ModelProvider } from '../ai/model_client';
import { ProfileStoreWriteOutcomeUnknownError } from '../profiles/profile_store_outcome';
import { recoveryReentryMatchesObjective, type RecoveryReentryReferences, sameRecoveryAdmission, validateRecoveryAbandonReceipt, type RecoveryAttemptHandle, type RecoveryAbandonReceipt } from './operational_recovery';
import { validateRecoveryAssessmentContext, isRecoveryFinalizationSelection, type RecoveryFinalizationSelection, isRecoveryEffectBinding, recoveryEffectDigest, sameRecoveryBinding, type RecoveryAssessmentContext, type RecoveryEffectBinding } from './operational_recovery_assessment';
import { isRecoveryProfile, parseOperationalRecoveryCatalog, isRecoveryAdmissionRequest, isRecoveryReentryReferences, validateRecoveryAdmissionReply, isRecoveryObservationBinding, type RecoveryObservationBinding, type RecoveryAdmissionRequest, type RecoveryAdmissionReceipt, type OperationalRecoveryEntry, type OperationalRecoveryCatalog } from './operational_recovery';
import { isTerminalTaskContinuation, isTerminalBindingReceipt, type TerminalTaskContinuation, type TerminalBindingReceipt } from '../tools/terminal_task_continuation';
import { isTerminalWindowAssessment, terminalWindowAssessmentDigest, type TerminalWindowAssessment, type TerminalWindowDecision } from '../tools/terminal_window_assessment';
import { isTerminalWindowCloseEvidence, terminalWindowCloseDigest, type TerminalWindowCloseEvidence } from '../tools/terminal_window_close';
import { isNativeToolObservation, nativeToolObservationDigest, type NativeToolObservation } from '../tools/native_tool_observation';
import { AgentSidecarRejectedError, safeAgentFailure } from '../security/agent_failure';
import { checkpointExpectation, checkpointScope, isCheckpointStorage, sameCheckpointStorage, sameCheckpointScope, validateCheckpointReply, minimizeCheckpointText, isRecoveryDeliverySelection, sameRecoveryDeliverySelection, validateRecoveryDeliveryRelease,
  type RecoveryDeliverySelection, type RecoveryDeliveryRelease, type CheckpointRequest, type CheckpointExpectation, type CheckpointStorage, type CheckpointText, type CommittedCheckpoint } from './operational_checkpoint';
import { BROWSER_TOOL_IDS, isBrowserToolProposal, isBrowserToolScope, browserToolCommandDigest, browserToolPolicy, isBrowserToolReview,
  isBrowserTabTransitionReceipt, type BrowserTabTransitionReceipt, type BrowserTabTransitionExpectation,
  isBrowserToolDispatchReceipt, type BrowserToolScope, type BrowserToolDispatchExpectation, type BrowserToolDispatchReceipt, isBrowserToolPlanningContext, browserToolActionCommand, admitBrowserToolProposal, type BrowserToolPlanningContext, type BrowserToolProposal, type BrowserToolId, type BrowserToolReview, type BrowserToolReviewExpectation } from '../tools/browser_task_contracts';
import { validateBeforeFrameWitness, type BeforeFrameWitness } from './before_frame_witness';
import { inspectAndFingerprintCapturePng } from './capture_png';
import { validateObservationWindow } from './agent_observation_window';
import { validateTargetIdentities } from './agent_target_identity';
import { validatePageContent, type PageContentEvidence } from './agent_page_content';
import { validateRecoveryContext, type SidecarRecoveryContext } from './recovery_context';
import { validateTaskAcknowledgement, type TaskAcknowledgement, type TaskAcknowledgementExpectation } from './task_acknowledgement';
import { parseNextRequirement, type TaskNextRequirement } from './goal_reconciliation';
import { createHash, randomUUID } from 'crypto';
import type { AgentDataPolicy } from '../security/agent_data_policy';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';

function recoveryGoalDigest(a: Record<string, any>): string {
  const next = a.next_requirement;
  const canonical = { task_id:a.task_id, objective_revision:a.objective_revision, action_id:a.action_id ?? null,
    generation:a.generation, observation_fingerprint:a.observation_fingerprint, completed:a.completed, status:a.status ?? null,
    reconciliation_version:a.reconciliation_version ?? null, next_requirement:next ? { kind:next.kind, missing_delivery:next.missing_delivery, next_step:next.next_step, ...(next.read ? { read:next.read } : {}) } : null,
    assessor:a.assessor, evidence:a.evidence.map((e:any) => ({ generation:e.generation, source:e.source, fingerprint:e.fingerprint })), quote:a.quote ?? null, explanation:a.explanation,
    ...(a.answer ? { answer: { schema_version:a.answer.schema_version, text:a.answer.text } } : {}) };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export const AGENT_PROTOCOL_VERSION = 2;
const MAX_PROTOCOL_LINE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
const MODEL_LOAD_TIMEOUT_MS = 180_000;
const INFERENCE_TIMEOUT_MS = 90_000;
const MAX_PENDING_REQUESTS = 32;
// Native planning may use Qwen for retries/review, including when an external
// planner was supplied. Guard the public transport as well as model APIs.
const VERIFIED_LOCAL_MODEL_OPERATIONS = new Set(['model_load', 'model_chat', 'vision_analyze', 'agent_next_action']);
const CREDENTIALLED_PROVIDER_OPERATIONS = new Set(['macro_plan', 'attachment_read', 'attachment_probe', 'provider_model_capabilities', 'provider_vision_assessment', 'provider_list_models']);
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TIMEOUT_MS = 3_000;
const MAX_MISSED_HEARTBEATS = 2;
const RESTART_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const;

const AGENT_RESPONSE_FIELDS: Record<string, readonly string[]> = {
  agent_recovery_finalization: ['selection','result','state'],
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
  agent_action: ['visual_comparison_hint', 'typed_expectation', 'action', 'expected_outcome', 'objective_revision', 'profile_id', 'tab_id', 'generation', 'page_origin', 'observed_at_ms', 'observation_fingerprint', 'latency_ms', 'risk', 'permission'],
  agent_permission_resolved: ['authorized', 'state', 'reason'], agent_action_discarded: ['state'],
  agent_action_result_accepted: ['state'], agent_effect_assessment_accepted: ['correlation', 'state'],
  agent_completion_assessed: ['correlation', 'completed', 'status', 'state'],
  agent_help_required: ['message', 'dependency', 'state'], agent_suspended: ['state'],
  agent_resumed: ['state', 'objective_revision', 'observation_generation', 'terminal_binding'], agent_rejected: ['code', 'message'],
};

// A known response is not necessarily a response to the requested operation.
// Check this before accepting ACKs, recovery metadata or attached events.
const AGENT_OPERATION_RESPONSES: Record<string, readonly string[]> = {
  agent_recovery_admit: ['agent_recovery_admitted'],
  agent_checkpoint: ['agent_checkpoint_result','agent_recovery_finalization'],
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

export type SidecarState = 'stopped' | 'starting' | 'warming' | 'ready' | 'error' | 'stopping';

export interface SidecarStatus {
  state: SidecarState;
  error?: string;
  capabilities: string[];
  buildVersion?: string;
  lastHeartbeatAt?: number;
}

export interface SidecarResourceDiagnostics {
  state: SidecarState;
  pendingRequestCount: number;
  pendingTaskRequestCount: number;
  activeProviderRequestCount: number;
}

interface TerminalCloseExpectation {
  scope: BrowserToolScope; actionId: string; commandSha256: string; evidenceSha256: string; stage: 'prepared' | 'observed'; closed: boolean;
}
export interface TerminalWindowCloseReceipt {
  schema_version: 1; scope: BrowserToolScope; action_id: string; command_sha256: string; evidence_sha256: string;
  stage: 'prepared' | 'observed'; closed: boolean; state: SidecarAgentState;
}
interface TerminalAssessmentExpectation {
  scope: BrowserToolScope; actionId: string; commandSha256: string; evidenceSha256: string; assessmentSha256: string;
  stage: 'effect' | 'goal'; effect: string | null; impact: string | null; status: string | null; operationalStatus: 'succeeded' | 'unknown';
}
export interface TerminalWindowAssessmentReceipt {
  schema_version: 1; scope: BrowserToolScope; action_id: string; command_sha256: string; evidence_sha256: string; assessment_sha256: string;
  stage: 'effect' | 'goal'; effect: string | null; impact: string | null; status: 'complete' | 'pending' | 'uncertain' | null; operational_status: 'succeeded' | 'unknown'; state: SidecarAgentState;
}
interface RecoveryAttempt {
  handle: RecoveryAttemptHandle;
  admission: RecoveryAdmissionRequest;
  connection: ChildProcessWithoutNullStreams;
  owner?: symbol;
  phase: 'active' | 'abandoning' | 'abandoned';
  cleanup?: Promise<RecoveryAbandonReceipt>;
  receipt?: RecoveryAbandonReceipt;
}
interface PendingRequest {
  localModelInterruption?: Error;
  localLoadModelId?: string;
  cancelTarget?: string;
  recoveryAbandon?: RecoveryAttemptHandle;
  recoveryAdmissionOwner?:symbol;
  recoveredDeliveryRelease?: RecoveryDeliverySelection;
  recoveredCompletionWindow?: string;
  recoveryDelivery?: RecoveryDeliverySelection;
  recoveryAdmission?: RecoveryAdmissionRequest;
  recoveryObservation?: { binding: RecoveryObservationBinding; receipt: RecoveryAdmissionReceipt };
  recoveryRelease?: { taskId:string;binding:RecoveryObservationBinding;receipt:RecoveryAdmissionReceipt };
  recoveryFinalization?: { selection:RecoveryFinalizationSelection;receipt:RecoveryAdmissionReceipt;phase:'prepare'|'commit' };
  recoveryInspection?: { binding:RecoveryObservationBinding; receipt:RecoveryAdmissionReceipt; known:TaskAcknowledgement };
  recoveryEffect?: { recovery:RecoveryEffectBinding; receipt:RecoveryAdmissionReceipt; generation:number; fingerprint:string; digest:string; impact:string };
  recoveryGoal?: { binding: RecoveryObservationBinding; receipt: RecoveryAdmissionReceipt; generation: number; fingerprint: string; digest: string; status: string };
  storageRelease?: CheckpointStorage;
  expectsSuspension?: boolean;
  taskStorageExpectation?: { storage?: CheckpointStorage; completionWindow?:string; typedWindow?:string };
  checkpointExpectation?: CheckpointExpectation;
  terminalContinuation?: { packet: TerminalTaskContinuation; budget: { used: number; limit: number } };
  terminalAssessmentExpectation?: TerminalAssessmentExpectation;
  terminalCloseExpectation?: TerminalCloseExpectation;
  nativeToolExpectation?: BrowserToolReviewExpectation;
  nativeToolContext?: BrowserToolPlanningContext;
  nativeDispatchExpectation?: BrowserToolDispatchExpectation;
  nativeTabTransitionExpectation?: BrowserTabTransitionExpectation;
  operation: string;
  assessmentExpectation?: AssessmentReplyExpectation;
  capabilityExpectation?: { provider: string; model: string; profileId: string; revision: string; fingerprint: string };
  permissionApproved?: boolean;
  consentSuspended?: boolean;
  observationExpectation?: { generation: number | undefined; nodeCount: number; native?: { fingerprint: string; actionId: string; beforeGeneration: number; revision: number } };

  acknowledgement?: TaskAcknowledgementExpectation;
  recoveryContext?: boolean;
  recoveryCounters?: boolean;
  recoveryDiagnostics?: boolean;
  taskId?: string;
  planningRequestId?: string;
  onResponseBytes?: (bytes: number) => void;
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

interface AssessmentReplyExpectation {
  kind: 'effect' | 'completion';
  correlation: Record<string, unknown>;
  completed?: unknown;
  status?: unknown;
}

// Retain correlation primitives only, never page text, quotes or images.
function assessmentReplyExpectation(operation: string, wire?: Record<string, unknown>): AssessmentReplyExpectation | undefined {
  if (!['agent_effect_assessment', 'agent_completion_assessment'].includes(operation)) return undefined;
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

export type ProviderMetricPurpose = 'intent' | 'intent_repair' | 'intent_triage' | 'history' | 'page_answer' | 'conversation' | 'task_reasoning' | 'task_effect' | 'task_completion' | 'task_completion_repair' | 'task_review_intent' | 'task_review' | 'task_visual_triage' | 'task_visual_assessment' | 'task_visual_reading' | 'task_visual_review';
export type PlanningMetricPhase = 'local_planning' | 'external_planning' | 'local_assistance_review' | 'external_assistance_review';
export type ProviderTransportOutcome = 'ok' | 'error' | 'format_rejected' | 'http_error' | 'timeout' | 'cancelled' | 'other';
export type QueueMetricStage = 'inbox' | 'provider_worker';
export type VisualProbeOutcome = 'matched' | 'invalid_format' | 'invalid_shape' | 'nonce_mismatch' | 'visual_mismatch';
const PROVIDER_METRIC_PURPOSES = new Set<ProviderMetricPurpose>(['intent', 'intent_repair', 'intent_triage', 'history', 'page_answer', 'conversation', 'task_reasoning', 'task_effect', 'task_completion', 'task_completion_repair', 'task_review_intent', 'task_review', 'task_visual_triage', 'task_visual_assessment', 'task_visual_reading', 'task_visual_review']);

export interface SidecarClientOptions {
  executablePath: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
  spawnProcess?: typeof spawn;
  onStatus?: (status: SidecarStatus) => void;
  onProviderTransportMetrics?: (metric: { durationMs: number; outcome: ProviderTransportOutcome; requestSequence?: number; requestBodyBytes?: number; responseBodyBytes?: number; imageCount?: number; imageBase64Bytes?: number; visualCaptureId?: string; visualCapturePresent?: boolean; visualPayloadMatchesFrame?: boolean; visualRequestStage?: 'primary_assessment' | 'independent_visual_reading' | 'independent_completion_review'; providerHttpTimeoutMs?: number; temperatureMilli?: number; maxOutputTokens?: number; planningPhase?: PlanningMetricPhase }) => void;
  onVisualAssessmentPhaseMetrics?: (metric: { requestSequence?: number; phase: 'authorization' | 'witness_prepare' | 'capability_verify' | 'provider_dispatch' | 'provider_validation' | 'image_context_validation' | 'provider_client_init' | 'provider_payload_build' | 'provider_request_build' | 'http_transport' | 'http_send'; outcome: 'started' | 'ok' | 'failed' }) => void;
  onVisualProbeMetrics?: (metric: { index: number; outcome: VisualProbeOutcome }) => void;
  onQueueMetrics?: (metric: { durationMs: number; requestSequence: number; stage: QueueMetricStage }) => void;
  onRequestMetrics?: (metrics: {
    category: 'observation' | 'planning' | 'provider' | 'assessment' | 'action' | 'other';
    purpose?: ProviderMetricPurpose;
    providerOperation?: 'vision_assessment' | 'capability';
    provider?: ModelProvider;
    model?: string;
    endpointClass?: 'fixed_remote' | 'loopback' | 'configured' | 'none';
    endpointFingerprint?: string;
    processing?: 'local' | 'remote' | 'unverified';
    schemaConfigured?: boolean;
    temperature?: number;
    outputTokenLimit?: number;
    requestTimeoutMs?: number;
    requestSequence?: number;
    /** UTF-8 bytes accepted into the stdin write queue, not proof of receipt. */
    requestBytes: number;
    responseBytes: number;
    durationMs: number;
    /** Time from caller abort to a confirmed AbortError response; absent when cancellation is unconfirmed. */
    cancelAckMs?: number;
    outcome: 'resolved' | 'rejected' | 'provider_failed';
  }) => void;
}

function providerRequestMetadata(type: string, payload: Record<string, unknown> | undefined, timeoutMs: number) {
  if (!['macro_plan', 'provider_vision_assessment', 'provider_model_capabilities', 'provider_list_models'].includes(type) || !payload) return {};
  const provider = ['ollama', 'anthropic', 'gemini', 'openai', 'embedded'].includes(String(payload.provider))
    ? payload.provider as ModelProvider : undefined;
  const rawModel = typeof payload.model === 'string' ? payload.model : undefined;
  const model = rawModel && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(rawModel) ? rawModel : rawModel ? 'custom' : undefined;
  let endpointClass: 'fixed_remote' | 'loopback' | 'configured' | 'none' = 'none';
  if (provider && provider !== 'embedded' && provider !== 'ollama') endpointClass = 'fixed_remote';
  else if (provider === 'ollama' && typeof payload.endpoint === 'string') {
    try {
      const hostname = new URL(payload.endpoint).hostname.toLowerCase();
      endpointClass = ['localhost', '::1', '[::1]', '127.0.0.1'].includes(hostname) || hostname.endsWith('.localhost')
        ? 'loopback' : 'configured';
    } catch { endpointClass = 'configured'; }
  }
  const temperature = typeof payload.temperature === 'number' && Number.isFinite(payload.temperature) && payload.temperature >= 0 && payload.temperature <= 2
    ? payload.temperature : undefined;
  const tokenLimit = [payload.max_tokens, payload.max_completion_tokens, payload.max_output_tokens].find(value =>
    Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 200_000);
  let endpointFingerprint: string | undefined;
  if (provider && model && provider !== 'embedded' && (provider !== 'ollama' || typeof payload.endpoint === 'string')) {
    try { endpointFingerprint = providerModelFingerprint(provider, model, typeof payload.endpoint === 'string' ? payload.endpoint : undefined); }
    catch { /* Invalid or unsupported destinations remain absent from diagnostics. */ }
  }
  return {
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    endpointClass,
    ...(endpointFingerprint ? { endpointFingerprint } : {}),
    ...(provider ? { processing: provider === 'embedded' ? 'local' as const : provider === 'ollama' ? 'unverified' as const : 'remote' as const } : {}),
    ...(payload.schema !== undefined || payload.format !== undefined ? { schemaConfigured: true } : { schemaConfigured: false }),
    ...(temperature === undefined ? {} : { temperature }),
    ...(tokenLimit === undefined ? {} : { outputTokenLimit: Number(tokenLimit) }),
    ...(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 ? { requestTimeoutMs: timeoutMs } : {}),
  };
}

export type IntentRoute = 'direct_local_action' | 'complex_cloud_escalation' | 'direct_chat';

export interface SidecarAgentState {
  task_id: string;
  status: string;
  step_count: number;
  active_url: string;
  last_action: unknown | null;
  error_message: string | null;
  help_message?: string | null;
  suspension_reason?: 'global_action_budget' | 'global_planning_budget' | 'native_scope_reconciliation' | 'resource_unavailable' | 'consent_pending' | 'user_requested' | null;
}

export type SidecarTaskDecision =
  | { kind: 'action'; recovery?: SidecarRecoveryContext; visualComparisonHint?: 'before_after' | 'structured_or_current' | 'uncertain'; action: SidecarAction; typedExpectation?: BoundEffectExpectation; expectedOutcome?: string; objectiveRevision: number; profileId: string; tabId: string; pageOrigin: string; observedAtMs: number; observationFingerprint: string; generation: number; latencyMs: number; risk: SidecarActionRisk; permission: SidecarPermissionDecision }
  | { kind: 'help'; dependency?:string; recovery?: SidecarRecoveryContext; message: string; state: SidecarAgentState }
  | { kind: 'suspended'; recovery?: SidecarRecoveryContext; state: SidecarAgentState };

export type SidecarEffectStatus = 'confirmed' | 'not_confirmed' | 'uncertain';
export type SidecarTaskImpact = 'nonblocking' | 'requires_adaptation' | 'error_or_blocked' | 'uncertain';
export interface SidecarEffectAssessment {
  taskId: string;
  objectiveRevision: number;
  actionId: string;
  beforeGeneration: number;
  afterGeneration: number;
  effect: SidecarEffectStatus;
  impact: SidecarTaskImpact;
  evidence: Array<{ generation: number; source: string; fingerprint: string }>;
  assessor: 'local_reasoning' | 'external_reasoning' | 'runtime_invalidation';
  uncertainty?: string;
}
export type RecoveryFailureReport = {
  dispatched: false;
  objectiveRevision: number;
  generation: number;
  observationFingerprint: string;
} & (
  { kind: 'completion_unavailable' | 'grounding_unavailable' | 'incompatible_target' | 'target_deferred'; actionId: string } |
  { kind: 'goal_assessment_unavailable'; actionId?: never }
);

export interface SidecarTaskCompletionAssessment {
  taskId: string;
  objectiveRevision: number;
  actionId?: string;
  generation: number;
  observationFingerprint: string;
  completed: boolean;
  status?: 'complete' | 'pending' | 'uncertain';
  nextRequirement?: TaskNextRequirement;
  assessor: 'local_reasoning' | 'external_reasoning';
  evidence: Array<{ generation: number; source: 'page_observation' | 'visual_reasoning_model' | 'native_tool_observation'; fingerprint: string }>;
  quote?: string;
  explanation: string;
  answer?: CompletionAnswer;
}

export interface SidecarEffectVerificationLimits {
  maxCaptureBytes: number;
  maxPayloadBytes: number;
  maxCaptureWidth: number;
  maxCaptureHeight: number;
  inferenceTimeoutMs: number;
  stabilizationWindowMs: number;
}

export const DEFAULT_EFFECT_VERIFICATION_LIMITS: SidecarEffectVerificationLimits = {
  maxCaptureBytes: 3 * 1024 * 1024,
  maxPayloadBytes: 5 * 1024 * 1024,
  maxCaptureWidth: 1920,
  maxCaptureHeight: 1200,
  inferenceTimeoutMs: 30_000,
  stabilizationWindowMs: 800,
};

export function validateEffectVerificationLimits(
  limits: SidecarEffectVerificationLimits = DEFAULT_EFFECT_VERIFICATION_LIMITS,
): SidecarEffectVerificationLimits {
  const integer = (value: number) => Number.isSafeInteger(value);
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

export interface SidecarAction {
  actionId: string;
  actionType: string;
  targetId?: number;
  x?: number;
  y?: number;
  value?: string;
  thought?: string;
  effectDependency?: 'independent' | 'requires_previous_effect';
}
export type SidecarActionPlanner = {
  provider: 'ollama' | 'anthropic' | 'gemini' | 'openai';
  endpoint?: string;
  model: string;
  recoveryModel?: string;
};
export interface PreviousRecoveryFrame {
  actionId: string;
  generation: number;
  observationFingerprint: string;
  imageBase64: string;
  imageFingerprint: string;
}
export interface SidecarRecoveryImage {
  reason?: 'grounding_unavailable' | 'effect_inconclusive' | 'goal_inconclusive' | 'assessment_unavailable';
  previous?: PreviousRecoveryFrame;
  imageBase64: string;
  imageFingerprint: string;
  generation: number;
  objectiveRevision: number;
  observationFingerprint: string;
  imageExposure: AgentDataPolicy;
}
export type SidecarActionRisk = 'read' | 'reversible' | 'mutating' | 'sensitive';
export type SidecarPermissionDecision = 'deny' | 'allow' | 'ask';
export type SidecarPermissionRule = {
  actionType?: string;
  host?: string;
  decision: 'deny' | 'allow';
  reason: string;
};
export type SidecarProfileStoreKind = 'session' | 'recently_closed' | 'history';
export type SidecarImportBrowser = 'Chrome' | 'Edge' | 'Opera' | 'Brave' | 'Firefox';

export interface SidecarObservation {
  nativeTool?: NativeToolObservation;
  protectedData?: boolean;
  content?: PageContentEvidence;
  profileId: string;
  tabId: string;
  generation: number;
  url: string;
  title: string;
  pageText: string;
  fields: Array<{ name: string; value: string }>;
  nodes: Array<Record<string, unknown>>;
}

export interface SidecarModelCapabilities {
  provider: string; model: string; endpoint_fingerprint: string; profile_id: string; authorization_revision: string;
  available: boolean; availability: 'ready' | 'not_ready' | 'unknown'; roles: string[];
  text: boolean; image_input: boolean; grounding: boolean; visual_reasoning: boolean;
  processing: 'local' | 'remote' | 'unverified'; transport: 'loopback' | 'remote' | 'private_native_worker';
  evidence: string; checked_at_ms: number; expires_at_ms: number; proof_id: string | null;
}

export function providerModelFingerprint(provider: string, model: string, endpoint?: string): string {
  if (provider === 'embedded') return createHash('sha256').update(`embedded\0${model}`).digest('hex');
  const fallback = { ollama: 'http://localhost:11434', anthropic: 'https://api.anthropic.com', gemini: 'https://generativelanguage.googleapis.com', openai: 'https://api.openai.com' }[provider];
  if (!fallback || (provider !== 'ollama' && endpoint !== undefined)) throw new Error('Unsupported provider endpoint');
  if (endpoint !== undefined && (Buffer.byteLength(endpoint) > 2048 || hasControlCharacters(endpoint))) throw new Error('Invalid provider endpoint');
  const url = new URL(endpoint ?? fallback);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid provider endpoint');
  return createHash('sha256').update(`${provider}\0${url.toString().replace(/\/+$/, '')}\0${model}`).digest('hex');
}

export interface SidecarLayaStatus {
  state: 'unavailable' | 'downloading' | 'verifying' | 'loading' | 'ready' | 'error';
  model: string;
  version: string;
  error?: string;
  file?: string;
  received?: number;
  total?: number;
}

export interface SidecarModelDownloadStatus {
  model_id: string;
  status: 'missing' | 'partial' | 'downloading' | 'verifying' | 'installed' | 'error' | 'unavailable';
  file?: string;
  received: number;
  total: number;
  error?: string;
}

function hasControlCharacters(value: string): boolean {
  return [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

export class ProviderCredentialsChangedError extends Error {
  constructor() {
    super('Provider credentials are being refreshed');
    this.name = 'ProviderCredentialsChangedError';
  }
}

export class RustSidecarClient {
  private readonly profileWriteTails = new Map<string, Promise<void>>();
  private readonly unresolvedProfileWrites = new Set<string>();
  private protocolFault = false;
  private readonly nativeTabTransitions = new Map<string, BrowserTabTransitionReceipt>();
  private readonly nativeObservationContexts = new Map<string, { fingerprint: string; actionId: string; beforeGeneration: number; revision: number; generation: number }>();
  private readonly taskContexts = new Map<string, TaskAcknowledgement>();
  private readonly recoveryAdmissions = new Map<string, RecoveryAdmissionReceipt>();
  private readonly recoveryFinalizationReceipts = new Map<string,RecoveryAdmissionReceipt>();
  // Sanitized exact commits only; no raw source texts, model quotes or commands.
  private readonly recoveryDeliveryCommits = new Map<string, { proof: RecoveryDeliverySelection; commit: Extract<CheckpointRequest, {phase:'commit'}>; confirmed: boolean }>();
  private readonly recoveredTaskWindows = new Map<string, {profileId:string;windowId:string;minimumRevision:number;recordSha256:string}>();
  private readonly recoveryAttempts=new Map<string,RecoveryAttempt>();
  private readonly recoveryInputCatalogs=new Map<string,RecoveryInputCatalog>();
  private recoveryInputCatalogEpoch=0;
  private readonly taskOwnerTokens=new Map<string,symbol>();
  private readonly recoveredDeliveryReleases = new Map<string,RecoveryDeliveryRelease>();
  private readonly ordinaryTaskWindows=new Map<string,{profileId:string;windowId:string}>();
  // Volatile typed receipt scope also covers private and non-persistent tasks.
  private readonly typedTaskWindows=new Map<string,{profileId:string;windowId:string}>();
  private readonly recoveredCompletionReceipts = new Map<string, {proof:RecoveryDeliverySelection;receipt:CommittedCheckpoint}>();
  private readonly taskStorageScopes = new Map<string, CheckpointStorage>();
  private readonly terminalStages = new Map<string, { stage: 'prepared' | 'observed' | 'effect' | 'goal' | 'cancelled' | 'awaiting_observation'; evidenceSha256?: string; assessmentSha256?: string }>();
  private readonly interruptedPlanning = new Set<string>();
  private readonly recoveryContexts = new Map<string, SidecarRecoveryContext>();
  private readonly beforeFrameWitnesses = new Map<string, BeforeFrameWitness>();
  private readonly attachmentProofs = new Map<string, AttachmentCapability>();
  private readonly modelCapabilityCache = new Map<string, SidecarModelCapabilities>();
  private child: ChildProcessWithoutNullStreams | null = null;
  private modelProcessToken?: symbol;
  private readonly confirmedModelRetirements = new Set<symbol>();
  private readonly pending = new Map<string, PendingRequest>();
  private providerCredentialsPending = false;
  private readonly activeProviderRequests = new Set<AbortController>();
  private planningActivityReadBusy = false;
  private nextPlanningActivityReadAt = 0;
  private sequence = 0;
  private lastEventSequence = 0;
  private currentStatus: SidecarStatus = { state: 'stopped', capabilities: [] };
  private readonly spawnProcess: typeof spawn;
  private outputBuffer = Buffer.alloc(0);
  private droppingOversizedFrame = false;
  private heartbeatTimer?: NodeJS.Timeout;
  private heartbeatInFlight = false;
  private missedHeartbeats = 0;
  private everReady = false;
  private stopRequested = false;
  private restartAttempt = 0;
  private restartTimer?: NodeJS.Timeout;

  constructor(private readonly options: SidecarClientOptions) {
    this.spawnProcess = options.spawnProcess ?? spawn;
  }

  get status(): SidecarStatus {
    return { ...this.currentStatus, capabilities: [...this.currentStatus.capabilities] };
  }

  /** Counts only; safe for opt-in local performance instrumentation. */
  getResourceDiagnostics(): SidecarResourceDiagnostics {
    return {
      state: this.currentStatus.state,
      pendingRequestCount: this.pending.size,
      pendingTaskRequestCount: [...this.pending.values()].filter(request =>
        request.operation.startsWith('agent_') || request.operation === 'macro_plan' || request.operation === 'vision_assess').length,
      activeProviderRequestCount: this.activeProviderRequests.size,
    };
  }

  /** Fail closed until the worker has restarted with the current credentials. */
  suspendProviderRequests(): void {
    this.providerCredentialsPending = true;
    this.modelCapabilityCache.clear();
    for (const controller of this.activeProviderRequests) controller.abort();
  }

  resumeProviderRequests(): void { this.providerCredentialsPending = false; }

  /** Volatile identity of this native process; changes on every spawn. */
  get modelLifecycleIdentity(): symbol | undefined {
    return this.child ? this.modelProcessToken : undefined;
  }

  hasConfirmedModelRetirement(identity: symbol): boolean {
    return this.confirmedModelRetirements.has(identity);
  }

  async start(): Promise<SidecarStatus> {
    if (this.child && !this.child.killed) return this.status;
    this.stopRequested = false;
    this.protocolFault = false;
    this.outputBuffer = Buffer.alloc(0);
    this.droppingOversizedFrame = false;
    this.lastEventSequence = 0;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    this.setStatus({ state: 'starting', capabilities: [] });
    try {
      const child = this.spawnProcess(this.options.executablePath, this.options.args ?? [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: this.options.env ?? process.env,
      }) as ChildProcessWithoutNullStreams;
      this.child = child;
      this.modelProcessToken = Symbol('sidecar-model-process');

      child.stdout.on('data', (chunk: Buffer) => { if (this.child === child) this.consumeOutput(chunk); });
      let metricLine = '', discardMetricLine = false;
      child.stderr.on('data', (chunk: Buffer) => {
        if (this.child === child && (this.options.onProviderTransportMetrics || this.options.onQueueMetrics || this.options.onVisualProbeMetrics || this.options.onVisualAssessmentPhaseMetrics)) {
          for (const character of chunk.toString('utf8')) {
            if (character === '\n') {
              if (!discardMetricLine) {
                const match = /^OYVYO_NETWORK_METRIC (\d{1,6}) (ok|error|format_rejected|http_error|timeout|cancelled|other)(?: (none|\d{1,12}))?(?: (\d{1,10}) (\d{1,10}))?(?: (\d{1,1}) (\d{1,10}))?(?: (none|present|[a-f\d]{32}|[a-f\d-]{36}))?(?: (\d{1,6}) (none|\d{1,4}) (none|\d{1,7}))?(?: (none|local_planning|external_planning|local_assistance_review|external_assistance_review))?(?: (none|primary_assessment|independent_visual_reading|independent_completion_review))?(?: (none|matched|mismatch))?\r?$/.exec(metricLine);
                const durationMs = match ? Number(match[1]) : -1;
                const requestBodyBytes = match?.[4] ? Number(match[4]) : undefined;
                const responseBodyBytes = match?.[5] ? Number(match[5]) : undefined;
                const imageCount = match?.[6] ? Number(match[6]) : undefined;
                const imageBase64Bytes = match?.[7] ? Number(match[7]) : undefined;
                const visualCaptureMetric = match?.[8] && match[8] !== 'none' ? match[8] : undefined;
                const visualCaptureId = visualCaptureMetric && visualCaptureMetric !== 'present' && visualCaptureMetric !== 'none'
                  ? visualCaptureMetric : undefined;
                const visualCapturePresent = visualCaptureMetric !== undefined;
                const providerHttpTimeoutMs = match?.[9] ? Number(match[9]) : undefined;
                const temperatureMilli = match?.[10] && match[10] !== 'none' ? Number(match[10]) : undefined;
                const maxOutputTokens = match?.[11] && match[11] !== 'none' ? Number(match[11]) : undefined;
                const planningPhase = match?.[12] && match[12] !== 'none' ? match[12] as PlanningMetricPhase : undefined;
                const visualRequestStage = match?.[13] && match[13] !== 'none'
                  ? match[13] as 'primary_assessment' | 'independent_visual_reading' | 'independent_completion_review' : undefined;
                const visualPayloadMatch = match?.[14];
                if (match && durationMs <= 900_000 &&
                    (requestBodyBytes === undefined || requestBodyBytes <= 64 * 1024 * 1024) &&
                    (responseBodyBytes === undefined || responseBodyBytes <= 1024 * 1024) &&
                    (imageCount === undefined || imageCount <= 2) &&
                    (imageBase64Bytes === undefined || imageBase64Bytes <= 64 * 1024 * 1024) &&
                    (providerHttpTimeoutMs === undefined || providerHttpTimeoutMs <= 900_000) &&
                    (temperatureMilli === undefined || temperatureMilli <= 2000) &&
                    (maxOutputTokens === undefined || maxOutputTokens <= 1_000_000) &&
                    (visualCaptureId === undefined || /^[a-f\d]{32}$/.test(visualCaptureId) || /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(visualCaptureId))) {
                  const requestSequence = match[3] && match[3] !== 'none' ? Number(match[3]) : undefined;
                  try { this.options.onProviderTransportMetrics?.({ durationMs, outcome: match[2] as ProviderTransportOutcome,
                    ...(requestSequence === undefined ? {} : { requestSequence }),
                    ...(requestBodyBytes === undefined ? {} : { requestBodyBytes }),
                    ...(responseBodyBytes === undefined ? {} : { responseBodyBytes }),
                    ...(imageCount === undefined ? {} : { imageCount }),
                    ...(imageBase64Bytes === undefined ? {} : { imageBase64Bytes }),
                    ...(visualCaptureId === undefined ? {} : { visualCaptureId }),
                    ...(visualCapturePresent ? { visualCapturePresent: true } : {}),
                    ...(visualPayloadMatch === 'matched' ? { visualPayloadMatchesFrame: true } : visualPayloadMatch === 'mismatch' ? { visualPayloadMatchesFrame: false } : {}),
                    ...(providerHttpTimeoutMs === undefined ? {} : { providerHttpTimeoutMs }),
                    ...(temperatureMilli === undefined ? {} : { temperatureMilli }),
                    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
                    ...(visualRequestStage === undefined ? {} : { visualRequestStage }),
                    ...(planningPhase === undefined ? {} : { planningPhase }) }); } catch { /* Diagnostics cannot alter execution. */ }
                }
                const queue = /^OYVYO_QUEUE_METRIC (\d{1,6}) (\d{1,12})(?: (inbox|provider_worker))?\r?$/.exec(metricLine);
                if (queue && Number(queue[1]) <= 900_000) {
                  try { this.options.onQueueMetrics?.({ durationMs: Number(queue[1]), requestSequence: Number(queue[2]), stage: (queue[3] as QueueMetricStage | undefined) ?? 'inbox' }); } catch { /* Diagnostics cannot alter execution. */ }
                }
                const probe = /^OYVYO_VISUAL_PROBE_METRIC ([0-2]) (matched|invalid_format|invalid_shape|nonce_mismatch|visual_mismatch)\r?$/.exec(metricLine);
                if (probe) {
                  try { this.options.onVisualProbeMetrics?.({ index: Number(probe[1]), outcome: probe[2] as VisualProbeOutcome }); } catch { /* Diagnostics cannot alter execution. */ }
                }
                const visualPhase = /^OYVYO_VISION_PHASE_METRIC (none|\d{1,12}) (authorization|witness_prepare|capability_verify|provider_dispatch|provider_validation|image_context_validation|provider_client_init|provider_payload_build|provider_request_build|http_transport|http_send) (started|ok|failed)\r?$/.exec(metricLine);
                if (visualPhase) {
                  const requestSequence = visualPhase[1] === 'none' ? undefined : Number(visualPhase[1]);
                  try { this.options.onVisualAssessmentPhaseMetrics?.({
                    ...(requestSequence === undefined ? {} : { requestSequence }),
                    phase: visualPhase[2] as 'authorization' | 'witness_prepare' | 'capability_verify' | 'provider_dispatch' | 'provider_validation' | 'image_context_validation' | 'provider_client_init' | 'provider_payload_build' | 'provider_request_build' | 'http_transport' | 'http_send',
                    outcome: visualPhase[3] as 'started' | 'ok' | 'failed',
                  }); } catch { /* Diagnostics cannot alter execution. */ }
                }
              }
              metricLine = ''; discardMetricLine = false;
            } else if (!discardMetricLine) {
              if (metricLine.length >= 192) { metricLine = ''; discardMetricLine = true; }
              else metricLine += character;
            }
          }
        }
        // stdout is protocol-only; stderr is reduced to closed metadata, never logged as raw text.
        const message = chunk.toString('utf8').trim();
        if (message) {
          const failure = safeAgentFailure(message);
          console.warn('[RustSidecar] diagnostic output', { bytes: chunk.length,
            code: failure.code === 'operation_failed' ? 'native_diagnostic' : failure.code });
        }
      });
      child.on('error', (error) => { if (this.child === child) this.fail(error); });
      child.on('exit', (code, signal) => {
        if (this.child !== child) return;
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
        if (shouldRestart) this.scheduleRestart();
      });

      const response = await this.request('hello', { supported_versions: [AGENT_PROTOCOL_VERSION] });
      const hello = response?.payload;
      if (response?.type !== 'hello' || !this.isHelloPayload(hello)) {
        throw new Error('Sidecar returned an incompatible handshake');
      }
      const status: SidecarStatus = {
        state: hello.readiness === 'ready' ? 'ready' : 'warming',
        capabilities: Array.isArray(hello.capabilities) ? hello.capabilities : [],
        buildVersion: typeof hello.build_version === 'string' ? hello.build_version : undefined,
      };
      this.everReady = true;
      this.restartAttempt = 0;
      this.setStatus(status);
      this.startHeartbeat();
      return this.status;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failedChild = this.child;
      this.child = null;
      if (failedChild && !failedChild.killed) {
        try {
          failedChild.kill();
        } catch {
          // A failed spawn or handshake must not leave a process behind.
        }
      }
      this.fail(new Error(`Rust sidecar startup failed: ${message}`));
      this.setStatus({ state: 'error', error: message, capabilities: [] });
      return this.status;
    }
  }

  request(type: string, payload?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS, signal?: AbortSignal, metricPurpose?: ProviderMetricPurpose): Promise<any> {
    const usesProvider = CREDENTIALLED_PROVIDER_OPERATIONS.has(type) || (type === 'agent_next_action' && Boolean(payload?.action_planner));
    if (!usesProvider) return this.requestMeasured(type, payload, timeoutMs, signal, metricPurpose);
    if (this.providerCredentialsPending) return Promise.reject(new ProviderCredentialsChangedError());
    const controller = new AbortController();
    this.activeProviderRequests.add(controller);
    const effectiveSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    return this.requestMeasured(type, payload, timeoutMs, effectiveSignal, metricPurpose).then(value => {
      if (controller.signal.aborted) throw new ProviderCredentialsChangedError();
      return value;
    }, error => {
      if (controller.signal.aborted) throw new ProviderCredentialsChangedError();
      throw error;
    }).finally(() => { this.activeProviderRequests.delete(controller); });
  }

  private requestMeasured(type: string, payload?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS, signal?: AbortSignal, metricPurpose?: ProviderMetricPurpose): Promise<any> {
    // Retain only counters and a closed category in the optional observer.
    const observer = this.options.onRequestMetrics;
    if (!observer) {
      try { return this.prepareRequest(type, payload, timeoutMs, signal); }
      catch (error) { return Promise.reject(error); }
    }
    const started = performance.now();
    let requestBytes = 0;
    let responseBytes = 0;
    let requestSequence: number | undefined;
    let cancellationRequestedAt: number | undefined;
    const onAbort = () => { cancellationRequestedAt ??= performance.now(); };
    if (signal && !signal.aborted) signal.addEventListener('abort', onAbort, { once: true });
    const categories: Record<string, 'observation' | 'planning' | 'provider' | 'assessment' | 'action'> = {
      agent_observe: 'observation', agent_next_action: 'planning',
      macro_plan: 'provider', attachment_read: 'provider', attachment_probe: 'provider', provider_vision_assessment: 'provider', provider_model_capabilities: 'provider', provider_list_models: 'provider',
      agent_effect_assessment: 'assessment', agent_completion_assessment: 'assessment',
      agent_action_result: 'action',
    };
    const category = Object.hasOwn(categories, type) ? categories[type] : 'other';
    const record = (outcome: 'resolved' | 'rejected' | 'provider_failed', cancellationConfirmed = false) => {
      if (!observer) return;
      try {
        const finished = performance.now();
        observer({ category, ...(type === 'macro_plan' || type === 'provider_vision_assessment' ? metricPurpose && PROVIDER_METRIC_PURPOSES.has(metricPurpose) ? { purpose: metricPurpose } : {} : {}), ...(type === 'provider_vision_assessment' ? { providerOperation: 'vision_assessment' as const } : type === 'provider_model_capabilities' ? { providerOperation: 'capability' as const } : {}), ...providerRequestMetadata(type, payload, timeoutMs), ...(requestSequence === undefined ? {} : { requestSequence }), requestBytes, responseBytes,
          ...(cancellationConfirmed && cancellationRequestedAt !== undefined ? { cancelAckMs: Math.max(0, finished - cancellationRequestedAt) } : {}),
          durationMs: Math.max(0, finished - started), outcome });
      } catch {
        // Diagnostics must not affect the protocol.
      }
    };
    try {
      const result = this.prepareRequest(type, payload, timeoutMs, signal, bytes => { requestBytes = bytes; }, bytes => { responseBytes = bytes; }, sequence => { requestSequence = sequence; });
      return result.then(value => {
        record(category === 'provider' && value?.type === 'model_failed' ? 'provider_failed' : 'resolved');
        return value;
      }, error => { record('rejected', error instanceof Error && error.name === 'AbortError'); throw error; }).finally(() => {
        signal?.removeEventListener('abort', onAbort);
      });
    } catch (error) {
      record('rejected');
      signal?.removeEventListener('abort', onAbort);
      return Promise.reject(error);
    }
  }

  private prepareRequest(type: string, payload: Record<string, unknown> | undefined, timeoutMs: number, signal: AbortSignal | undefined, onBytes?: (bytes: number) => void, onResponseBytes?: (bytes: number) => void, onRequestSequence?: (sequence: number) => void): Promise<any> {
    if (this.protocolFault && type !== 'shutdown') throw new Error('Rust sidecar protocol is invalid; restart the service before new requests');
    if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    const child = this.child;
    if (!child || child.killed || !child.stdin.writable) throw new Error('Rust sidecar is not running');
    const externalPlanning = type === 'agent_next_action' && payload?.action_planner != null;
    if (externalPlanning && !this.status.capabilities.includes('providers.external-only-planning.v1')) {
      throw new Error('Rust sidecar does not guarantee external-only planning');
    }
    if (VERIFIED_LOCAL_MODEL_OPERATIONS.has(type) && !externalPlanning) {
      for (const capability of ['models.verified-load.v1', 'models.verified-runtime.v1']) {
        if (!this.status.capabilities.includes(capability)) throw new Error(`Rust sidecar does not provide ${capability}`);
      }
    }
    // Reserve bounded control capacity so a saturated data queue cannot block
    // cancellation of its own requests or one final shutdown request.
    const queueLimit = type === 'shutdown' ? MAX_PENDING_REQUESTS * 2 + 1
      : type === 'cancel' ? MAX_PENDING_REQUESTS * 2 : MAX_PENDING_REQUESTS;
    if (this.pending.size >= queueLimit) throw new Error('Rust sidecar request queue is full');
    const attemptId=typeof payload?.task_id==='string'?payload.task_id:undefined;
    const attempt=attemptId?this.recoveryAttempts.get(attemptId):undefined;
    if(attempt&&attempt.phase!=='abandoned'&&type.startsWith('agent_')) {
      const dedicated=type==='agent_recovery_admit'&&sameRecoveryAdmission(payload?.admission as RecoveryAdmissionRequest,attempt.admission)||
        ['agent_observe','agent_completion_assessment','agent_effect_assessment','agent_checkpoint'].includes(type)&&payload?.recovery!==undefined;
      if(attempt.phase==='abandoning'||attempt.phase==='active'&&type!=='agent_get_state'&&!dedicated)throw new Error('Recovery attempt must hand off or retire before ordinary mutation');
    }
    if(attempt&&attempt.phase!=='abandoned'&&['operational_recovery_release','operational_recovery_delivery_release'].includes(type))throw new Error('Recovery attempt still owns cleanup');
    let recoveryAbandon:RecoveryAttemptHandle|undefined;
    if(type==='operational_recovery_abandon') {
      if(!attempt||attempt.phase!=='abandoning'||!this.attemptIsCurrent(attempt)||!this.status.capabilities.includes('profile.operational-recovery-abandon.v1')||!payload||Object.keys(payload).length!==2||!sameRecoveryAdmission(payload.admission as RecoveryAdmissionRequest,attempt.admission))throw new Error('The original active recovery attempt is required');
      recoveryAbandon={...attempt.handle};
    }
    let storageRelease: CheckpointStorage | undefined;
    if (type === 'operational_storage_release') {
      if (!this.status.capabilities.includes('profile.operational-release.v1') || !payload || Object.keys(payload).some(key => key !== 'storage') || !isCheckpointStorage(payload.storage)) throw new Error('Invalid or unsupported operational storage release');
      storageRelease = structuredClone(payload.storage);
    }
    if(type==='agent_start'&&payload?.completion_delivery!==undefined){
      if(payload.completion_delivery!==true||!this.status.capabilities.includes('agent.operational-completion-delivery.v1')||!isCheckpointStorage(payload.storage_scope)||payload.storage_scope.kind!=='normal'||payload.storage_scope.profile_id!==payload.profile_id||!isRecoveryProfile(payload.window_id)||!['direct_local_action','complex_cloud_escalation'].includes(String(payload.route_override))||this.ordinaryTaskWindows.size>=32&&!this.ordinaryTaskWindows.has(String(payload.task_id)))throw new Error('Invalid or unsupported operational completion delivery');
    }
    let recoveredDeliveryRelease:RecoveryDeliverySelection|undefined;
    if(type==='operational_recovery_delivery_release') {
      if(!this.status.capabilities.includes('profile.recovered-delivery-release.v1')||!payload||Object.keys(payload).length!==1||!isRecoveryDeliverySelection(payload.selection)||!this.deliveryReleaseIsCurrent(payload.selection))throw new Error('Invalid or unsupported completed recovery owner release');
      recoveredDeliveryRelease=structuredClone(payload.selection);
    }
    let recoveryRelease:PendingRequest['recoveryRelease'];
    if(type==='operational_recovery_release') {
      const receipt=typeof payload?.task_id==='string'?this.recoveryAdmissions.get(payload.task_id):undefined;
      const b=payload?.binding;
      if(!receipt||!this.gatedReleaseIsCurrent(receipt)||!this.status.capabilities.includes('profile.operational-recovery-release.v1')||!payload||Object.keys(payload).length!==2||!isRecoveryObservationBinding(b)||
          b.window_id!==receipt.source.target.window_id||b.objective_revision!==receipt.source.objective_revision||b.claimed_revision!==receipt.claimed_revision||b.claimed_sha256!==receipt.claimed_sha256)throw new Error('Invalid or unsupported recovery owner release');
      recoveryRelease={taskId:payload.task_id as string,binding:structuredClone(b),receipt:structuredClone(receipt)};
    }
    let recoveryAdmission: RecoveryAdmissionRequest | undefined;
    if (type === 'agent_recovery_admit') {
      if (this.recoveredTaskWindows.size >= 128 && !this.recoveredTaskWindows.has(payload?.task_id as string)) throw new Error('Recovered task lineage capacity unavailable');
      if ((typeof payload?.task_id === 'string' && !this.recoveryAdmissions.has(payload.task_id) && this.recoveryAdmissions.size >= 128) || !this.status.capabilities.includes('agent.operational-recovery-admission.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !payload ||
          Object.keys(payload).length !== 2 || !isRecoveryProfile(payload.task_id) || !isRecoveryAdmissionRequest(payload.admission) ||
          payload.admission.reentry !== undefined && !this.status.capabilities.includes(payload.admission.reentry.fields === undefined ? 'agent.recovery-input-reference.v1' : 'agent.recovery-input-fields.v1')) throw new Error('Invalid or unsupported recovery admission');
      recoveryAdmission = structuredClone(payload.admission);
    }
    let recoveryObservation: PendingRequest['recoveryObservation'];
    if (type === 'agent_observe' && payload?.recovery !== undefined) {
      const receipt = typeof payload.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
      const b = payload.recovery;
      if (!receipt || !this.status.capabilities.includes('agent.operational-recovery-observation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !isRecoveryObservationBinding(b) ||
          b.claimed_revision !== receipt.claimed_revision || b.claimed_sha256 !== receipt.claimed_sha256 || b.objective_revision !== receipt.source.objective_revision || b.window_id !== receipt.source.target.window_id ||
          payload.profile_id !== receipt.source.profile_id || payload.tab_id !== receipt.source.target.tab_id || !Number.isSafeInteger(payload.generation) || (payload.generation as number) <= receipt.observation_floor || payload.native_tool !== undefined) {
        throw new Error('Invalid or unsupported recovered task observation');
      }
      recoveryObservation = { binding: structuredClone(b), receipt: structuredClone(receipt) };
    }
    let recoveryGoal: PendingRequest['recoveryGoal'];
    if (type === 'agent_completion_assessment' && payload?.recovery !== undefined) {
      const receipt = typeof payload.task_id === 'string' ? this.recoveryAdmissions.get(payload.task_id) : undefined;
      const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
      const b = payload.recovery, a = payload.assessment as Record<string, any> | undefined;
      if (!receipt || !known || !this.status.capabilities.includes('agent.operational-recovery-goal-assessment.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !isRecoveryObservationBinding(b) ||
          b.claimed_revision !== receipt.claimed_revision || b.claimed_sha256 !== receipt.claimed_sha256 || b.objective_revision !== receipt.source.objective_revision || b.window_id !== receipt.source.target.window_id ||
          !a || a.task_id !== payload.task_id || a.objective_revision !== known.objective_revision || a.action_id !== null || a.generation !== known.observation_generation || a.generation <= receipt.observation_floor || a.observation_fingerprint !== known.observation_fingerprint ||
          a.reconciliation_version !== 1 || !['complete','pending','uncertain'].includes(a.status) || (a.status === 'complete') !== a.completed ||
          !['local_reasoning','external_reasoning'].includes(a.assessor) || typeof a.explanation !== 'string' || !a.explanation.trim() || a.explanation.length > 4096 ||
          (a.completed && (receipt.needs_user_input || typeof a.quote !== 'string' || !a.quote.trim())) || (a.status === 'pending' && !a.next_requirement) ||
          !Array.isArray(a.evidence) || !a.evidence.length || a.evidence.length > 32 || a.evidence.some((e:any) => e.source !== 'page_observation' || e.generation !== a.generation || e.fingerprint !== a.observation_fingerprint)) {
        throw new Error('Invalid or unsupported recovered task goal assessment');
      }
      if (Object.hasOwn(a, 'answer')) {
        const answer = a.answer;
        if (!answer || Object.keys(answer).length !== 2 || !Object.hasOwn(answer, 'schema_version') || !Object.hasOwn(answer, 'text')) throw new Error('Invalid recovered completion answer');
        completionAnswerWire({ schemaVersion: answer.schema_version, text: answer.text }, a.completed, this.status.capabilities);
      }
      parseNextRequirement(a.next_requirement, a.status);
      recoveryGoal = { binding: structuredClone(b), receipt: structuredClone(receipt), generation: a.generation, fingerprint: a.observation_fingerprint, digest: recoveryGoalDigest(a), status: a.status };
    }
    let recoveryInspection: PendingRequest['recoveryInspection'];
    let recoveryEffect: PendingRequest['recoveryEffect'];
    if (['agent_get_state','agent_effect_assessment'].includes(type) && payload?.recovery !== undefined) {
      const receipt=typeof payload.task_id==='string'?this.recoveryAdmissions.get(payload.task_id):undefined;
      const known=typeof payload.task_id==='string'?this.taskContexts.get(payload.task_id):undefined;
      const r=payload.recovery;
      const binding=type==='agent_get_state'?r:isRecoveryEffectBinding(r)?r.binding:undefined;
      if (!receipt||!known||!this.status.capabilities.includes('agent.operational-recovery-effect-assessment.v1')||!this.status.capabilities.includes('agent.operation-ack.v1')||!isRecoveryObservationBinding(binding)||
          binding.window_id!==receipt.source.target.window_id||binding.objective_revision!==receipt.source.objective_revision||binding.claimed_revision!==receipt.claimed_revision||binding.claimed_sha256!==receipt.claimed_sha256||
          known.observation_generation<=receipt.observation_floor||!known.observation_fingerprint) throw new Error('Invalid or unsupported recovery assessment scope');
      if(type==='agent_get_state') recoveryInspection={binding:structuredClone(binding),receipt:structuredClone(receipt),known:{...known}};
      else {
        const a=payload.assessment as Record<string,any>|undefined;
        if(!isRecoveryEffectBinding(r)||!a||a.task_id!==known.task_id||a.objective_revision!==known.objective_revision||a.after_generation!==known.observation_generation||a.effect!=='uncertain'||
            !['nonblocking','requires_adaptation','error_or_blocked','uncertain'].includes(a.impact)||!['local_reasoning','external_reasoning'].includes(a.assessor)||typeof a.uncertainty!=='string'||!a.uncertainty.trim()||Buffer.byteLength(a.uncertainty)>4096||
            !Number.isSafeInteger(a.before_generation)||a.before_generation<1||a.before_generation>receipt.observation_floor||typeof a.action_id!=='string'||!a.action_id||
            !Array.isArray(a.evidence)||!a.evidence.length||a.evidence.length>32||a.evidence.some((e:any)=>e.source!=='page_observation'||![a.before_generation,a.after_generation].includes(e.generation)||typeof e.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(e.fingerprint)||e.generation===a.after_generation&&e.fingerprint!==known.observation_fingerprint)) throw new Error('Invalid historical effect assessment');
        recoveryEffect={recovery:structuredClone(r),receipt:structuredClone(receipt),generation:a.after_generation,fingerprint:known.observation_fingerprint,digest:recoveryEffectDigest(a),impact:a.impact};
      }
    }
    let recoveryFinalization:PendingRequest['recoveryFinalization'];
    if(type==='agent_checkpoint'&&payload?.recovery!==undefined) {
      const r=payload.recovery;
      const known=typeof payload.task_id==='string'?this.taskContexts.get(payload.task_id):undefined;
      const receipt=typeof payload.task_id==='string'?(this.recoveryAdmissions.get(payload.task_id)??this.recoveryFinalizationReceipts.get(payload.task_id)):undefined;
      const cp=payload.checkpoint as {phase?:string;storage?:unknown}|undefined;
      if(!known||!receipt||!this.status.capabilities.includes('agent.operational-recovery-finalization.v1')||!isRecoveryFinalizationSelection(r)||receipt.claimed_revision>=Number.MAX_SAFE_INTEGER||receipt.needs_user_input||
          r.binding.claimed_revision!==receipt.claimed_revision||r.binding.claimed_sha256!==receipt.claimed_sha256||r.binding.objective_revision!==receipt.source.objective_revision||r.binding.window_id!==receipt.source.target.window_id||
          known.profile_id!==receipt.source.profile_id||known.tab_id!==receipt.source.target.tab_id||r.generation!==known.observation_generation||r.generation<=receipt.observation_floor||r.observation_fingerprint!==known.observation_fingerprint||
          payload.dispatch_action_id!==undefined||!cp||!['prepare','commit'].includes(cp.phase??'')||!isCheckpointStorage(cp.storage)||cp.storage.kind!=='normal'||cp.storage.profile_id!==receipt.source.profile_id||
          (!this.recoveryAdmissions.has(payload.task_id as string)&&cp.phase!=='commit')||this.recoveryFinalizationReceipts.size>=32&&!this.recoveryFinalizationReceipts.has(payload.task_id as string))throw new Error('Invalid or unsupported recovery finalization');
      recoveryFinalization={selection:structuredClone(r),receipt:structuredClone(receipt),phase:cp.phase as 'prepare'|'commit'};
    }
    let terminalContinuation: PendingRequest['terminalContinuation'];
    if (type === 'agent_resume' && payload?.terminal !== undefined) {
      const packet = payload.terminal;
      const known = typeof payload.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
      const recovery = typeof payload.task_id === 'string' ? this.recoveryContexts.get(payload.task_id) : undefined;
      if (!this.status.capabilities.includes('agent.terminal-task-continuation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
          !isTerminalTaskContinuation(packet) || !known || !recovery || payload.additional_steps !== 0 || packet.before.task_id !== payload.task_id ||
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
    onRequestSequence?.(this.sequence);
    if (type === 'agent_pause' && payload?.operational_failure !== undefined && (typeof payload.operational_failure !== 'boolean' || payload.operational_failure && !this.status.capabilities.includes('agent.operational-capture.v1'))) throw new Error('Invalid or unsupported operational suspension');
    let checkpoint: CheckpointExpectation | undefined;
    let recoveryDelivery: RecoveryDeliverySelection | undefined;
    if (type === 'agent_checkpoint') {
      const known = typeof payload?.task_id === 'string' ? this.taskContexts.get(payload.task_id) : undefined;
      if (!known || !this.status.capabilities.includes('agent.checkpoint-write.v1') || !this.status.capabilities.includes('agent.operation-ack.v1')) throw new Error('Operational checkpoint capability and task scope required');
      if (payload?.dispatch_action_id !== undefined && !this.status.capabilities.includes('agent.checkpoint-dispatch.v1')) throw new Error('Durable dispatch checkpoint capability required');
      checkpoint = checkpointExpectation(payload?.checkpoint, known, payload?.dispatch_action_id);
      if (payload?.recovery_delivery !== undefined) {
        const proof = payload.recovery_delivery;
        const finalized = this.recoveredCompletionReceipts.get(known.task_id)?.proof ?? this.recoveryDeliveryCommits.get(known.task_id)?.proof;
        if (!this.status.capabilities.includes('agent.operational-recovery-delivery.v1') || !isRecoveryDeliverySelection(proof) ||
            !finalized || proof.window_id !== finalized.window_id || proof.revision !== finalized.revision || proof.record_sha256 !== finalized.record_sha256 || !sameCheckpointScope(proof.scope, finalized.scope) ||
            payload.recovery !== undefined || payload.dispatch_action_id !== undefined || known.action_id !== null ||
            !sameCheckpointScope(proof.scope, checkpointScope(known)) || checkpoint.storage.kind !== 'normal' ||
            checkpoint.phase === 'commit' && checkpoint.revision !== proof.revision) throw new Error('Invalid or unsupported recovery delivery receipt');
        recoveryDelivery = structuredClone(proof);
      }
    }
    let acknowledgement: TaskAcknowledgementExpectation | undefined;
    if (type.startsWith('agent_') && typeof payload?.task_id === 'string' && this.status.capabilities.includes('agent.operation-ack.v1')) {
      const known = this.taskContexts.get(payload.task_id);
      if (!known && !['agent_start', 'agent_resume', 'agent_get_state', 'agent_recovery_admit'].includes(type)) throw new Error('Establish task scope before requesting an operation');
      const assessment = payload.assessment as Record<string, unknown> | undefined;
      const recoveryFailure = payload.recovery_failure as Record<string, unknown> | undefined;
      const action = payload.action as Record<string, unknown> | undefined;
      const dispatch = payload.dispatch as { action_id?: string; command_sha256?: string; context?: BrowserToolPlanningContext } | undefined;
      const tabReadback = payload.readback as NativeToolObservation | undefined;
      const terminal = payload.evidence as TerminalWindowCloseEvidence | undefined;
      const actionId = recoveryEffect ? null : terminalContinuation ? terminalContinuation.packet.action_id : type === 'agent_checkpoint' ? payload.dispatch_action_id : type === 'agent_record_window_close' ? terminal?.action_id : type === 'agent_transition_tab' ? tabReadback?.action_id : type === 'agent_begin_native_tool' ? dispatch?.action_id : ['agent_permission_resolve', 'agent_discard_action'].includes(type) ? payload.action_id :
        type === 'agent_action_result' ? action?.action_id : recoveryFailure?.action_id ?? assessment?.action_id;
      const actionGeneration = actionId == null ? null : type === 'agent_checkpoint' ? known?.observation_generation : terminalContinuation ? terminalContinuation.packet.before.generation : type === 'agent_assess_window_close' ? (assessment?.before as BrowserToolScope | undefined)?.generation : type === 'agent_record_window_close' ? terminal?.before.generation : type === 'agent_transition_tab' ? tabReadback?.before.generation : type === 'agent_begin_native_tool' ? dispatch?.context?.scope.generation : type === 'agent_effect_assessment' ? assessment?.before_generation :
        type === 'agent_completion_assessment' ? assessment?.generation : recoveryFailure?.generation ?? payload.generation;
      acknowledgement = { operation: type, taskId: payload.task_id,
        profileId: recoveryAdmission?.profile_id ?? (typeof payload.profile_id === 'string' ? payload.profile_id : known?.profile_id),
        tabId: recoveryAdmission?.target.tab_id ?? (type === 'agent_transition_tab' && (tabReadback?.state.kind === 'tabs' || tabReadback?.state.kind === 'tab_creation' || tabReadback?.state.kind === 'tab_close_handover') ? tabReadback.state.active_tab_id ?? undefined : typeof payload.tab_id === 'string' ? payload.tab_id : known?.tab_id),
        transitionFromTabId: terminalContinuation?.packet.before.tab_id ?? (type === 'agent_transition_tab' ? tabReadback?.before.tab_id : undefined),
        terminalTransition: terminalContinuation ? true : undefined,
        recoveryAdmissionReset: recoveryAdmission ? true : undefined,
        known, actionId: (actionId ?? null) as string | null, actionGeneration: actionGeneration as number | null,
        requestedGeneration: recoveryAdmission ? 0 : type === 'agent_observe' ? payload.generation as number : undefined,
        requestedRevision: (recoveryAdmission?.objective_revision ?? terminalContinuation?.packet.before.objective_revision ?? payload.objective_revision ?? recoveryFailure?.objective_revision ?? assessment?.objective_revision) as number | undefined };
    }
    const capabilityExpectation = type === 'provider_model_capabilities' ? {
      provider: payload?.provider as string, model: payload?.model as string, profileId: payload?.profile_id as string,
      revision: (payload?.image_exposure as { revision?: string } | undefined)?.revision ?? '',
      fingerprint: providerModelFingerprint(payload?.provider as string, payload?.model as string, payload?.endpoint as string | undefined),
    } : undefined;
    const recoveryCounters = Boolean(acknowledgement && this.status.capabilities.includes('agent.recovery-context.v1') && this.status.capabilities.includes('agent.recovery-counters.v1'));
    const recoveryDiagnostics = recoveryCounters && type === 'agent_next_action' && this.status.capabilities.includes('agent.recovery-diagnostics.v1');
    const interruptedPlanningTaskId = type === 'agent_next_action' && typeof payload?.task_id === 'string' ? payload.task_id : undefined;
    let envelope: Record<string, unknown> | undefined = { protocol_version: AGENT_PROTOCOL_VERSION, request_id: requestId, type, ...(recoveryDiagnostics ? { include_recovery_diagnostics: true } : {}), ...(recoveryCounters ? { include_recovery_counters: true } : {}), ...(acknowledgement ? { include_task_acknowledgement: true } : {}), ...(acknowledgement && this.status.capabilities.includes('agent.recovery-context.v1') ? { include_recovery_context: true } : {}), ...(payload === undefined ? {} : { payload }) };
    let raw = `${JSON.stringify(envelope)}\n`;
    envelope = undefined;
    const requestBytes = Buffer.byteLength(raw, 'utf8');
    if (requestBytes > MAX_PROTOCOL_LINE_BYTES) throw new Error('Sidecar request exceeds protocol limit');
    let localModelInterrupted = false;
    let profileWriteInterrupted = false;
    const interrupt = (error: Error): void => {
      const pending = this.pending.get(requestId);
      if (!pending) return;
      if (type === 'profile_store_write' && this.status.capabilities.includes('profile.storage-write-cancellation.v1')) {
        if (profileWriteInterrupted) return;
        profileWriteInterrupted = true;
        clearTimeout(pending.timeout);
        // A cancel ACK cannot prove a racing SQLite commit did not happen.
        // Keep the original request alive until its own result or connection loss.
        void this.request('cancel', { target_request_id: requestId }, 1_000).catch(() => {});
        return;
      }
      if ((type === 'model_chat' || type === 'vision_analyze') && this.status.capabilities.includes('models.request-cancellation.v1') || type === 'model_load' && this.status.capabilities.includes('models.load-cancellation.v1') || type === 'laya_decide' && this.status.capabilities.includes('laya.request-cancellation.v1')) {
        // Keep the original entry until a terminal reply or exact cancellation
        // ACK. A lost/malformed ACK alone cannot prove local inference settled.
        if (localModelInterrupted) return;
        localModelInterrupted = true;
        pending.localModelInterruption = error;
        clearTimeout(pending.timeout);
        pending.resolve = () => pending.reject(error);
        void this.request('cancel', { target_request_id: requestId }, 1_000).then(reply => {
          if (this.child !== child || this.protocolFault || reply?.type !== 'cancel_accepted' || reply.payload?.target_request_id !== requestId) return;
          if (this.pending.get(requestId) === pending) this.pending.delete(requestId);
          pending.reject(error);
        }, () => { /* Await the original terminal reply or connection teardown. */ });
        return;
      }
      clearTimeout(pending.timeout);
      this.pending.delete(requestId);
      const taskId = interruptedPlanningTaskId;
      if (taskId) this.interruptedPlanning.add(taskId);
      const supportsCancel = this.status.capabilities.includes('agent.request-cancellation.v1');
      const cancel = (error.name === 'AbortError' && type !== 'agent_next_action') ||
        supportsCancel && ((type === 'agent_observe' && recoveryObservation !== undefined) || recoveryGoal !== undefined || recoveryEffect !== undefined || recoveryFinalization !== undefined || ['agent_next_action', 'agent_recovery_admit', 'operational_recovery_release', 'operational_recovery_delivery_release', 'operational_recovery_abandon', 'agent_begin_native_tool', 'attachment_read', 'attachment_probe', 'provider_vision_assessment', 'provider_model_capabilities'].includes(type));
      void (async () => {
        try {
          if (this.child !== child || this.protocolFault) throw new Error('Interrupted request connection changed');
          if (cancel) {
            const reply = await this.request('cancel', { target_request_id: requestId }, 1_000);
            if (taskId && this.status.capabilities.includes('agent.undelivered-planning.v1')) {
              if (reply?.type !== 'cancel_accepted' || reply.payload?.target_request_id !== requestId) throw new Error('Invalid request cancellation acknowledgement');
              if (this.child !== child || this.protocolFault) throw new Error('Interrupted request connection changed');
              if (!acknowledgement?.known) throw new Error('Interrupted planning has no accepted task scope');
              await this.reconcileUndeliveredPlanningRequest(taskId, requestId, acknowledgement.known);
              if (this.child !== child || this.protocolFault) throw new Error('Interrupted request connection changed');
              this.interruptedPlanning.delete(taskId);
            }
          }
          pending.reject(error);
        } catch {
          const failure = new Error(taskId
            ? 'Interrupted planning has not been safely reconciled; new planning for this task is blocked.'
            : 'The interrupted request could not be confirmed cancelled.');
          failure.name = taskId ? 'PlanningReconciliationError' : 'RequestCancellationUnconfirmedError';
          pending.reject(failure);
        }
      })();
    };
    const responsePromise = new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => interrupt(new Error(`Sidecar request timed out: ${type}`)), timeoutMs);
      this.pending.set(requestId, {
        onResponseBytes,
        localLoadModelId: type === 'model_load' && typeof payload?.model_id === 'string' ? payload.model_id : undefined,
        recoveryAbandon, storageRelease, recoveryAdmission, recoveryObservation, recoveryGoal, recoveryInspection, recoveryEffect, recoveryFinalization, recoveryRelease, recoveryDelivery, recoveredDeliveryRelease,
        recoveryAdmissionOwner:recoveryAdmission&&typeof payload?.task_id==='string'?this.taskOwnerTokens.get(payload.task_id):undefined,
        expectsSuspension: type === 'agent_pause' && (payload?.operational_failure === true || payload?.observation_only === true),
        taskStorageExpectation: type === 'agent_start' ? { completionWindow:payload?.completion_delivery===true?payload.window_id as string:undefined,
          typedWindow:this.status.capabilities.includes(TYPED_EFFECT_CAPABILITY)&&isBrowserToolScope({task_id:payload?.task_id,profile_id:payload?.profile_id,tab_id:payload?.tab_id,window_id:payload?.window_id,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)})?payload?.window_id as string:undefined,
          storage: isCheckpointStorage(payload?.storage_scope) ? structuredClone(payload.storage_scope) : undefined } : undefined,
        checkpointExpectation: checkpoint,
        recoveredCompletionWindow: checkpoint ? (this.recoveredTaskWindows.get(checkpoint.scope.task_id)??this.ordinaryTaskWindows.get(checkpoint.scope.task_id))?.windowId : undefined,
        terminalAssessmentExpectation: type === 'agent_assess_window_close' && isTerminalWindowAssessment(payload?.assessment) ? this.terminalAssessmentExpectation(payload.assessment) : undefined,
        terminalCloseExpectation: type === 'agent_record_window_close' && isTerminalWindowCloseEvidence(payload?.evidence) ? this.terminalCloseExpectation(payload.evidence) : undefined,
        nativeTabTransitionExpectation: type === 'agent_transition_tab' && isNativeToolObservation(payload?.readback) && (payload.readback.state.kind === 'tabs' || payload.readback.state.kind === 'tab_creation' || payload.readback.state.kind === 'tab_close_handover') && payload.readback.state.active_tab_id ? {
          before: { ...payload.readback.before }, actionId: payload.readback.action_id, digest: payload.readback.command_sha256, targetTabId: payload.readback.state.active_tab_id,
        } : undefined,
        nativeDispatchExpectation: type === 'agent_begin_native_tool' && isBrowserToolPlanningContext((payload?.dispatch as any)?.context) ? {
          scope: { ...(payload!.dispatch as any).context.scope }, actionId: (payload!.dispatch as any).action_id, digest: (payload!.dispatch as any).command_sha256,
        } : undefined,
        nativeToolContext: type === 'agent_next_action' && isBrowserToolPlanningContext(payload?.native_tools) ? structuredClone(payload.native_tools) : undefined,
        nativeToolExpectation: type === 'agent_review_browser_tool' && isBrowserToolProposal(payload?.proposal) ? {
          scope: { ...payload.proposal.scope }, tool: payload.proposal.command.tool,
          digest: browserToolCommandDigest(payload.proposal.command), policy: browserToolPolicy(payload.proposal.command),
        } : undefined,
        operation: type, capabilityExpectation, terminalContinuation,
        cancelTarget: type === 'cancel' && typeof payload?.target_request_id === 'string' ? payload.target_request_id : undefined,
        consentSuspended: type === 'agent_permission_resolve' && (payload?.outcome === 'expired' || payload?.outcome === 'unavailable'),
        permissionApproved: type === 'agent_permission_resolve' && typeof payload?.approved === 'boolean' ? payload.approved : undefined,
        observationExpectation: type === 'agent_observe' ? {
          ...(isNativeToolObservation(payload?.native_tool) ? { native: { fingerprint: nativeToolObservationDigest(payload.native_tool), actionId: payload.native_tool.action_id,
            beforeGeneration: payload.native_tool.before.generation, revision: payload.native_tool.before.objective_revision } } : {}),
          generation: typeof payload?.generation === 'number' ? payload.generation : undefined,
          nodeCount: Array.isArray(payload?.nodes) ? payload.nodes.length : 0,
        } : undefined,
        assessmentExpectation: (recoveryGoal || recoveryEffect) ? undefined : assessmentReplyExpectation(type, payload?.assessment as Record<string, unknown> | undefined),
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
      ? modelAbortError(signal) : new DOMException('Request cancelled', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    const cleanupAbort = () => signal?.removeEventListener('abort', abort);
    void responsePromise.then(cleanupAbort, cleanupAbort);
    const acceptResponse = (response: any): any => {
      if (type !== 'shutdown' && (this.protocolFault || this.child !== child || this.currentStatus.state === 'error')) {
        if (type === 'profile_store_write') throw new ProfileStoreWriteOutcomeUnknownError();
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
          pending.reject(type === 'profile_store_write'
            ? new ProfileStoreWriteOutcomeUnknownError()
            : error);
        }
      }
    });
    onBytes?.(requestBytes);
    raw = ''; // The stream now owns any bytes still waiting for write/drain.
    if (!canWrite) {
      let cleanup = () => {};
      const drainPromise = new Promise<void>((resolve, reject) => {
        const onDrain = () => { cleanup(); resolve(); };
        const onError = (error: Error) => { cleanup(); reject(error); };
        cleanup = () => {
          child.stdin.removeListener('drain', onDrain);
          child.stdin.removeListener('error', onError);
        };
        child.stdin.once('drain', onDrain);
        child.stdin.once('error', onError);
      });
      return (async () => {
        try {
          const outcome = await Promise.race([
            drainPromise.then(() => ({ kind: 'drained' as const })),
            responsePromise.then((response) => ({ kind: 'response' as const, response })),
          ]);
          if (outcome.kind === 'response') return acceptResponse(outcome.response);
        } finally {
          cleanup();
        }
        return acceptResponse(await responsePromise);
      })();
    }
    return responsePromise.then(acceptResponse);
  }

  async classifyInstruction(instruction: string, cloudEnabled: boolean): Promise<IntentRoute | 'unclassified'> {
    if (!this.status.capabilities.includes('agent.intent-routing')) {
      throw new Error('Rust sidecar does not provide agent.intent-routing');
    }
    const result = await this.request('classify_instruction', {
      instruction,
      cloud_enabled: cloudEnabled,
    }, 150);
    const route = result?.payload?.route;
    if (result?.type !== 'intent_classification' || ![
      'direct_local_action', 'complex_cloud_escalation', 'direct_chat', 'unclassified',
    ].includes(route)) {
      throw new Error('Rust sidecar returned an invalid intent classification');
    }
    return route;
  }

  async startTask(taskId: string, instruction: string, cloudEnabled: boolean, profileId: string, tabId: string, routeOverride?: IntentRoute, maxSteps = 40, permissionRules: SidecarPermissionRule[] = [], verificationLimits?: SidecarEffectVerificationLimits, windowId?: string, storageScope?: CheckpointStorage): Promise<{ route: string; state: SidecarAgentState }> {
    if (storageScope !== undefined && (!isCheckpointStorage(storageScope) || storageScope.profile_id !== profileId || !this.status.capabilities.includes('agent.task-storage.v1'))) throw new Error('Task storage scope is invalid or unsupported');
    const storage = storageScope ? structuredClone(storageScope) : undefined;
    if (!profileId.trim() || !tabId.trim()) throw new Error('Agent tasks require a browser profile and tab');
    if (!this.status.capabilities.includes('agent.task-state')) {
      throw new Error('Rust sidecar does not provide agent.task-state');
    }
    const checkedLimits = verificationLimits ? validateEffectVerificationLimits(verificationLimits) : undefined;
    if (windowId !== undefined && (!this.status.capabilities.includes('agent.native-tool-contract.v1') ||
        !isBrowserToolScope({ task_id: taskId, profile_id: profileId, tab_id: tabId, window_id: windowId, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) }))) {
      throw new Error('Invalid or unsupported native tool window scope');
    }
    if (checkedLimits && !this.status.capabilities.includes('agent.effect-verification.v1')) {
      throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
    }
    if (windowId !== undefined && this.status.capabilities.includes(TYPED_EFFECT_CAPABILITY) &&
        this.typedTaskWindows.size >= 128 && !this.typedTaskWindows.has(taskId)) throw new Error('Typed task window capacity unavailable');
    const completionDelivery=storage?.kind==='normal'&&windowId!==undefined&&['direct_local_action','complex_cloud_escalation'].includes(routeOverride??'')&&this.status.capabilities.includes('agent.operational-completion-delivery.v1');
    const result = await this.request('agent_start', {
      ...(completionDelivery?{completion_delivery:true}:{}),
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
    if (payload.route !== 'existing_task' && payload.state.status !== (payload.route === 'direct_chat' ? 'Completed' : 'Planning')) throw new Error('Rust sidecar returned an inconsistent task-start state');
    if (storage ? !isCheckpointStorage(payload.storage_scope) || !sameCheckpointStorage(storage, payload.storage_scope) : Object.hasOwn(payload, 'storage_scope')) throw new Error('Rust sidecar returned an inconsistent task storage scope');
    return { route: payload.route, state: payload.state };
  }

  /** Trusted host query. A catalog entry never admits or resumes a task. */
  async listOperationalRecovery(profileId: string): Promise<OperationalRecoveryCatalog> {
    if (!isRecoveryProfile(profileId) || !this.status.capabilities.includes('profile.operational-recovery-catalog.v1')) {
      throw new Error('Invalid or unsupported operational recovery catalog');
    }
    const result = await this.request('operational_recovery_list', { profile_id: profileId }, 10000);
    if (result?.type !== 'operational_recovery_catalog' || !result.payload || Object.keys(result.payload).length !== 1 || !Object.hasOwn(result.payload, 'catalog')) {
      throw new Error('Operational recovery catalog unavailable; retain journal');
    }
    return parseOperationalRecoveryCatalog(result.payload.catalog, profileId);
  }

  async discardOperationalRecovery(profileId: string, entry: OperationalRecoveryEntry): Promise<void> {
    if (!isRecoveryProfile(profileId) || !this.status.capabilities.includes('profile.operational-recovery-discard.v1')) {
      throw new Error('Invalid or unsupported operational recovery discard');
    }
    const checked = parseOperationalRecoveryCatalog({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
    if (checked.disposition !== 'suspended' || checked.active_owner) throw new Error('Only an unowned suspended task can be discarded');
    const selection = { profile_id: profileId, task_id: checked.task_id, revision: checked.revision, record_sha256: checked.record_sha256 };
    const child = this.child;
    const result = await this.request('operational_recovery_discard', { selection }, 10000);
    if (child !== this.child || this.status.state !== 'ready' || !this.status.capabilities.includes('profile.operational-recovery-discard.v1') ||
        result?.type !== 'operational_recovery_discarded' || !result.payload || Object.keys(result.payload).length !== 1 || !Object.hasOwn(result.payload, 'selection')) {
      throw new Error('Operational recovery discard was not confirmed; refresh saved tasks');
    }
    const returned = result.payload.selection;
    if (!returned || Object.keys(returned).length !== 4 || returned.profile_id !== selection.profile_id || returned.task_id !== selection.task_id ||
        returned.revision !== selection.revision || returned.record_sha256 !== selection.record_sha256) {
      throw new Error('Operational recovery discard returned a different selection');
    }
  }

  /** Exact minimized templates only; this cannot claim or resume the source. */
  async getOperationalRecoveryInputs(profileId: string, entry: OperationalRecoveryEntry): Promise<RecoveryInputCatalog> {
    if (!isRecoveryProfile(profileId) || !this.status.capabilities.includes('profile.operational-recovery-inputs.v1')) throw new Error('Invalid or unsupported recovery input catalog');
    const checked = parseOperationalRecoveryCatalog({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
    if (checked.active_owner) throw new Error('Recovery input source is already owned');
    const selection = { profile_id: profileId, task_id: checked.task_id, objective_revision: checked.objective_revision, revision: checked.revision, record_sha256: checked.record_sha256 };
    const connection = this.child, epoch = this.recoveryInputCatalogEpoch;
    const result = await this.request('operational_recovery_inputs', { selection: { ...selection } }, 10000);
    if (connection !== this.child || epoch !== this.recoveryInputCatalogEpoch || this.status.state !== 'ready' || !this.status.capabilities.includes('profile.operational-recovery-inputs.v1')) throw new Error('Recovery input catalog scope changed');
    if (result?.type !== 'operational_recovery_inputs' || !result.payload || Object.keys(result.payload).length !== 1 || !Object.hasOwn(result.payload, 'inputs')) throw new Error('Recovery input catalog unavailable; retain journal');
    const parsed = parseRecoveryInputCatalog(result.payload.inputs, profileId, checked), key = this.recoveryInputSourceKey(profileId, checked);
    if (!this.recoveryInputCatalogs.has(key) && this.recoveryInputCatalogs.size >= 32) this.recoveryInputCatalogs.delete(this.recoveryInputCatalogs.keys().next().value!);
    this.recoveryInputCatalogs.set(key, structuredClone(parsed));
    return parsed;
  }

  private recoveryInputSourceKey(profileId: string, entry: OperationalRecoveryEntry): string {
    return JSON.stringify([profileId, entry.task_id, entry.objective_revision, entry.revision, entry.record_sha256]);
  }
  private validateRecoveryReentry(profileId: string, entry: OperationalRecoveryEntry, reentry: unknown): void {
    if (!entry.needs_user_input || !isRecoveryReentryReferences(reentry) || !this.status.capabilities.includes(reentry.fields === undefined ? 'agent.recovery-input-reference.v1' : 'agent.recovery-input-fields.v1')) throw new Error('Invalid or unsupported recovery input references');
    const matches = reentry.fields === undefined ? recoveryReentryMatchesObjective(entry.objective, reentry)
      : recoveryReentryMatchesCatalog(profileId, entry, reentry, this.recoveryInputCatalogs.get(this.recoveryInputSourceKey(profileId, entry)));
    if (!matches) throw new Error('Recovery input references require their exact source catalog');
  }

  /** At most one exact metadata retry, never a browser action or approval.
   * Connection/owner/context guards are checked again after a real timeout. */
  private async recoveryMetadataRequest(type:'agent_recovery_admit'|'agent_checkpoint',payload:Record<string,unknown>,timeoutMs:number,signal:AbortSignal|undefined,current:()=>void):Promise<any> {
    const connection=this.child,frozen=structuredClone(payload);
    const send=()=>{current();if(!connection||this.child!==connection||this.protocolFault||this.status.state!=='ready')throw new Error('Recovery metadata connection changed');return this.request(type,structuredClone(frozen),timeoutMs,signal);};
    try{return await send();}catch(error){
      if(!(error instanceof Error)||error.message!==`Sidecar request timed out: ${type}`||signal?.aborted)throw error;
      return send();
    }
  }

  private gatedReleaseIsCurrent(admission:RecoveryAdmissionReceipt):boolean {
    const current=this.recoveryAdmissions.get(admission.task_id),id=admission.task_id;
    if(!current||!sameRecoveryAdmission(current.source,admission.source)||current.claimed_revision!==admission.claimed_revision||current.claimed_sha256!==admission.claimed_sha256||current.source.profile_id!==admission.source.profile_id||
        current.source.objective_revision!==admission.source.objective_revision||current.source.target.window_id!==admission.source.target.window_id||current.source.target.tab_id!==admission.source.target.tab_id)return false;
    return ![...this.pending.values()].some(p=>p.taskId===id&&!['agent_checkpoint','agent_get_state'].includes(p.operation));
  }

  private attemptIsCurrent(attempt:RecoveryAttempt):boolean {
    return this.recoveryAttempts.get(attempt.handle.taskId)===attempt&&this.child===attempt.connection&&this.status.state==='ready'&&!this.protocolFault&&
      this.taskOwnerTokens.get(attempt.handle.taskId)===attempt.owner;
  }

  private validateAttemptRetirement(attempt:RecoveryAttempt,value:unknown):RecoveryAbandonReceipt {
    const receipt=validateRecoveryAbandonReceipt(value,attempt.handle.taskId,attempt.admission);
    const minimum=this.recoveryFinalizationReceipts.has(attempt.handle.taskId)?2:this.recoveryAdmissions.has(attempt.handle.taskId)?1:0;
    if(({not_admitted:0,admitted:1,finalized:2}[receipt.stage])<minimum)throw new Error('Recovery attempt retirement contradicts accepted ownership');
    return receipt;
  }

  createOperationalRecoveryAttempt(profileId:string,entry:OperationalRecoveryEntry,target:RecoveryAdmissionRequest['target'],cloudEnabled=false,reentry?:RecoveryReentryReferences):RecoveryAttemptHandle {
    const item=parseOperationalRecoveryCatalog({schema_version:1,profile_id:profileId,entries:[entry]},profileId).entries[0];
    if (reentry !== undefined) this.validateRecoveryReentry(profileId, item, reentry);
    const token=randomUUID();
    const admission:RecoveryAdmissionRequest={attempt_id:token,profile_id:profileId,objective_revision:item.objective_revision,revision:item.revision,record_sha256:item.record_sha256,target:structuredClone(target),cloud_enabled:cloudEnabled,decision:'recover',expected_budget:structuredClone(item.budget),expected_stage:item.stage,expected_missing_input:item.needs_user_input,...(reentry !== undefined ? {reentry:structuredClone(reentry)} : {})};
    const prior=this.recoveryAttempts.get(item.task_id);
    if(!this.child||this.status.state!=='ready'||this.protocolFault||!this.status.capabilities.includes('profile.operational-recovery-abandon.v1')||!this.status.capabilities.includes('agent.operational-recovery-attempt-id.v1')||item.active_owner||this.taskOwnerTokens.has(item.task_id)||this.taskContexts.has(item.task_id)||!isRecoveryAdmissionRequest(admission)||prior&&prior.phase!=='abandoned'||[...this.pending.values()].some(p=>p.taskId===item.task_id&&p.operation!=='agent_get_state'))throw new Error('Recovery attempt cannot be established');
    if(!prior&&this.recoveryAttempts.size>=32) {
      const retired=[...this.recoveryAttempts].find(([,a])=>a.phase==='abandoned');
      if(!retired)throw new Error('Recovery attempt capacity unavailable');
      this.recoveryAttempts.delete(retired[0]);
    }
    const handle={taskId:item.task_id,token};
    this.recoveryAttempts.set(item.task_id,{handle,admission,connection:this.child,owner:this.taskOwnerTokens.get(item.task_id),phase:'active'});
    return {...handle};
  }

  private recoveryAttempt(handle:RecoveryAttemptHandle):RecoveryAttempt {
    const attempt=this.recoveryAttempts.get(handle?.taskId);
    if(!attempt||attempt.handle.token!==handle.token||!this.attemptIsCurrent(attempt))throw new Error('Recovery attempt no longer owns this connection/task');
    return attempt;
  }

  async admitOperationalRecoveryAttempt(handle:RecoveryAttemptHandle,signal?:AbortSignal):Promise<RecoveryAdmissionReceipt> {
    const attempt=this.recoveryAttempt(handle);
    if(attempt.phase!=='active')throw new Error('Recovery attempt is retiring');
    return this.admitRecoverySource(handle.taskId,structuredClone(attempt.admission),signal);
  }

  /** Retire cleanup authority synchronously before entering the ordinary loop. */
  finishOperationalRecoveryAttempt(handle:RecoveryAttemptHandle):void {
    const attempt=this.recoveryAttempt(handle);
    if(attempt.phase!=='active'||!this.recoveryFinalizationReceipts.has(handle.taskId))throw new Error('Recovery attempt is not ready for handoff');
    this.recoveryAttempts.delete(handle.taskId);
  }

  async abandonOperationalRecoveryAttempt(handle:RecoveryAttemptHandle):Promise<RecoveryAbandonReceipt> {
    const attempt=this.recoveryAttempt(handle),taskId=attempt.handle.taskId;
    if(attempt.receipt)return structuredClone(attempt.receipt);
    if(attempt.cleanup)return attempt.cleanup;
    if([...this.pending.values()].some(p=>p.taskId===taskId))throw new Error('Recovery attempt still has an in-flight operation');
    attempt.phase='abandoning';
    const cleanup=(async()=>{
      const reply=await this.request('operational_recovery_abandon',{task_id:taskId,admission:structuredClone(attempt.admission)},REQUEST_TIMEOUT_MS);
      if(!this.attemptIsCurrent(attempt)||reply?.type!=='operational_recovery_abandoned')throw new Error('Recovery attempt retirement unconfirmed');
      const receipt=this.validateAttemptRetirement(attempt,reply.payload.receipt);
      // Do not silently reject another pending operation as part of cleanup.
      if([...this.pending.values()].some(p=>p.taskId===taskId))throw new Error('Recovery attempt has pending readback');
      this.taskContexts.delete(taskId);this.taskOwnerTokens.delete(taskId);this.taskStorageScopes.delete(taskId);this.recoveryAdmissions.delete(taskId);this.recoveryFinalizationReceipts.delete(taskId);this.recoveryDeliveryCommits.delete(taskId);this.recoveredTaskWindows.delete(taskId);this.ordinaryTaskWindows.delete(taskId);this.typedTaskWindows.delete(taskId);this.recoveredCompletionReceipts.delete(taskId);this.recoveryContexts.delete(taskId);this.nativeObservationContexts.delete(taskId);this.nativeTabTransitions.delete(taskId);this.terminalStages.delete(taskId);this.interruptedPlanning.delete(taskId);
      for(const [key,witness]of this.beforeFrameWitnesses)if(witness.task_id===taskId)this.beforeFrameWitnesses.delete(key);
      attempt.owner=undefined;attempt.phase='abandoned';attempt.receipt=structuredClone(receipt);return receipt;
    })();
    attempt.cleanup=cleanup;
    try{return await cleanup;}catch(error){if(this.recoveryAttempts.get(taskId)===attempt){attempt.phase='active';attempt.cleanup=undefined;}throw error;}
  }

  /** Host-selected admission only: execution stays gated until fresh reconciliation. */
  async admitOperationalRecovery(profileId: string, entry: OperationalRecoveryEntry, target: RecoveryAdmissionRequest['target'], cloudEnabled = false, signal?: AbortSignal, reentry?: RecoveryReentryReferences): Promise<RecoveryAdmissionReceipt> {
    const item = parseOperationalRecoveryCatalog({ schema_version: 1, profile_id: profileId, entries: [entry] }, profileId).entries[0];
    if (item.active_owner) throw new Error('Recovery task already has an owner');
    if (reentry !== undefined) this.validateRecoveryReentry(profileId, item, reentry);
    const admission: RecoveryAdmissionRequest = { profile_id: profileId, objective_revision: item.objective_revision, revision: item.revision, record_sha256: item.record_sha256,
      target: structuredClone(target), cloud_enabled: cloudEnabled, decision: 'recover', expected_budget: structuredClone(item.budget), expected_stage: item.stage, expected_missing_input: item.needs_user_input, ...(reentry !== undefined ? {reentry:structuredClone(reentry)} : {}) };
    return this.admitRecoverySource(item.task_id,admission,signal);
  }

  private async admitRecoverySource(taskId:string,admission:RecoveryAdmissionRequest,signal?:AbortSignal):Promise<RecoveryAdmissionReceipt> {
    const owner=this.taskOwnerTokens.get(taskId),prior=this.taskContexts.get(taskId);
    const current=()=>{const known=this.taskContexts.get(taskId);if(signal?.aborted)throw new DOMException('Recovery admission cancelled','AbortError');
      if(this.taskOwnerTokens.get(taskId)!==owner||(prior?!known||!sameCheckpointScope(checkpointScope(prior),checkpointScope(known))||prior.action_id!==known.action_id||prior.action_generation!==known.action_generation:known!==undefined))throw new Error('Recovery admission owner changed');};
    const result = await this.recoveryMetadataRequest('agent_recovery_admit', { task_id: taskId, admission }, 10000, signal,current);
    if (result?.type !== 'agent_recovery_admitted') throw new Error('Operational recovery admission unconfirmed; retain journal');
    return validateRecoveryAdmissionReply(result.payload.receipt, result.payload.state, taskId, admission);
  }

  /** Detach a gated recovery owner while preserving its journal and counters. */
  async releaseOperationalRecovery(admission:RecoveryAdmissionReceipt,signal?:AbortSignal):Promise<void> {
    const taskId=admission?.task_id,receipt=this.recoveryAdmissions.get(taskId);
    if(!receipt||!admission||!sameRecoveryAdmission(receipt.source,admission.source)||!this.gatedReleaseIsCurrent(admission)||admission.claimed_revision!==receipt.claimed_revision||admission.claimed_sha256!==receipt.claimed_sha256||admission.source.objective_revision!==receipt.source.objective_revision||admission.source.target.window_id!==receipt.source.target.window_id)throw new Error('The original accepted recovery admission is required');
    const binding:RecoveryObservationBinding={schema_version:1,window_id:admission.source.target.window_id,objective_revision:admission.source.objective_revision,claimed_revision:admission.claimed_revision,claimed_sha256:admission.claimed_sha256};
    const result=await this.request('operational_recovery_release',{task_id:taskId,binding},REQUEST_TIMEOUT_MS,signal);
    if(result?.type!=='operational_recovery_released'||!this.gatedReleaseIsCurrent(admission))throw new Error('Recovery owner release unconfirmed; preserve journal');
    for(const [id,pending]of this.pending)if(pending.taskId===taskId){clearTimeout(pending.timeout);this.pending.delete(id);pending.reject(new Error('Recovery owner released'));}
    this.taskContexts.delete(taskId);this.taskOwnerTokens.delete(taskId);this.taskStorageScopes.delete(taskId);this.recoveryAdmissions.delete(taskId);this.recoveryFinalizationReceipts.delete(taskId);this.recoveryDeliveryCommits.delete(taskId);this.recoveredTaskWindows.delete(taskId);this.ordinaryTaskWindows.delete(taskId);this.typedTaskWindows.delete(taskId);this.recoveredCompletionReceipts.delete(taskId);this.recoveryContexts.delete(taskId);this.nativeObservationContexts.delete(taskId);this.nativeTabTransitions.delete(taskId);this.terminalStages.delete(taskId);this.interruptedPlanning.delete(taskId);
    for(const [key,witness]of this.beforeFrameWitnesses)if(witness.task_id===taskId)this.beforeFrameWitnesses.delete(key);
  }

  /** Trusted main-process teardown barrier. No model tool or renderer endpoint. */
  async releaseOperationalStorage(storage: CheckpointStorage): Promise<void> {
    if (!isCheckpointStorage(storage)) throw new Error('Invalid operational storage release');
    const result = await this.request('operational_storage_release', { storage: structuredClone(storage) }, 30000);
    if (result?.type !== 'operational_storage_released') throw new Error('Operational storage release incomplete; retain host data and retry cleanup');
  }

  private forgetReleasedStorage(storage: CheckpointStorage): void {
    for (const [id, context] of this.taskContexts) {
      if (storage.kind === 'normal' ? context.profile_id === storage.profile_id :
          this.taskStorageScopes.has(id) && sameCheckpointStorage(this.taskStorageScopes.get(id)!, storage)) {
        this.taskContexts.delete(id);this.taskOwnerTokens.delete(id); this.taskStorageScopes.delete(id); this.recoveryAdmissions.delete(id); this.recoveryFinalizationReceipts.delete(id);this.recoveryDeliveryCommits.delete(id);this.recoveredTaskWindows.delete(id);this.ordinaryTaskWindows.delete(id);this.typedTaskWindows.delete(id);this.recoveredCompletionReceipts.delete(id); this.terminalStages.delete(id);
        this.nativeTabTransitions.delete(id); this.nativeObservationContexts.delete(id); this.recoveryContexts.delete(id); this.interruptedPlanning.delete(id);
        for (const [key, witness] of this.beforeFrameWitnesses) if (witness.task_id === id) this.beforeFrameWitnesses.delete(key);
      }
    }
    if (storage.kind === 'normal') for (const [id, receipt] of this.recoveryAdmissions) if (receipt.source.profile_id === storage.profile_id) this.recoveryAdmissions.delete(id);
    if(storage.kind==='normal')for(const [id,receipt]of this.recoveryFinalizationReceipts)if(receipt.source.profile_id===storage.profile_id){this.recoveryFinalizationReceipts.delete(id);this.recoveryDeliveryCommits.delete(id);}
    if(storage.kind==='normal'){this.recoveryInputCatalogEpoch++;for(const [id,owner]of this.ordinaryTaskWindows)if(owner.profileId===storage.profile_id)this.ordinaryTaskWindows.delete(id);for(const [id,owner]of this.typedTaskWindows)if(owner.profileId===storage.profile_id)this.typedTaskWindows.delete(id);}
    if(storage.kind==='normal')for(const [key,catalog]of this.recoveryInputCatalogs)if(catalog.selection.profile_id===storage.profile_id)this.recoveryInputCatalogs.delete(key);
    if(storage.kind==='normal')for(const [id,attempt]of this.recoveryAttempts)if(attempt.admission.profile_id===storage.profile_id)this.recoveryAttempts.delete(id);
    if(storage.kind==='normal')for(const [id,release]of this.recoveredDeliveryReleases)if(release.selection.scope.profile_id===storage.profile_id)this.recoveredDeliveryReleases.delete(id);
    if(storage.kind==='normal')for(const [id,origin]of this.recoveredTaskWindows)if(origin.profileId===storage.profile_id){this.recoveredTaskWindows.delete(id);this.ordinaryTaskWindows.delete(id);this.typedTaskWindows.delete(id);this.recoveredCompletionReceipts.delete(id);this.recoveryDeliveryCommits.delete(id);}
    // Also retire metadata retained without a task ACK in older negotiated modes.
    for (const [id, scope] of this.taskStorageScopes) if (storage.kind === 'normal' ? scope.profile_id === storage.profile_id : sameCheckpointStorage(scope, storage)) this.taskStorageScopes.delete(id);
  }

  /** Metadata write only. The caller supplies live minimization and a physical
   * profile/partition ownership guard; this never restores or replays a task. */
  async finalizeOperationalRecovery(taskId:string,windowId:string,goal:{status:'complete'|'pending'|'uncertain';assessmentSha256:string},effectSha256:string|null,minimize:(value:string)=>CheckpointText,
    options:{isCurrent:()=>boolean;signal?:AbortSignal}):Promise<{receipt:CommittedCheckpoint;state:SidecarAgentState}> {
    const receipt=this.recoveryAdmissions.get(taskId),known=this.taskContexts.get(taskId);
    if(!receipt||!known||windowId!==receipt.source.target.window_id||typeof minimize!=='function'||typeof options?.isCurrent!=='function')throw new Error('Recovery owner, minimizer and current context required');
    const selection:RecoveryFinalizationSelection={binding:{schema_version:1,window_id:windowId,objective_revision:receipt.source.objective_revision,claimed_revision:receipt.claimed_revision,claimed_sha256:receipt.claimed_sha256},
      generation:known.observation_generation,observation_fingerprint:known.observation_fingerprint!,goal_assessment_sha256:goal.assessmentSha256,goal_status:goal.status,effect_assessment_sha256:effectSha256};
    const original=checkpointScope(known),storage:CheckpointStorage={kind:'normal',profile_id:receipt.source.profile_id};
    const owner=this.taskOwnerTokens.get(taskId);
    const current=()=>{const state=this.taskContexts.get(taskId);if(options.signal?.aborted)throw new DOMException('Recovery finalization cancelled','AbortError');if(this.taskOwnerTokens.get(taskId)!==owner||!state||!sameCheckpointScope(original,checkpointScope(state))||options.isCurrent()!==true)throw new Error('Recovery finalization context changed');};
    current();const prepare={phase:'prepare' as const,storage};
    const reply=await this.recoveryMetadataRequest('agent_checkpoint',{task_id:taskId,checkpoint:prepare,recovery:selection},REQUEST_TIMEOUT_MS,options.signal,current);
    if(reply?.type!=='agent_recovery_finalization')throw new Error(reply?.payload?.message??'Recovery finalization preparation rejected');
    const prepared=validateCheckpointReply(reply.payload.result,checkpointExpectation(prepare,known));if(prepared.phase!=='prepared')throw new Error('Invalid recovery preparation');
    current();const texts=prepared.texts.map(value=>{current();const text=minimizeCheckpointText(value,minimize(value));current();return text;});
    const commit={phase:'commit' as const,storage,source_sha256:prepared.source_sha256,expected_revision:prepared.expected_revision,texts};
    current();const result=await this.recoveryMetadataRequest('agent_checkpoint',{task_id:taskId,checkpoint:commit,recovery:selection},REQUEST_TIMEOUT_MS,options.signal,current);
    if(result?.type!=='agent_recovery_finalization')throw new Error(result?.payload?.message??'Recovery finalization rejected; reconcile metadata before retry');
    const committed=validateCheckpointReply(result.payload.result,checkpointExpectation(commit,known));if(committed.phase!=='committed')throw new Error('Invalid recovery finalization receipt');
    current();return {receipt:committed,state:result.payload.state};
  }

  async writeTaskCheckpoint(taskId: string, storage: CheckpointStorage, minimize: (value: string) => CheckpointText,
    options: { isCurrent: () => boolean; signal?: AbortSignal; dispatchActionId?: string; recoveryDelivery?: RecoveryDeliverySelection }): Promise<CommittedCheckpoint> {
    if (!isCheckpointStorage(storage) || typeof minimize !== 'function' || typeof options?.isCurrent !== 'function') throw new Error('Checkpoint minimizer and ownership guard required');
    const owner = structuredClone(storage);
    const dispatchActionId = options.dispatchActionId;
    const dispatch = dispatchActionId !== undefined ? { dispatch_action_id: dispatchActionId } : {};
    const delivery = options.recoveryDelivery === undefined ? {} : { recovery_delivery: structuredClone(options.recoveryDelivery) };
    if (delivery.recovery_delivery && this.recoveryDeliveryCommits.size >= 32 && !this.recoveryDeliveryCommits.has(taskId)) {
      const retired = [...this.recoveryDeliveryCommits].find(([, entry]) => entry.confirmed);
      if (retired) this.recoveryDeliveryCommits.delete(retired[0]);
      else throw new Error('Recovery delivery retry capacity unavailable');
    }
    const known = this.taskContexts.get(taskId);
    if (!known || owner.profile_id !== known.profile_id) throw new Error('Checkpoint task scope unavailable');
    checkpointExpectation({ phase: 'prepare', storage: owner }, known, dispatchActionId);
    if (dispatchActionId !== undefined && !this.status.capabilities.includes('agent.checkpoint-dispatch.v1')) throw new Error('Durable dispatch checkpoint capability required');
    const original = checkpointScope(known);
    let preparedActionBound = false;
    const current = () => {
      const state = this.taskContexts.get(taskId);
      if (options.signal?.aborted) throw new DOMException('Checkpoint cancelled', 'AbortError');
      if (!state || !sameCheckpointScope(original, checkpointScope(state)) || dispatchActionId !== undefined && ((preparedActionBound || state.action_id !== null) && (state.action_id !== dispatchActionId || state.action_generation !== original.generation)) || options.isCurrent() !== true) throw new Error('Checkpoint owner or task scope changed');
    };
    current();
    const prepareRequest = { phase: 'prepare' as const, storage: owner };
    const preparedReply = await this.request('agent_checkpoint', { task_id: taskId, ...dispatch, ...delivery, checkpoint: prepareRequest }, REQUEST_TIMEOUT_MS, options.signal);
    if (preparedReply?.type !== 'agent_checkpoint_result') throw new Error('Checkpoint preparation rejected');
    const prepared = validateCheckpointReply(preparedReply.payload?.result, checkpointExpectation(prepareRequest, known, dispatchActionId));
    if (prepared.phase !== 'prepared') throw new Error('Checkpoint preparation phase mismatch');
    preparedActionBound = dispatchActionId !== undefined;
    current();
    const texts = prepared.texts.map(value => {
      current(); const text = minimizeCheckpointText(value, minimize(value)); current(); return text;
    });
    const commit = { phase: 'commit' as const, storage: owner, source_sha256: prepared.source_sha256, expected_revision: prepared.expected_revision, texts };
    current();
    if (delivery.recovery_delivery) this.recoveryDeliveryCommits.set(taskId, { proof: structuredClone(delivery.recovery_delivery), commit: structuredClone(commit), confirmed: false });
    const committedReply = await this.request('agent_checkpoint', { task_id: taskId, ...dispatch, ...delivery, checkpoint: commit }, REQUEST_TIMEOUT_MS, options.signal);
    if (committedReply?.type !== 'agent_checkpoint_result') throw new Error('Checkpoint commit rejected; reconcile metadata before retry');
    const receipt = validateCheckpointReply(committedReply.payload?.result, checkpointExpectation(commit, known, dispatchActionId));
    current();
    if (receipt.phase !== 'committed') throw new Error('Checkpoint commit phase mismatch');
    if (delivery.recovery_delivery) { const retry = this.recoveryDeliveryCommits.get(taskId); if (retry) retry.confirmed = true; }
    if (delivery.recovery_delivery) { this.recoveredCompletionReceipts.delete(taskId); this.recoveredTaskWindows.delete(taskId);this.ordinaryTaskWindows.delete(taskId);this.typedTaskWindows.delete(taskId); }
    return receipt;
  }

  async confirmRecoveredTaskDelivery(receipt: CommittedCheckpoint, windowId: string, minimize: (value: string) => CheckpointText,
    options: { isCurrent: () => boolean; signal?: AbortSignal }): Promise<CommittedCheckpoint> {
    const proof: RecoveryDeliverySelection = { window_id: windowId, scope: structuredClone(receipt.scope), revision: receipt.revision, record_sha256: receipt.record_sha256 };
    if (receipt.phase !== 'committed' || receipt.schema_version !== 1 || receipt.dispatch_action_id !== undefined || receipt.storage.kind !== 'normal' ||
        receipt.storage.profile_id !== receipt.scope.profile_id || !isRecoveryDeliverySelection(proof)) throw new Error('Original committed normal recovery receipt required');
    const cached = this.recoveryDeliveryCommits.get(proof.scope.task_id);
    if (cached) {
      const current = () => {
        const known = this.taskContexts.get(proof.scope.task_id);
        if (options.signal?.aborted) throw new DOMException('Recovery delivery cancelled', 'AbortError');
        if (!known || !sameCheckpointScope(proof.scope, checkpointScope(known)) || options.isCurrent() !== true || cached.proof.window_id !== proof.window_id ||
            cached.proof.revision !== proof.revision || cached.proof.record_sha256 !== proof.record_sha256 || !sameCheckpointScope(cached.proof.scope, proof.scope)) throw new Error('Recovery delivery retry scope changed');
        return known;
      };
      const known = current();
      const commit = structuredClone(cached.commit);
      const reply = await this.request('agent_checkpoint', { task_id: proof.scope.task_id, checkpoint: commit, recovery_delivery: proof }, REQUEST_TIMEOUT_MS, options.signal);
      current();
      if (reply?.type !== 'agent_checkpoint_result') throw new Error('Recovery delivery retry rejected');
      const result = validateCheckpointReply(reply.payload.result, checkpointExpectation(commit, known));
      if (result.phase !== 'committed') throw new Error('Recovery delivery retry phase changed');
      cached.confirmed = true;
      this.recoveredCompletionReceipts.delete(proof.scope.task_id); this.recoveredTaskWindows.delete(proof.scope.task_id);this.ordinaryTaskWindows.delete(proof.scope.task_id);
      return result;
    }
    return this.writeTaskCheckpoint(proof.scope.task_id, receipt.storage, minimize, { ...options, recoveryDelivery: proof });
  }

  private deliveryReleaseIsCurrent(selection: RecoveryDeliverySelection): boolean {
    const id=selection.scope.task_id,known=this.taskContexts.get(id);
    if([...this.pending.values()].some(p=>p.taskId===id&&!['agent_checkpoint','agent_get_state'].includes(p.operation)))return false;
    if(known){const current=this.recoveredCompletionReceipts.get(id)?.proof??this.recoveryDeliveryCommits.get(id)?.proof;
      return Boolean(current&&sameRecoveryDeliverySelection(current,selection)&&sameCheckpointScope(checkpointScope(known),selection.scope));}
    const settled=this.recoveredDeliveryReleases.get(id);
    return !this.recoveryAdmissions.has(id)&&!this.recoveredTaskWindows.has(id)&&Boolean(settled&&sameRecoveryDeliverySelection(settled.selection,selection));
  }

  /** Administrative, metadata-only retirement of the exact completed owner.
   * The native read determines delivered vs recoverable; no journal write. */
  async releaseRecoveredTaskDelivery(receipt: CommittedCheckpoint, windowId: string, signal?:AbortSignal):Promise<RecoveryDeliveryRelease> {
    if(receipt?.phase!=='committed'||receipt.schema_version!==1||receipt.dispatch_action_id!==undefined||receipt.storage.kind!=='normal'||receipt.storage.profile_id!==receipt.scope.profile_id)throw new Error('Committed normal recovery receipt required');
    const selection:RecoveryDeliverySelection={window_id:windowId,scope:structuredClone(receipt.scope),revision:receipt.revision,record_sha256:receipt.record_sha256};
    const reply=await this.request('operational_recovery_delivery_release',{selection},REQUEST_TIMEOUT_MS,signal);
    if(reply?.type!=='operational_recovery_delivery_released'||!this.deliveryReleaseIsCurrent(selection))throw new Error('Completed recovery owner release unconfirmed; preserve journal');
    const result=validateRecoveryDeliveryRelease(reply.payload.release,selection),id=selection.scope.task_id;
    for(const [requestId,pending]of this.pending)if(pending.taskId===id){clearTimeout(pending.timeout);this.pending.delete(requestId);pending.reject(new Error('Completed recovery owner released'));}
    this.taskContexts.delete(id);this.taskOwnerTokens.delete(id);this.taskStorageScopes.delete(id);this.recoveryAdmissions.delete(id);this.recoveryFinalizationReceipts.delete(id);this.recoveryDeliveryCommits.delete(id);this.recoveredTaskWindows.delete(id);this.ordinaryTaskWindows.delete(id);this.typedTaskWindows.delete(id);this.recoveredCompletionReceipts.delete(id);this.recoveryContexts.delete(id);this.nativeObservationContexts.delete(id);this.nativeTabTransitions.delete(id);this.terminalStages.delete(id);this.interruptedPlanning.delete(id);
    for(const [key,witness]of this.beforeFrameWitnesses)if(witness.task_id===id)this.beforeFrameWitnesses.delete(key);
    if(!this.recoveredDeliveryReleases.has(id)&&this.recoveredDeliveryReleases.size>=32)this.recoveredDeliveryReleases.delete(this.recoveredDeliveryReleases.keys().next().value!);
    this.recoveredDeliveryReleases.set(id,structuredClone(result));return result;
  }

  hasRecoveredTaskLineage(taskId:string):boolean { return this.recoveredTaskWindows.has(taskId); }
  getRecoveredTaskDeliveryReceipt(taskId:string):CommittedCheckpoint|undefined {
    const known=this.taskContexts.get(taskId),candidate=this.recoveredCompletionReceipts.get(taskId);
    return known&&candidate&&sameCheckpointScope(candidate.proof.scope,checkpointScope(known)) ? structuredClone(candidate.receipt) : undefined;
  }

  async reviewBrowserTool(proposal: BrowserToolProposal, availableTools: readonly BrowserToolId[], scopedTabs: readonly string[]): Promise<BrowserToolReview> {
    if (!this.status.capabilities.includes('agent.native-tool-contract.v1') || !this.status.capabilities.includes('agent.operation-ack.v1')) throw new Error('Rust sidecar does not provide scoped native tool contract review');
    if (!isBrowserToolProposal(proposal) || availableTools.length > 13 || new Set(availableTools).size !== availableTools.length ||
        availableTools.some(tool => !BROWSER_TOOL_IDS.includes(tool)) || scopedTabs.length > 128 || new Set(scopedTabs).size !== scopedTabs.length ||
        scopedTabs.some(tab => !isBrowserToolScope({ ...proposal.scope, tab_id: tab }))) throw new Error('Invalid native tool proposal or capabilities');
    const known = this.taskContexts.get(proposal.scope.task_id);
    if (!known || known.profile_id !== proposal.scope.profile_id || known.tab_id !== proposal.scope.tab_id || known.objective_revision !== proposal.scope.objective_revision ||
        known.observation_generation !== proposal.scope.generation || known.observation_fingerprint !== proposal.scope.observation_fingerprint) throw new Error('Stale native tool proposal scope');
    const expected: BrowserToolReviewExpectation = { scope: { ...proposal.scope }, tool: proposal.command.tool, digest: browserToolCommandDigest(proposal.command), policy: browserToolPolicy(proposal.command) };
    const result = await this.request('agent_review_browser_tool', { task_id: proposal.scope.task_id, proposal, available_tools: availableTools, scoped_tabs: scopedTabs });
    if (result?.type === 'agent_rejected') throw new Error('Native tool review rejected: ' + result.payload.code);
    if (result?.type !== 'agent_browser_tool_reviewed' || !isBrowserToolReview(result.payload, expected)) throw new Error('Invalid native tool contract review');
    return structuredClone(result.payload);
  }

  async beginNativeToolAction(context: BrowserToolPlanningContext, action: SidecarAction, signal?: AbortSignal): Promise<BrowserToolDispatchReceipt> {
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    if (!this.status.capabilities.includes('agent.native-tool-dispatch.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
        !isBrowserToolPlanningContext(context) || !command || !action.actionId || Buffer.byteLength(action.actionId, 'utf8') > 128 || /\p{Cc}|[\uD800-\uDFFF]/u.test(action.actionId)) throw new Error('Invalid or unsupported native tool dispatch');
    const known = this.taskContexts.get(context.scope.task_id);
    if (!known || known.profile_id !== context.scope.profile_id || known.tab_id !== context.scope.tab_id || known.objective_revision !== context.scope.objective_revision ||
        known.observation_generation !== context.scope.generation || known.observation_fingerprint !== context.scope.observation_fingerprint) throw new Error('Stale native tool dispatch scope');
    admitBrowserToolProposal({ schema_version: 1, scope: context.scope, command }, context.scope, context.available_tools, context.scoped_tabs);
    const expected = { scope: { ...context.scope }, actionId: action.actionId, digest: browserToolCommandDigest(command) };
    const result = await this.request('agent_begin_native_tool', { task_id: context.scope.task_id,
      dispatch: { context: structuredClone(context), action_id: action.actionId, command_sha256: expected.digest } }, 5000, signal);
    if (result?.type === 'agent_rejected') throw new Error('Native tool dispatch rejected: ' + result.payload.code);
    if (result?.type !== 'agent_native_tool_dispatch_started' || !isBrowserToolDispatchReceipt(result.payload, expected)) throw new Error('Invalid native tool dispatch receipt');
    return structuredClone(result.payload);
  }

  private terminalCloseExpectation(evidence: TerminalWindowCloseEvidence): TerminalCloseExpectation {
    return { scope: { ...evidence.before }, actionId: evidence.action_id, commandSha256: evidence.command_sha256, evidenceSha256: terminalWindowCloseDigest(evidence),
      stage: evidence.state.kind === 'window_close_prepared' ? 'prepared' : 'observed',
      closed: evidence.state.kind === 'window_close_observed' && evidence.state.window_destroyed && evidence.state.closing_tab_destroyed && evidence.state.tab_ids.length === 0 && evidence.state.active_tab_id === null };
  }

  private validateTerminalCloseReceipt(payload: any, expected: TerminalCloseExpectation | undefined): void {
    const fields = ['schema_version', 'scope', 'action_id', 'command_sha256', 'evidence_sha256', 'stage', 'closed', 'state'];
    const prior = this.terminalStages.get(expected?.scope.task_id ?? '');
    const late = prior && (['effect','goal','cancelled'].includes(prior.stage) || prior.stage === 'observed' && (expected?.stage !== 'observed' || prior.evidenceSha256 !== expected.evidenceSha256));
    if (late || !this.status.capabilities.includes('agent.terminal-window-close.v1') || !expected || !payload || typeof payload !== 'object' || Array.isArray(payload) ||
        Object.keys(payload).length !== fields.length || fields.some(key => !Object.hasOwn(payload, key)) || payload.schema_version !== 1 || !isBrowserToolScope(payload.scope) ||
        Object.keys(expected.scope).some(key => expected.scope[key as keyof BrowserToolScope] !== payload.scope[key]) ||
        payload.action_id !== expected.actionId || payload.command_sha256 !== expected.commandSha256 || payload.evidence_sha256 !== expected.evidenceSha256 || payload.stage !== expected.stage || payload.closed !== expected.closed ||
        !this.isTaskState(payload.state, expected.scope.task_id) || payload.state.status !== 'Executing') throw new Error('Invalid terminal window acknowledgement');
  }

  private terminalAssessmentExpectation(a: TerminalWindowAssessment): TerminalAssessmentExpectation {
    return { scope: { ...a.before }, actionId: a.action_id, commandSha256: a.command_sha256, evidenceSha256: a.evidence_sha256, assessmentSha256: terminalWindowAssessmentDigest(a),
      stage: a.decision.kind, effect: a.decision.kind === 'effect' ? a.decision.effect : null, impact: a.decision.kind === 'effect' ? a.decision.impact : null,
      status: a.decision.kind === 'goal' ? a.decision.status : null, operationalStatus: a.closed ? 'succeeded' : 'unknown' };
  }

  private validateTerminalAssessmentReceipt(p: any, e: TerminalAssessmentExpectation | undefined): void {
    const fields = ['schema_version','scope','action_id','command_sha256','evidence_sha256','assessment_sha256','stage','effect','impact','status','operational_status','state'];
    const prior = this.terminalStages.get(e?.scope.task_id ?? '');
    const late = prior && (prior.stage === 'cancelled' || prior.stage === 'prepared' || e?.stage === 'goal' && prior.stage === 'observed' || prior.evidenceSha256 !== e?.evidenceSha256 ||
      prior.stage === 'goal' && (e?.stage !== 'goal' || prior.assessmentSha256 !== e.assessmentSha256) ||
      prior.stage === 'effect' && e?.stage === 'effect' && prior.assessmentSha256 !== e.assessmentSha256);
    const status = e?.stage === 'effect' ? 'Executing' : e?.status === 'complete' ? 'Completed' : 'Suspended';
    if (!this.status.capabilities.includes('agent.terminal-window-assessment.v1') || !e || late || !p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length !== fields.length || fields.some(key => !Object.hasOwn(p,key)) ||
        p.schema_version !== 1 || !isBrowserToolScope(p.scope) || Object.keys(e.scope).some(key => e.scope[key as keyof BrowserToolScope] !== p.scope[key]) || p.action_id !== e.actionId || p.command_sha256 !== e.commandSha256 ||
        p.evidence_sha256 !== e.evidenceSha256 || p.assessment_sha256 !== e.assessmentSha256 || p.stage !== e.stage || p.effect !== e.effect || p.impact !== e.impact || p.status !== e.status || p.operational_status !== e.operationalStatus ||
        !this.isTaskState(p.state,e.scope.task_id) || p.state.status !== status || status === 'Suspended' && p.state.suspension_reason !== 'native_scope_reconciliation') throw new Error('Invalid terminal assessment acknowledgement');
  }

  async assessTerminalWindowClose(action: SidecarAction, evidence: TerminalWindowCloseEvidence, decision: TerminalWindowDecision, signal?: AbortSignal): Promise<TerminalWindowAssessmentReceipt> {
    evidence = structuredClone(evidence); decision = structuredClone(decision);
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    if (!this.status.capabilities.includes('agent.terminal-window-assessment.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') || !isTerminalWindowCloseEvidence(evidence) || evidence.state.kind !== 'window_close_observed' ||
        command?.tool !== 'tab_close' || command.tab_id !== evidence.before.tab_id || evidence.action_id !== action.actionId || evidence.command_sha256 !== browserToolCommandDigest(command)) throw new Error('Invalid or unsupported terminal assessment');
    const assessment: TerminalWindowAssessment = { schema_version: 1, before: { ...evidence.before }, action_id: evidence.action_id, command_sha256: evidence.command_sha256,
      evidence_sha256: terminalWindowCloseDigest(evidence), closed: evidence.state.window_destroyed && evidence.state.closing_tab_destroyed && evidence.state.tab_ids.length === 0 && evidence.state.active_tab_id === null, decision };
    if (!isTerminalWindowAssessment(assessment)) throw new Error('Invalid terminal assessment decision');
    const known = this.taskContexts.get(evidence.before.task_id);
    if (!known || known.profile_id !== evidence.before.profile_id || known.tab_id !== evidence.before.tab_id || known.objective_revision !== evidence.before.objective_revision ||
        known.observation_generation !== evidence.before.generation || known.observation_fingerprint !== evidence.before.observation_fingerprint) throw new Error('Stale terminal assessment scope');
    const phase = this.terminalStages.get(evidence.before.task_id);
    if (!phase || (decision.kind === 'effect' ? !['observed','effect'].includes(phase.stage) : !['effect','goal'].includes(phase.stage))) throw new Error('Terminal assessment phase is not established');
    const expected = this.terminalAssessmentExpectation(assessment);
    const result = await this.request('agent_assess_window_close', { task_id: evidence.before.task_id, assessment }, 5000, signal);
    if (result?.type === 'agent_rejected') throw new Error('Terminal assessment rejected: ' + result.payload.code);
    if (result?.type !== 'agent_window_close_assessed') throw new Error('Invalid terminal assessment acknowledgement');
    this.validateTerminalAssessmentReceipt(result.payload,expected); return structuredClone(result.payload);
  }

  async recordTerminalWindowClose(action: SidecarAction, evidence: TerminalWindowCloseEvidence, signal?: AbortSignal): Promise<TerminalWindowCloseReceipt> {
    evidence = structuredClone(evidence);
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    if (!this.status.capabilities.includes('agent.terminal-window-close.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
        !isTerminalWindowCloseEvidence(evidence) || command?.tool !== 'tab_close' || command.tab_id !== evidence.before.tab_id || evidence.action_id !== action.actionId || evidence.command_sha256 !== browserToolCommandDigest(command)) throw new Error('Invalid or unsupported terminal window evidence');
    const known = this.taskContexts.get(evidence.before.task_id);
    if (!known || known.profile_id !== evidence.before.profile_id || known.tab_id !== evidence.before.tab_id || known.objective_revision !== evidence.before.objective_revision ||
        known.observation_generation !== evidence.before.generation || known.observation_fingerprint !== evidence.before.observation_fingerprint) throw new Error('Stale terminal window scope');
    const expected = this.terminalCloseExpectation(evidence);
    const result = await this.request('agent_record_window_close', { task_id: evidence.before.task_id, evidence }, 5000, signal);
    if (result?.type === 'agent_rejected') throw new Error('Terminal window record rejected: ' + result.payload.code);
    if (result?.type !== 'agent_window_close_recorded') throw new Error('Invalid terminal window acknowledgement');
    this.validateTerminalCloseReceipt(result.payload, expected);
    return structuredClone(result.payload);
  }

  async transitionTaskTab(action: SidecarAction, readback: NativeToolObservation): Promise<BrowserTabTransitionReceipt> {
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    const targetTabId = isNativeToolObservation(readback) &&
      (readback.state.kind === 'tabs' && command?.tool === 'tab_activate' && readback.state.active_tab_id === command.tab_id ? command.tab_id :
       readback.state.kind === 'tab_creation' && command?.tool === 'tab_create' && this.status.capabilities.includes('agent.native-tab-creation.v1') ? readback.state.created_tab_id :
       readback.state.kind === 'tab_close_handover' && command?.tool === 'tab_close' && command.tab_id === readback.before.tab_id && this.status.capabilities.includes('agent.native-tab-self-close.v1') ? readback.state.active_tab_id : undefined);
    if (!this.status.capabilities.includes('agent.native-tab-transition.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
        !isNativeToolObservation(readback) || !command || !targetTabId || targetTabId === readback.before.tab_id ||
        readback.action_id !== action.actionId || readback.command_sha256 !== browserToolCommandDigest(command) ||
        !('tab_ids' in readback.state) || !readback.state.tab_ids.includes(readback.before.tab_id) || !readback.state.tab_ids.includes(targetTabId)) throw new Error('Invalid or unsupported tab transition');
    const known = this.taskContexts.get(readback.before.task_id);
    if (!known || known.profile_id !== readback.before.profile_id || known.tab_id !== readback.before.tab_id ||
        known.objective_revision !== readback.before.objective_revision || known.observation_generation !== readback.before.generation ||
        known.observation_fingerprint !== readback.before.observation_fingerprint) throw new Error('Stale tab transition scope');
    const expected = { before: { ...readback.before }, actionId: action.actionId, digest: readback.command_sha256, targetTabId };
    const result = await this.request('agent_transition_tab', { task_id: readback.before.task_id, readback: structuredClone(readback) }, 5000);
    if (result?.type === 'agent_rejected') throw new Error('Tab transition rejected: ' + result.payload.code);
    if (result?.type !== 'agent_tab_transitioned' || !isBrowserTabTransitionReceipt(result.payload, expected)) throw new Error('Invalid tab transition receipt');
    return structuredClone(result.payload);
  }

  hasKnownTaskScope(taskId: string, scope: { profileId: string; tabId: string }): boolean {
    const known = this.taskContexts.get(taskId);
    return Boolean(known && known.profile_id === scope.profileId && known.tab_id === scope.tabId);
  }

  async getTaskState(taskId: string): Promise<SidecarAgentState | null> {
    if (!this.status.capabilities.includes('agent.task-state')) {
      throw new Error('Rust sidecar does not provide agent.task-state');
    }
    const result = await this.request('agent_get_state', { task_id: taskId });
    if (result?.type === 'agent_state_not_found') {
      if (result.payload?.task_id !== taskId) throw new Error('Rust sidecar returned a mismatched task-state lookup');
      return null;
    }
    if (result?.type !== 'agent_state' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid task-state response');
    }
    return result.payload.state;
  }

  async readProfileStore(profileId: string, kind: SidecarProfileStoreKind): Promise<{ schemaVersion: number; data: unknown } | null> {
    if (!this.status.capabilities.includes('profile.storage')) throw new Error('Rust sidecar does not provide profile.storage');
    const result = await this.request('profile_store_read', { profile_id: profileId, kind }, 1500);
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not read profile storage');
    if (result?.type !== 'profile_store_data' || result.payload?.profile_id !== profileId || result.payload?.kind !== kind) {
      throw new Error('Rust sidecar returned an invalid profile store response');
    }
    if (result.payload.data === null) return null;
    if (!Number.isSafeInteger(result.payload.schema_version) || result.payload.schema_version < 1) {
      throw new Error('Rust sidecar returned an invalid profile store version');
    }
    return { schemaVersion: result.payload.schema_version, data: result.payload.data };
  }

  async writeProfileStore(profileId: string, kind: SidecarProfileStoreKind, schemaVersion: number, data: unknown): Promise<void> {
    const key = JSON.stringify([profileId, kind]);
    const capturedData = structuredClone(data);
    const previous = this.profileWriteTails.get(key) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(async () => {
      if (this.unresolvedProfileWrites.has(key)) throw new ProfileStoreWriteOutcomeUnknownError();
      if (!this.status.capabilities.includes('profile.storage')) throw new Error('Rust sidecar does not provide profile.storage');
      if (!this.status.capabilities.includes('profile.storage-write-cancellation.v1')) throw new Error('Rust sidecar does not provide safe profile write cancellation');
      try {
        const result = await this.request('profile_store_write', { profile_id: profileId, kind, schema_version: schemaVersion, data: capturedData }, 1500);
        if (result?.type === 'agent_rejected') {
          if (result.payload?.code === 'profile_store_write_cancelled_or_untracked') throw new Error('Profile store write was cancelled before execution');
          throw new ProfileStoreWriteOutcomeUnknownError();
        }
        if (result?.type !== 'profile_store_written' || result.payload?.profile_id !== profileId || result.payload?.kind !== kind) {
          throw new ProfileStoreWriteOutcomeUnknownError();
        }
      } catch (error) {
        if (error instanceof ProfileStoreWriteOutcomeUnknownError) this.unresolvedProfileWrites.add(key);
        throw error;
      }
    });
    this.profileWriteTails.set(key, current);
    try { await current; } finally { if (this.profileWriteTails.get(key) === current) this.profileWriteTails.delete(key); }
  }

  async readBrowserImport(browser: SidecarImportBrowser, profilePath: string): Promise<{ bookmarks: unknown[]; history: unknown[] }> {
    if (!this.status.capabilities.includes('browser.import')) throw new Error('Rust sidecar does not provide browser.import');
    const result = await this.request('browser_import_read', { browser: browser.toLowerCase(), profile_path: profilePath }, 10_000);
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not read the browser import source');
    const payload = result?.payload?.data;
    if (result?.type !== 'browser_import_data' || result.payload?.browser !== browser.toLowerCase() ||
      !Array.isArray(payload?.bookmarks) || !Array.isArray(payload?.history)) {
      throw new Error('Rust sidecar returned an invalid browser import payload');
    }
    return { bookmarks: payload.bookmarks, history: payload.history };
  }

  async setTaskStrategy(taskId: string, strategy: string, recoveryFailure?: RecoveryFailureReport, conversationReferences?: string, navigationRequested?: boolean, openingSourceUrl?: string, readingSourceUrls?: string[], initialSearchUrl?: string, attachmentFields?: import('../attachments/task').AttachmentField[]): Promise<void> {
    this.requireAgentLoop();
    if (recoveryFailure && (!this.status.capabilities.includes('agent.common-recovery.v1') || !this.status.capabilities.includes('agent.operation-ack.v1'))) throw new Error('Rust sidecar does not provide correlated common recovery');
    if (recoveryFailure) {
      if (['goal_assessment_unavailable', 'target_deferred'].includes(recoveryFailure.kind) && !this.status.capabilities.includes('agent.common-recovery.v2')) throw new Error('Rust sidecar does not provide common recovery v2');
      const known = this.taskContexts.get(taskId);
      const validActionReference = recoveryFailure.kind === 'goal_assessment_unavailable'
        ? recoveryFailure.actionId === undefined
        : typeof recoveryFailure.actionId === 'string' && Boolean(recoveryFailure.actionId.trim()) && Buffer.byteLength(recoveryFailure.actionId, 'utf8') <= 128;
      if (recoveryFailure.dispatched !== false || !['completion_unavailable', 'grounding_unavailable', 'incompatible_target', 'target_deferred', 'goal_assessment_unavailable'].includes(recoveryFailure.kind) || !validActionReference || !known || recoveryFailure.objectiveRevision !== known.objective_revision || recoveryFailure.generation !== known.observation_generation ||
          recoveryFailure.observationFingerprint !== known.observation_fingerprint) throw new Error('Recovery failure report does not match the accepted task observation');
    }
    const result = await this.request('agent_set_strategy', { task_id: taskId, strategy, ...(attachmentFields?.length ? {attachment_fields: attachmentFields} : {}), ...(initialSearchUrl ? { initial_search_url: initialSearchUrl } : {}), ...(readingSourceUrls ? { reading_source_urls: readingSourceUrls } : {}), ...(openingSourceUrl ? { opening_source_url: openingSourceUrl } : {}), ...(navigationRequested !== undefined ? { navigation_requested: navigationRequested } : {}), ...(conversationReferences ? { conversation_references: conversationReferences } : {}), ...(recoveryFailure ? { recovery_failure: {
      kind: recoveryFailure.kind, dispatched: false, action_id: recoveryFailure.actionId ?? null, objective_revision: recoveryFailure.objectiveRevision, generation: recoveryFailure.generation, observation_fingerprint: recoveryFailure.observationFingerprint
    } } : {}) });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the task strategy');
    if (result?.type !== 'agent_strategy_accepted') throw new Error('Rust sidecar returned an invalid strategy acknowledgement');
  }

  async updateTaskObjective(taskId: string, objective: string): Promise<{ objectiveRevision: number; changed: boolean; state: SidecarAgentState }> {
    this.requireAgentLoop();
    if (!this.status.capabilities.includes('agent.objective-revision.v1')) {
      throw new Error('Rust sidecar does not provide agent.objective-revision.v1');
    }
    if (!objective.trim() || Buffer.byteLength(objective, 'utf8') > 16 * 1024) {
      throw new Error('Agent objective must contain 1..=16384 UTF-8 bytes');
    }
    const result = await this.request('agent_update_objective', { task_id: taskId, objective });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the task objective update');
    const payload = result?.payload;
    if (result?.type !== 'agent_objective_updated' ||
        !Number.isSafeInteger(payload?.objective_revision) || payload.objective_revision < 1 ||
        typeof payload.changed !== 'boolean' || !this.isTaskState(payload.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid objective-update acknowledgement');
    }
    return { objectiveRevision: payload.objective_revision, changed: payload.changed, state: payload.state };
  }

  async pauseTask(taskId: string, reason: string, suspension: boolean | 'observation' = false): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const observationOnly = suspension === 'observation' && this.status.capabilities.includes('agent.observation-suspension.v1');
    const result = await this.request('agent_pause', { task_id: taskId, reason, ...(observationOnly
      ? { observation_only: true } : suspension ? { operational_failure: true } : {}) });
    if (observationOnly && result?.type === 'agent_rejected' && result.payload?.code === 'reconciliation_required') {
      return this.pauseTask(taskId, reason, true);
    }
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not pause the task');
    if (result?.type !== (suspension ? 'agent_suspended' : 'agent_action_result_accepted') || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid task-pause acknowledgement');
    }
    if (result.payload.state.status !== (suspension ? 'Suspended' : 'Paused')) throw new Error('Rust sidecar returned an inconsistent pauseTask state');
    return result.payload.state;
  }

  async recordTaskIntervention(taskId: string, source: 'human' | 'unknown', effect: 'changed' | 'unchanged'): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_intervention', { task_id: taskId, source, effect });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not record the intervention');
    if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid intervention acknowledgement');
    }
    return result.payload.state;
  }

  async requestTaskHelp(taskId: string, message: string): Promise<{ message: string; state: SidecarAgentState }> {
    this.requireAgentLoop();
    const result = await this.request('agent_request_help', { task_id: taskId, message });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not request task assistance');
    if (result?.type !== 'agent_help_required' || typeof result.payload?.message !== 'string' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid help request');
    }
    if (result.payload.state.status !== 'WaitingForHelp') throw new Error('Rust sidecar returned an inconsistent requestTaskHelp state');
    return { message: result.payload.message, state: result.payload.state };
  }

  async resumeTask(
    taskId: string,
    scope: { profileId: string; tabId: string },
    additionalSteps = 1_000,
  ): Promise<{ state: SidecarAgentState; objectiveRevision: number; observationGeneration: number }> {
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
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected task resumption');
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

  async continueTerminalTask(packet: TerminalTaskContinuation, signal?: AbortSignal): Promise<{ state: SidecarAgentState; binding: TerminalBindingReceipt }> {
    this.requireAgentLoop();
    if (!isTerminalTaskContinuation(packet)) throw new Error('Invalid terminal continuation');
    const result = await this.request('agent_resume', {
      task_id: packet.before.task_id, profile_id: packet.target.profile_id, tab_id: packet.target.tab_id,
      additional_steps: 0, terminal: packet,
    }, REQUEST_TIMEOUT_MS, signal);
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected terminal continuation');
    if (result?.type !== 'agent_resumed' || !result.payload.terminal_binding) throw new Error('Invalid terminal continuation acknowledgement');
    return { state: result.payload.state, binding: result.payload.terminal_binding };
  }

  async observeRecoveredTask(taskId: string, windowId: string, observation: SidecarObservation, signal?: AbortSignal) {
    const receipt = this.recoveryAdmissions.get(taskId);
    if (!receipt || windowId !== receipt.source.target.window_id) throw new Error('No accepted recovery admission for this window');
    const binding: RecoveryObservationBinding = { schema_version: 1, window_id: windowId, objective_revision: receipt.source.objective_revision,
      claimed_revision: receipt.claimed_revision, claimed_sha256: receipt.claimed_sha256 };
    return this.submitTaskObservation(taskId, structuredClone(observation), binding, signal);
  }

  async observeTask(taskId: string, observation: SidecarObservation): Promise<{ generation: number; acceptedNodes: number; observationFingerprint: string; observedAtMs: number; nativeToolFingerprint?: string }> { return this.submitTaskObservation(taskId, observation); }

  private async submitTaskObservation(taskId: string, observation: SidecarObservation, recovery?: RecoveryObservationBinding, signal?: AbortSignal): Promise<{ generation: number; acceptedNodes: number; observationFingerprint: string; observedAtMs: number; nativeToolFingerprint?: string }> {
    this.requireAgentLoop();
    if (observation.protectedData !== undefined && typeof observation.protectedData !== 'boolean') throw new Error('Invalid protected data indicator');
    const protectedDataCapability = this.status.capabilities.includes('agent.protected-data.v1');
    if (observation.protectedData && !protectedDataCapability) throw new Error('Rust sidecar does not provide protected data transfer consent');
    if (validateTargetIdentities(observation.nodes, observation.content) && !this.status.capabilities.includes('agent.target-identity.v1')) {
      throw new Error('Rust sidecar does not provide scoped target correlation identities');
    }
    if (observation.content) {
      if (!this.status.capabilities.includes('agent.page-content.v1')) throw new Error('Rust sidecar does not provide rendered text selection provenance');
      if (observation.content.structure && !this.status.capabilities.includes('agent.page-structure.v1')) throw new Error('Rust sidecar does not provide read-only page structure');
      if (observation.content.window) {
        if (!this.status.capabilities.includes('agent.observation-window.v2')) throw new Error('Rust sidecar does not provide bounded observation retry windows');
        validateObservationWindow(observation.content.window, observation.nodes.length);
      }
      if (observation.content.structure?.read && !this.status.capabilities.includes('agent.structure-read.v1')) throw new Error('Rust sidecar does not provide structural reference reads');
      if (observation.content.structure?.read && Object.hasOwn(observation.content.structure.read, 'source_partial') && !this.status.capabilities.includes('agent.structure-read-expansion.v1')) throw new Error('Rust sidecar does not provide expanded structural reads');
      validatePageContent(observation.content, observation.pageText);
      if (observation.content.control_facts) {
        if (!this.status.capabilities.includes(CONTROL_FACTS_CAPABILITY)) throw new Error('Typed control observations are not negotiated');
        validateControlFacts(observation.content.control_facts, observation.content.window, observation.nodes.map(node => ({ targetId: node.targetId, nodeId: node.nodeId })));
      }
    }
    const native = observation.nativeTool === undefined ? undefined : structuredClone(observation.nativeTool);
    if (native !== undefined) {
      if (isNativeToolObservation(native) && native.state.kind === 'clipboard_url' && !this.status.capabilities.includes('agent.native-clipboard-observation.v1')) throw new Error('Native clipboard observation is not negotiated');
      if (isNativeToolObservation(native) && native.state.kind === 'page_file' && !this.status.capabilities.includes('agent.native-page-observation.v1')) throw new Error('Native page file observation is not negotiated');
      if (isNativeToolObservation(native) && native.state.kind === 'pdf_file' && !this.status.capabilities.includes('agent.native-pdf-observation.v1')) throw new Error('Native PDF observation is not negotiated');
      if (isNativeToolObservation(native) && native.state.kind === 'tabs' && !this.status.capabilities.includes('agent.native-tab-observation.v1')) throw new Error('Native tab observation is not negotiated');
      if (isNativeToolObservation(native) && native.state.kind === 'tab_creation' && !this.status.capabilities.includes('agent.native-tab-creation.v1')) throw new Error('Native tab creation is not negotiated');
      if (isNativeToolObservation(native) && native.state.kind === 'tab_self_close' && !this.status.capabilities.includes('agent.native-tab-self-close.v1')) throw new Error('Native self-close observation is not negotiated');
      const known = this.taskContexts.get(taskId);
      const transition = this.nativeTabTransitions.get(taskId);
      const transitioned = isNativeToolObservation(native) && transition && (native.state.kind === 'unavailable' || ((native.state.kind === 'tabs' || native.state.kind === 'tab_creation' || native.state.kind === 'tab_self_close') && native.state.active_tab_id === observation.tabId)) &&
        isBrowserTabTransitionReceipt(transition, { before: native.before, actionId: native.action_id, digest: native.command_sha256, targetTabId: observation.tabId });
      if (!this.status.capabilities.includes('agent.native-tool-observation.v1') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
          !isNativeToolObservation(native) || !known || native.before.task_id !== taskId || native.before.profile_id !== observation.profileId || (native.before.tab_id !== observation.tabId && !transitioned) ||
          native.before.objective_revision !== known.objective_revision || observation.generation <= native.before.generation ||
          (native.before.generation === known.observation_generation && native.before.observation_fingerprint !== known.observation_fingerprint)) throw new Error('Invalid, stale or unsupported native tool observation');
    }
    const nodes = observation.nodes.map((node: any) => ({ target_id: node.targetId, node_id: node.nodeId,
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
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the page observation');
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

  getTaskRecoveryContext(taskId: string): SidecarRecoveryContext | undefined {
    const context = this.recoveryContexts.get(taskId);
    return context ? structuredClone(context) : undefined;
  }

  private async reconcileUndeliveredPlanningRequest(taskId: string, requestId: string, scope: TaskAcknowledgement): Promise<void> {
    if (!this.status.capabilities.includes('agent.operation-ack.v1')) throw new Error('Reconciliation needs correlated task operations');
    const result = await this.request('agent_reconcile_planning_request', {
      task_id: taskId, profile_id: scope.profile_id, tab_id: scope.tab_id, objective_revision: scope.objective_revision,
      planning_request_id: requestId, response_delivered: false, dispatched: false,
    }, 3_000);
    if (result?.type !== 'agent_planning_reconciled' || !this.isPlanningReconciliation(result.payload, taskId, requestId)) {
      throw new Error('Rust returned an invalid undelivered planning reconciliation');
    }
  }

  private isPlanningReconciliation(value: any, taskId: string, requestId: string): boolean {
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

  async nextTaskAction(taskId: string, scope: Pick<SidecarObservation, 'profileId' | 'tabId'>, actionPlanner?: SidecarActionPlanner, timeoutMs = INFERENCE_TIMEOUT_MS, signal?: AbortSignal, recoveryImage?: SidecarRecoveryImage, nativeTools?: BrowserToolPlanningContext, onActivity?: (activity: PlanningActivity) => void, groundingAvailable?: boolean): Promise<SidecarTaskDecision> {
    this.requireAgentLoop();
    if (this.status.capabilities.includes(TYPED_EFFECT_CAPABILITY)) {
      const context=this.taskContexts.get(taskId);
      const window=this.recoveredTaskWindows.get(taskId)??this.typedTaskWindows.get(taskId)??this.ordinaryTaskWindows.get(taskId);
      if(!context||!window||window.profileId!==scope.profileId||context.profile_id!==scope.profileId||
         context.tab_id!==scope.tabId||!context.observation_fingerprint||context.observation_generation<1) {
        throw new Error('Typed planning requires the current task, observation and native window scope');
      }
    }
    if (this.interruptedPlanning.has(taskId)) throw new Error('Task has interrupted planning requiring safe reconciliation before another decision.');
    if (actionPlanner && !this.status.capabilities.includes('providers.action-planning')) {
      throw new Error('Rust sidecar does not provide providers.action-planning');
    }
    if (signal && !this.status.capabilities.includes('agent.request-cancellation.v1')) throw new Error('Rust sidecar does not provide request-scoped action cancellation');
    if (nativeTools !== undefined) {
      const context = this.taskContexts.get(taskId);
      if (!this.status.capabilities.includes('agent.native-tool-actions.v1') || !this.status.capabilities.includes('agent.action-result.v2') || !this.status.capabilities.includes('agent.operation-ack.v1') ||
          !isBrowserToolPlanningContext(nativeTools) || !context || nativeTools.scope.task_id !== taskId || nativeTools.scope.profile_id !== scope.profileId ||
          nativeTools.scope.tab_id !== scope.tabId || nativeTools.scope.objective_revision !== context.objective_revision ||
          nativeTools.scope.generation !== context.observation_generation || nativeTools.scope.observation_fingerprint !== context.observation_fingerprint) {
        throw new Error('Invalid, stale or unsupported native tool planning context');
      }
    }
    let imagePayload: Record<string, unknown> | undefined;
    if (recoveryImage) {
      if (!this.status.capabilities.includes('agent.recovery-image.v1') ||
          !this.status.capabilities.includes('agent.undelivered-planning.v1') || !signal || !actionPlanner) {
        throw new Error('Recovery image requires negotiated image and cancellation reconciliation capabilities');
      }
      if (recoveryImage.reason !== undefined && (!['grounding_unavailable','effect_inconclusive','goal_inconclusive','assessment_unavailable'].includes(recoveryImage.reason) ||
          (recoveryImage.reason !== 'grounding_unavailable' && !this.status.capabilities.includes('agent.recovery-evidence.v1')))) {
        throw new Error('Unsupported recovery evidence reason');
      }
      const context = this.taskContexts.get(taskId);
      const model = actionPlanner.recoveryModel ?? actionPlanner.model;
      const capability = this.getCachedModelCapabilities(actionPlanner.provider, model, scope.profileId,
        recoveryImage.imageExposure, actionPlanner.endpoint);
      const frame = inspectAndFingerprintCapturePng(recoveryImage.imageBase64,{maxBytes:4*1024*1024});
      if (!context || context.profile_id !== scope.profileId || context.tab_id !== scope.tabId ||
          context.objective_revision !== recoveryImage.objectiveRevision || context.observation_generation !== recoveryImage.generation ||
          context.observation_fingerprint !== recoveryImage.observationFingerprint ||
          !capability?.available || !capability.image_input || !capability.visual_reasoning || !capability.proof_id ||
          !/^[a-f\d]{64}$/.test(recoveryImage.observationFingerprint) ||
          !recoveryImage.imageExposure.allowRemoteScreenshots || recoveryImage.imageExposure.profileId !== scope.profileId ||
          !frame || frame.fingerprint !== recoveryImage.imageFingerprint) {
        throw new Error('Invalid or stale authorized recovery frame');
      }
      const previous = recoveryImage.previous;
      if (previous) {
        const previousFrame = inspectAndFingerprintCapturePng(previous.imageBase64,{maxBytes:4*1024*1024});
        if (!this.status.capabilities.includes('agent.recovery-image-pair.v1') ||
            !previous.actionId || previous.actionId.length > 256 || Array.from(previous.actionId).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
            !Number.isSafeInteger(previous.generation) || previous.generation < 1 || previous.generation >= recoveryImage.generation ||
            !/^[a-f\d]{64}$/.test(previous.observationFingerprint) ||
            !previousFrame || previousFrame.fingerprint !== previous.imageFingerprint ||
            previous.imageBase64.length + recoveryImage.imageBase64.length + 256 * 1024 > 6 * 1024 * 1024) {
          throw new Error('Invalid or unsupported previous recovery frame');
        }
      }
      imagePayload = {
        ...(recoveryImage.reason && recoveryImage.reason !== 'grounding_unavailable' ? {reason: recoveryImage.reason} : {}),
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
    const beforeRequests = new Set(this.pending.keys());
    const operation = this.request('agent_next_action', {
      task_id: taskId,
      ...(this.status.capabilities.includes(TYPED_EFFECT_CAPABILITY) ? { expectation_contract: TYPED_EFFECT_CAPABILITY } : {}),
      ...(this.status.capabilities.includes('agent.visual-comparison-hint.v1') ? { visual_hint_contract: 'agent.visual-comparison-hint.v1' } : {}),
      ...(this.status.capabilities.includes('agent.grounding-availability.v1') && groundingAvailable !== undefined ? { grounding_available: groundingAvailable } : {}),
      ...(nativeTools ? { native_tools: structuredClone(nativeTools) } : {}),
      ...(imagePayload ? { recovery_image: imagePayload } : {}),
      ...(actionPlanner ? { action_planner: {
        provider: actionPlanner.provider,
        endpoint: actionPlanner.endpoint,
        model: actionPlanner.model,
        ...(actionPlanner.recoveryModel ? { recovery_model: actionPlanner.recoveryModel } : {}),
      } } : {}),
    }, timeoutMs, signal);
    let stopActivity = () => {};
    const known = this.taskContexts.get(taskId), child = this.child;
    if (onActivity && this.status.capabilities.includes('agent.live-planning-activity.v1') && known?.observation_fingerprint &&
        known.profile_id === scope.profileId && known.tab_id === scope.tabId) {
      const entry = [...this.pending].find(([id, pending]) => !beforeRequests.has(id) && pending.operation === 'agent_next_action' && pending.taskId === taskId);
      if (entry) {
        const [requestId, pending] = entry;
        const expected = { task_id: taskId, profile_id: known.profile_id, tab_id: known.tab_id, objective_revision: known.objective_revision,
          generation: known.observation_generation, observation_fingerprint: known.observation_fingerprint };
        stopActivity = observePlanningActivity({ requestId, scope: expected,
          isCurrent: () => this.child === child && !this.protocolFault && !signal?.aborted && this.pending.get(requestId) === pending &&
            this.taskContexts.get(taskId)?.profile_id === expected.profile_id && this.taskContexts.get(taskId)?.tab_id === expected.tab_id &&
            this.taskContexts.get(taskId)?.objective_revision === expected.objective_revision &&
            this.taskContexts.get(taskId)?.observation_generation === expected.generation &&
            this.taskContexts.get(taskId)?.observation_fingerprint === expected.observation_fingerprint,
          read: async () => {
            const now = performance.now();
            if (this.planningActivityReadBusy || now < this.nextPlanningActivityReadAt) return undefined;
            this.nextPlanningActivityReadAt = now + 200;
            this.planningActivityReadBusy = true;
            try { return await this.request('get_planning_activity', { target_request_id: requestId }, 1000); }
            finally { this.planningActivityReadBusy = false; }
          }, receive: onActivity });
      }
    }
    let result: any;
    try { result = await operation; } finally { stopActivity(); }
    if (result?.type === 'agent_help_required') {
      if (typeof result.payload?.message !== 'string' || !this.isTaskState(result.payload?.state, taskId) || result.payload.state.status !== 'WaitingForHelp') {
        throw new Error('Rust sidecar returned an invalid recovery-help state');
      }
      return { kind: 'help', dependency:result.payload.dependency, recovery: this.getTaskRecoveryContext(taskId), message: result.payload.message, state: result.payload.state };
    }
    if (result?.type === 'agent_suspended') {
      if (!this.isTaskState(result.payload?.state, taskId) || result.payload.state.status !== 'Suspended' ||
          !result.payload.state.suspension_reason) {
        throw new Error('Rust sidecar returned an invalid task-suspension state');
      }
      return { kind: 'suspended', recovery: this.getTaskRecoveryContext(taskId), state: result.payload.state };
    }
    if (result?.type === 'agent_rejected') throw new AgentSidecarRejectedError(
      result.payload?.code ?? 'unknown_rejection', result.payload?.message ?? 'Rust could not choose a browser action');
    const payload = result?.payload;
    const raw = payload?.action;
    if (result?.type !== 'agent_action') throw new AgentSidecarRejectedError(
      'unexpected_action_response', 'Rust sidecar returned an unexpected action response');
    if (!this.isAgentAction(raw)) throw new AgentSidecarRejectedError(
      'invalid_action_shape', 'Rust sidecar returned an invalid action shape');
    if (!this.isTypedActionExpectation(payload, taskId)) throw new AgentSidecarRejectedError(
      'invalid_typed_expectation', 'Rust sidecar returned an invalid action expectation');
    if (payload.profile_id !== scope.profileId || payload.tab_id !== scope.tabId) throw new AgentSidecarRejectedError(
      'action_scope_mismatch', 'Rust sidecar returned an action for a different scope');
    if (!this.isBrowserActionPayload(payload, taskId)) throw new AgentSidecarRejectedError(
      'invalid_action_envelope', 'Rust sidecar returned an invalid action envelope');
    return { kind: 'action', recovery: this.getTaskRecoveryContext(taskId), action: { actionId: raw.action_id, actionType: raw.action_type, targetId: raw.target_id ?? undefined,
      x: raw.x ?? undefined, y: raw.y ?? undefined, value: raw.value ?? undefined, thought: raw.thought ?? undefined,
      effectDependency: raw.effect_dependency ?? undefined },
      ...(Object.hasOwn(payload, 'typed_expectation') ? { typedExpectation: structuredClone(payload.typed_expectation) as BoundEffectExpectation } : {}),
      ...(payload.visual_comparison_hint !== undefined ? { visualComparisonHint: payload.visual_comparison_hint } : {}),
      expectedOutcome: typeof payload.expected_outcome === 'string' ? payload.expected_outcome : undefined,
      objectiveRevision: payload.objective_revision,
      profileId: payload.profile_id, tabId: payload.tab_id,
      pageOrigin: payload.page_origin, observedAtMs: payload.observed_at_ms, observationFingerprint: payload.observation_fingerprint,
      generation: payload.generation, latencyMs: payload.latency_ms, risk: payload.risk, permission: payload.permission };
  }

  async resolveTaskActionPermission(taskId: string, generation: number, actionId: string, approved: boolean, reason?: string, outcome?: import('../agents/agent_permissions').ConsentOutcome): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_permission_resolve', { task_id: taskId, generation, action_id: actionId, approved, reason, outcome });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the permission response');
    if (result?.type !== 'agent_permission_resolved' || result.payload?.authorized !== approved || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid permission response');
    }
    const suspended = outcome === 'expired' || outcome === 'unavailable';
    if (result.payload.state.status !== (approved ? 'Executing' : suspended ? 'Suspended' : 'Failed')) throw new Error('Rust sidecar returned an inconsistent resolveTaskActionPermission state');
    return result.payload.state;
  }

  async discardTaskAction(taskId: string, generation: number, actionId: string, reason: string): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_discard_action', { task_id: taskId, generation, action_id: actionId, reason });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the stale action discard');
    if (result?.type !== 'agent_action_discarded' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid action-discard response');
    }
    if (result.payload.state.status !== 'Planning') throw new Error('Rust sidecar returned an inconsistent discardTaskAction state');
    return result.payload.state;
  }

  async recordTaskActionResult(taskId: string, generation: number, action: SidecarAction, summary: string, url: string, success: boolean,
    executionStatus?: 'dispatched' | 'succeeded' | 'failed' | 'unknown'): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const strictResult = this.status.capabilities.includes('agent.action-result.v2');
    if (strictResult && (!executionStatus || !['dispatched', 'succeeded', 'failed', 'unknown'].includes(executionStatus) || success !== (executionStatus === 'succeeded'))) throw new Error('Action success must agree with its explicit operational status');
    const result = await this.request('agent_action_result', { task_id: taskId, generation,
      action: { action_id: action.actionId, action_type: action.actionType, target_id: action.targetId ?? null,
        x: action.x ?? null, y: action.y ?? null, value: action.value ?? null, thought: action.thought ?? null, ...(action.effectDependency !== undefined ? { effect_dependency: action.effectDependency } : {}) },
      ...(strictResult ? { result_version: 2 } : {}), summary, url, success, ...(executionStatus ? { execution_status: executionStatus } : {}) });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the action result');
    if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid action-result acknowledgement');
    }
    if (result.payload.state.status !== 'Planning') throw new Error('Rust sidecar returned an inconsistent recordTaskActionResult state');
    return result.payload.state;
  }

  async assessTaskEffect(assessment: SidecarEffectAssessment): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    if (!this.status.capabilities.includes('agent.effect-verification.v1')) {
      throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
    }
    if (assessment.evidence.some(item => !['page_observation', 'visual_reasoning_model', 'native_tool_observation'].includes(item.source))) throw new Error('Effect assessment uses an unsupported evidence source');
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
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the effect assessment');
    this.validateAssessmentReply(result, assessment.taskId, assessmentReplyExpectation('agent_effect_assessment', wireAssessment)!);
    return result.payload.state;
  }

  private validateNativeEvidence(taskId: string, revision: number, generation: number, evidence: Array<{ generation: number; source: string; fingerprint: string }>, actionId?: string, beforeGeneration?: number): void {
    const citations = evidence.filter(item => item.source === 'native_tool_observation');
    if (!citations.length) return;
    const current = this.nativeObservationContexts.get(taskId), known = this.taskContexts.get(taskId);
    if (!this.status.capabilities.includes('agent.native-tool-observation.v1') || !current || !known || current.revision !== revision || current.generation !== generation ||
        known.objective_revision !== revision || known.observation_generation !== generation || citations.some(item => item.generation !== generation || item.fingerprint !== current.fingerprint) ||
        (actionId !== undefined && current.actionId !== actionId) || (beforeGeneration !== undefined && current.beforeGeneration !== beforeGeneration)) throw new Error('Stale or unsupported native tool evidence');
  }

  private isHelloPayload(hello: any): boolean {
    return Boolean(hello && typeof hello === 'object' && !Array.isArray(hello) && hello.protocol_version === AGENT_PROTOCOL_VERSION &&
      Object.keys(hello).every(key => ['protocol_version', 'build_version', 'readiness', 'capabilities'].includes(key)) &&
      typeof hello.build_version === 'string' && hello.build_version.trim() && ['ready', 'warming'].includes(hello.readiness) &&
      Array.isArray(hello.capabilities) && hello.capabilities.every((capability: unknown) => typeof capability === 'string' && capability.trim()) &&
      new Set(hello.capabilities).size === hello.capabilities.length);
  }

  // Validate operation-specific decisions before accepting metadata or lifecycle.
  // Request expectations contain only booleans/counts/generations, never page data.
  private validateTaskReplySemantics(result: any, pending: PendingRequest): void {
    const payload = result.payload;
    const invalid = (): never => { throw new Error('Rust sidecar returned an invalid task acknowledgement or inconsistent operation state'); };
    if (result.type === 'agent_rejected') {
      if (typeof payload?.code !== 'string' || !payload.code || typeof payload?.message !== 'string') invalid();
      return;
    }
    if (pending.operation === 'agent_checkpoint') {
      const finalization=pending.recoveryFinalization;
      if(finalization) {
        const e=finalization.selection;
        if(result.type!=='agent_recovery_finalization'||!isRecoveryFinalizationSelection(payload.selection)||!sameRecoveryBinding(payload.selection.binding,e.binding)||
            ['generation','observation_fingerprint','goal_assessment_sha256','goal_status','effect_assessment_sha256'].some(key=>payload.selection[key]!==e[key as keyof RecoveryFinalizationSelection])||
            !this.isTaskState(payload.state,pending.taskId!)||payload.state.status!==(finalization.phase==='prepare'?'Suspended':e.goal_status==='complete'?'Completed':'Planning')||payload.state.step_count!==finalization.receipt.budget.action_used||payload.state.active_url!==''||payload.state.last_action!==null||
            (finalization.phase==='prepare'?payload.result?.expected_revision:payload.result?.revision)!==finalization.receipt.claimed_revision+(finalization.phase==='prepare'?0:1))invalid();
      } else if(result.type!=='agent_checkpoint_result') invalid();
      if (!pending.checkpointExpectation) invalid();
      const receipt = validateCheckpointReply(payload?.result, pending.checkpointExpectation!);
      const lineage=this.recoveredTaskWindows.get(pending.taskId!);
      if(lineage&&(receipt.phase==='prepared'?receipt.expected_revision<lineage.minimumRevision:receipt.revision<lineage.minimumRevision||receipt.revision===lineage.minimumRevision&&receipt.record_sha256!==lineage.recordSha256)) invalid();
      if (pending.recoveryDelivery && (receipt.phase === 'prepared' ? receipt.expected_revision : receipt.revision - 1) !== pending.recoveryDelivery.revision) invalid();
      if (!finalization && Object.keys(payload).some(key=>!['result','recovered_delivery'].includes(key))) invalid();
      if (payload.recovered_delivery !== undefined) {
        const proof=payload.recovered_delivery,known=this.taskContexts.get(pending.taskId!),origin=this.recoveredTaskWindows.get(pending.taskId!)??(this.status.capabilities.includes('agent.operational-completion-delivery.v1')?this.ordinaryTaskWindows.get(pending.taskId!):undefined);
        if (finalization||pending.recoveryDelivery||!this.status.capabilities.includes('agent.recovered-completion-delivery.v1')||receipt.phase!=='committed'||receipt.storage.kind!=='normal'||
            !isRecoveryDeliverySelection(proof)||proof.window_id!==pending.recoveredCompletionWindow||!origin||origin.windowId!==proof.window_id||origin.profileId!==receipt.scope.profile_id||!known||!sameCheckpointScope(receipt.scope,checkpointScope(known))||
            !sameCheckpointScope(proof.scope,receipt.scope)||proof.revision!==receipt.revision||proof.record_sha256!==receipt.record_sha256) invalid();
      }
      return;
    }
    if (pending.operation === 'agent_assess_window_close') this.validateTerminalAssessmentReceipt(payload,pending.terminalAssessmentExpectation);
    if (pending.operation === 'agent_record_window_close') this.validateTerminalCloseReceipt(payload, pending.terminalCloseExpectation);
    if (pending.operation === 'agent_transition_tab' &&
        (!pending.nativeTabTransitionExpectation || !isBrowserTabTransitionReceipt(payload, pending.nativeTabTransitionExpectation))) invalid();
    if (pending.operation === 'agent_begin_native_tool' &&
        (!pending.nativeDispatchExpectation || !isBrowserToolDispatchReceipt(payload, pending.nativeDispatchExpectation))) invalid();
    if (pending.operation === 'agent_review_browser_tool' &&
        (!pending.nativeToolExpectation || !isBrowserToolReview(payload, pending.nativeToolExpectation))) invalid();
    if (result.type === 'agent_action' && payload.action?.action_type === 'native_tool') {
      const context = pending.nativeToolContext;
      const command = browserToolActionCommand(payload.action);
      if (!this.status.capabilities.includes('agent.native-tool-actions.v1') || !context || !command) invalid();
      const checkedContext = context!;
      const checkedCommand = command!;
      try { admitBrowserToolProposal({ schema_version: 1, scope: checkedContext.scope, command: checkedCommand }, checkedContext.scope, checkedContext.available_tools, checkedContext.scoped_tabs); } catch { invalid(); }
      const policy = browserToolPolicy(checkedCommand);
      if (payload.risk !== policy.risk || (payload.permission !== policy.permission && payload.permission !== 'ask') ||
          payload.profile_id !== checkedContext.scope.profile_id || payload.tab_id !== checkedContext.scope.tab_id ||
          payload.objective_revision !== checkedContext.scope.objective_revision || payload.generation !== checkedContext.scope.generation ||
          payload.observation_fingerprint !== checkedContext.scope.observation_fingerprint) invalid();
    }
    if (result.type === 'agent_started') {
      const storage = pending.taskStorageExpectation?.storage;
      if(pending.taskStorageExpectation?.completionWindow ? payload.completion_delivery!==true : Object.hasOwn(payload,'completion_delivery'))invalid();
      if (storage ? !isCheckpointStorage(payload.storage_scope) || !sameCheckpointStorage(storage, payload.storage_scope) : Object.hasOwn(payload, 'storage_scope')) invalid();
      if (!['direct_local_action', 'complex_cloud_escalation', 'direct_chat', 'existing_task'].includes(payload?.route) ||
          (payload.route !== 'existing_task' && payload.state.status !== (payload.route === 'direct_chat' ? 'Completed' : 'Planning'))) invalid();
    }
    if (result.type === 'agent_objective_updated' &&
        (!Number.isSafeInteger(payload?.objective_revision) || payload.objective_revision < 1 || typeof payload.changed !== 'boolean')) invalid();
    if (result.type === 'agent_help_required' &&
        (typeof payload?.message !== 'string' || payload.state.status !== 'WaitingForHelp')) invalid();
    if (result.type === 'agent_suspended' &&
        (payload.state.status !== 'Suspended' || !payload.state.suspension_reason)) invalid();
    if (result.type === 'agent_resumed' && (payload.state.status !== 'Planning' ||
        !Number.isSafeInteger(payload.objective_revision) || payload.objective_revision < 1 ||
        !Number.isSafeInteger(payload.observation_generation) || payload.observation_generation < 0)) invalid();
    if (result.type === 'agent_resumed') {
      const expected = pending.terminalContinuation;
      if (expected ? (!isTerminalBindingReceipt(payload.terminal_binding, expected.packet, expected.budget) ||
          payload.state.step_count !== expected.budget.used || payload.objective_revision !== expected.packet.before.objective_revision ||
          payload.observation_generation !== expected.packet.before.generation) : Object.hasOwn(payload, 'terminal_binding')) invalid();
    }
    if (pending.operation === 'agent_pause' && pending.expectsSuspension && payload.state.suspension_reason !== 'resource_unavailable') invalid();
    if (pending.operation === 'agent_pause' && result.type !== (pending.expectsSuspension ? 'agent_suspended' : 'agent_action_result_accepted')) invalid();
    const expectedPhase = pending.operation === 'agent_pause' ? pending.expectsSuspension ? 'Suspended' : 'Paused'
      : ['agent_action_result', 'agent_discard_action'].includes(pending.operation) ? 'Planning' : undefined;
    if (expectedPhase && payload.state.status !== expectedPhase) invalid();
    if (pending.operation === 'agent_cancel' && !['Cancelled', 'Completed', 'Failed'].includes(payload.state.status)) invalid();
    if (pending.operation === 'agent_permission_resolve' && (typeof pending.permissionApproved !== 'boolean' ||
        payload.authorized !== pending.permissionApproved || payload.state.status !== (pending.permissionApproved ? 'Executing' : pending.consentSuspended ? 'Suspended' : 'Failed') ||
        (pending.consentSuspended && payload.state.suspension_reason !== 'consent_pending'))) invalid();
    if (pending.operation === 'agent_get_state' && !pending.recoveryInspection && !['agent_state','agent_state_not_found'].includes(result.type)) invalid();
    if (pending.recoveryInspection || pending.recoveryEffect) {
      const expected=pending.recoveryInspection??pending.recoveryEffect!;
      const current=this.recoveryAdmissions.get(pending.taskId!);
      if(!current||current.claimed_revision!==expected.receipt.claimed_revision||current.claimed_sha256!==expected.receipt.claimed_sha256||payload.state.status!=='Suspended'||payload.state.step_count!==expected.receipt.budget.action_used||payload.state.active_url!==''||payload.state.last_action!==null) invalid();
      if(pending.recoveryInspection) {
        const e=pending.recoveryInspection;
        if(result.type!=='agent_recovery_assessment_context')invalid();
        validateRecoveryAssessmentContext(payload.context,e.receipt,e.known,e.binding);
      }
      if(pending.recoveryEffect) {
        const e=pending.recoveryEffect;
        if(result.type!=='agent_recovery_effect_assessed'||!isRecoveryEffectBinding(payload.recovery)||!sameRecoveryBinding(payload.recovery.binding,e.recovery.binding)||payload.recovery.historical_expectation_sha256!==e.recovery.historical_expectation_sha256||
            payload.generation!==e.generation||payload.observation_fingerprint!==e.fingerprint||payload.assessment_sha256!==e.digest||payload.effect!=='uncertain'||payload.impact!==e.impact)invalid();
      }
    }
    if (pending.operation === 'agent_completion_assessment' && pending.recoveryGoal) {
      const expected = pending.recoveryGoal, current = this.recoveryAdmissions.get(pending.taskId!);
      if (result.type !== 'agent_recovery_goal_assessed' || !isRecoveryObservationBinding(payload.binding) || !current ||
          current.claimed_revision !== expected.receipt.claimed_revision || current.claimed_sha256 !== expected.receipt.claimed_sha256 ||
          Object.keys(expected.binding).some(key => payload.binding[key] !== expected.binding[key as keyof RecoveryObservationBinding]) ||
          payload.generation !== expected.generation || payload.observation_fingerprint !== expected.fingerprint || payload.assessment_sha256 !== expected.digest || payload.status !== expected.status ||
          payload.state.status !== 'Suspended' || payload.state.step_count !== expected.receipt.budget.action_used || payload.state.active_url !== '' || payload.state.last_action !== null) invalid();
    }
    if (pending.operation === 'agent_observe') {
      const recovery = pending.recoveryObservation;
      if (recovery) {
        const current = this.recoveryAdmissions.get(pending.taskId!);
        if (result.type !== 'agent_recovery_observed' || !isRecoveryObservationBinding(payload.binding) || !current || current.claimed_sha256 !== recovery.receipt.claimed_sha256 || current.claimed_revision !== recovery.receipt.claimed_revision ||
            Object.keys(recovery.binding).some(key => payload.binding[key] !== recovery.binding[key as keyof RecoveryObservationBinding]) || payload.state.status !== 'Suspended' || payload.state.step_count !== recovery.receipt.budget.action_used ||
            payload.state.active_url !== '' || payload.state.last_action !== null) invalid();
      } else if (result.type !== 'agent_observed') invalid();
      const expected = pending.observationExpectation;
      if ((expected?.native ? payload?.native_tool_fingerprint !== expected.native.fingerprint : payload?.native_tool_fingerprint !== undefined)) invalid();
      if (!expected || payload?.generation !== expected.generation ||
          !Number.isSafeInteger(payload.accepted_nodes) || payload.accepted_nodes < 0 || payload.accepted_nodes > expected.nodeCount ||
          typeof payload.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(payload.observation_fingerprint) ||
          !Number.isSafeInteger(payload.observed_at_ms) || payload.observed_at_ms < 0) invalid();
    }
  }

  private validateAssessmentReply(result: any, taskId: string, expected: AssessmentReplyExpectation): void {
    const effect = expected.kind === 'effect';
    if (result?.type !== (effect ? 'agent_effect_assessment_accepted' : 'agent_completion_assessed') ||
        !this.isTaskState(result.payload?.state, taskId)) throw new Error('Rust sidecar returned an invalid assessment acknowledgement');
    const payload = result.payload;
    if (effect) {
      if (payload.state.status !== 'Planning') throw new Error('Rust sidecar returned an inconsistent effect acknowledgement');
    } else {
      if (typeof payload.completed !== 'boolean' || payload.completed !== expected.completed ||
          payload.state.status !== (expected.completed ? 'Completed' : 'Planning')) throw new Error('Rust sidecar returned an inconsistent completion acknowledgement');
      const supportsV2 = this.status.capabilities.includes('agent.completion-assessment.v2');
      if (supportsV2 && !['complete', 'pending', 'uncertain'].includes(payload.status)) throw new Error('Rust sidecar returned an invalid proactive completion status');
      if (supportsV2 && payload.status !== expected.status) throw new Error('Rust sidecar returned a mismatched completion status');
    }
    this.validateAssessmentCorrelation(payload.correlation, expected.correlation);
    const fields = effect ? ['state', 'correlation'] : ['state', 'correlation', 'completed', 'status'];
    if (this.status.capabilities.includes('agent.assessment-correlation.v1') && Object.keys(payload).some(key => !fields.includes(key))) {
      throw new Error('Rust sidecar returned unknown assessment acknowledgement fields');
    }
  }

  private validateAssessmentCorrelation(value: unknown, expected: Record<string, unknown>): void {
    if (!this.status.capabilities.includes('agent.assessment-correlation.v1')) return;
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== Object.keys(expected).length ||
        Object.entries(expected).some(([key, item]) => !Object.hasOwn(value, key) || (value as Record<string, unknown>)[key] !== item)) {
      throw new Error('Rust sidecar returned a mismatched assessment correlation');
    }
  }

  async getRecoveryAssessmentContext(taskId:string,windowId:string):Promise<RecoveryAssessmentContext> {
    const receipt=this.recoveryAdmissions.get(taskId);
    if(!receipt||windowId!==receipt.source.target.window_id)throw new Error('No accepted recovery admission for this window');
    const binding:RecoveryObservationBinding={schema_version:1,window_id:windowId,objective_revision:receipt.source.objective_revision,claimed_revision:receipt.claimed_revision,claimed_sha256:receipt.claimed_sha256};
    const result=await this.request('agent_get_state',{task_id:taskId,recovery:binding});
    if(result?.type==='agent_rejected')throw new Error(result.payload?.message??'Recovery context rejected');
    if(result?.type!=='agent_recovery_assessment_context')throw new Error('Invalid recovery context response');
    return structuredClone(result.payload.context);
  }

  async assessRecoveredTaskEffect(context:RecoveryAssessmentContext,assessment:SidecarEffectAssessment,signal?:AbortSignal):Promise<{effect:'uncertain';impact:SidecarEffectAssessment['impact'];assessmentSha256:string;state:SidecarAgentState}> {
    const receipt=this.recoveryAdmissions.get(assessment.taskId),known=this.taskContexts.get(assessment.taskId);
    if(!receipt||!known)throw new Error('Recovery admission and observation required');
    const frozen=validateRecoveryAssessmentContext(context,receipt,known,{schema_version:1,window_id:receipt.source.target.window_id,objective_revision:receipt.source.objective_revision,claimed_revision:receipt.claimed_revision,claimed_sha256:receipt.claimed_sha256});
    const history=frozen.historical_expectation;
    if(!history||!frozen.awaiting_historical_effect||!frozen.historical_expectation_sha256||assessment.actionId!==history.action_id||assessment.beforeGeneration!==history.observation_generation||
        !assessment.evidence.some(e=>e.generation===history.observation_generation&&e.source==='page_observation'&&e.fingerprint===history.observation_fingerprint))throw new Error('Historical expectation and its evidence reference required');
    const a=structuredClone(assessment);
    const wire={task_id:a.taskId,objective_revision:a.objectiveRevision,action_id:a.actionId,before_generation:a.beforeGeneration,after_generation:a.afterGeneration,effect:a.effect,impact:a.impact,
      evidence:a.evidence.map(e=>({generation:e.generation,source:e.source,fingerprint:e.fingerprint})),assessor:a.assessor,uncertainty:a.uncertainty??null};
    const result=await this.request('agent_effect_assessment',{task_id:a.taskId,assessment:wire,recovery:{binding:frozen.binding,historical_expectation_sha256:frozen.historical_expectation_sha256}},REQUEST_TIMEOUT_MS,signal);
    if(result?.type==='agent_rejected')throw new Error(result.payload?.message??'Recovery effect assessment rejected');
    if(result?.type!=='agent_recovery_effect_assessed')throw new Error('Invalid recovery effect assessment response');
    return {effect:result.payload.effect,impact:result.payload.impact,assessmentSha256:result.payload.assessment_sha256,state:result.payload.state};
  }

  async assessRecoveredTaskGoal(windowId: string, assessment: SidecarTaskCompletionAssessment, signal?: AbortSignal): Promise<{ status: 'complete' | 'pending' | 'uncertain'; assessmentSha256: string; state: SidecarAgentState }> {
    this.requireAgentLoop();
    const receipt = this.recoveryAdmissions.get(assessment.taskId);
    if (!receipt || windowId !== receipt.source.target.window_id) throw new Error('No accepted recovery admission for this window');
    const frozen = structuredClone(assessment);
    if (frozen.nextRequirement?.read && !this.status.capabilities.includes('agent.structure-read.v1')) throw new Error('Rust sidecar does not provide structural reference reads');
    const status = frozen.status ?? (frozen.completed ? 'complete' : 'pending');
    const wire = { task_id: frozen.taskId, objective_revision: frozen.objectiveRevision, action_id: frozen.actionId ?? null,
      generation: frozen.generation, observation_fingerprint: frozen.observationFingerprint, completed: frozen.completed, status,
      reconciliation_version: 1, next_requirement: parseNextRequirement(frozen.nextRequirement ?? null, status) ?? null,
      assessor: frozen.assessor, evidence: frozen.evidence.map(e => ({ generation:e.generation, source:e.source, fingerprint:e.fingerprint })),
      quote: frozen.quote ?? null, explanation: frozen.explanation,
      ...completionAnswerWire(frozen.answer, frozen.completed, this.status.capabilities) };
    const binding: RecoveryObservationBinding = { schema_version:1, window_id:windowId, objective_revision:receipt.source.objective_revision,
      claimed_revision:receipt.claimed_revision, claimed_sha256:receipt.claimed_sha256 };
    const result = await this.request('agent_completion_assessment', { task_id:frozen.taskId, assessment:wire, recovery:binding }, REQUEST_TIMEOUT_MS, signal);
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the recovery goal assessment');
    if (result?.type !== 'agent_recovery_goal_assessed') throw new Error('Invalid recovery goal assessment response');
    return { status:result.payload.status, assessmentSha256:result.payload.assessment_sha256, state:result.payload.state };
  }

  async assessTaskCompletion(assessment: SidecarTaskCompletionAssessment): Promise<{
    completed: boolean;
    status: 'complete' | 'pending' | 'uncertain';
    state: SidecarAgentState;
  }> {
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
    const wireAssessment: Record<string, unknown> = {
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
      ...completionAnswerWire(assessment.answer, assessment.completed, this.status.capabilities),
    };
    if (this.status.capabilities.includes('agent.goal-reconciliation.v1')) {
      const next = parseNextRequirement(assessment.nextRequirement ?? null, completionStatus);
      if (next?.read && !this.status.capabilities.includes('agent.structure-read.v1')) throw new Error('Rust sidecar does not provide structural reference reads');
      wireAssessment.reconciliation_version = 1;
      wireAssessment.next_requirement = next ?? null;
    }
    if (supportsV2) wireAssessment.status = completionStatus;
    const result = await this.request('agent_completion_assessment', {
      task_id: assessment.taskId,
      assessment: wireAssessment,
    });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the completion assessment');
    this.validateAssessmentReply(result, assessment.taskId, assessmentReplyExpectation('agent_completion_assessment', wireAssessment)!);
    const status = result.payload?.status;
    return {
      completed: result.payload.completed,
      status: status === 'complete' || status === 'pending' || status === 'uncertain'
        ? status
        : result.payload.completed ? 'complete' : 'pending',
      state: result.payload.state
    };
  }

  async cancelTask(taskId: string, reason?: string): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_cancel', { task_id: taskId, reason });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected task cancellation');
    if (result?.type !== 'agent_action_result_accepted' || !this.isTaskState(result?.payload?.state, taskId)) {
      throw new Error('Rust sidecar returned an invalid task-cancellation response');
    }
    if (!['Cancelled', 'Completed', 'Failed'].includes(result.payload.state.status)) throw new Error('Rust sidecar returned an inconsistent cancelTask state');
    return result.payload.state;
  }

  private requireAgentLoop(): void {
    if (!this.status.capabilities.includes('agent.action-loop')) throw new Error('Rust sidecar does not provide agent.action-loop');
  }

  async loadModel(modelId: 'qwen2.5-0.5b' | 'showui-2b', options: { signal?: AbortSignal } = {}): Promise<void> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (options.signal && !this.status.capabilities.includes('models.load-cancellation.v1')) throw new Error('Cancelable local load capability required');
    const capability = modelId === 'showui-2b' ? 'models.showui-vision' : 'models.qwen-chat';
    if (!this.status.capabilities.includes(capability)) throw new Error(`Rust sidecar does not provide ${capability}`);
    const result = await this.request('model_load', { model_id: modelId }, MODEL_LOAD_TIMEOUT_MS, options.signal);
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust model runtime failed to load the model');
    if (result?.type !== 'model_loaded' || result.payload?.model_id !== modelId) {
      throw new Error('Rust sidecar returned an invalid model-load response');
    }
  }

  async unloadModel(modelId: 'qwen2.5-0.5b' | 'showui-2b'): Promise<void> {
    const result = await this.request('model_unload', { model_id: modelId });
    if (result?.type !== 'model_unloaded' || result.payload?.model_id !== modelId) {
      throw new Error('Rust sidecar returned an invalid model-unload response');
    }
  }

  async getModelDownloadStatus(modelId: 'qwen2.5-0.5b' | 'showui-2b'): Promise<SidecarModelDownloadStatus> {
    const result = await this.request('model_get_download_status', { model_id: modelId });
    const status = result?.payload?.status;
    if (result?.type !== 'model_download_status' || status?.model_id !== modelId ||
        !['missing', 'partial', 'downloading', 'verifying', 'installed', 'error', 'unavailable'].includes(status.status)) {
      throw new Error('Rust sidecar returned an invalid model download status');
    }
    return status as SidecarModelDownloadStatus;
  }

  async startModelDownload(modelId: 'qwen2.5-0.5b' | 'showui-2b'): Promise<SidecarModelDownloadStatus> {
    const result = await this.request('model_download_start', { model_id: modelId });
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust model download could not start');
    const status = result?.payload?.status;
    if (result?.type !== 'model_download_status' || status?.model_id !== modelId) {
      throw new Error('Rust sidecar returned an invalid model download response');
    }
    return status as SidecarModelDownloadStatus;
  }

  async cancelModelDownload(modelId: 'qwen2.5-0.5b' | 'showui-2b'): Promise<SidecarModelDownloadStatus> {
    const result = await this.request('model_download_cancel', { model_id: modelId });
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust model download could not be cancelled');
    const status = result?.payload?.status;
    if (result?.type !== 'model_download_status' || status?.model_id !== modelId) {
      throw new Error('Rust sidecar returned an invalid model cancellation response');
    }
    return status as SidecarModelDownloadStatus;
  }

  private requireReasoningAuthority(): void {
    if (!this.status.capabilities.includes('agent.reasoning-authority.v1')) {
      throw new Error('Rust sidecar does not provide agent.reasoning-authority.v1');
    }
  }

  async chatWithModel(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    options: { format?: string; schema?: Record<string, unknown>; max_tokens?: number; temperature?: number; signal?: AbortSignal } = {},
  ): Promise<string> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (options.signal && !this.status.capabilities.includes('models.request-cancellation.v1')) throw new Error('Cancelable local model capability required');
    if (!this.status.capabilities.includes('models.qwen-chat')) throw new Error('Rust sidecar does not provide models.qwen-chat');
    this.requireReasoningAuthority();
    const { signal, ...inference } = options;
    const result = await this.request('model_chat', { messages, ...inference }, INFERENCE_TIMEOUT_MS, signal);
    if (signal?.aborted) throw modelAbortError(options.signal);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust reasoning inference failed');
    const text = result?.payload?.text;
    if (result?.type !== 'model_output' || result.payload?.model_id !== 'qwen2.5-0.5b' || typeof text !== 'string' || !text.trim()) {
      throw new Error('Rust sidecar returned an invalid reasoning response');
    }
    return text;
  }

  async planWithProvider(
    provider: 'ollama' | 'anthropic' | 'gemini' | 'openai',
    model: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    options: { endpoint?: string; schema?: Record<string, unknown>; timeoutMs?: number; signal?: AbortSignal; metricPurpose?: ProviderMetricPurpose } = {},
  ): Promise<string> {
    if (options.signal && !this.status.capabilities.includes('providers.text-cancellation.v1')) throw new Error('Cancelable provider text capability required');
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
    }, options.timeoutMs ?? 90_000, options.signal, options.metricPurpose);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Macro-planning provider failed');
    const text = result?.payload?.text;
    if (result?.type !== 'macro_plan_output' || result.payload?.provider !== provider || result.payload?.model !== model || typeof text !== 'string' || !text.trim()) {
      throw new Error('Rust sidecar returned an invalid macro-planning response');
    }
    return text;
  }

  getAttachmentCapability(destination: AttachmentDestination, mode: AttachmentMode): AttachmentCapability | undefined {
    const key = JSON.stringify([providerModelFingerprint(destination.provider, destination.model, destination.endpoint),
      destination.profile_id, destination.revision, mode]);
    const value = this.attachmentProofs.get(key);
    return value && value.expires_at_ms > Date.now() + 1000 ? { ...value } : undefined;
  }

  async readAttachmentPart(destination: AttachmentDestination, capability: AttachmentCapability, question: string,
    part: AttachmentPart, grant: AttachmentEgressGrant, signal: AbortSignal): Promise<string> {
    if (!this.status.capabilities.includes('models.attachment-capabilities.v1') || capability.state !== 'verified' ||
        capability.mode !== (part.png ? 'visual' : 'text') || !capability.proof_id || capability.expires_at_ms <= Date.now() ||
        capability.profile_id !== destination.profile_id || capability.revision !== destination.revision ||
        capability.fingerprint !== providerModelFingerprint(destination.provider, destination.model, destination.endpoint)) {
      throw new Error('Attachment capability expired or incompatible');
    }
    const result = await this.request('attachment_read', { destination, proof_id: capability.proof_id, question, part, grant }, 61_000, signal);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Attachment reading failed');
    const reading = result?.payload;
    if (result?.type !== 'attachment_reading' || reading?.source_id !== part.source_id || reading.page !== (part.page ?? null) ||
        typeof reading.text !== 'string' || !reading.text.trim() || Buffer.byteLength(reading.text) > 64 * 1024) {
      throw new Error('Invalid attachment reading');
    }
    return reading.text;
  }

  async probeAttachmentCapability(destination: AttachmentDestination, mode: AttachmentMode,
    signal?: AbortSignal, timeoutMs = 60_000): Promise<AttachmentCapability> {
    if (!this.status.capabilities.includes('models.attachment-capabilities.v1')) throw new Error('Attachment model verification unavailable');
    const fingerprint = providerModelFingerprint(destination.provider, destination.model, destination.endpoint);
    const reply = await this.request('attachment_probe', { destination, mode, timeout_ms: timeoutMs }, timeoutMs + 1000, signal);
    if (reply?.type === 'model_failed') throw new Error(reply.payload?.message ?? 'Attachment probe failed');
    const cap = reply?.payload?.capability as AttachmentCapability | undefined;
    if (reply?.type !== 'attachment_capability' || !cap || cap.mode !== mode || cap.fingerprint !== fingerprint ||
        cap.profile_id !== destination.profile_id || cap.revision !== destination.revision ||
        !Number.isSafeInteger(cap.expires_at_ms) || cap.expires_at_ms <= Date.now() || cap.expires_at_ms > Date.now() + 121_000 ||
        !['verified', 'incompatible', 'unknown'].includes(cap.state)) throw new Error('Invalid attachment capability');
    if (cap.state === 'verified') {
      if (cap.reason !== 'synthetic_probe_matched' || typeof cap.proof_id !== 'string' || !/^[a-f0-9]{64}$/.test(cap.proof_id)) {
        throw new Error('Invalid attachment proof');
      }
    } else if (cap.proof_id !== null || (cap.state === 'unknown' ? cap.reason !== 'probe_inconclusive' :
        mode !== 'native_pdf' || cap.reason !== 'adapter_has_no_pdf_transport')) throw new Error('Invalid attachment capability state');
    const key = JSON.stringify([fingerprint, destination.profile_id, destination.revision, mode]);
    if (this.attachmentProofs.size >= 64) this.attachmentProofs.delete(this.attachmentProofs.keys().next().value!);
    this.attachmentProofs.set(key, { ...cap });
    return cap;
  }

  getCachedModelCapabilities(provider: 'embedded' | 'ollama' | 'anthropic' | 'gemini' | 'openai', model: string,
    profileId: string, exposure?: AgentDataPolicy, endpoint?: string): SidecarModelCapabilities | undefined {
    if ((exposure && exposure.profileId !== profileId) || (provider !== 'embedded' && !exposure?.allowRemoteScreenshots)) return undefined;
    const key = JSON.stringify([providerModelFingerprint(provider, model, endpoint), profileId, exposure?.revision ?? '']);
    const cached = this.modelCapabilityCache.get(key);
    return cached && cached.expires_at_ms > Date.now() + 1000 ? structuredClone(cached) : undefined;
  }

  async resolveModelCapabilities(provider: 'embedded' | 'ollama' | 'anthropic' | 'gemini' | 'openai', model: string,
    profileId: string, exposure?: AgentDataPolicy, options: { endpoint?: string; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<SidecarModelCapabilities> {
    if (!this.status.capabilities.includes('models.effective-capabilities.v1')) throw new Error('Rust sidecar does not provide effective model capabilities');
    if (options.signal?.aborted) throw new DOMException('Capability request cancelled', 'AbortError');
    const timeoutMs = options.timeoutMs ?? 60_000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 90_000 || !profileId || Buffer.byteLength(profileId) > 192 || hasControlCharacters(profileId) || !model.trim() || Buffer.byteLength(model) > 256 || hasControlCharacters(model) ||
        (exposure && exposure.profileId !== profileId)) throw new Error('Invalid model capability request');
    const fingerprint = providerModelFingerprint(provider, model, options.endpoint);
    const revision = exposure?.revision ?? '';
    const key = JSON.stringify([fingerprint, profileId, revision]);
    const cached = this.modelCapabilityCache.get(key);
    if (cached && cached.expires_at_ms > Date.now() + 1000 && (provider === 'embedded' || exposure?.allowRemoteScreenshots === true)) return structuredClone(cached);
    const response = await this.request('provider_model_capabilities', { provider, endpoint: options.endpoint, model, profile_id: profileId,
      image_exposure: exposure ? { profile_id: exposure.profileId, revision: exposure.revision, allow_remote_screenshots: exposure.allowRemoteScreenshots } : undefined,
      timeout_ms: timeoutMs }, timeoutMs + 1000, options.signal);
    if (response?.type === 'model_failed') throw new Error(response.payload?.message ?? 'Capability resolution failed');
    const caps = this.validateCapabilityReply(response, { provider, model, profileId, revision, fingerprint });
    const safe = Object.freeze({ ...caps, roles: [...caps.roles] });
    for (const [id, record] of this.modelCapabilityCache) if (record.expires_at_ms <= Date.now()) this.modelCapabilityCache.delete(id);
    if (this.modelCapabilityCache.size >= 64) this.modelCapabilityCache.delete(this.modelCapabilityCache.keys().next().value!);
    if (caps.evidence !== 'authorization_required') this.modelCapabilityCache.set(key, safe);
    return structuredClone(safe);
  }

  private validateCapabilityReply(response: any, expected: NonNullable<PendingRequest['capabilityExpectation']>): SidecarModelCapabilities {
    const caps = response?.payload?.capabilities as SidecarModelCapabilities | undefined;
    const fields = ['provider', 'model', 'endpoint_fingerprint', 'profile_id', 'authorization_revision', 'available', 'availability',
      'roles', 'text', 'image_input', 'grounding', 'visual_reasoning', 'processing', 'transport', 'evidence', 'checked_at_ms', 'expires_at_ms', 'proof_id'];
    if (response?.type !== 'provider_model_capabilities_output' || !caps || typeof caps !== 'object' || Array.isArray(caps) || Object.keys(caps).some(key => !fields.includes(key)) || caps.provider !== expected.provider || caps.model !== expected.model ||
        caps.endpoint_fingerprint !== expected.fingerprint || caps.profile_id !== expected.profileId || caps.authorization_revision !== expected.revision ||
        !['ready', 'not_ready', 'unknown'].includes(caps.availability) || caps.available !== (caps.availability === 'ready') || !['local', 'remote', 'unverified'].includes(caps.processing) ||
        !['loopback', 'remote', 'private_native_worker'].includes(caps.transport) ||
        (expected.provider !== 'embedded' && caps.processing === 'local') ||
        (expected.provider === 'embedded' && (caps.processing !== 'local' || caps.transport !== 'private_native_worker' || caps.visual_reasoning)) ||
        ['available', 'text', 'image_input', 'grounding', 'visual_reasoning'].some(field => typeof (caps as any)[field] !== 'boolean') ||
        !Array.isArray(caps.roles) || new Set(caps.roles).size !== caps.roles.length || caps.roles.some(role => !['text_output', 'text_reasoning', 'grounding', 'structured_triage', 'visual_reasoning'].includes(role)) ||
        typeof caps.evidence !== 'string' ||
        !(caps.proof_id === null || (typeof caps.proof_id === 'string' && /^[a-f\d]{64}$/i.test(caps.proof_id))) ||
        caps.visual_reasoning !== (caps.proof_id !== null) || (caps.visual_reasoning && !caps.roles.includes('visual_reasoning')) ||
        (caps.grounding && (!caps.image_input || !caps.roles.includes('grounding'))) || !Number.isSafeInteger(caps.checked_at_ms) || !Number.isSafeInteger(caps.expires_at_ms) ||
        caps.checked_at_ms < 0 || caps.checked_at_ms > Date.now() + 1000 || caps.expires_at_ms < caps.checked_at_ms || caps.expires_at_ms - caps.checked_at_ms > 120_000 ||
        (caps.visual_reasoning && (!caps.available || !caps.image_input || typeof caps.proof_id !== 'string' || !/^[a-f\d]{64}$/i.test(caps.proof_id) || caps.expires_at_ms <= Date.now()))) {
      throw new Error('Rust returned stale or incompatible model capabilities');
    }
    if (Object.keys(response.payload).some(key => key !== 'capabilities')) throw new Error('Rust returned stale or incompatible model capabilities');
    return caps;
  }

  getTaskBeforeFrameWitness(taskId: string, actionId: string): BeforeFrameWitness | undefined {
    const value=this.beforeFrameWitnesses.get(JSON.stringify([taskId,actionId]));
    const current=this.taskContexts.get(taskId);
    return value && current && value.objective_revision===current.objective_revision && value.profile_id===current.profile_id && value.tab_id===current.tab_id
      ? structuredClone(value) : undefined;
  }

  async assessWithProviderVision(
    provider: 'ollama' | 'anthropic' | 'gemini' | 'openai',
    model: string,
    provenance: {
      taskId: string;
      profileId: string;
      tabId: string;
      objectiveRevision: number;
      actionId: string;
      generation: number;
      beforeGeneration?: number;
      beforeFingerprint?: string;
      beforeObservationFingerprint?: string;
    },
    prompt: string,
    imageBase64: string,
    options: { endpoint?: string; schema?: Record<string, unknown>; timeoutMs?: number; beforeImageBase64?: string; imageExposure?: AgentDataPolicy; signal?: AbortSignal; bindBeforeFrame?: boolean; visualCaptureId?: string; visualRequestStage?: 'primary_assessment' | 'independent_visual_reading' | 'independent_completion_review' } = {},
  ): Promise<string> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    const started = performance.now();
    for (const capability of ['agent.request-cancellation.v1', 'providers.vision-assessment.v2', 'providers.image-exposure.v1', 'providers.image-egress.v2']) {
      if (!this.status.capabilities.includes(capability)) throw new Error(`Rust sidecar does not provide ${capability}`);
    }
    this.requireReasoningAuthority();
    const exposure = options.imageExposure;
    if (!exposure || exposure.profileId !== provenance.profileId || !exposure.revision || !exposure.allowRemoteScreenshots) {
      throw new Error('Screenshot transmission is not authorized for this profile');
    }
    const bindBeforeFrame=options.bindBeforeFrame===true;
    if (options.visualCaptureId !== undefined && !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(options.visualCaptureId)) {
      throw new Error('Visual capture correlation identifier is invalid');
    }
    if (options.visualRequestStage !== undefined && !['primary_assessment', 'independent_visual_reading', 'independent_completion_review'].includes(options.visualRequestStage)) {
      throw new Error('Visual provider request stage is invalid');
    }
    if(bindBeforeFrame) {
      const context=this.taskContexts.get(provenance.taskId);
      if(!this.status.capabilities.includes('agent.before-frame-witness.v1') || !context || context.profile_id!==provenance.profileId || context.tab_id!==provenance.tabId ||
          context.objective_revision!==provenance.objectiveRevision || context.observation_generation!==provenance.generation ||
          !options.beforeImageBase64 || !/^[a-f\d]{64}$/.test(provenance.beforeObservationFingerprint ?? '') ||
          !Number.isSafeInteger(provenance.beforeGeneration) || provenance.beforeGeneration! >= provenance.generation ||
          inspectAndFingerprintCapturePng(options.beforeImageBase64,{maxBytes:4*1024*1024})?.fingerprint!==provenance.beforeFingerprint) {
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
    const forwardAbort = () => controller.abort(modelAbortError(options.signal));
    const timer = setTimeout(expire, Math.max(0, deadline - performance.now()));
    options.signal?.addEventListener('abort', forwardAbort, { once: true });
    if (options.signal?.aborted) forwardAbort();
    const checkDeadline = () => {
      if (!controller.signal.aborted && performance.now() >= deadline) expire();
      if (controller.signal.aborted) throw modelAbortError(controller.signal);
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
        visual_capture_id: options.visualCaptureId,
        visual_request_stage: options.visualRequestStage,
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
      }, remainingMs + 1_000, controller.signal,
      options.visualRequestStage === 'primary_assessment' ? 'task_visual_assessment' :
        options.visualRequestStage === 'independent_visual_reading' ? 'task_visual_reading' :
          options.visualRequestStage === 'independent_completion_review' ? 'task_visual_review' : undefined);
      checkDeadline();
      if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'External vision assessment failed');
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
      if(bindBeforeFrame) {
        const witness=validateBeforeFrameWitness(payload.before_frame_witness,{schema_version:1,task_id:provenance.taskId,profile_id:provenance.profileId,tab_id:provenance.tabId,
          objective_revision:provenance.objectiveRevision,action_id:provenance.actionId,generation:provenance.beforeGeneration!,observation_fingerprint:provenance.beforeObservationFingerprint!,
          image_sha256:provenance.beforeFingerprint!,capability_proof_id:capability.proof_id,policy_revision:exposure.revision});
        const key=JSON.stringify([provenance.taskId,provenance.actionId]);
        if(!this.beforeFrameWitnesses.has(key)&&this.beforeFrameWitnesses.size>=32)this.beforeFrameWitnesses.delete(this.beforeFrameWitnesses.keys().next().value!);
        this.beforeFrameWitnesses.set(key,witness);
      } else if(payload.before_frame_witness!==undefined) throw new Error('Unsolicited native before-frame witness');
      return payload.text;
    } catch (error) {
      if (controller.signal.aborted) throw modelAbortError(controller.signal);
      throw error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  }

  async listProviderModels(
    provider: 'ollama' | 'anthropic' | 'gemini' | 'openai',
    endpoint?: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    if (!this.status.capabilities.includes('providers.macro-planning')) {
      throw new Error('Rust sidecar does not provide provider adapters');
    }
    const result = await this.request('provider_list_models', { provider, endpoint }, 50_000, signal);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Provider model listing failed');
    if (result?.type !== 'provider_models' || result.payload?.provider !== provider || !Array.isArray(result.payload?.models) || result.payload.models.some((model: unknown) => typeof model !== 'string')) {
      throw new Error('Rust sidecar returned an invalid provider model list');
    }
    return result.payload.models as string[];
  }

  async analyzeWithVision(imageBase64: string, prompt: string, mode: 'answer' | 'grounding' = 'answer', options: { signal?: AbortSignal } = {}): Promise<string> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (options.signal && !this.status.capabilities.includes('models.request-cancellation.v1')) throw new Error('Cancelable local model capability required');
    if (!this.status.capabilities.includes('models.showui-vision')) throw new Error('Rust sidecar does not provide models.showui-vision');
    this.requireReasoningAuthority();
    const result = await this.request('vision_analyze', { image_base64: imageBase64, prompt, mode }, INFERENCE_TIMEOUT_MS, options.signal);
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust visual inference failed');
    const text = result?.payload?.text;
    if (result?.type !== 'model_output' || result.payload?.model_id !== 'showui-2b' || typeof text !== 'string' || !text.trim()) {
      throw new Error('Rust sidecar returned an invalid visual response');
    }
    return text;
  }

  async getLayaStatus(): Promise<SidecarLayaStatus> {
    if (!this.status.capabilities.includes('laya.permanent-decision')) throw new Error('Rust sidecar does not provide Laya');
    const result = await this.request('laya_status');
    const payload = result?.payload;
    if (result?.type !== 'laya_status' || typeof payload?.state !== 'string' || typeof payload?.model !== 'string' || typeof payload?.version !== 'string') {
      throw new Error('Rust sidecar returned an invalid Laya status');
    }
    if (!['unavailable', 'downloading', 'verifying', 'loading', 'ready', 'error'].includes(payload.state)) {
      throw new Error('Rust sidecar returned an unknown Laya state');
    }
    return payload as SidecarLayaStatus;
  }

  async prepareLaya(): Promise<SidecarLayaStatus> {
    const result = await this.request('laya_prepare');
    if (result?.type !== 'laya_status') throw new Error('Rust sidecar returned an invalid Laya prepare response');
    return this.getLayaStatusFromPayload(result.payload);
  }

  async decideWithLaya(state: unknown, questions: Record<string, unknown>, options: { signal?: AbortSignal } = {}): Promise<Record<string, any>> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (options.signal && !this.status.capabilities.includes('laya.request-cancellation.v1')) throw new Error('Cancelable Laya capability required');
    const result = await this.request('laya_decide', { state, questions }, INFERENCE_TIMEOUT_MS, options.signal);
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (result?.type === 'laya_failed') throw new Error(result.payload?.message ?? 'Rust Laya inference failed');
    if (result?.type !== 'laya_decision' || !result.payload?.result || typeof result.payload.result !== 'object') {
      throw new Error('Rust sidecar returned an invalid Laya decision');
    }
    return result.payload.result;
  }

  private getLayaStatusFromPayload(payload: any): SidecarLayaStatus {
    if (typeof payload?.state !== 'string' || typeof payload?.model !== 'string' || typeof payload?.version !== 'string') {
      throw new Error('Rust sidecar returned an invalid Laya status');
    }
    return payload as SidecarLayaStatus;
  }

  private isAgentState(value: unknown): value is SidecarAgentState {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const state = value as Partial<SidecarAgentState>;
    const fields = ['task_id', 'status', 'step_count', 'active_url', 'last_action', 'error_message', 'help_message', 'suspension_reason'];
    return Object.keys(value).every(key => fields.includes(key)) &&
      typeof state.task_id === 'string' && Boolean(state.task_id.trim()) &&
      ['Idle', 'Planning', 'Executing', 'WaitingApproval', 'Paused', 'WaitingForHelp', 'Suspended', 'Completed', 'Failed', 'Cancelled'].includes(state.status as string) &&
      Number.isSafeInteger(state.step_count) && (state.step_count as number) >= 0 && (state.step_count as number) <= 0xffff_ffff &&
      typeof state.active_url === 'string' && Object.hasOwn(value, 'last_action') &&
      (state.last_action === null || this.isAgentAction(state.last_action, true)) &&
      (state.error_message === null || typeof state.error_message === 'string') &&
      (state.help_message == null || typeof state.help_message === 'string') &&
      (state.suspension_reason == null || ['global_action_budget', 'global_planning_budget', 'native_scope_reconciliation', 'resource_unavailable', 'consent_pending', 'user_requested'].includes(state.suspension_reason)) &&
      (state.suspension_reason !== 'global_planning_budget' || this.status.capabilities.includes('agent.planning-budget.v1')) &&
      (state.suspension_reason !== 'native_scope_reconciliation' || this.status.capabilities.includes('agent.terminal-window-assessment.v1')) &&
      (state.status === 'Suspended' ? state.suspension_reason != null : state.suspension_reason == null);
  }

  private isAgentAction(value: unknown, sanitizedHistory = false): boolean {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const action = value as Record<string, unknown>;
    return Object.keys(action).every(key => ['action_id', 'action_type', 'target_id', 'x', 'y', 'value', 'thought', 'effect_dependency'].includes(key)) &&
      typeof action.action_id === 'string' && Boolean(action.action_id.trim()) &&
      ['click', 'type', 'select', 'key', 'scroll', 'navigate', 'back', 'wait', 'visual_ground', 'finish', 'native_tool'].includes(action.action_type as string) &&
      (action.target_id == null || (Number.isSafeInteger(action.target_id) && (action.target_id as number) >= 0 && (action.target_id as number) <= 0xffff_ffff)) &&
      (sanitizedHistory || !['type', 'select'].includes(action.action_type as string) || Number.isSafeInteger(action.target_id) && Number(action.target_id) > 0) &&
      ['x', 'y'].every(key => action[key] == null || (typeof action[key] === 'number' && Number.isFinite(action[key]))) &&
      ['value', 'thought'].every(key => action[key] == null || typeof action[key] === 'string') &&
      (action.effect_dependency == null || ['independent', 'requires_previous_effect'].includes(action.effect_dependency as string)) &&
      (action.action_type !== 'native_tool' || (sanitizedHistory
        ? action.value === null && action.thought === null && action.target_id === null && action.x === null && action.y === null
        : browserToolActionCommand(action) !== undefined));
  }

  private isTypedActionExpectation(payload: any, taskId?: string): boolean {
    const enabled = this.status.capabilities.includes(TYPED_EFFECT_CAPABILITY);
    const present = Object.hasOwn(payload, 'typed_expectation');
    if (!present) return !enabled || payload.action?.action_type === 'finish';
    if (!enabled || !taskId || payload.action?.action_type === 'finish') return false;
    const known = this.taskContexts.get(taskId);
    const window = this.recoveredTaskWindows.get(taskId) ?? this.typedTaskWindows.get(taskId) ?? this.ordinaryTaskWindows.get(taskId);
    if (!known || !window || window.profileId !== known.profile_id || payload.profile_id !== known.profile_id ||
        payload.tab_id !== known.tab_id || payload.objective_revision !== known.objective_revision ||
        payload.generation !== known.observation_generation || payload.observation_fingerprint !== known.observation_fingerprint) return false;
    try {
      validateBoundEffectExpectation(payload.typed_expectation, {task_id: taskId, profile_id: known.profile_id,
        tab_id: known.tab_id, window_id: window.windowId, objective_revision: known.objective_revision,
        before_generation: known.observation_generation, before_fingerprint: known.observation_fingerprint!, action_id: payload.action.action_id});
      return true;
    } catch { return false; }
  }

  private isBrowserActionPayload(payload: any, taskId?: string): boolean {
    const uint = (value: unknown, minimum = 0): boolean => Number.isSafeInteger(value) && (value as number) >= minimum;
    return Boolean(payload && typeof payload === 'object' && !Array.isArray(payload) &&
      typeof payload.profile_id === 'string' && payload.profile_id.trim() &&
      typeof payload.tab_id === 'string' && payload.tab_id.trim() &&
      typeof payload.page_origin === 'string' && payload.page_origin.trim() &&
      uint(payload.observed_at_ms) && uint(payload.objective_revision, 1) && uint(payload.generation, 1) && uint(payload.latency_ms) &&
      typeof payload.observation_fingerprint === 'string' && /^[a-f\d]{64}$/i.test(payload.observation_fingerprint) &&
      this.isAgentAction(payload.action) && this.isTypedActionExpectation(payload, taskId) &&
      (payload.visual_comparison_hint === undefined || (this.status.capabilities.includes('agent.visual-comparison-hint.v1') &&
        ['before_after', 'structured_or_current', 'uncertain'].includes(payload.visual_comparison_hint))) &&
      (payload.action.effect_dependency === undefined || ['independent', 'requires_previous_effect'].includes(payload.action.effect_dependency)) &&
      ['read', 'reversible', 'mutating', 'sensitive'].includes(payload.risk) &&
      ['deny', 'allow', 'ask'].includes(payload.permission) &&
      (!this.status.capabilities.includes('agent.effect-verification.v1') || payload.action.action_type === 'finish' ||
        (typeof payload.expected_outcome === 'string' && payload.expected_outcome.trim() && Array.from(payload.expected_outcome).length <= 160)));
  }

  private isTaskState(value: unknown, taskId: string): value is SidecarAgentState {
    return this.isAgentState(value) && value.task_id === taskId;
  }

  async stop(timeoutMs = 1_500): Promise<void> {
    this.stopRequested = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    const child = this.child;
    if (!child) {
      this.setStatus({ state: 'stopped', capabilities: [] });
      return;
    }
    const modelIdentity = this.modelProcessToken;
    const confirmsModels = this.currentStatus.capabilities.includes('models.shutdown-release-confirmation.v1');
    this.stopHeartbeat();
    this.setStatus({ state: 'stopping', capabilities: this.currentStatus.capabilities });
    let exited = child.exitCode != null || child.signalCode != null;
    let resolveExit!: () => void;
    const processExit = new Promise<void>((resolve) => { resolveExit = resolve; });
    const onExit = () => { exited = true; resolveExit(); };
    child.once('exit', onExit);
    const waitForExit = async (milliseconds: number) => {
      if (exited) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([processExit, new Promise<void>((resolve) => {
          timer = setTimeout(resolve, milliseconds);
        })]);
      } finally { if (timer) clearTimeout(timer); }
    };
    let shutdownAcknowledgement = Promise.resolve(false);
    try {
      if (!exited) {
        shutdownAcknowledgement = this.request('shutdown').then(response => response?.type === 'shutdown_accepted', () => false);
        await waitForExit(timeoutMs);
      }
      if (!exited) { child.kill('SIGTERM'); await waitForExit(250); }
      if (!exited) { child.kill('SIGKILL'); await waitForExit(1_000); }
      if (!exited) {
        const error = new Error('Rust sidecar exit was not confirmed after shutdown and termination');
        this.fail(error);
        this.setStatus({ state: 'error', error: error.message, capabilities: [] });
        throw error;
      }
    } finally { child.removeListener('exit', onExit); }

    if (confirmsModels && await shutdownAcknowledgement && modelIdentity && this.modelProcessToken === modelIdentity && child.exitCode === 0 && child.signalCode === null) {
      // Eviction is conservative: forgotten proof can never confirm a release.
      if (this.confirmedModelRetirements.size >= 32) this.confirmedModelRetirements.delete(this.confirmedModelRetirements.values().next().value!);
      this.confirmedModelRetirements.add(modelIdentity);
    }
    this.child = null;
    this.setStatus({ state: 'stopped', capabilities: [] });
  }

  async restartWithEnvironment(values: Record<string, string | undefined>): Promise<SidecarStatus> {
    const env = { ...(this.options.env ?? process.env) };
    for (const [key, value] of Object.entries(values)) {
      if (value) env[key] = value;
      else delete env[key];
    }
    this.options.env = env;
    await this.stop();
    return this.start();
  }

  private scheduleRestart(): void {
    if (this.restartTimer || this.restartAttempt >= RESTART_BACKOFF_MS.length || this.stopRequested) return;
    const delay = RESTART_BACKOFF_MS[this.restartAttempt++];
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      if (this.stopRequested || this.child) return;
      void this.start();
    }, delay);
    this.restartTimer.unref?.();
  }

  private receiveLine(line: string): void {
    let envelope: any;
    try {
      envelope = JSON.parse(line);
    } catch {
      this.protocolFailure(new Error('Sidecar emitted malformed JSON on protocol stdout'));
      return;
    }
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
        envelope.protocol_version !== AGENT_PROTOCOL_VERSION ||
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
    correlatedRequest?.onResponseBytes?.(Buffer.byteLength(line, 'utf8') + 1);
    if (correlatedRequest?.cancelTarget && !envelope.error) {
      const reply = envelope.response;
      if (reply.type !== 'cancel_accepted' || reply.payload?.target_request_id !== correlatedRequest.cancelTarget ||
          Object.keys(reply.payload ?? {}).some(key => key !== 'target_request_id') || envelope.events.length ||
          envelope.task_acknowledgement !== undefined || envelope.recovery_context !== undefined) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(new Error('Invalid request cancellation acknowledgement')); return;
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
         correlatedRequest.operation !== 'model_load' && reply.type === 'model_output' && reply.payload?.model_id === expected && typeof reply.payload?.text === 'string' && Object.keys(reply.payload).every(key => ['model_id','text'].includes(key)))));
      if (terminal) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(correlatedRequest.localModelInterruption);
      }
      // Interrupted output, foreign families and side effects are never promoted.
      // Without a terminal reply or exact ACK, settlement remains unconfirmed.
      return;
    }

    // Late replies cannot change lifecycle state through their attached events.
    if (typeof envelope.request_id === 'string' && !correlatedRequest) return;
    if (correlatedRequest?.storageRelease) {
      const response = envelope.response, payload = response?.payload;
      const rejected = response?.type === 'agent_rejected' && payload && typeof payload.code === 'string' && payload.code.length > 0 && typeof payload.message === 'string' && Object.keys(payload).every(key => ['code', 'message'].includes(key));
      const released = response?.type === 'operational_storage_released' && payload && payload.schema_version === 1 &&
        Object.keys(payload).every(key => ['schema_version', 'storage'].includes(key)) && isCheckpointStorage(payload.storage) && sameCheckpointStorage(payload.storage, correlatedRequest.storageRelease);
      if (envelope.events.length || envelope.task_acknowledgement !== undefined || envelope.recovery_context !== undefined || (!envelope.error && !rejected && !released)) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(new Error('Invalid or uncorrelated operational storage release response')); return;
      }
    }
    if (correlatedRequest?.operation === 'hello' && envelope.response &&
        (envelope.response?.type !== 'hello' || !this.isHelloPayload(envelope.response.payload))) {
      clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
      correlatedRequest.reject(new Error('Sidecar returned an incompatible handshake')); return;
    }
    if (correlatedRequest?.capabilityExpectation && envelope.response?.type === 'model_failed' &&
        (typeof envelope.response.payload?.message !== 'string' || Object.keys(envelope.response.payload).some(key => key !== 'message'))) {
      clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
      correlatedRequest.reject(new Error('Rust returned stale or incompatible model capabilities')); return;
    }
    if (correlatedRequest?.capabilityExpectation && envelope.response?.type !== 'model_failed' && !envelope.error) {
      try {
        this.validateCapabilityReply(envelope.response, correlatedRequest.capabilityExpectation);
      } catch (error) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid model capability reply')); return;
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
    if (correlatedRequest?.taskId && envelope.response?.type === 'agent_action' && !this.isBrowserActionPayload(envelope.response.payload, correlatedRequest.taskId)) {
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
      } catch (error) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid task reply')); return;
      }
    }
    if (correlatedRequest?.planningRequestId && correlatedRequest.taskId && envelope.response && envelope.response.type !== 'agent_rejected' &&
        (envelope.response.type !== 'agent_planning_reconciled' || !this.isPlanningReconciliation(envelope.response.payload, correlatedRequest.taskId, correlatedRequest.planningRequestId))) {
      clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
      correlatedRequest.reject(new Error('Invalid undelivered planning reconciliation')); return;
    }
    if (correlatedRequest?.taskId && correlatedRequest.assessmentExpectation && envelope.response && envelope.response.type !== 'agent_rejected') {
      try {
        this.validateAssessmentReply(envelope.response, correlatedRequest.taskId, correlatedRequest.assessmentExpectation);
      } catch (error) {
        clearTimeout(correlatedRequest.timeout);
        this.pending.delete(envelope.request_id);
        correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid assessment reply'));
        return;
      }
    }
    if (correlatedRequest?.recoveryAdmission && envelope.response?.type === 'agent_recovery_admitted') {
      try { validateRecoveryAdmissionReply(envelope.response.payload.receipt, envelope.response.payload.state, correlatedRequest.taskId!, correlatedRequest.recoveryAdmission);
        const current=this.taskContexts.get(correlatedRequest.taskId!),prior=correlatedRequest.acknowledgement?.known;
        if(this.taskOwnerTokens.get(correlatedRequest.taskId!)!==correlatedRequest.recoveryAdmissionOwner||
            (prior ? !current||!sameCheckpointScope(checkpointScope(prior),checkpointScope(current))||current.action_id!==prior.action_id||current.action_generation!==prior.action_generation : current!==undefined))throw new Error('Recovery admission reply arrived after the cached owner changed');
      }
      catch (error) { clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id); correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid recovery admission')); return; }
    }
    let nextTaskContext: TaskAcknowledgement | undefined;
    if (correlatedRequest?.acknowledgement && envelope.response && !['agent_rejected', 'agent_state_not_found'].includes(envelope.response.type)) {
      try {
        nextTaskContext = validateTaskAcknowledgement(envelope.task_acknowledgement, correlatedRequest.acknowledgement,
          envelope.response, this.taskContexts.get(correlatedRequest.acknowledgement.taskId));
      } catch (error) {
        clearTimeout(correlatedRequest.timeout);
        this.pending.delete(envelope.request_id);
        correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid operation acknowledgement'));
        return;
      }
    }
    if(correlatedRequest?.recoveryAbandon) {
      try {
        const attempt=this.recoveryAttempt(correlatedRequest.recoveryAbandon),p=envelope.response?.payload;
        if(attempt.phase!=='abandoning'||envelope.response?.type!=='operational_recovery_abandoned'||!p||Object.keys(p).length!==1||
          envelope.task_acknowledgement!=null||envelope.recovery_context!=null||(envelope.events??[]).length)throw new Error('Invalid recovery attempt retirement envelope');
        this.validateAttemptRetirement(attempt,p.receipt);
      }catch(error){clearTimeout(correlatedRequest.timeout);this.pending.delete(envelope.request_id);correlatedRequest.reject(error instanceof Error?error:new Error('Invalid recovery attempt retirement'));return;}
    }
    if(correlatedRequest?.recoveredDeliveryRelease) {
      try {
        const proof=correlatedRequest.recoveredDeliveryRelease,p=envelope.response?.payload;
        if(envelope.response?.type!=='operational_recovery_delivery_released'||!p||Object.keys(p).length!==1||!this.deliveryReleaseIsCurrent(proof)||
            envelope.task_acknowledgement!==undefined&&envelope.task_acknowledgement!==null||envelope.recovery_context!==undefined&&envelope.recovery_context!==null||(envelope.events??[]).length)throw new Error('Invalid completed recovery owner release acknowledgement');
        validateRecoveryDeliveryRelease(p.release,proof);
      }catch(error){clearTimeout(correlatedRequest.timeout);this.pending.delete(envelope.request_id);correlatedRequest.reject(error instanceof Error?error:new Error('Invalid completed recovery owner release'));return;}
    }
    if(correlatedRequest?.recoveryRelease) {
      const expected=correlatedRequest.recoveryRelease,p=envelope.response?.payload;
      if(envelope.response?.type!=='operational_recovery_released'||!this.gatedReleaseIsCurrent(expected.receipt)||!p||Object.keys(p).length!==3||p.task_id!==expected.taskId||p.released!==true||!isRecoveryObservationBinding(p.binding)||!sameRecoveryBinding(p.binding,expected.binding)||envelope.task_acknowledgement!==undefined&&envelope.task_acknowledgement!==null||envelope.recovery_context!==undefined&&envelope.recovery_context!==null||(envelope.events??[]).length) {
        clearTimeout(correlatedRequest.timeout);this.pending.delete(envelope.request_id);correlatedRequest.reject(new Error('Invalid recovery owner release acknowledgement'));return;
      }
    }
    let nextRecoveryContext: SidecarRecoveryContext | undefined;
    if (correlatedRequest?.recoveryContext && nextTaskContext) {
      try {
        nextRecoveryContext = validateRecoveryContext(envelope.recovery_context, nextTaskContext,
          envelope.response?.payload?.state, this.recoveryContexts.get(nextTaskContext.task_id), correlatedRequest.recoveryCounters === true, correlatedRequest.recoveryDiagnostics === true);
        const recoveryBudget = correlatedRequest.recoveryFinalization?.receipt.budget ?? correlatedRequest.recoveryEffect?.receipt.budget ?? correlatedRequest.recoveryInspection?.receipt.budget ?? correlatedRequest.recoveryGoal?.receipt.budget ?? correlatedRequest.recoveryObservation?.receipt.budget ?? correlatedRequest.recoveryAdmission?.expected_budget;
        if (recoveryBudget && (nextRecoveryContext.action_budget_used !== recoveryBudget.action_used || nextRecoveryContext.action_budget_limit !== recoveryBudget.action_limit || nextRecoveryContext.requires_independent_recovery !== (correlatedRequest.recoveryFinalization?.phase === 'commit' ? false : true))) {
          throw new Error('Recovery metadata altered its preserved budget or independent-reconciliation requirement');
        }
        const priorRecovery = (correlatedRequest.recoveryObservation || correlatedRequest.recoveryGoal || correlatedRequest.recoveryEffect || correlatedRequest.recoveryInspection || correlatedRequest.recoveryFinalization) ? this.recoveryContexts.get(nextTaskContext.task_id) : undefined;
        if (priorRecovery && (nextRecoveryContext.recovery_round !== priorRecovery.recovery_round ||
            (Object.keys(priorRecovery.total_inference) as (keyof SidecarRecoveryContext['total_inference'])[]).some(key => nextRecoveryContext!.total_inference[key] !== priorRecovery.total_inference[key]))) {
          throw new Error('Recovery observation changed planning counters without inference');
        }
        if (correlatedRequest.terminalContinuation && (nextRecoveryContext.action_budget_used !== correlatedRequest.terminalContinuation.budget.used ||
            nextRecoveryContext.action_budget_limit !== correlatedRequest.terminalContinuation.budget.limit)) throw new Error('Terminal continuation altered the execution budget');
      } catch (error) {
        clearTimeout(correlatedRequest.timeout); this.pending.delete(envelope.request_id);
        correlatedRequest.reject(error instanceof Error ? error : new Error('Invalid recovery context')); return;
      }
    }
    if (Array.isArray(envelope.events) && !this.protocolFault) {
      let nextSequence = this.lastEventSequence;
      for (const event of envelope.events) {
        if (!event || typeof event !== 'object' || Array.isArray(event) ||
            Object.keys(event).some(key => !['protocol_version', 'event_sequence', 'event'].includes(key)) ||
            event.protocol_version !== AGENT_PROTOCOL_VERSION ||
            !Number.isSafeInteger(event.event_sequence) || event.event_sequence <= nextSequence ||
            !event.event || typeof event.event !== 'object' || Array.isArray(event.event) ||
            Object.keys(event.event).some(key => !['type', 'payload'].includes(key)) ||
            !['lifecycle', 'agent_task_state'].includes(event.event.type) ||
            !event.event.payload || typeof event.event.payload !== 'object' || Array.isArray(event.event.payload) ||
            (event.event.type === 'lifecycle' && (!['warming', 'ready', 'error'].includes(event.event.payload.state) ||
              Object.keys(event.event.payload).some(key => key !== 'state'))) ||
            (event.event.type === 'agent_task_state' && (
              Object.keys(event.event.payload).some(key => !['task_id', 'profile_id', 'tab_id', 'objective_revision', 'observation_generation', 'status', 'step_count', 'suspension_reason'].includes(key)) ||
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
      if (envelope.events.some((event: any) => event.event.type === 'lifecycle' && event.event.payload.state === 'error')) {
        this.protocolFailure(new Error('Rust sidecar reported an unavailable lifecycle')); return;
      }
      this.lastEventSequence = nextSequence;
      for (const event of envelope.events) {
        if (event.event.type === 'lifecycle') {
          this.setStatus({ ...this.currentStatus, state: event.event.payload.state });
        }
      }
    }
    if(nextTaskContext&&correlatedRequest?.operation==='agent_start'&&envelope.response.payload.route!=='existing_task')this.taskOwnerTokens.set(nextTaskContext.task_id,Symbol());
    if(nextTaskContext&&['agent_cancel','agent_update_objective','agent_observe','agent_transition_tab','agent_start','agent_recovery_admit'].includes(correlatedRequest?.operation??'')) {
      this.recoveredCompletionReceipts.delete(nextTaskContext.task_id);
      if(correlatedRequest?.operation==='agent_cancel'||correlatedRequest?.operation==='agent_start'&&envelope.response.payload.route!=='existing_task')this.recoveredTaskWindows.delete(nextTaskContext.task_id);
    }
    if(nextTaskContext&&correlatedRequest?.recoveryAdmission){
      const id=nextTaskContext.task_id;
      this.recoveryFinalizationReceipts.delete(id);this.recoveryDeliveryCommits.delete(id);this.recoveredDeliveryReleases.delete(id);this.nativeObservationContexts.delete(id);this.nativeTabTransitions.delete(id);this.terminalStages.delete(id);this.interruptedPlanning.delete(id);
      for(const [key,witness]of this.beforeFrameWitnesses)if(witness.task_id===id)this.beforeFrameWitnesses.delete(key);
      this.taskOwnerTokens.set(id,Symbol());
      const attempt=this.recoveryAttempts.get(id);
      if(attempt&&attempt.phase==='active'&&sameRecoveryAdmission(attempt.admission,correlatedRequest.recoveryAdmission))attempt.owner=this.taskOwnerTokens.get(id);
      this.recoveryAdmissions.set(id,structuredClone(envelope.response.payload.receipt));
    }
    if(nextTaskContext&&correlatedRequest?.operation==='agent_start'&&envelope.response.payload.route!=='existing_task'&&envelope.response.payload.state.status==='Planning'&&correlatedRequest.taskStorageExpectation?.typedWindow)this.typedTaskWindows.set(nextTaskContext.task_id,{profileId:nextTaskContext.profile_id,windowId:correlatedRequest.taskStorageExpectation.typedWindow});
    if(nextTaskContext&&correlatedRequest?.operation==='agent_start'&&correlatedRequest.taskStorageExpectation?.completionWindow)this.ordinaryTaskWindows.set(nextTaskContext.task_id,{profileId:nextTaskContext.profile_id,windowId:correlatedRequest.taskStorageExpectation.completionWindow});
    if(nextTaskContext&&correlatedRequest?.operation==='agent_cancel'){this.ordinaryTaskWindows.delete(nextTaskContext.task_id);this.typedTaskWindows.delete(nextTaskContext.task_id);}
    if(nextTaskContext&&['Failed','Cancelled'].includes(String(envelope.response.payload?.state?.status))){this.ordinaryTaskWindows.delete(nextTaskContext.task_id);this.typedTaskWindows.delete(nextTaskContext.task_id);this.recoveredCompletionReceipts.delete(nextTaskContext.task_id);}
    if(nextTaskContext&&correlatedRequest?.recoveryAdmission)this.recoveredTaskWindows.set(nextTaskContext.task_id,{profileId:correlatedRequest.recoveryAdmission.profile_id,windowId:correlatedRequest.recoveryAdmission.target.window_id,minimumRevision:envelope.response.payload.receipt.claimed_revision,recordSha256:envelope.response.payload.receipt.claimed_sha256});
    if(nextTaskContext&&correlatedRequest?.checkpointExpectation&&envelope.response.payload.result?.phase==='committed') {
      const lineage=this.recoveredTaskWindows.get(nextTaskContext.task_id),receipt=envelope.response.payload.result;
      if(lineage){lineage.minimumRevision=receipt.revision;lineage.recordSha256=receipt.record_sha256;}
    }
    if(nextTaskContext&&correlatedRequest?.recoveryFinalization?.phase==='commit'&&correlatedRequest.recoveryFinalization.selection.goal_status==='complete') {
      const receipt=structuredClone(envelope.response.payload.result) as CommittedCheckpoint;
      this.recoveredCompletionReceipts.set(nextTaskContext.task_id,{receipt,proof:{window_id:correlatedRequest.recoveryFinalization.receipt.source.target.window_id,scope:structuredClone(receipt.scope),revision:receipt.revision,record_sha256:receipt.record_sha256}});
    }
    if(nextTaskContext&&correlatedRequest?.checkpointExpectation&&envelope.response.type==='agent_checkpoint_result'&&envelope.response.payload.recovered_delivery) {
      this.recoveredCompletionReceipts.set(nextTaskContext.task_id,{proof:structuredClone(envelope.response.payload.recovered_delivery),receipt:structuredClone(envelope.response.payload.result)});
    }
    if(nextTaskContext&&correlatedRequest?.recoveryFinalization?.phase==='commit'){this.recoveryFinalizationReceipts.set(nextTaskContext.task_id,structuredClone(correlatedRequest.recoveryFinalization.receipt));this.recoveryAdmissions.delete(nextTaskContext.task_id);}
    if (nextTaskContext && correlatedRequest?.recoveryAdmission) this.taskStorageScopes.set(nextTaskContext.task_id, { kind: 'normal', profile_id: correlatedRequest.recoveryAdmission.profile_id });
    if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && envelope.response.type === 'agent_started' && envelope.response.payload.route !== 'existing_task') this.terminalStages.delete(nextTaskContext.task_id);
    if (nextTaskContext && correlatedRequest?.operation === 'agent_resume' && envelope.response.type === 'agent_resumed') {
      if (correlatedRequest.terminalContinuation) {
        this.terminalStages.set(nextTaskContext.task_id, { stage: 'awaiting_observation' });
        this.nativeObservationContexts.delete(nextTaskContext.task_id); this.nativeTabTransitions.delete(nextTaskContext.task_id);
        for (const [key, witness] of this.beforeFrameWitnesses) if (witness.task_id === nextTaskContext.task_id) this.beforeFrameWitnesses.delete(key);
      } else this.terminalStages.delete(nextTaskContext.task_id);
    }
    if (nextTaskContext && correlatedRequest?.operation === 'agent_observe' && envelope.response.type === 'agent_observed' && this.terminalStages.get(nextTaskContext.task_id)?.stage === 'awaiting_observation') this.terminalStages.delete(nextTaskContext.task_id);
    if (nextTaskContext && correlatedRequest?.operation === 'agent_cancel') this.terminalStages.set(nextTaskContext.task_id,{stage:'cancelled'});
    if (nextTaskContext && correlatedRequest?.operation === 'agent_record_window_close' && envelope.response.type === 'agent_window_close_recorded') {
      const e = correlatedRequest.terminalCloseExpectation!; this.terminalStages.set(nextTaskContext.task_id,{stage:e.stage,evidenceSha256:e.evidenceSha256});
    }
    if (nextTaskContext && correlatedRequest?.operation === 'agent_assess_window_close' && envelope.response.type === 'agent_window_close_assessed') {
      const e = correlatedRequest.terminalAssessmentExpectation!;
      this.terminalStages.set(nextTaskContext.task_id,{stage:e.stage,evidenceSha256:e.evidenceSha256,assessmentSha256:e.assessmentSha256});
      this.nativeObservationContexts.delete(nextTaskContext.task_id); this.nativeTabTransitions.delete(nextTaskContext.task_id);
    }
    if (nextTaskContext && correlatedRequest?.operation === 'agent_observe') {
      const native = correlatedRequest.observationExpectation?.native;
      if (native) this.nativeObservationContexts.set(nextTaskContext.task_id, { ...native, generation: nextTaskContext.observation_generation });
      else this.nativeObservationContexts.delete(nextTaskContext.task_id);
    }
    if (nextTaskContext && ['agent_cancel', 'agent_update_objective', 'agent_transition_tab'].includes(correlatedRequest?.operation ?? '')) this.nativeObservationContexts.delete(nextTaskContext.task_id);
    if(nextTaskContext&&['agent_cancel','agent_update_objective','agent_observe','agent_transition_tab','agent_start','agent_recovery_admit'].includes(correlatedRequest?.operation??'')){this.recoveryFinalizationReceipts.delete(nextTaskContext.task_id);this.recoveryDeliveryCommits.delete(nextTaskContext.task_id);}
    if (nextTaskContext && ['Completed', 'Failed', 'Cancelled'].includes(envelope.response?.payload?.state?.status)) {
      this.nativeObservationContexts.delete(nextTaskContext.task_id); this.nativeTabTransitions.delete(nextTaskContext.task_id); this.recoveryAdmissions.delete(nextTaskContext.task_id);
    }
    if (nextTaskContext && correlatedRequest?.operation === 'agent_transition_tab') this.nativeTabTransitions.set(nextTaskContext.task_id, structuredClone(envelope.response.payload));
    if (nextTaskContext && (['agent_cancel', 'agent_update_objective'].includes(correlatedRequest?.operation ?? '') ||
        (envelope.response?.type === 'agent_action' && envelope.response.payload.action.action_type !== 'finish'))) this.nativeTabTransitions.delete(nextTaskContext.task_id);
    if (nextTaskContext && (correlatedRequest?.acknowledgement?.operation !== 'agent_get_state' || this.taskContexts.has(nextTaskContext.task_id))) {
      this.taskContexts.set(nextTaskContext.task_id, nextTaskContext);
      if (nextRecoveryContext) this.recoveryContexts.set(nextTaskContext.task_id, nextRecoveryContext);
    }
    if (nextTaskContext && correlatedRequest?.operation === 'agent_start' && correlatedRequest.taskStorageExpectation?.storage) this.taskStorageScopes.set(nextTaskContext.task_id, structuredClone(correlatedRequest.taskStorageExpectation.storage));
    if (correlatedRequest?.checkpointExpectation && envelope.response?.type === 'agent_checkpoint_result') this.taskStorageScopes.set(correlatedRequest.checkpointExpectation.scope.task_id, structuredClone(correlatedRequest.checkpointExpectation.storage));
    if (correlatedRequest?.storageRelease && envelope.response?.type === 'operational_storage_released') this.forgetReleasedStorage(correlatedRequest.storageRelease);
    if (envelope.request_id) {
      const pending = this.pending.get(envelope.request_id);
      if (!pending) return;
      clearTimeout(pending.timeout);
      this.pending.delete(envelope.request_id);
      if (envelope.error) pending.reject(new Error(`${envelope.error.code}: ${envelope.error.message}`));
      else pending.resolve(envelope.response);
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.missedHeartbeats = 0;
    this.heartbeatTimer = setInterval(() => { void this.heartbeat(); }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    this.heartbeatInFlight = false;
  }

  private async heartbeat(): Promise<void> {
    // Inference/model loading already has its own bounded request. Do not queue
    // a ping behind it and mistake a slow model for a dead sidecar.
    if (this.heartbeatInFlight || this.pending.size > 0 || !this.child || this.child.killed) return;
    this.heartbeatInFlight = true;
    try {
      const response = await this.request('ping', undefined, HEARTBEAT_TIMEOUT_MS);
      if (response?.type !== 'pong') throw new Error('Sidecar returned an invalid heartbeat response');
      this.missedHeartbeats = 0;
      if (this.currentStatus.state === 'error') {
        this.setStatus({ ...this.currentStatus, state: 'ready', lastHeartbeatAt: Date.now(), error: undefined });
      } else if (this.currentStatus.state === 'ready') {
        this.setStatus({ ...this.currentStatus, lastHeartbeatAt: Date.now() });
      }
    } catch (error) {
      this.missedHeartbeats += 1;
      if (this.missedHeartbeats >= MAX_MISSED_HEARTBEATS && this.currentStatus.state !== 'stopping') {
        this.setStatus({
          ...this.currentStatus,
          state: 'error',
          error: `Rust sidecar missed ${this.missedHeartbeats} heartbeats: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    } finally {
      this.heartbeatInFlight = false;
    }
  }

  private consumeOutput(chunk: Buffer): void {
    let frameStart = 0;
    for (let index = 0; index < chunk.length; index += 1) {
      if (this.droppingOversizedFrame) {
        if (chunk[index] === 0x0a) {
          this.droppingOversizedFrame = false;
          frameStart = index + 1;
        }
        continue;
      }
      if (chunk[index] !== 0x0a) continue;
      const frame = Buffer.concat([this.outputBuffer, chunk.subarray(frameStart, index)]);
      this.outputBuffer = Buffer.alloc(0);
      frameStart = index + 1;
      if (frame.length > MAX_PROTOCOL_LINE_BYTES) {
        this.protocolFailure(new Error('Sidecar response exceeds protocol limit'));
      } else {
        this.receiveLine(frame.toString('utf8'));
      }
    }
    if (this.droppingOversizedFrame) return;
    const tail = chunk.subarray(frameStart);
    if (this.outputBuffer.length + tail.length > MAX_PROTOCOL_LINE_BYTES) {
      this.outputBuffer = Buffer.alloc(0);
      this.droppingOversizedFrame = true;
      this.protocolFailure(new Error('Sidecar response exceeds protocol limit'));
      return;
    }
    if (tail.length > 0) this.outputBuffer = Buffer.concat([this.outputBuffer, tail]);
  }

  private protocolFailure(error: Error): void {
    this.protocolFault = true;
    this.stopHeartbeat();
    this.fail(error);
    this.setStatus({ state: 'error', error: error.message, capabilities: [] });
  }

  private fail(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(pending.operation === 'profile_store_write'
        ? new ProfileStoreWriteOutcomeUnknownError()
        : error);
      this.pending.delete(id);
    }
  }

  private setStatus(status: SidecarStatus): void {
    if (['starting', 'stopping', 'stopped', 'error'].includes(status.state)) { this.beforeFrameWitnesses.clear(); this.modelCapabilityCache.clear(); this.attachmentProofs.clear(); this.taskContexts.clear();this.taskOwnerTokens.clear();this.recoveryAttempts.clear();this.recoveryInputCatalogs.clear();this.recoveryInputCatalogEpoch++; this.taskStorageScopes.clear(); this.recoveryAdmissions.clear(); this.recoveryFinalizationReceipts.clear(); this.recoveryDeliveryCommits.clear(); this.recoveredTaskWindows.clear();this.ordinaryTaskWindows.clear();this.typedTaskWindows.clear(); this.recoveredCompletionReceipts.clear();this.recoveredDeliveryReleases.clear(); this.terminalStages.clear(); this.nativeTabTransitions.clear(); this.nativeObservationContexts.clear(); this.recoveryContexts.clear(); this.interruptedPlanning.clear(); }
    this.currentStatus = status.state === 'error' && status.error
      ? { ...status, error: `[${safeAgentFailure(status.error).code}]` }
      : status;
    this.options.onStatus?.(this.status);
  }
}
