import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';

export const AGENT_PROTOCOL_VERSION = 2;
const MAX_PROTOCOL_LINE_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
const MODEL_LOAD_TIMEOUT_MS = 180_000;
const INFERENCE_TIMEOUT_MS = 90_000;
const MAX_PENDING_REQUESTS = 32;
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TIMEOUT_MS = 3_000;
const MAX_MISSED_HEARTBEATS = 2;
const RESTART_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const;

export type SidecarState = 'stopped' | 'starting' | 'warming' | 'ready' | 'error' | 'stopping';

export interface SidecarStatus {
  state: SidecarState;
  error?: string;
  capabilities: string[];
  buildVersion?: string;
  lastHeartbeatAt?: number;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

export interface SidecarClientOptions {
  executablePath: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
  spawnProcess?: typeof spawn;
  onStatus?: (status: SidecarStatus) => void;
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
  suspension_reason?: 'global_action_budget' | 'resource_unavailable' | 'user_requested' | null;
}

export type SidecarTaskDecision =
  | { kind: 'action'; action: SidecarAction; expectedOutcome?: string; objectiveRevision: number; profileId: string; tabId: string; pageOrigin: string; observedAtMs: number; observationFingerprint: string; generation: number; latencyMs: number; risk: SidecarActionRisk; permission: SidecarPermissionDecision }
  | { kind: 'help'; message: string; state: SidecarAgentState }
  | { kind: 'suspended'; state: SidecarAgentState };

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
export interface SidecarTaskCompletionAssessment {
  taskId: string;
  objectiveRevision: number;
  actionId?: string;
  generation: number;
  observationFingerprint: string;
  completed: boolean;
  status?: 'complete' | 'pending' | 'uncertain';
  assessor: 'local_reasoning' | 'external_reasoning';
  evidence: Array<{ generation: number; source: 'page_observation' | 'visual_reasoning_model'; fingerprint: string }>;
  quote?: string;
  explanation: string;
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
  provider: 'ollama' | 'anthropic' | 'gemini';
  endpoint?: string;
  model: string;
  recoveryModel?: string;
};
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
  profileId: string;
  tabId: string;
  generation: number;
  url: string;
  title: string;
  pageText: string;
  fields: Array<{ name: string; value: string }>;
  nodes: Array<Record<string, unknown>>;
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

export class RustSidecarClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private readonly pending = new Map<string, PendingRequest>();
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

  async start(): Promise<SidecarStatus> {
    if (this.child && !this.child.killed) return this.status;
    this.stopRequested = false;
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

      child.stdout.on('data', (chunk: Buffer) => this.consumeOutput(chunk));
      child.stderr.on('data', (chunk: Buffer) => {
        // stdout is protocol-only; sidecar diagnostics are kept in main-process logs.
        const message = chunk.toString('utf8').trim();
        if (message) console.warn(`[RustSidecar] ${message.slice(0, 1000)}`);
      });
      child.on('error', (error) => this.fail(error));
      child.on('exit', (code, signal) => {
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
      if (response?.type !== 'hello' || hello?.protocol_version !== AGENT_PROTOCOL_VERSION) {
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

  async request(type: string, payload?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<any> {
    const child = this.child;
    if (!child || child.killed || !child.stdin.writable) throw new Error('Rust sidecar is not running');
    if (this.pending.size >= MAX_PENDING_REQUESTS) throw new Error('Rust sidecar request queue is full');
    const requestId = `electron-${++this.sequence}`;
    const envelope = { protocol_version: AGENT_PROTOCOL_VERSION, request_id: requestId, type, ...(payload === undefined ? {} : { payload }) };
    const raw = `${JSON.stringify(envelope)}\n`;
    if (Buffer.byteLength(raw, 'utf8') > MAX_PROTOCOL_LINE_BYTES) throw new Error('Sidecar request exceeds protocol limit');
    const responsePromise = new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Sidecar request timed out: ${type}`));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timeout });
    });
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
      try {
        const outcome = await Promise.race([
          drainPromise.then(() => ({ kind: 'drained' as const })),
          responsePromise.then((response) => ({ kind: 'response' as const, response })),
        ]);
        if (outcome.kind === 'response') return outcome.response;
      } finally {
        cleanup();
      }
    }
    return responsePromise;
  }

  async classifyInstruction(instruction: string, cloudEnabled: boolean): Promise<IntentRoute> {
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
    return route as IntentRoute;
  }

  async startTask(taskId: string, instruction: string, cloudEnabled: boolean, profileId: string, tabId: string, routeOverride?: IntentRoute, maxSteps = 40, permissionRules: SidecarPermissionRule[] = [], verificationLimits?: SidecarEffectVerificationLimits): Promise<{ route: string; state: SidecarAgentState }> {
    if (!profileId.trim() || !tabId.trim()) throw new Error('Agent tasks require a browser profile and tab');
    if (!this.status.capabilities.includes('agent.task-state')) {
      throw new Error('Rust sidecar does not provide agent.task-state');
    }
    const checkedLimits = verificationLimits ? validateEffectVerificationLimits(verificationLimits) : undefined;
    if (checkedLimits && !this.status.capabilities.includes('agent.effect-verification.v1')) {
      throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
    }
    const result = await this.request('agent_start', {
      task_id: taskId,
      instruction,
      cloud_enabled: cloudEnabled,
      profile_id: profileId,
      tab_id: tabId,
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
    if (result?.type !== 'agent_started' || typeof payload?.route !== 'string' || !this.isAgentState(payload?.state)) {
      throw new Error('Rust sidecar returned an invalid task-start response');
    }
    return { route: payload.route, state: payload.state };
  }

  async getTaskState(taskId: string): Promise<SidecarAgentState | null> {
    if (!this.status.capabilities.includes('agent.task-state')) {
      throw new Error('Rust sidecar does not provide agent.task-state');
    }
    const result = await this.request('agent_get_state', { task_id: taskId });
    if (result?.type === 'agent_state_not_found') return null;
    if (result?.type !== 'agent_state' || !this.isAgentState(result?.payload?.state)) {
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
    if (!this.status.capabilities.includes('profile.storage')) throw new Error('Rust sidecar does not provide profile.storage');
    const result = await this.request('profile_store_write', { profile_id: profileId, kind, schema_version: schemaVersion, data }, 1500);
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not write profile storage');
    if (result?.type !== 'profile_store_written' || result.payload?.profile_id !== profileId || result.payload?.kind !== kind) {
      throw new Error('Rust sidecar returned an invalid profile store write acknowledgement');
    }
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

  async setTaskStrategy(taskId: string, strategy: string): Promise<void> {
    this.requireAgentLoop();
    const result = await this.request('agent_set_strategy', { task_id: taskId, strategy });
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
        typeof payload.changed !== 'boolean' || !this.isAgentState(payload.state)) {
      throw new Error('Rust sidecar returned an invalid objective-update acknowledgement');
    }
    return { objectiveRevision: payload.objective_revision, changed: payload.changed, state: payload.state };
  }

  async pauseTask(taskId: string, reason: string): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_pause', { task_id: taskId, reason });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not pause the task');
    if (result?.type !== 'agent_action_result_accepted' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid task-pause acknowledgement');
    }
    return result.payload.state;
  }

  async recordTaskIntervention(taskId: string, source: 'human' | 'unknown', effect: 'changed' | 'unchanged'): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_intervention', { task_id: taskId, source, effect });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not record the intervention');
    if (result?.type !== 'agent_action_result_accepted' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid intervention acknowledgement');
    }
    return result.payload.state;
  }

  async requestTaskHelp(taskId: string, message: string): Promise<{ message: string; state: SidecarAgentState }> {
    this.requireAgentLoop();
    const result = await this.request('agent_request_help', { task_id: taskId, message });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not request task assistance');
    if (result?.type !== 'agent_help_required' || typeof result.payload?.message !== 'string' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid help request');
    }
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
    if (result?.type !== 'agent_resumed' || !this.isAgentState(payload?.state) ||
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

  async observeTask(taskId: string, observation: SidecarObservation): Promise<{ generation: number; acceptedNodes: number; observationFingerprint: string; observedAtMs: number }> {
    this.requireAgentLoop();
    const nodes = observation.nodes.map((node: any) => ({ target_id: node.targetId, node_id: node.nodeId,
      role: node.role, name: node.name ?? null, description: node.description ?? null,
      value: node.value ?? null, is_actionable: node.isActionable,
      bounding_box: node.boundingBox ? { x: node.boundingBox.x, y: node.boundingBox.y,
        width: node.boundingBox.width, height: node.boundingBox.height,
        center_x: node.boundingBox.centerX, center_y: node.boundingBox.centerY } : null }));
    const result = await this.request('agent_observe', { task_id: taskId, profile_id: observation.profileId, tab_id: observation.tabId, generation: observation.generation,
      url: observation.url, title: observation.title, page_text: observation.pageText,
      fields: observation.fields, nodes });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the page observation');
    const payload = result?.payload;
    if (result?.type !== 'agent_observed' || payload.generation !== observation.generation || !Number.isSafeInteger(payload.accepted_nodes) ||
        typeof payload.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(payload.observation_fingerprint) ||
        !Number.isSafeInteger(payload.observed_at_ms)) {
      throw new Error('Rust sidecar returned an invalid observation acknowledgement');
    }
    return { generation: payload.generation, acceptedNodes: payload.accepted_nodes,
      observationFingerprint: payload.observation_fingerprint, observedAtMs: payload.observed_at_ms };
  }

  async nextTaskAction(taskId: string, scope: Pick<SidecarObservation, 'profileId' | 'tabId'>, actionPlanner?: SidecarActionPlanner, timeoutMs = INFERENCE_TIMEOUT_MS): Promise<SidecarTaskDecision> {
    this.requireAgentLoop();
    if (actionPlanner && !this.status.capabilities.includes('providers.action-planning')) {
      throw new Error('Rust sidecar does not provide providers.action-planning');
    }
    const result = await this.request('agent_next_action', {
      task_id: taskId,
      ...(actionPlanner ? { action_planner: {
        provider: actionPlanner.provider,
        endpoint: actionPlanner.endpoint,
        model: actionPlanner.model,
        ...(actionPlanner.recoveryModel ? { recovery_model: actionPlanner.recoveryModel } : {}),
      } } : {}),
    }, timeoutMs);
    if (result?.type === 'agent_help_required') {
      if (typeof result.payload?.message !== 'string' || !this.isAgentState(result.payload?.state) || result.payload.state.status !== 'WaitingForHelp') {
        throw new Error('Rust sidecar returned an invalid recovery-help state');
      }
      return { kind: 'help', message: result.payload.message, state: result.payload.state };
    }
    if (result?.type === 'agent_suspended') {
      if (!this.isAgentState(result.payload?.state) || result.payload.state.status !== 'Suspended' ||
          !result.payload.state.suspension_reason) {
        throw new Error('Rust sidecar returned an invalid task-suspension state');
      }
      return { kind: 'suspended', state: result.payload.state };
    }
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust could not choose a browser action');
    const payload = result?.payload;
    const raw = payload?.action;
    if (result?.type !== 'agent_action' || payload.profile_id !== scope.profileId || payload.tab_id !== scope.tabId ||
        typeof payload.page_origin !== 'string' || !Number.isSafeInteger(payload.observed_at_ms) ||
        typeof payload.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(payload.observation_fingerprint) ||
        !Number.isSafeInteger(payload.objective_revision) || payload.objective_revision < 1 ||
        !raw || typeof raw.action_id !== 'string' || typeof raw.action_type !== 'string' ||
        (raw.effect_dependency !== undefined && !['independent', 'requires_previous_effect'].includes(raw.effect_dependency)) ||
        !Number.isSafeInteger(payload.generation) || !Number.isSafeInteger(payload.latency_ms) ||
        !['read', 'reversible', 'mutating', 'sensitive'].includes(payload.risk) ||
        !['deny', 'allow', 'ask'].includes(payload.permission)) {
      throw new Error('Rust sidecar returned an invalid browser action');
    }
    return { kind: 'action', action: { actionId: raw.action_id, actionType: raw.action_type, targetId: raw.target_id ?? undefined,
      x: raw.x ?? undefined, y: raw.y ?? undefined, value: raw.value ?? undefined, thought: raw.thought ?? undefined,
      effectDependency: raw.effect_dependency ?? undefined },
      expectedOutcome: typeof payload.expected_outcome === 'string' ? payload.expected_outcome : undefined,
      objectiveRevision: payload.objective_revision,
      profileId: payload.profile_id, tabId: payload.tab_id,
      pageOrigin: payload.page_origin, observedAtMs: payload.observed_at_ms, observationFingerprint: payload.observation_fingerprint,
      generation: payload.generation, latencyMs: payload.latency_ms, risk: payload.risk, permission: payload.permission };
  }

  async resolveTaskActionPermission(taskId: string, generation: number, actionId: string, approved: boolean, reason?: string): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_permission_resolve', { task_id: taskId, generation, action_id: actionId, approved, reason });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the permission response');
    if (result?.type !== 'agent_permission_resolved' || result.payload?.authorized !== approved || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid permission response');
    }
    return result.payload.state;
  }

  async discardTaskAction(taskId: string, generation: number, actionId: string, reason: string): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_discard_action', { task_id: taskId, generation, action_id: actionId, reason });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the stale action discard');
    if (result?.type !== 'agent_action_discarded' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid action-discard response');
    }
    return result.payload.state;
  }

  async recordTaskActionResult(taskId: string, generation: number, action: SidecarAction, summary: string, url: string, success: boolean,
    executionStatus?: 'dispatched' | 'succeeded' | 'failed' | 'unknown'): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    const result = await this.request('agent_action_result', { task_id: taskId, generation,
      action: { action_id: action.actionId, action_type: action.actionType, target_id: action.targetId ?? null,
        x: action.x ?? null, y: action.y ?? null, value: action.value ?? null, thought: action.thought ?? null },
      summary, url, success, ...(executionStatus ? { execution_status: executionStatus } : {}) });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the action result');
    if (result?.type !== 'agent_action_result_accepted' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid action-result acknowledgement');
    }
    return result.payload.state;
  }

  async assessTaskEffect(assessment: SidecarEffectAssessment): Promise<SidecarAgentState> {
    this.requireAgentLoop();
    if (!this.status.capabilities.includes('agent.effect-verification.v1')) {
      throw new Error('Rust sidecar does not provide agent.effect-verification.v1');
    }
    const result = await this.request('agent_effect_assessment', {
      task_id: assessment.taskId,
      assessment: {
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
      },
    });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the effect assessment');
    if (result?.type !== 'agent_effect_assessment_accepted' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid effect-assessment acknowledgement');
    }
    return result.payload.state;
  }

  async assessTaskCompletion(assessment: SidecarTaskCompletionAssessment): Promise<{
    completed: boolean;
    status: 'complete' | 'pending' | 'uncertain';
    state: SidecarAgentState;
  }> {
    this.requireAgentLoop();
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
    };
    if (supportsV2) wireAssessment.status = completionStatus;
    const result = await this.request('agent_completion_assessment', {
      task_id: assessment.taskId,
      assessment: wireAssessment,
    });
    if (result?.type === 'agent_rejected') throw new Error(result.payload?.message ?? 'Rust rejected the completion assessment');
    if (result?.type !== 'agent_completion_assessed' || typeof result.payload?.completed !== 'boolean' || !this.isAgentState(result.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid completion-assessment acknowledgement');
    }
    const status = result.payload?.status;
    if (supportsV2 && !['complete', 'pending', 'uncertain'].includes(status)) {
      throw new Error('Rust sidecar returned an invalid proactive completion status');
    }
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
    if (result?.type !== 'agent_action_result_accepted' || !this.isAgentState(result?.payload?.state)) {
      throw new Error('Rust sidecar returned an invalid task-cancellation response');
    }
    return result.payload.state;
  }

  private requireAgentLoop(): void {
    if (!this.status.capabilities.includes('agent.action-loop')) throw new Error('Rust sidecar does not provide agent.action-loop');
  }

  async loadModel(modelId: 'qwen2.5-0.5b' | 'showui-2b'): Promise<void> {
    const capability = modelId === 'showui-2b' ? 'models.showui-vision' : 'models.qwen-chat';
    if (!this.status.capabilities.includes(capability)) throw new Error(`Rust sidecar does not provide ${capability}`);
    const result = await this.request('model_load', { model_id: modelId }, MODEL_LOAD_TIMEOUT_MS);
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

  async chatWithModel(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    options: { format?: string; schema?: Record<string, unknown>; max_tokens?: number; temperature?: number } = {},
  ): Promise<string> {
    if (!this.status.capabilities.includes('models.qwen-chat')) throw new Error('Rust sidecar does not provide models.qwen-chat');
    const result = await this.request('model_chat', { messages, ...options }, INFERENCE_TIMEOUT_MS);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Rust reasoning inference failed');
    const text = result?.payload?.text;
    if (result?.type !== 'model_output' || result.payload?.model_id !== 'qwen2.5-0.5b' || typeof text !== 'string' || !text.trim()) {
      throw new Error('Rust sidecar returned an invalid reasoning response');
    }
    return text;
  }

  async planWithProvider(
    provider: 'ollama' | 'anthropic' | 'gemini',
    model: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    options: { endpoint?: string; schema?: Record<string, unknown>; timeoutMs?: number } = {},
  ): Promise<string> {
    if (!this.status.capabilities.includes('providers.macro-planning')) {
      throw new Error('Rust sidecar does not provide macro-planning adapters');
    }
    const result = await this.request('macro_plan', {
      provider,
      endpoint: options.endpoint,
      model,
      messages,
      schema: options.schema,
    }, options.timeoutMs ?? 90_000);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Macro-planning provider failed');
    const text = result?.payload?.text;
    if (result?.type !== 'macro_plan_output' || result.payload?.provider !== provider || result.payload?.model !== model || typeof text !== 'string' || !text.trim()) {
      throw new Error('Rust sidecar returned an invalid macro-planning response');
    }
    return text;
  }

  async assessWithProviderVision(
    provider: 'ollama' | 'anthropic' | 'gemini',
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
    },
    prompt: string,
    imageBase64: string,
    options: { endpoint?: string; schema?: Record<string, unknown>; timeoutMs?: number; beforeImageBase64?: string } = {},
  ): Promise<string> {
    if (!this.status.capabilities.includes('providers.vision-assessment.v2')) {
      throw new Error('Rust sidecar does not provide providers.vision-assessment.v2');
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
    const result = await this.request('provider_vision_assessment', {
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
      timeout_ms: timeoutMs,
    }, timeoutMs + 1_000);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'External vision assessment failed');
    const payload = result?.payload;
    if (result?.type !== 'provider_vision_assessment_output' || payload.provider !== provider ||
        payload.model !== model || payload.task_id !== provenance.taskId ||
        payload.profile_id !== provenance.profileId || payload.tab_id !== provenance.tabId ||
        payload.objective_revision !== provenance.objectiveRevision || payload.action_id !== provenance.actionId ||
        payload.generation !== provenance.generation ||
        payload.before_generation !== (provenance.beforeGeneration ?? null) ||
        payload.before_fingerprint !== (provenance.beforeFingerprint ?? null) ||
        typeof payload.text !== 'string' || !payload.text.trim()) {
      throw new Error('Rust sidecar returned a stale or invalid external vision assessment');
    }
    return payload.text;
  }

  async listProviderModels(
    provider: 'ollama' | 'anthropic' | 'gemini',
    endpoint?: string,
  ): Promise<string[]> {
    if (!this.status.capabilities.includes('providers.macro-planning')) {
      throw new Error('Rust sidecar does not provide provider adapters');
    }
    const result = await this.request('provider_list_models', { provider, endpoint }, 50_000);
    if (result?.type === 'model_failed') throw new Error(result.payload?.message ?? 'Provider model listing failed');
    if (result?.type !== 'provider_models' || result.payload?.provider !== provider || !Array.isArray(result.payload?.models) || result.payload.models.some((model: unknown) => typeof model !== 'string')) {
      throw new Error('Rust sidecar returned an invalid provider model list');
    }
    return result.payload.models as string[];
  }

  async analyzeWithVision(imageBase64: string, prompt: string, mode: 'answer' | 'grounding' = 'answer'): Promise<string> {
    if (!this.status.capabilities.includes('models.showui-vision')) throw new Error('Rust sidecar does not provide models.showui-vision');
    const result = await this.request('vision_analyze', { image_base64: imageBase64, prompt, mode }, INFERENCE_TIMEOUT_MS);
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

  async decideWithLaya(state: unknown, questions: Record<string, unknown>): Promise<Record<string, any>> {
    const result = await this.request('laya_decide', { state, questions }, INFERENCE_TIMEOUT_MS);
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
    if (!value || typeof value !== 'object') return false;
    const state = value as Partial<SidecarAgentState>;
    return typeof state.task_id === 'string' && typeof state.status === 'string' &&
      Number.isSafeInteger(state.step_count) && typeof state.active_url === 'string';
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
    this.stopHeartbeat();
    this.setStatus({ state: 'stopping', capabilities: this.currentStatus.capabilities });
    let exited = false;
    const processExit = new Promise<void>((resolve) => {
      child.once('exit', () => {
        exited = true;
        resolve();
      });
    });
    void this.request('shutdown').catch(() => undefined);
    await Promise.race([
      processExit,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    if (!exited) {
      child.kill();
      await Promise.race([processExit, new Promise<void>((resolve) => setTimeout(resolve, 250))]);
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
      this.fail(new Error('Sidecar emitted malformed JSON on protocol stdout'));
      return;
    }
    if (Array.isArray(envelope.events)) {
      for (const event of envelope.events) {
        if (
          event.protocol_version !== AGENT_PROTOCOL_VERSION ||
          !Number.isSafeInteger(event.event_sequence) ||
          event.event_sequence <= this.lastEventSequence
        ) {
          this.fail(new Error('Sidecar emitted an invalid event envelope'));
          return;
        }
        this.lastEventSequence = event.event_sequence;
        if (event.event?.type === 'lifecycle') {
          const next = event.event.payload?.state;
          if (next === 'warming' || next === 'ready' || next === 'error') {
            this.setStatus({ ...this.currentStatus, state: next });
          }
        }
      }
    }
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
        this.fail(new Error('Sidecar response exceeds protocol limit'));
      } else {
        this.receiveLine(frame.toString('utf8'));
      }
    }
    if (this.droppingOversizedFrame) return;
    const tail = chunk.subarray(frameStart);
    if (this.outputBuffer.length + tail.length > MAX_PROTOCOL_LINE_BYTES) {
      this.outputBuffer = Buffer.alloc(0);
      this.droppingOversizedFrame = true;
      this.fail(new Error('Sidecar response exceeds protocol limit'));
      return;
    }
    if (tail.length > 0) this.outputBuffer = Buffer.concat([this.outputBuffer, tail]);
  }

  private fail(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  private setStatus(status: SidecarStatus): void {
    this.currentStatus = status;
    this.options.onStatus?.(this.status);
  }
}
