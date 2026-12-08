/** Stateless contracts shared by the Rust task adapter, executor and chat UI. */
import type { ActionAgent, ActionCommand } from './action_agent';
import type { BrowserManager, PageStateDivergence } from '../core/browser_manager';
import type { PageUnderstandingService } from '../ai/page_understanding_service';
import type { DecisionGate } from '../ai/decision_gate';

export type ToolResultStatus = 'success' | 'failed' | 'inconclusive' | 'denied' | 'cancelled';

export interface ToolEvidence {
  kind: 'url' | 'dom' | 'cdp' | 'visual' | 'text' | 'none';
  detail: string;
  value?: unknown;
}

export interface ToolResult {
  id: string;
  command: ActionCommand;
  status: ToolResultStatus;
  attempt: number;
  startedAt: number;
  finishedAt: number;
  error?: string;
  evidence?: ToolEvidence[];
}

export interface ParsedAgentResponse {
  reply: string;
  sceneDescription?: string;
  targetElement?: string;
  commands: ActionCommand[];
  plan: PlanStep[];
  currentStep: number;
  mode: string;
  replan?: boolean;
}

export interface CommandVerificationResult {
  outcome: 'passed' | 'failed' | 'inconclusive' | 'skipped';
  detail: string;
}

export interface CommandExecutionSummary {
  command: ActionCommand;
  result: 'success' | 'error' | 'denied';
  error?: string;
  verification?: CommandVerificationResult;
  attempt: number;
  startedAt?: number;
  finishedAt?: number;
  toolResult?: ToolResult;
}

export interface InteractionWaitProgress {
  type: 'interactionWait';
  waiting: boolean;
  reason: 'task_tab_inactive' | 'native_input_active' | 'document_unavailable';
  taskId: string;
  objectiveRevision: number;
  generation: number;
}

export type AssistantPhase = 'observation' | 'planning' | 'verification' | 'recovery' | 'escalation' | 'complete';
export type AgentActivity = AssistantPhase | 'execution' | 'assistance' | 'suspended' | 'waiting';
export type AgentProgressIssue =
  | 'effect_not_confirmed'
  | 'effect_uncertain'
  | 'repeated_action'
  | 'invalid_model_output'
  | 'provider_unavailable'
  | 'provider_timeout'
  | 'navigation_timeout'
  | 'new_evidence_required'
  | 'completion_review_unqualified'
  | 'completion_review_unavailable'
  | 'completion_review_intent_mismatch'
  | 'completion_review_invalid'
  | 'completion_review_invalid_json'
  | 'completion_review_invalid_fields'
  | 'completion_review_invalid_claims'
  | 'completion_review_evidence_unanchored'
  | 'completion_review_provider_failure'
  | 'completion_review_provider_timeout'
  | 'completion_review_provider_transport_failure'
  | 'completion_review_provider_authentication_failed'
  | 'completion_review_provider_rejected_request'
  | 'completion_review_provider_server_failure'
  | 'completion_review_provider_runtime_failure'
  | 'completion_review_uncertain'
  | 'completion_review_pending'
  | 'completion_answer_repair'
  | 'completion_assessment_inconclusive'
  | 'visual_capability_check'
  | 'visual_capability_unavailable'
  | 'external_model_request'
  | 'observation_retrying';
export type AgentProgressAction = 'click' | 'fill' | 'select' | 'scroll' | 'navigate' | 'key_press' | 'pointer' | 'browser_tool' | 'visual_check';
export type AgentProgressResult = 'started' | 'sent' | 'operation_checked' | 'not_confirmed' | 'uncertain' | 'failed' | 'blocked';
export interface AgentProgressSummary {
  stage: Exclude<AgentActivity, 'assistance' | 'suspended'>;
  issue?: AgentProgressIssue;
  action?: AgentProgressAction;
  result?: AgentProgressResult;
  retryAttempt?: number;
  retryLimit?: number;
}
/** Main-owned, ephemeral presentation snapshot; never task authority. */
export type AgentStatusProgress = InteractionWaitProgress | { type: 'activity'; activity: AgentActivity };

export type AssistantProgressEvent =
  | { type: 'formOutcome'; result:'prepared'|'dispatched'|'confirmed'|'uncertain' }
  | { type: 'pageSettling'; waiting: boolean }
  | { type: 'sourceRead'; revision?:number; total?:number; title: string; partial: boolean; url?: string; excerpt?: string }
  | { type: 'guidanceApplied'; objective: string; changed: boolean }
  | InteractionWaitProgress
  | { type: 'phase'; phase: AssistantPhase; round: number }
  | { type: 'compacted'; before: number; after: number }
  | { type: 'planReady'; plan: ActionCommand[]; attempt: number }
  | { type: 'commandStart'; index: number; total: number; command: ActionCommand; attempt: number }
  | { type: 'commandEnd'; index: number; total: number; summary: CommandExecutionSummary; attempt: number }
  | { type: 'complete'; execution: CommandExecutionSummary[]; success: boolean; attempt: number }
  | { type: 'retry'; reason: string; attempt: number }
  | { type: 'stepCompleted'; step: number; total: number; evidence: ToolResult[] }
  | { type: 'nextStepRequested'; step: number; total: number }
  | { type: 'waitingForHelp'; message: string; assistance?:import('../core/assistance_choices').AssistanceOffer }
  | { type: 'narration'; stage: AgentProgressSummary['stage']; issue?: AgentProgressIssue; retryAttempt?: number; retryLimit?: number; waitFor?: 'page_change_or_guidance' | 'provider_retry' | 'planning_correction_retry' }
  | { type: 'waitingForRecovery'; issue: AgentProgressIssue; waitFor: 'page_change_or_guidance' | 'provider_retry' | 'planning_correction_retry' }
  | { type: 'suspended'; actionBudgetLimit?: number; taskId: string; objective: string; strategy: string; objectiveRevision: number; stepCount: number; reason: string }
  | { type: 'aborted'; reason: 'fallback' | 'no-commands'; raw: string };

type AssistantProgressCallback = (event: AssistantProgressEvent) => void;

export interface PlanStep {
  id: string;
  goalId: string;
  description: string;
  action: string;
  type?: 'action' | 'verify' | 'observe';
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export type AgentFailureStage = 'triage' | 'observation' | 'planning' | 'execution' | 'verification' | 'completion_review' | 'navigation' | 'unknown';
export type AgentFailureCategory = 'invalid_json' | 'invalid_fields' | 'invalid_evidence' | 'provider_unavailable' | 'provider_rejected' | 'timeout' | 'unknown';
export interface AgentFailureDiagnostic {
  stage: AgentFailureStage;
  service: 'openai' | 'anthropic' | 'gemini' | 'ollama' | 'browser' | 'sidecar' | 'unknown';
  category: AgentFailureCategory;
  actionOutcome: 'executed' | 'not_executed' | 'uncertain';
  attempts: number;
  nextStep: 'suspended' | 'retrying' | 'reobserve' | 'review_configuration' | 'unknown';
}

export interface AssistantInteractionResult {
  raw: string;
  reply: string;
  parsed: ParsedAgentResponse | null;
  mode: 'parsed' | 'aborted' | 'none' | 'analyze' | 'execute_plan' | 'verify_result' | 'suspended';
  execution: CommandExecutionSummary[];
  success: boolean;
  authorizationDenied?: boolean;
  consentOutcome?: import('./agent_permissions').ConsentOutcome;
  taskId?: string;
  suspended?: boolean;
  plan?: PlanStep[];
  currentStep?: number;
  goal?: { id: string; text: string };
  failureDiagnostic?: AgentFailureDiagnostic;
}

export interface AssistantExecutionDeps {
  actionAgent: Pick<ActionAgent, 'execute'> & {
    visualPerception?: import('../ai/visual_perception').VisualPerceptionLayer;
    executeParallel?: (commands: ActionCommand[]) => Promise<void>;
    setCursorLoading?: (loading: boolean) => Promise<void>;
    scheduleCursorDismissal?: (delayMs?: number) => Promise<void>;
  } | null;
  log: (entry: Record<string, unknown>) => void;
  browserManager?: Pick<BrowserManager, 'evaluate'> & {
    planningReadOwner?: object;
    readAgentPdf?: BrowserManager['readAgentPdf'];
    evaluateAgent?: BrowserManager['evaluateAgent'];
    attachToTab?: (tabId: string) => Promise<unknown>;
    getCurrentTabId?: () => string | undefined;
    getCurrentProfileId?: () => string | undefined;
    getAgentScopeRevision?: () => number;
    /** Missing live-source verification makes task observation unavailable. */
    isAgentScopeCurrent?: BrowserManager['isAgentScopeCurrent'];
    captureAgentNodeGraph?: BrowserManager['captureAgentNodeGraph'];
    isAgentNodeGraphCurrent?: BrowserManager['isAgentNodeGraphCurrent'];
    releaseAgentNodeGraph?: BrowserManager['releaseAgentNodeGraph'];
    waitForStability?: BrowserManager['waitForStability'];
    captureScreenshot?: (tabId?: string, options?: { maxBytes?: number; maxWidth?: number; maxHeight?: number; signal?: AbortSignal; timeoutMs?: number }) => Promise<string | undefined>;
    startPageStateWatcher?: () => Promise<boolean>;
    checkPageStateDivergence?: () => Promise<PageStateDivergence>;
    resetPageStateDivergence?: () => Promise<void>;
    stopPageStateWatcher?: () => Promise<void>;
    watchSelectedLink?: BrowserManager["watchSelectedLink"];
    setExpectedNavigation?: (url?: string) => void;
  };
  progress?: AssistantProgressCallback;
  navigationTimeoutMs?: number;
  authorizeCommand?: (command: ActionCommand, context?: import('../agents/agent_permissions').PermissionContext) => Promise<{ allowed: boolean; reason?: string }>;
  requestApproval?: (command: ActionCommand, context?: import('../agents/agent_permissions').PermissionContext, metadata?: import('../agents/agent_permissions').PermissionApprovalMetadata) => Promise<{ approved: boolean; outcome?: import('./agent_permissions').ConsentOutcome; reason?: string }>;
  isCancelled?: () => boolean;
  signal?: AbortSignal;
  pageUnderstanding?: PageUnderstandingService;
  decisionGate?: DecisionGate;
  tabId?: string;
}
