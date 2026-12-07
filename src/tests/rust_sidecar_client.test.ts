import { historicalExpectationDigest, recoveryEffectDigest } from '../core/operational_recovery_assessment';
import { terminalWindowAssessmentDigest, type TerminalWindowDecision } from '../tools/terminal_window_assessment';
import { terminalWindowCloseDigest, type TerminalWindowCloseEvidence } from '../tools/terminal_window_close';
import { nativeToolObservationDigest, type NativeToolObservation } from '../tools/native_tool_observation';
import { browserToolCommandDigest, browserToolPolicy, type BrowserToolProposal } from '../tools/browser_task_contracts';
import { pageStructureEvidence } from '../core/agent_page_structure';
import { structureSnapshot } from './fixtures/page_structure_fixture';
import { selectPageContent } from '../core/agent_page_content';
import { createHash } from 'crypto';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import { describe, expect, it, vi } from 'vitest';
import { RustSidecarClient, providerModelFingerprint, AGENT_PROTOCOL_VERSION } from '../core/rust_sidecar_client';
import { DEFAULT_EFFECT_VERIFICATION_LIMITS } from '../core/rust_sidecar_client';

describe('wire payload retirement preserves the public request contract', () => {
  it('exposes sanitized queue counters for local resource instrumentation', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/unused-fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    let held: any;
    child.deferResponse = (envelope, request) => { if (request.type === 'macro_plan') { held = envelope; return true; } return false; };
    try {
      expect(client.getResourceDiagnostics()).toEqual({ state: 'ready', pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0 });
      const pending = client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Public fixture' }]);
      await vi.waitFor(() => expect(held).toBeDefined());
      expect(client.getResourceDiagnostics()).toEqual({ state: 'ready', pendingRequestCount: 1, pendingTaskRequestCount: 1, activeProviderRequestCount: 1 });
      expect(JSON.stringify(client.getResourceDiagnostics())).not.toMatch(/Public fixture|ollama|fixture/);
      child.stdout.write(`${JSON.stringify(held)}\n`);
      await expect(pending).resolves.toContain('Inspect');
      expect(client.getResourceDiagnostics()).toEqual({ state: 'ready', pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0 });
    } finally { await client.stop(); }
    expect(client.getResourceDiagnostics()).toEqual({ state: 'stopped', pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0 });
  });

  it('cancels in-flight provider work and blocks new provider calls while credentials refresh', async () => {
    const child = new FakeSidecarProcess(); child.textCancellation = true;
    const client = new RustSidecarClient({ executablePath: '/unused-fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.deferResponse = (_envelope, request) => request.type === 'macro_plan';
    try {
      const pending = client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Public fixture' }]);
      const rejected = expect(pending).rejects.toMatchObject({ name: 'ProviderCredentialsChangedError' });
      await vi.waitFor(() => expect(child.requests.some(request => request.type === 'macro_plan')).toBe(true));
      client.suspendProviderRequests(); await rejected;
      await vi.waitFor(() => expect(child.requests.some(request => request.type === 'cancel')).toBe(true));
      const before = child.requests.length;
      await expect(client.request('macro_plan', {})).rejects.toThrow('credentials are being refreshed');
      await expect(client.request('agent_next_action', { action_planner: { provider: 'ollama' } })).rejects.toThrow('credentials are being refreshed');
      expect(child.requests.length).toBe(before);
      await expect(client.request('ping')).resolves.toBeTruthy();
      child.deferResponse = undefined; client.resumeProviderRequests();
      await expect(client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Public fixture' }])).resolves.toContain('Inspect');
    } finally { await client.stop(); }
  });
  it('discards a provider reply that arrives just as credentials are invalidated', async () => {
    const child = new FakeSidecarProcess(); child.textCancellation = true;
    const client = new RustSidecarClient({ executablePath: '/unused-fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.afterResponse = request => { if (request.type === 'macro_plan') client.suspendProviderRequests(); };
    try {
      await expect(client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Public fixture' }])).rejects.toMatchObject({ name: 'ProviderCredentialsChangedError' });
    } finally { child.afterResponse = undefined; await client.stop(); }
  });
  it('returns a rejected promise rather than throwing synchronously on admission failure', async () => {
    const client = new RustSidecarClient({ executablePath: '/unused-fixture' });
    let result: Promise<unknown> | undefined;
    expect(() => { result = client.request('ping'); }).not.toThrow();
    await expect(result).rejects.toThrow('not running');
  });
  it.each(['vision_analyze', 'model_chat'].flatMap(type => [false, true].map(backpressure => [type, backpressure] as const)))('preserves %s wire/caller data and response-before-drain with backpressure=%s', async (type, backpressure) => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/unused-fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); let held: any;
    child.deferResponse = (envelope, request) => { if (request.type === type) { held = envelope; return true; } return false; };
    const write = child.stdin.write.bind(child.stdin), beforeDrain = child.stdin.listenerCount('drain'), beforeError = child.stdin.listenerCount('error');
    const spy = vi.spyOn(child.stdin, 'write').mockImplementation(((...args: any[]) => {
      const result = (write as any)(...args);
      return backpressure && JSON.parse(String(args[0])).type === type ? false : result;
    }) as any);
    try {
      const input = type === 'vision_analyze' ? { image_base64: 'PUBLIC_FIXTURE', prompt: 'Public target', mode: 'grounding' }
        : { messages: [{ role: 'user', content: 'Public target' }], max_tokens: 32, temperature: 0 };
      const expected = JSON.parse(JSON.stringify(input)); let settled = false;
      const pending = client.request(type, input); void pending.then(() => { settled = true; });
      await Promise.resolve(); expect(settled).toBe(false);
      expect(input).toEqual(expected); expect(child.requests.find(request => request.type === type).payload).toEqual(expected);
      expect(held).toBeDefined(); child.stdout.write(`${JSON.stringify(held)}\n`);
      await expect(pending).resolves.toMatchObject({ type: 'model_output' });
      expect(child.stdin.listenerCount('drain')).toBe(beforeDrain); expect(child.stdin.listenerCount('error')).toBe(beforeError);
    } finally { spy.mockRestore(); await client.stop(100); }
  });
});

class FakeSidecarProcess extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  requests: any[] = [];
  nextActionResponse?: unknown;
  mutateResponse?: (response: any, request: any) => any;
  mutateEnvelope?: (envelope: any, request: any) => any;
  acknowledgeOperations = false;
  checkpointWrites = false;
  recoveryAdmission = false;
  recoveryObservation = false;
  recoveryGoal = false;
  recoveryEffect = false;
  recoveryFinalization = false;
  recoveryDelivery = false;
  continuedRecoveryDelivery = false;
  checkpointRevisions = new Map<string, number>();
  recoveryAbandon = false;
  recoveryAbandonStage = 'admitted';
  recoveryRelease = false;
  recoveredDeliveryRelease = false;
  releasedDeliveryDisposition: 'recoverable' | 'delivered' = 'recoverable';
  ordinaryDelivery = false;
  completionAnswer = false;
  operationalCapture = false;
  observationSuspension = false;
  storageRelease = false;
  textCancellation = false;
  checkpointDispatch = false;
  taskStorage = false;
  recoveryContext = false;
  recoveryCounters = false;
  strictActionResults = false;
  commonRecovery = false;
  commonRecoveryV2 = false;
  undeliveredPlanning = false;
  recoveryImages = false;
  beforeFrameWitness = false;
  planningBudget = true;
  protectedData = false;
  nativeTools = false;
  nativeActions = false;
  nativeDispatch = false;
  nativeTabTransition = false;
  nativeObservation = false;
  planningReconciliationResponse?: any;
  deferResponse?: (envelope: any, request: any) => boolean;
  afterResponse?: (request: any) => void;
  private taskContexts = new Map<string, any>();
  mutateCapabilities?: (capabilities: any) => void;

  constructor(sendOversizedFrame = false, helloProtocolVersion = 2, ignoredRequestType?: string, effectVerification = true, objectiveRevision = true, reasoningAuthority = true, assessmentCorrelation = true, goalReconciliation = true) {
    super();
    let sequence = 0;
    this.stdin.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').trim().split('\n')) {
        const request = JSON.parse(line);
        this.requests.push(request);
        if (request.type === ignoredRequestType) continue;
        let response: unknown;
        let shouldExit = false;
        if (request.type === 'hello') {
          response = {
            type: 'hello',
            payload: {
              protocol_version: helloProtocolVersion,
              build_version: 'test',
              readiness: 'ready',
              capabilities: ['protocol.v2', ...(this.ordinaryDelivery?['agent.operational-completion-delivery.v1','agent.recovered-completion-delivery.v1','agent.operational-recovery-delivery.v1']:[]), ...(this.recoveryAbandon ? ['profile.operational-recovery-abandon.v1','agent.operational-recovery-attempt-id.v1'] : []), ...(this.recoveryAdmission ? ['agent.operational-recovery-admission.v1'] : []), ...(this.recoveryObservation ? ['agent.operational-recovery-observation.v1'] : []), ...(this.recoveryGoal ? ['agent.operational-recovery-goal-assessment.v1'] : []), ...(this.recoveryEffect ? ['agent.operational-recovery-effect-assessment.v1'] : []), ...(this.recoveryFinalization ? ['agent.operational-recovery-finalization.v1'] : []), ...(this.recoveryDelivery ? ['agent.operational-recovery-delivery.v1'] : []), ...(this.continuedRecoveryDelivery ? ['agent.recovered-completion-delivery.v1'] : []), ...(this.recoveryRelease ? ['profile.operational-recovery-release.v1'] : []), ...(this.recoveredDeliveryRelease ? ['profile.recovered-delivery-release.v1'] : []), ...(this.textCancellation ? ['providers.text-cancellation.v1'] : []), ...(this.storageRelease ? ['profile.operational-release.v1'] : []), ...(this.operationalCapture ? ['agent.operational-capture.v1'] : []), ...(this.observationSuspension ? ['agent.observation-suspension.v1'] : []), ...(this.checkpointDispatch ? ['agent.checkpoint-dispatch.v1'] : []), ...(this.taskStorage ? ['agent.task-storage.v1'] : []), ...(this.checkpointWrites ? ['agent.checkpoint-write.v1'] : []), ...(this.nativeTabTransition ? ['agent.native-tab-transition.v1', 'agent.native-tab-observation.v1'] : []), ...(this.nativeObservation ? ['agent.native-tool-observation.v1'] : []), ...(this.nativeDispatch ? ['agent.native-tool-dispatch.v1'] : []), ...(this.nativeActions ? ['agent.native-tool-actions.v1'] : []), ...(this.nativeTools ? ['agent.native-tool-contract.v1'] : []), ...(this.protectedData ? ['agent.protected-data.v1'] : []), 'agent.page-content.v1', 'agent.observation-window.v1', 'agent.observation-window.v2', 'agent.target-identity.v1', 'agent.page-structure.v1', 'agent.request-cancellation.v1', ...(this.undeliveredPlanning ? ['agent.undelivered-planning.v1'] : []), ...(this.recoveryImages ? ['agent.recovery-image.v1', 'agent.recovery-image-pair.v1', 'agent.recovery-evidence.v1'] : []), ...(this.beforeFrameWitness ? ['agent.before-frame-witness.v1'] : []), 'agent.intent-routing', 'agent.task-state', 'agent.action-loop', 'agent.contextual-permissions.v1', 'agent.destination-authorization.v1', ...(reasoningAuthority ? ['agent.reasoning-authority.v1'] : []), ...(effectVerification ? ['agent.effect-verification.v1'] : []), ...(objectiveRevision ? ['agent.objective-revision.v1'] : []), 'agent.completion-assessment.v1', 'agent.completion-assessment.v2', ...(this.completionAnswer ? ['agent.completion-answer.v1'] : []), ...(assessmentCorrelation ? ['agent.assessment-correlation.v1'] : []), ...(goalReconciliation ? ['agent.goal-reconciliation.v1'] : []), ...(this.acknowledgeOperations ? ['agent.operation-ack.v1'] : []), ...(this.recoveryContext ? ['agent.recovery-context.v1'] : []), ...(this.recoveryCounters ? ['agent.recovery-counters.v1'] : []), ...(this.planningBudget ? ['agent.planning-budget.v1'] : []), ...(this.strictActionResults ? ['agent.action-result.v2'] : []), ...(this.commonRecovery ? ['agent.common-recovery.v1'] : []), ...(this.commonRecoveryV2 ? ['agent.common-recovery.v2'] : []), 'agent.task-suspension.v1', 'models.qwen-chat', 'models.verified-load.v1', 'models.verified-runtime.v1', 'models.showui-vision', 'models.catalog-downloads', 'providers.macro-planning', 'providers.action-planning', 'providers.external-only-planning.v1', 'providers.vision-assessment', 'providers.vision-assessment.v2', 'providers.image-exposure.v1', 'providers.image-egress.v2', 'models.effective-capabilities.v1', 'laya.permanent-decision', 'profile.storage', 'profile.storage-write-cancellation.v1', 'browser.import'],
            },
          };
        } else if (request.type === 'cancel') {
          response = { type: 'cancel_accepted', payload: { target_request_id: request.payload.target_request_id } };
        } else if (request.type === 'ping') {
          response = { type: 'pong' };
        } else if (request.type === 'classify_instruction') {
          response = { type: 'intent_classification', payload: { route: 'direct_chat' } };
        } else if (request.type === 'agent_start') {
          response = { type: 'agent_started', payload: { ...(request.payload.completion_delivery?{completion_delivery:true}:{}), ...(request.payload.storage_scope ? { storage_scope: structuredClone(request.payload.storage_scope) } : {}), route: 'direct_local_action', state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_begin_native_tool') {
          const dispatch = request.payload.dispatch;
          response = { type: 'agent_native_tool_dispatch_started', payload: { schema_version: 1, scope: { ...dispatch.context.scope }, action_id: dispatch.action_id,
            command_sha256: dispatch.command_sha256, dispatch_authorized: true } };
        } else if (request.type === 'agent_review_browser_tool') {
          const proposal = request.payload.proposal;
          response = { type: 'agent_browser_tool_reviewed', payload: { schema_version: 1, scope: { ...proposal.scope },
            tool: proposal.command.tool, command_sha256: browserToolCommandDigest(proposal.command), ...browserToolPolicy(proposal.command), execution_authorized: false } };
        } else if(request.type==='operational_recovery_delivery_release'){
          const selection=structuredClone(request.payload.selection),delivered=this.releasedDeliveryDisposition==='delivered';
          response={type:'operational_recovery_delivery_released',payload:{release:{schema_version:1,selection,disposition:this.releasedDeliveryDisposition,revision:selection.revision+(delivered?1:0),record_sha256:delivered?'e'.repeat(64):selection.record_sha256}}};
        } else if(request.type==='operational_recovery_abandon'){
          const admission=structuredClone(request.payload.admission),stage=this.recoveryAbandonStage,offset={not_admitted:0,admitted:1,finalized:2}[stage];
          response={type:'operational_recovery_abandoned',payload:{receipt:{schema_version:1,task_id:request.payload.task_id,admission,stage,revision:admission.revision+offset,record_sha256:offset?'d'.repeat(64):admission.record_sha256}}};
        } else if(request.type==='operational_recovery_release'){
          response={type:'operational_recovery_released',payload:{task_id:request.payload.task_id,binding:structuredClone(request.payload.binding),released:true}};
        } else if (request.type === 'operational_storage_release') {
          response = { type: 'operational_storage_released', payload: { schema_version: 1, storage: structuredClone(request.payload.storage) } };
        } else if (request.type === 'agent_checkpoint') {
          const checkpoint = request.payload.checkpoint, context = this.taskContexts.get(request.payload.task_id);
          const scope = { task_id: context.task_id, profile_id: context.profile_id, tab_id: context.tab_id,
            objective_revision: context.objective_revision, generation: context.observation_generation, observation_fingerprint: context.observation_fingerprint };
          response = { type: 'agent_checkpoint_result', payload: { result: checkpoint.phase === 'prepare' ? {
            ...(request.payload.dispatch_action_id ? { dispatch_action_id: request.payload.dispatch_action_id } : {}), phase: 'prepared', schema_version: 1, scope, storage: structuredClone(checkpoint.storage), source_sha256: 'a'.repeat(64), expected_revision: 0,
            texts: ['Use PRIVATE_CHECKPOINT_SENTINEL [private-input:expired]', 'Observe the current public source']
          } : { ...(request.payload.dispatch_action_id ? { dispatch_action_id: request.payload.dispatch_action_id } : {}), phase: 'committed', schema_version: 1, scope, storage: structuredClone(checkpoint.storage), source_sha256: checkpoint.source_sha256,
            revision: checkpoint.expected_revision + 1, record_sha256: 'c'.repeat(64) } } };
          if(this.ordinaryDelivery&&checkpoint.phase==='commit'&&!request.payload.recovery_delivery){
            const start=this.requests.find(r=>r.type==='agent_start'&&r.payload.task_id===request.payload.task_id);
            if(start?.payload.completion_delivery)(response as any).payload.recovered_delivery={window_id:start.payload.window_id,scope:structuredClone(scope),revision:checkpoint.expected_revision+1,record_sha256:'c'.repeat(64)};
          }
          if(this.continuedRecoveryDelivery) {
            if(checkpoint.phase==='prepare') (response as any).payload.result.expected_revision=this.checkpointRevisions.get(request.payload.task_id)??0;
            else this.checkpointRevisions.set(request.payload.task_id,checkpoint.expected_revision+1);
            if(checkpoint.phase==='commit'&&!request.payload.recovery&&!request.payload.recovery_delivery) {
              const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
              (response as any).payload.recovered_delivery={window_id:admission.target.window_id,scope:structuredClone(scope),revision:checkpoint.expected_revision+1,record_sha256:'c'.repeat(64)};
            }
          }
          if(request.payload.recovery_delivery && checkpoint.phase==='prepare') (response as any).payload.result.expected_revision=request.payload.recovery_delivery.revision;
          if(request.payload.recovery) {
            const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
            const selection=request.payload.recovery,p=(response as any).payload;
            if(checkpoint.phase==='prepare'){p.result.expected_revision=admission.revision+1;p.result.texts=['Inspect public results','NEXT_SECRET missing delivery'];}
            response={type:'agent_recovery_finalization',payload:{selection:structuredClone(selection),result:p.result,
              state:{task_id:request.payload.task_id,status:checkpoint.phase==='prepare'?'Suspended':selection.goal_status==='complete'?'Completed':'Planning',step_count:admission.expected_budget.action_used,active_url:'',last_action:null,error_message:null,...(checkpoint.phase==='prepare'?{suspension_reason:'resource_unavailable'}:{})}}};
          }
        } else if (request.type === 'agent_recovery_admit') {
          const a=request.payload.admission;
          response={type:'agent_recovery_admitted',payload:{receipt:{schema_version:1,task_id:request.payload.task_id,source:structuredClone(a),claimed_revision:a.revision+1,claimed_sha256:'d'.repeat(64),
            prior_stage:a.expected_stage,observation_floor:5,needs_user_input:a.expected_missing_input,budget:structuredClone(a.expected_budget)},
            state:{task_id:request.payload.task_id,status:'Suspended',step_count:a.expected_budget.action_used,active_url:'',last_action:null,error_message:null,suspension_reason:'resource_unavailable'}}};
        } else if (request.type === 'agent_get_state') {
          response = { type: 'agent_state', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
          if(request.payload.recovery) {
            const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
            const known=this.taskContexts.get(request.payload.task_id);
            const awaited=['authorized','dispatch_reserved','operation_reported'].includes(admission.expected_stage);
            const e=awaited?{task_id:request.payload.task_id,objective_revision:admission.objective_revision,action_id:'old-action',observation_generation:5,observation_fingerprint:'a'.repeat(64),expected_effect:'Public panel opens',required_evidence:['page_observation']}:null;
            response={type:'agent_recovery_assessment_context',payload:{context:{schema_version:1,binding:structuredClone(request.payload.recovery),task_id:request.payload.task_id,objective:'Inspect public results',needs_user_input:admission.expected_missing_input,
              generation:known.observation_generation,observation_fingerprint:known.observation_fingerprint,historical_expectation:e,historical_expectation_sha256:e?historicalExpectationDigest(e):null,historical_before_available:false,awaiting_historical_effect:awaited},
              state:{task_id:request.payload.task_id,status:'Suspended',step_count:admission.expected_budget.action_used,active_url:'',last_action:null,error_message:null,suspension_reason:'resource_unavailable'}}};
          }
        } else if (request.type === 'agent_reconcile_planning_request') {
          response = this.planningReconciliationResponse ?? { type: 'agent_planning_reconciled', payload: {
            planning_request_id: request.payload.planning_request_id, disposition: 'no_proposal', action_id: null, proposal_generation: null,
            state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null }
          } };
        } else if (request.type === 'agent_set_strategy') {
          response = { type: 'agent_strategy_accepted' };
        } else if (request.type === 'agent_update_objective') {
          response = { type: 'agent_objective_updated', payload: { objective_revision: 2, changed: true, state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_observe') {
          response = { type: 'agent_observed', payload: { generation: request.payload.generation, accepted_nodes: request.payload.nodes.length, observation_fingerprint: 'b'.repeat(64), observed_at_ms: 101 } };
          if (request.payload.recovery) {
            const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
            response={type:'agent_recovery_observed',payload:{binding:structuredClone(request.payload.recovery),generation:request.payload.generation,accepted_nodes:request.payload.nodes.length,observation_fingerprint:'b'.repeat(64),observed_at_ms:101,
              state:{task_id:request.payload.task_id,status:'Suspended',step_count:admission.expected_budget.action_used,active_url:'',last_action:null,error_message:null,suspension_reason:'resource_unavailable'}}};
          }
          if (request.payload.native_tool) (response as any).payload.native_tool_fingerprint = nativeToolObservationDigest(request.payload.native_tool);
        } else if (request.type === 'agent_next_action') {
          response = this.nextActionResponse ?? { type: 'agent_action', payload: { action: { action_id: 'a-1', action_type: 'click', target_id: 4, x: null, y: null, value: null, thought: 'click continue', effect_dependency: 'independent' }, expected_outcome: 'click continue', objective_revision: 1, profile_id: 'profile-test', tab_id: 'tab-test', page_origin: 'https://example.test', observed_at_ms: 100, observation_fingerprint: 'a'.repeat(64), generation: 3, latency_ms: 8, risk: 'reversible', permission: 'allow' } };
        } else if (request.type === 'agent_pause' || request.type === 'agent_intervention' || request.type === 'agent_request_help') {
          response = { type: request.type === 'agent_pause' && (request.payload.operational_failure || request.payload.observation_only) ? 'agent_suspended' : request.type === 'agent_request_help' ? 'agent_help_required' : 'agent_action_result_accepted', payload: {
            ...(request.type === 'agent_request_help' ? { message: request.payload.message } : {}),
            state: { task_id: request.payload.task_id, ...(request.type === 'agent_pause' && (request.payload.operational_failure || request.payload.observation_only) ? { suspension_reason: 'resource_unavailable' } : {}), status: request.type === 'agent_pause' ? (request.payload.operational_failure || request.payload.observation_only) ? 'Suspended' : 'Paused' : request.type === 'agent_request_help' ? 'WaitingForHelp' : 'Planning',
              step_count: 1, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_resume') {
          response = { type: 'agent_resumed', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 7, active_url: 'https://example.test', last_action: null, error_message: null }, objective_revision: 3, observation_generation: 11 } };
        } else if (request.type === 'agent_effect_assessment') {
          response = { type: 'agent_effect_assessment_accepted', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null } } };
          if(request.payload.recovery) {
            const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
            const a=request.payload.assessment;
            response={type:'agent_recovery_effect_assessed',payload:{recovery:structuredClone(request.payload.recovery),generation:a.after_generation,observation_fingerprint:'b'.repeat(64),assessment_sha256:recoveryEffectDigest(a),effect:a.effect,impact:a.impact,
              state:{task_id:request.payload.task_id,status:'Suspended',step_count:admission.expected_budget.action_used,active_url:'',last_action:null,error_message:null,suspension_reason:'resource_unavailable'}}};
          }
        } else if (request.type === 'agent_completion_assessment') {
          response = { type: 'agent_completion_assessed', payload: { completed: request.payload.assessment.completed, status: request.payload.assessment.status ?? (request.payload.assessment.completed ? 'complete' : 'pending'), state: { task_id: request.payload.task_id, status: request.payload.assessment.completed ? 'Completed' : 'Planning', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null } } };
          if (request.payload.recovery) {
            const admission=this.requests.slice().reverse().find((r:any)=>r.type==='agent_recovery_admit'&&r.payload.task_id===request.payload.task_id).payload.admission;
            const a=request.payload.assessment;
            response={type:'agent_recovery_goal_assessed',payload:{binding:structuredClone(request.payload.recovery),generation:a.generation,observation_fingerprint:a.observation_fingerprint,
              assessment_sha256:createHash('sha256').update(JSON.stringify(a)).digest('hex'),status:a.status,
              state:{task_id:request.payload.task_id,status:'Suspended',step_count:admission.expected_budget.action_used,active_url:'',last_action:null,error_message:null,suspension_reason:'resource_unavailable'}}};
          }
        } else if (request.type === 'agent_permission_resolve') {
          response = { type: 'agent_permission_resolved', payload: { authorized: request.payload.approved, state: { task_id: request.payload.task_id, status: request.payload.approved ? 'Executing' : 'Failed', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null }, reason: request.payload.reason } };
        } else if (request.type === 'agent_assess_window_close') {
          const a = request.payload.assessment, d = a.decision;
          response = { type: 'agent_window_close_assessed', payload: { schema_version: 1, scope: a.before, action_id: a.action_id, command_sha256: a.command_sha256,
            evidence_sha256: a.evidence_sha256, assessment_sha256: terminalWindowAssessmentDigest(a), stage: d.kind, effect: d.kind === 'effect' ? d.effect : null,
            impact: d.kind === 'effect' ? d.impact : null, status: d.kind === 'goal' ? d.status : null, operational_status: a.closed ? 'succeeded' : 'unknown',
            state: { task_id: request.payload.task_id, status: d.kind === 'effect' ? 'Executing' : d.status === 'complete' ? 'Completed' : 'Suspended', step_count: 1, active_url: '', last_action: null, error_message: null,
              suspension_reason: d.kind === 'goal' && d.status !== 'complete' ? 'native_scope_reconciliation' : null } } };
        } else if (request.type === 'agent_record_window_close') {
          const evidence = request.payload.evidence;
          response = { type: 'agent_window_close_recorded', payload: { schema_version: 1, scope: evidence.before, action_id: evidence.action_id,
            command_sha256: evidence.command_sha256, evidence_sha256: terminalWindowCloseDigest(evidence),
            stage: evidence.state.kind === 'window_close_prepared' ? 'prepared' : 'observed',
            closed: evidence.state.kind === 'window_close_observed' && evidence.state.window_destroyed,
            state: { task_id: request.payload.task_id, status: 'Executing', step_count: 1, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_transition_tab') {
          const readback = request.payload.readback;
          response = { type: 'agent_tab_transitioned', payload: { before: readback.before, action_id: readback.action_id, command_sha256: readback.command_sha256, tab_id: readback.state.active_tab_id } };
        } else if (request.type === 'agent_discard_action') {
          response = { type: 'agent_action_discarded', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_action_result' || request.type === 'agent_cancel') {
          response = { type: 'agent_action_result_accepted', payload: { state: { task_id: request.payload.task_id, status: request.type === 'agent_cancel' ? 'Cancelled' : 'Planning', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null } } };
        } else if (request.type === 'profile_store_read') {
          response = { type: 'profile_store_data', payload: { profile_id: request.payload.profile_id, kind: request.payload.kind, schema_version: 1, data: { profileId: request.payload.profile_id } } };
        } else if (request.type === 'profile_store_write') {
          response = { type: 'profile_store_written', payload: { profile_id: request.payload.profile_id, kind: request.payload.kind } };
        } else if (request.type === 'browser_import_read') {
          response = { type: 'browser_import_data', payload: { browser: request.payload.browser, data: { bookmarks: [], history: [] } } };
        } else if (request.type === 'model_load') {
          response = { type: 'model_loaded', payload: { model_id: request.payload.model_id } };
        } else if (request.type === 'model_unload') {
          response = { type: 'model_unloaded', payload: { model_id: request.payload.model_id } };
        } else if (request.type === 'model_get_download_status' || request.type === 'model_download_start' || request.type === 'model_download_cancel') {
          response = { type: 'model_download_status', payload: { status: { model_id: request.payload.model_id, status: 'downloading', received: 100, total: 1000 } } };
        } else if (request.type === 'laya_decide') {
          response = { type: 'laya_decision', payload: { result: { answers: {} } } };
        } else if (request.type === 'model_chat' || request.type === 'vision_analyze') {
          response = { type: 'model_output', payload: { model_id: request.type === 'model_chat' ? 'qwen2.5-0.5b' : 'showui-2b', text: 'observed' } };
        } else if (request.type === 'macro_plan') {
          response = { type: 'macro_plan_output', payload: { provider: request.payload.provider, model: request.payload.model, text: '{"steps":["Inspect the page"]}' } };
        } else if (request.type === 'provider_model_capabilities') {
          const checked = Date.now();
          response = { type: 'provider_model_capabilities_output', payload: { capabilities: {
            provider: request.payload.provider, model: request.payload.model, profile_id: request.payload.profile_id,
            authorization_revision: request.payload.image_exposure?.revision ?? '',
            endpoint_fingerprint: providerModelFingerprint(request.payload.provider, request.payload.model, request.payload.endpoint),
            available: true, availability: 'ready', roles: ['text_output', 'visual_reasoning'], text: true,
            image_input: true, grounding: false, visual_reasoning: true, processing: request.payload.provider === 'ollama' ? 'unverified' : 'remote', transport: request.payload.provider === 'ollama' ? 'loopback' : 'remote',
            evidence: 'explicit-unit-fixture', checked_at_ms: checked, expires_at_ms: checked + 120_000, proof_id: 'a'.repeat(64)
          } } };
          this.mutateCapabilities?.((response as any).payload.capabilities);
        } else if (request.type === 'provider_vision_assessment') {
          response = { type: 'provider_vision_assessment_output', payload: {
            provider: request.payload.provider, model: request.payload.model, capability_proof_id: request.payload.capability_proof_id,
            task_id: request.payload.task_id, profile_id: request.payload.profile_id,
            tab_id: request.payload.tab_id, objective_revision: request.payload.objective_revision,
            action_id: request.payload.action_id, generation: request.payload.generation,
            before_generation: request.payload.before_generation ?? null,
            before_fingerprint: request.payload.before_fingerprint ?? null,
            text: '{"effect":"confirmed"}'
          } };
          if(request.payload.bind_before_frame) (response as any).payload.before_frame_witness={schema_version:1,task_id:request.payload.task_id,
            profile_id:request.payload.profile_id,tab_id:request.payload.tab_id,objective_revision:request.payload.objective_revision,
            action_id:request.payload.action_id,generation:request.payload.before_generation,observation_fingerprint:'b'.repeat(64),
            image_sha256:request.payload.before_fingerprint,capability_proof_id:request.payload.capability_proof_id,policy_revision:request.payload.image_exposure.revision};
        } else if (request.type === 'provider_list_models') {
          response = { type: 'provider_models', payload: { provider: request.payload.provider, models: ['gemma4:31b-cloud'] } };
        } else if (request.type === 'laya_status' || request.type === 'laya_prepare') {
          response = { type: 'laya_status', payload: { state: 'ready', model: 'laya-english', version: 'rev' } };
        } else {
          response = { type: 'shutdown_accepted' };
          shouldExit = true;
        }
        if ((request.type === 'agent_effect_assessment' || request.type === 'agent_completion_assessment') && !request.payload.recovery) {
          const assessment = request.payload.assessment;
          (response as any).payload.correlation = { task_id: assessment.task_id, objective_revision: assessment.objective_revision,
            action_id: assessment.action_id ?? null, before_generation: assessment.before_generation ?? null,
            generation: assessment.after_generation ?? assessment.generation,
            observation_fingerprint: assessment.observation_fingerprint ?? assessment.evidence.find((item: any) => item.generation === assessment.after_generation && item.source === 'page_observation')?.fingerprint };
          response = this.mutateResponse?.(response, request) ?? response;
        }
        let envelope: any = {
          protocol_version: 2,
          request_id: request.request_id,
          response,
          events: request.type === 'hello' ? [{ protocol_version: 2, event_sequence: ++sequence, event: { type: 'lifecycle', payload: { state: 'ready' } } }] : [],
        };
        if (this.acknowledgeOperations && request.type.startsWith('agent_') && !['agent_rejected', 'agent_state_not_found'].includes((response as any).type)) {
          const input = request.payload;
          const prior = this.taskContexts.get(input.task_id);
          const context = { ...(prior ?? { task_id: input.task_id, profile_id: input.profile_id, tab_id: input.tab_id,
            objective_revision: 1, observation_generation: 0, observation_fingerprint: null }), operation: request.type,
            action_id: null, action_generation: null };
          if (request.type === 'agent_recovery_admit') Object.assign(context,{profile_id:input.admission.profile_id,tab_id:input.admission.target.tab_id,
            objective_revision:input.admission.objective_revision,observation_generation:0,observation_fingerprint:null});
          if (request.type === 'agent_observe') {
            context.observation_generation = input.generation;
            context.observation_fingerprint = (response as any).payload.observation_fingerprint;
          }
          if (request.type === 'agent_update_objective') {
            context.objective_revision++;
            context.observation_generation = 0; context.observation_fingerprint = null;
            (response as any).payload.objective_revision = context.objective_revision;
          }
          if (request.type === 'agent_resume' && !prior) {
            context.objective_revision = (response as any).payload.objective_revision;
            context.observation_generation = (response as any).payload.observation_generation;
            context.observation_fingerprint = 'b'.repeat(64);
          } else if (request.type === 'agent_resume') {
            (response as any).payload.objective_revision = context.objective_revision;
            (response as any).payload.observation_generation = context.observation_generation;
          }
          if ((response as any).type === 'agent_action') Object.assign((response as any).payload, {
            objective_revision: context.objective_revision, profile_id: context.profile_id, tab_id: context.tab_id,
            generation: context.observation_generation, observation_fingerprint: context.observation_fingerprint
          });
          const assessment = input.assessment;
          if (request.type === 'agent_transition_tab') context.tab_id = input.readback.state.active_tab_id;
          context.action_id = request.type === 'agent_effect_assessment' && input.recovery ? null : request.type === 'agent_record_window_close' ? input.evidence.action_id : request.type === 'agent_transition_tab' ? input.readback.action_id : request.type === 'agent_begin_native_tool' ? input.dispatch.action_id : (response as any).type === 'agent_action' ? (response as any).payload.action.action_id :
            input.dispatch_action_id ?? input.action_id ?? input.action?.action_id ?? input.recovery_failure?.action_id ?? assessment?.action_id ?? null;
          context.action_generation = context.action_id === null ? null : request.type === 'agent_checkpoint' ? context.observation_generation : request.type === 'agent_assess_window_close' ? input.assessment.before.generation : request.type === 'agent_record_window_close' ? input.evidence.before.generation : request.type === 'agent_transition_tab' ? input.readback.before.generation : request.type === 'agent_begin_native_tool' ? input.dispatch.context.scope.generation : (response as any).type === 'agent_action' ? (response as any).payload.generation :
            assessment?.before_generation ?? assessment?.generation ?? input.recovery_failure?.generation ?? input.generation;
          envelope.task_acknowledgement = context;
          this.taskContexts.set(input.task_id, context);
        }
        if (this.recoveryContext && envelope.task_acknowledgement && request.include_recovery_context) {
          const ack = envelope.task_acknowledgement;
          envelope.recovery_context = {
            schema_version: 1, task_id: ack.task_id, objective_revision: ack.objective_revision, observation_generation: ack.observation_generation,
            counter_scope: 'action_planning', recovery_round: 0, round_local_failures: 0, round_external_attempts: 0, round_external_failures: 0,
            total_inference: { local_attempts: 0, local_failures: 0, external_attempts: 0, external_failures: 0, invalid_outputs: 0 },
            external_status: 'not_requested', last_inference_failure: null, assistance_reason: null,
            requires_independent_recovery: false, repeated_without_progress: 0, execution_failures: 0,
            action_budget_used: (response as any).payload?.state?.step_count ?? 0, action_budget_limit: 1000, help_eligible: false
          };
        }
        if (this.recoveryCounters && request.include_recovery_counters && envelope.recovery_context) {
          envelope.recovery_context.failure_breakdown = {schema_version:1,total_provider_failures:0,round_provider_failures:0,total_proposal_rejections:0,round_proposal_rejections:0};
        }
        envelope = this.mutateEnvelope?.(envelope, request) ?? envelope;
        if (this.deferResponse?.(envelope, request)) continue;
        if (sendOversizedFrame && request.type === 'hello') this.stdout.write(Buffer.alloc(8 * 1024 * 1024 + 1, 0x78));
        this.stdout.write(`${JSON.stringify(envelope)}\n`);
        this.afterResponse?.(request);
        if (shouldExit) setTimeout(() => this.emit('exit', 0, null), 0);
      }
    });
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit', null, 'SIGTERM');
    return true;
  }
}

describe('optional sidecar request metrics', () => {
  it('binds provider, processing class, model and bounded request settings without logging endpoint or prompt', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric as unknown as Record<string, unknown>) });
    await client.start();
    try {
      await client.planWithProvider('ollama', 'gemma4:31b-cloud', [{ role: 'user', content: 'PRIVATE_PROMPT_MARKER' }], {
        endpoint: 'http://127.0.0.1:11434/api/PRIVATE_ENDPOINT_MARKER',
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } }, metricPurpose: 'task_reasoning',
      });
      const metric = metrics.find(item => item.category === 'provider');
      expect(metric).toMatchObject({ category: 'provider', purpose: 'task_reasoning', provider: 'ollama', model: 'gemma4:31b-cloud',
        endpointClass: 'loopback', processing: 'unverified', schemaConfigured: true, requestTimeoutMs: 90_000, outcome: 'resolved' });
      expect(metric?.endpointFingerprint).toMatch(/^[a-f\d]{64}$/);
      expect(JSON.stringify(metric)).not.toContain('PRIVATE_ENDPOINT_MARKER');
      expect(JSON.stringify(metric)).not.toContain('PRIVATE_PROMPT_MARKER');
    } finally { await client.stop(100); }
  });
  it('retains provider context and a closed rejection outcome when the provider fails', async () => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => request.type === 'macro_plan'
      ? { ...envelope, response: { type: 'model_failed', payload: { message: 'PRIVATE_PROVIDER_ERROR' } } }
      : envelope;
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric as unknown as Record<string, unknown>) });
    await client.start();
    try {
      await expect(client.planWithProvider('openai', 'gpt-5-mini', [{ role: 'user', content: 'Private task text' }], {
        metricPurpose: 'conversation', timeoutMs: 12_000,
      })).rejects.toThrow('PRIVATE_PROVIDER_ERROR');
      const metric = metrics.find(item => item.category === 'provider');
      expect(metric).toMatchObject({ provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote', processing: 'remote',
        schemaConfigured: false, requestTimeoutMs: 12_000, outcome: 'provider_failed' });
      expect(metric?.endpointFingerprint).toMatch(/^[a-f\d]{64}$/);
      expect(JSON.stringify(metric)).not.toContain('PRIVATE_PROVIDER_ERROR');
      expect(JSON.stringify(metric)).not.toContain('Private task text');
    } finally { await client.stop(100); }
  });
  it('reports an unconfirmed cancellation without claiming an unrelated planning task is blocked', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.deferResponse = (_envelope, request) => request.type === 'ping' || request.type === 'cancel';
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const pending = expect(client.request('ping', undefined, 10_000, controller.signal)).rejects.toMatchObject({
        name: 'RequestCancellationUnconfirmedError', message: 'The interrupted request could not be confirmed cancelled.',
      });
      controller.abort();
      await vi.advanceTimersByTimeAsync(1000);
      await pending;
      child.deferResponse = undefined;
      await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    } finally { vi.useRealTimers(); await client.stop(100); }
  });
  it('measures confirmed cancellation acknowledgment separately from request duration', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric as unknown as Record<string, unknown>) });
    await client.start();
    child.deferResponse = (_envelope, request) => request.type === 'ping';
    const controller = new AbortController();
    const pending = expect(client.request('ping', undefined, 1000, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await pending;
    const metric = metrics.find(item => item.category === 'other' && typeof item.cancelAckMs === 'number');
    expect(metric?.cancelAckMs).toEqual(expect.any(Number));
    expect(metric?.outcome).toBe('rejected');
    expect(metric?.durationMs).toBeGreaterThanOrEqual(metric?.cancelAckMs as number);
    expect(metrics.filter(item => item.category === 'other' && item.outcome === 'resolved').every(item => !('cancelAckMs' in item))).toBe(true);
    await client.stop(100);
  });
  it('keeps a late queue metric separate from a cancelled request and its response', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<{ durationMs: number; requestSequence: number; stage: 'inbox' | 'provider_worker' }> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onQueueMetrics: metric => metrics.push(metric) });
    await client.start();
    let held: any;
    child.deferResponse = (envelope, request) => {
      if (request.type !== 'ping') return false;
      held = envelope;
      return true;
    };
    const controller = new AbortController();
    const pending = expect(client.request('ping', undefined, 1000, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const request = [...child.requests].reverse().find(item => item.type === 'ping');
    const sequence = Number(request.request_id.replace('electron-', ''));
    controller.abort();
    await pending;
    expect(child.requests.some(item => item.type === 'cancel' && item.payload.target_request_id === request.request_id)).toBe(true);
    child.stderr.write(`OYVYO_QUEUE_METRIC 37 ${sequence}\n`);
    child.stdout.write(`${JSON.stringify(held)}\n`);
    expect(metrics).toEqual([{ durationMs: 37, requestSequence: sequence, stage: 'inbox' }]);
    child.deferResponse = undefined;
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await client.stop(100);
  });
  it('accepts only bounded numeric queue frames and isolates queue observers', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onQueueMetrics: metric => { metrics.push(metric); throw new Error('observer failure'); } });
    await client.start();
    child.stderr.write('OYVYO_QUEUE_');
    child.stderr.write('METRIC 12 42\nOYVYO_QUEUE_METRIC 900001 1\n');
    child.stderr.write('PRIVATE OYVYO_QUEUE_METRIC 3 2\nOYVYO_QUEUE_METRIC 3 secret\nOYVYO_QUEUE_METRIC 4 1234567890123\n');
    child.stderr.write('x'.repeat(193) + 'OYVYO_QUEUE_METRIC 1 2\nOYVYO_QUEUE_METRIC 0 7\nOYVYO_QUEUE_METRIC 5 8 provider_worker\nOYVYO_QUEUE_METRIC 6 9 unknown\n');
    expect(metrics).toEqual([
      { durationMs: 12, requestSequence: 42, stage: 'inbox' },
      { durationMs: 0, requestSequence: 7, stage: 'inbox' },
      { durationMs: 5, requestSequence: 8, stage: 'provider_worker' },
    ]);
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await client.stop(100);
  });
  it('accepts only bounded transport metric frames and isolates observers', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onProviderTransportMetrics: metric => { metrics.push(metric); throw new Error('observer failure'); } });
    await client.start();
    child.stderr.write('OYVYO_NETWORK_');
    child.stderr.write('METRIC 123 ok\nOYVYO_NETWORK_METRIC 900001 ok\n');
    child.stderr.write('PRIVATE_TEXT OYVYO_NETWORK_METRIC 4 ok\nOYVYO_NETWORK_METRIC 12 error extra\n');
    child.stderr.write('x'.repeat(193) + 'OYVYO_NETWORK_METRIC 1 ok\nOYVYO_NETWORK_METRIC 8 error\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 12 format_rejected\nOYVYO_NETWORK_METRIC 4 http_error\nOYVYO_NETWORK_METRIC 5 timeout\nOYVYO_NETWORK_METRIC 6 cancelled\nOYVYO_NETWORK_METRIC 7 other\nOYVYO_NETWORK_METRIC 9 private_secret\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 11 ok 42\nOYVYO_NETWORK_METRIC 10 ok none\nOYVYO_NETWORK_METRIC 3 ok 1234567890123\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 13 ok 7 2048 512\nOYVYO_NETWORK_METRIC 14 ok 8 67108865 1\nOYVYO_NETWORK_METRIC 15 ok 9 10 1048577\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 16 ok 10 40000 256 1 16000\nOYVYO_NETWORK_METRIC 17 ok 11 40000 256 3 16000\nOYVYO_NETWORK_METRIC 18 ok 12 40000 256 2 67108865\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 19 ok 13 40000 256 1 16000 550e8400-e29b-41d4-a716-446655440000\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 20 ok 14 40000 256 1 16000 550e8400-e29b-11d4-a716-446655440000\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 21 ok 15 40000 256 1 16000 550e8400-e29b-41d4-a716-446655440000 85000 700 256\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 22 ok 16 4096 512 0 0 none 85000 none none external_assistance_review\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 24 ok 18 4096 512 1 16000 none 85000 none none none independent_visual_reading\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 26 ok 20 40000 256 1 16000 0123456789abcdef0123456789abcdef 85000 none none none primary_assessment matched\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 25 ok 19 4096 512 1 16000 none 85000 none none none PRIVATE_STAGE\n');
    child.stderr.write('OYVYO_NETWORK_METRIC 23 ok 17 4096 512 0 0 none 85000 none none PRIVATE_PHASE\n');
    expect(metrics).toEqual([{ durationMs: 123, outcome: 'ok' }, { durationMs: 8, outcome: 'error' },
      { durationMs: 12, outcome: 'format_rejected' }, { durationMs: 4, outcome: 'http_error' },
      { durationMs: 5, outcome: 'timeout' }, { durationMs: 6, outcome: 'cancelled' }, { durationMs: 7, outcome: 'other' },
      { durationMs: 11, outcome: 'ok', requestSequence: 42 }, { durationMs: 10, outcome: 'ok' },
      { durationMs: 13, outcome: 'ok', requestSequence: 7, requestBodyBytes: 2048, responseBodyBytes: 512 },
      { durationMs: 16, outcome: 'ok', requestSequence: 10, requestBodyBytes: 40000, responseBodyBytes: 256, imageCount: 1, imageBase64Bytes: 16000 },
      { durationMs: 19, outcome: 'ok', requestSequence: 13, requestBodyBytes: 40000, responseBodyBytes: 256, imageCount: 1, imageBase64Bytes: 16000, visualCaptureId: '550e8400-e29b-41d4-a716-446655440000', visualCapturePresent: true },
      { durationMs: 21, outcome: 'ok', requestSequence: 15, requestBodyBytes: 40000, responseBodyBytes: 256, imageCount: 1, imageBase64Bytes: 16000, visualCaptureId: '550e8400-e29b-41d4-a716-446655440000', visualCapturePresent: true, providerHttpTimeoutMs: 85000, temperatureMilli: 700, maxOutputTokens: 256 },
      { durationMs: 22, outcome: 'ok', requestSequence: 16, requestBodyBytes: 4096, responseBodyBytes: 512, imageCount: 0, imageBase64Bytes: 0, providerHttpTimeoutMs: 85000, planningPhase: 'external_assistance_review' },
      { durationMs: 24, outcome: 'ok', requestSequence: 18, requestBodyBytes: 4096, responseBodyBytes: 512, imageCount: 1, imageBase64Bytes: 16000, providerHttpTimeoutMs: 85000, visualRequestStage: 'independent_visual_reading' },
      { durationMs: 26, outcome: 'ok', requestSequence: 20, requestBodyBytes: 40000, responseBodyBytes: 256, imageCount: 1, imageBase64Bytes: 16000, visualCaptureId: '0123456789abcdef0123456789abcdef', visualCapturePresent: true, providerHttpTimeoutMs: 85000, visualRequestStage: 'primary_assessment', visualPayloadMatchesFrame: true }]);
    expect(metrics.at(-1)).toEqual({ durationMs: 26, outcome: 'ok', requestSequence: 20, requestBodyBytes: 40000,
      responseBodyBytes: 256, imageCount: 1, imageBase64Bytes: 16000, visualCaptureId: '0123456789abcdef0123456789abcdef', visualCapturePresent: true,
      providerHttpTimeoutMs: 85000, visualRequestStage: 'primary_assessment', visualPayloadMatchesFrame: true });
    expect(JSON.stringify(metrics)).not.toContain('PRIVATE_TEXT');
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await client.stop(100);
  });
  it('accepts only closed synthetic visual probe metrics and isolates observer failures', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onVisualProbeMetrics: metric => { metrics.push(metric); throw new Error('observer failure'); } });
    await client.start();
    child.stderr.write('OYVYO_VISUAL_PROBE_');
    child.stderr.write('METRIC 0 matched\nOYVYO_VISUAL_PROBE_METRIC 1 visual_mismatch\n');
    child.stderr.write('OYVYO_VISUAL_PROBE_METRIC 2 invalid_format\nOYVYO_VISUAL_PROBE_METRIC 2 invalid_shape\n');
    child.stderr.write('OYVYO_VISUAL_PROBE_METRIC 1 nonce_mismatch\nOYVYO_VISUAL_PROBE_METRIC 3 matched\n');
    child.stderr.write('OYVYO_VISUAL_PROBE_METRIC 0 PRIVATE\nPRIVATE OYVYO_VISUAL_PROBE_METRIC 0 matched\n');
    expect(metrics).toEqual([{ index: 0, outcome: 'matched' }, { index: 1, outcome: 'visual_mismatch' },
      { index: 2, outcome: 'invalid_format' }, { index: 2, outcome: 'invalid_shape' }, { index: 1, outcome: 'nonce_mismatch' }]);
    expect(JSON.stringify(metrics)).not.toContain('PRIVATE');
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await client.stop(100);
  });
  it('reports bounded metadata without request contents and isolates observer errors', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => {
        metrics.push(metric);
        if (metric.category === 'other') throw new Error('observer failure');
      },
    });
    await client.start();
    metrics.length = 0;
    const secret = 'PRIVATE_METRICS_SENTINEL';
    await expect(client.request('ping', { text: secret })).resolves.toMatchObject({ type: 'pong' });
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({ category: 'other', outcome: 'resolved' });
    expect(metrics[0].requestBytes).toBeGreaterThan(secret.length);
    expect(metrics[0].responseBytes).toBeGreaterThan(0);
    expect(metrics[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(metrics)).not.toContain(secret);
    await client.stop(100);
  });

  it('correlates response byte counts when replies arrive out of order', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric),
    });
    await client.start();
    metrics.length = 0;
    const held: any[] = [];
    child.deferResponse = (envelope, request) => {
      if (request.type !== 'ping') return false;
      held.push(envelope);
      return true;
    };
    const first = client.request('ping', { label: 'small' });
    const second = client.request('ping', { label: 'larger-value' });
    expect(held).toHaveLength(2);
    const secondWire = JSON.stringify(held[1]) + '\n';
    const firstWire = JSON.stringify(held[0]) + '\n';
    child.stdout.write(secondWire);
    child.stdout.write(firstWire);
    await Promise.all([first, second]);
    expect(metrics).toHaveLength(2);
    expect(metrics[0].responseBytes).toBe(Buffer.byteLength(secondWire));
    expect(metrics[1].responseBytes).toBe(Buffer.byteLength(firstWire));
    expect(metrics[0].requestBytes).toBeGreaterThan(metrics[1].requestBytes as number);
    child.deferResponse = undefined;
    await client.stop(100);
  });

  it('records preflight rejection without retaining a payload', async () => {
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/unused', onRequestMetrics: metric => metrics.push(metric) });
    await expect(client.request('agent_observe', { text: 'PRIVATE_REJECTION' })).rejects.toThrow('not running');
    expect(metrics).toEqual([expect.objectContaining({ category: 'observation', requestBytes: 0, responseBytes: 0, outcome: 'rejected' })]);
    expect(JSON.stringify(metrics)).not.toContain('PRIVATE_REJECTION');
  });

  it('distinguishes attempted visual assessment from capability probing without retaining images', async () => {
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/unused', onRequestMetrics: metric => metrics.push(metric) });
    await expect(client.request('provider_vision_assessment', { image: 'PRIVATE_IMAGE' })).rejects.toThrow();
    await expect(client.request('provider_model_capabilities', { text: 'PRIVATE_PROBE' })).rejects.toThrow();
    expect(metrics.map(metric => metric.providerOperation)).toEqual(['vision_assessment', 'capability']);
    expect(JSON.stringify(metrics)).not.toMatch(/PRIVATE_IMAGE|PRIVATE_PROBE/);
  });

  it('records only allowlisted provider purposes outside the wire payload', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric) });
    await client.start();
    metrics.length = 0;
    await client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'private text' }], { metricPurpose: 'task_reasoning' });
    await client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'private text' }], { metricPurpose: 'PRIVATE_PURPOSE' as any });
    for (const metricPurpose of ['intent_repair', 'intent_triage', 'task_effect', 'task_completion', 'task_review_intent', 'task_review', 'task_visual_triage'] as const) {
      await client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'private text' }], { metricPurpose });
    }
    for (const metricPurpose of ['task_visual_assessment', 'task_visual_reading', 'task_visual_review'] as const) {
      await client.request('provider_vision_assessment', { image_base64: 'PRIVATE_IMAGE' }, undefined, undefined, metricPurpose);
    }
    expect(metrics).toHaveLength(12);
    expect(metrics[0]).toMatchObject({ category: 'provider', purpose: 'task_reasoning', outcome: 'resolved' });
    expect(metrics[0].requestSequence).toEqual(expect.any(Number));
    expect(metrics[1].requestSequence).not.toEqual(metrics[0].requestSequence);
    expect(metrics[1]).not.toHaveProperty('purpose');
    expect(metrics.slice(2, 9).map(metric => metric.purpose)).toEqual(['intent_repair', 'intent_triage', 'task_effect', 'task_completion', 'task_review_intent', 'task_review', 'task_visual_triage']);
    expect(metrics.slice(9).map(metric => metric.purpose)).toEqual(['task_visual_assessment', 'task_visual_reading', 'task_visual_review']);
    expect(metrics.slice(9).every(metric => metric.providerOperation === 'vision_assessment')).toBe(true);
    expect(JSON.stringify(metrics)).not.toMatch(/private text|PRIVATE_PURPOSE|PRIVATE_IMAGE/);
    expect(child.requests.filter(request => request.type === 'macro_plan')).toHaveLength(9);
    expect(child.requests.filter(request => request.type === 'macro_plan').every(request => !('metricPurpose' in request.payload))).toBe(true);
    expect(child.requests.filter(request => request.type === 'provider_vision_assessment')).toHaveLength(3);
    expect(child.requests.filter(request => request.type === 'provider_vision_assessment').every(request => !('metricPurpose' in request.payload))).toBe(true);
    await client.stop(100);
  });

  it('does not count an oversized frame rejected before the stdin write', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric),
    });
    await client.start();
    metrics.length = 0;
    const write = vi.spyOn(child.stdin, 'write');
    await expect(client.request('ping', { text: 'x'.repeat(8 * 1024 * 1024) })).rejects.toThrow('exceeds protocol limit');
    expect(write).not.toHaveBeenCalled();
    expect(metrics).toEqual([expect.objectContaining({ requestBytes: 0, responseBytes: 0, outcome: 'rejected' })]);
    write.mockRestore();
    await client.stop(100);
  });
});

describe('profile write timeout reconciliation', () => {
  it.each(['committed', 'cancelled'])('waits for the original %s result after requesting cancellation', async mode => {
    const child = new FakeSidecarProcess();
    let held: any;
    child.deferResponse = (envelope, request) => {
      if (request.type === 'profile_store_write') { held = envelope; return true; }
      return false;
    };
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    let settled = false;
    const write = client.request('profile_store_write', { profile_id: 'profile-test', kind: 'history', schema_version: 1, data: {} }, 40)
      .then(value => { settled = true; return value; }, error => { settled = true; throw error; });
    await vi.waitFor(() => expect(child.requests.some(request => request.type === 'cancel')).toBe(true));
    expect(settled).toBe(false);
    if (mode === 'cancelled') held.response = { type: 'agent_rejected', payload: { code: 'profile_store_write_cancelled_or_untracked', message: 'cancelled' } };
    child.stdout.write(`${JSON.stringify(held)}\n`);
    const response = await write;
    expect(response.type).toBe(mode === 'committed' ? 'profile_store_written' : 'agent_rejected');
    await client.stop(100);
  });

  it('refuses an old sidecar before dispatching a profile write', async () => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'hello') envelope.response.payload.capabilities = envelope.response.payload.capabilities.filter((cap: string) => cap !== 'profile.storage-write-cancellation.v1');
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.writeProfileStore('profile-test', 'history', 1, {})).rejects.toThrow('safe profile write cancellation');
    expect(child.requests.some(request => request.type === 'profile_store_write')).toBe(false);
    await client.stop(100);
  });

  it('reports an unknown outcome if the sidecar exits before the write receipt', async () => {
    const child = new FakeSidecarProcess();
    child.deferResponse = (_envelope, request) => request.type === 'profile_store_write';
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const write = client.request('profile_store_write', { profile_id: 'profile-test', kind: 'history', schema_version: 1, data: {} }, 40);
    const rejected = expect(write).rejects.toThrow('outcome is unknown');
    await vi.waitFor(() => expect(child.requests.some(request => request.type === 'cancel')).toBe(true));
    child.emit('exit', null, 'SIGKILL');
    await rejected;
    await client.stop(100);
  });
  it('does not treat a malformed write receipt as proof of failure', async () => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'profile_store_write') envelope.response.payload.profile_id = 'different-profile';
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.writeProfileStore('profile-test', 'history', 1, {})).rejects.toMatchObject({ name: 'ProfileStoreWriteOutcomeUnknownError' });
    await client.stop(100);
  });
  it('serializes writes to the same store and blocks a queued retry after an unknown receipt', async () => {
    const child = new FakeSidecarProcess();
    let held: any;
    child.deferResponse = (envelope, request) => {
      if (request.type === 'profile_store_write' && request.payload.kind === 'history') { held = envelope; return true; }
      return false;
    };
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const first = client.writeProfileStore('profile-test', 'history', 1, { version: 1 });
    const second = client.writeProfileStore('profile-test', 'history', 1, { version: 2 });
    const firstRejected = expect(first).rejects.toMatchObject({ name: 'ProfileStoreWriteOutcomeUnknownError' });
    const secondRejected = expect(second).rejects.toMatchObject({ name: 'ProfileStoreWriteOutcomeUnknownError' });
    await vi.waitFor(() => expect(held).toBeDefined());
    await client.writeProfileStore('profile-test', 'session', 1, {});
    expect(child.requests.filter(request => request.type === 'profile_store_write' && request.payload.kind === 'history')).toHaveLength(1);
    held.response.payload.profile_id = 'wrong-profile';
    child.stdout.write(`${JSON.stringify(held)}\n`);
    await Promise.all([firstRejected, secondRejected]);
    expect(child.requests.filter(request => request.type === 'profile_store_write' && request.payload.kind === 'history')).toHaveLength(1);
    await client.stop(100);
  });
  it('preserves the submitted snapshot while a prior write settles', async () => {
    const child = new FakeSidecarProcess();
    let held: any, seen = 0;
    child.deferResponse = (envelope, request) => {
      if (request.type === 'profile_store_write' && ++seen === 1) { held = envelope; return true; }
      return false;
    };
    const client = new RustSidecarClient({ executablePath: '/fixture', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const first = client.writeProfileStore('profile-test', 'history', 1, { version: 1 });
    const snapshot = { version: 2 };
    const second = client.writeProfileStore('profile-test', 'history', 1, snapshot);
    snapshot.version = 3;
    await vi.waitFor(() => expect(held).toBeDefined());
    child.stdout.write(`${JSON.stringify(held)}\n`);
    await Promise.all([first, second]);
    const writes = child.requests.filter(request => request.type === 'profile_store_write');
    expect(writes.map(request => request.payload.data.version)).toEqual([1, 2]);
    await client.stop(100);
  });
});

describe('RustSidecarClient', () => {
  describe('confirmed shutdown', () => {
    const make = async () => {
      const child = new FakeSidecarProcess();
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent',
        spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      child.deferResponse = (_envelope, request) => request.type === 'shutdown';
      return { child, client };
    };

    it.each([
      { capability: true, accepted: true, expected: true },
      { capability: false, accepted: true, expected: false },
      { capability: true, accepted: false, expected: false },
    ])('records model retirement only with a negotiated successful shutdown: $capability/$accepted', async ({ capability, accepted, expected }) => {
      const child = new FakeSidecarProcess();
      child.mutateEnvelope = (envelope, request) => {
        if (capability && request.type === 'hello') envelope.response.payload.capabilities.push('models.shutdown-release-confirmation.v1');
        if (!accepted && request.type === 'shutdown') envelope.response = { type: 'model_failed', payload: { message: 'unconfirmed' } };
        return envelope;
      };
      child.afterResponse = request => { if (request.type === 'shutdown') Object.assign(child, { exitCode: 0, signalCode: null }); };
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); const identity = client.modelLifecycleIdentity!; await client.stop(100);
      expect(client.hasConfirmedModelRetirement(identity)).toBe(expected);
    });
    it('does not infer model retirement from process exit without the shutdown acknowledgment', async () => {
      const child = new FakeSidecarProcess();
      child.mutateEnvelope = (envelope, request) => { if (request.type === 'hello') envelope.response.payload.capabilities.push('models.shutdown-release-confirmation.v1'); return envelope; };
      child.deferResponse = (_envelope, request) => request.type === 'shutdown';
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); const identity = client.modelLifecycleIdentity!;
      const stopping = client.stop(100);
      setTimeout(() => { Object.assign(child, { exitCode: 0, signalCode: null }); child.emit('exit', 0, null); }, 5);
      await stopping; expect(client.hasConfirmedModelRetirement(identity)).toBe(false);
    });

    it('waits for delayed graceful exit without sending a signal', async () => {
      const { child, client } = await make();
      const kill = vi.spyOn(child, 'kill');
      // The fake suppresses its automatic exit as well as the response.
      const pending = client.stop(100);
      setTimeout(() => child.emit('exit', 0, null), 20);
      expect(client.status.state).toBe('stopping');
      await pending;
      expect(kill).not.toHaveBeenCalled();
      expect(client.status.state).toBe('stopped');
    });

    it('escalates to SIGKILL when SIGTERM does not terminate the process', async () => {
      const { child, client } = await make();
      const signals: unknown[] = [];
      child.kill = ((signal: unknown) => {
        signals.push(signal);
        if (signal === 'SIGKILL') setTimeout(() => child.emit('exit', null, 'SIGKILL'), 20);
        return true;
      }) as typeof child.kill;
      await client.stop(1);
      expect(signals).toEqual(['SIGTERM', 'SIGKILL']);
      expect(client.status.state).toBe('stopped');
    });

    it('retains supervision and reports failure when neither signal confirms exit', async () => {
      const { child, client } = await make();
      child.kill = () => true;
      await expect(client.stop(1)).rejects.toThrow('exit was not confirmed');
      expect(client.status.state).toBe('error');
      expect((client as any).child).toBe(child);
      child.emit('exit', 0, null);
      await client.stop(1);
      expect(client.status.state).toBe('stopped');
    });

    it('recognizes an already exited process without another shutdown request', async () => {
      const { child, client } = await make();
      Object.assign(child, { exitCode: 0, signalCode: null });
      const before = child.requests.length;
      await client.stop(1);
      expect(child.requests).toHaveLength(before);
      expect(client.status.state).toBe('stopped');
    });
  });

  describe('shared visual call deadline', () => {
    const provenance = { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 };
    const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
    const make = async (withoutCancellation = false) => {
      const child = new FakeSidecarProcess();
      if (withoutCancellation) child.mutateEnvelope = (envelope, request) => { if (request.type === 'hello') envelope.response.payload.capabilities = envelope.response.payload.capabilities.filter((cap: string) => cap !== 'agent.request-cancellation.v1'); return envelope; };
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); return { child, client };
    };
    for (const provider of ['ollama', 'anthropic', 'gemini'] as const) {
      it(`${provider}: charges synchronous preparation to the same monotonic deadline`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make();
        const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(3001);
        try {
          await expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'PRIVATE_FRAME_MARKER', { imageExposure: exposure, timeoutMs: 3000 })).rejects.toMatchObject({ name: 'TimeoutError' });
          expect(child.requests.some(request => ['provider_model_capabilities', 'provider_vision_assessment'].includes(request.type))).toBe(false);
          expect(vi.getTimerCount()).toBe(0);
        } finally { clock.mockRestore(); vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: expires during capability discovery without writing the caller frame`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make();
        child.deferResponse = (_envelope, request) => request.type === 'provider_model_capabilities';
        try {
          const result = expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify public fact.', 'PRIVATE_FRAME_MARKER', { imageExposure: exposure, timeoutMs: 1000 })).rejects.toMatchObject({ name: 'TimeoutError', message: 'Model request deadline exceeded' });
          expect(child.requests.find(request => request.type === 'provider_model_capabilities').payload.timeout_ms).toBe(1000);
          await vi.advanceTimersByTimeAsync(1000); await result;
          const cap = child.requests.find(request => request.type === 'provider_model_capabilities');
          expect(child.requests.filter(request => request.type === 'cancel').map(request => request.payload.target_request_id)).toEqual([cap.request_id]);
          expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
          expect(JSON.stringify(child.requests)).not.toContain('PRIVATE_FRAME_MARKER');
          expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: shares the remaining deadline with inference after a slow probe`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make(); let capability: any;
        child.deferResponse = (envelope, request) => { if (request.type === 'provider_model_capabilities') capability = envelope; return ['provider_model_capabilities', 'provider_vision_assessment'].includes(request.type); };
        try {
          const result = expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'fixture', { imageExposure: exposure, timeoutMs: 3000 })).rejects.toMatchObject({ name: 'TimeoutError' });
          await vi.advanceTimersByTimeAsync(1200); child.stdout.write(JSON.stringify(capability) + '\n'); await vi.advanceTimersByTimeAsync(0);
          const frame = child.requests.find(request => request.type === 'provider_vision_assessment');
          expect(frame.payload.timeout_ms).toBe(1800);
          await vi.advanceTimersByTimeAsync(1800); await result;
          expect(child.requests.filter(request => request.type === 'cancel').map(request => request.payload.target_request_id)).toEqual([frame.request_id]);
          expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: checks monotonic time before sending a frame even if the deadline timer has not run`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make(); let capability: any; let clock: ReturnType<typeof vi.spyOn> | undefined;
        child.deferResponse = (envelope, request) => { if (request.type === 'provider_model_capabilities') { capability = envelope; return true; } return false; };
        try {
          const result = expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'PRIVATE_FRAME_MARKER', { imageExposure: exposure, timeoutMs: 3000 })).rejects.toMatchObject({ name: 'TimeoutError' });
          clock = vi.spyOn(performance, 'now').mockReturnValue(3001);
          child.stdout.write(JSON.stringify(capability) + '\n'); await result;
          expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
          expect(JSON.stringify(child.requests)).not.toContain('PRIVATE_FRAME_MARKER');
        } finally { clock?.mockRestore(); vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: forwards caller cancellation with closed metadata and removes its deadline`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make(); const controller = new AbortController(); let late: any;
        child.deferResponse = (envelope, request) => { if (request.type === 'provider_vision_assessment') { late = envelope; return true; } return false; };
        try {
          const result = expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'fixture', { imageExposure: exposure, timeoutMs: 3000, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError', message: 'Model request cancelled' });
          await vi.advanceTimersByTimeAsync(0); expect(late).toBeDefined(); controller.abort(new Error('PRIVATE_ABORT_REASON')); await result;
          child.stdout.write(JSON.stringify(late) + '\n');
          expect(client.status.state).toBe('ready'); expect(JSON.stringify(child.requests)).not.toContain('PRIVATE_ABORT_REASON');
          expect(vi.getTimerCount()).toBe(0);
        } finally { vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: releases its timer and caller listener after successful assessment`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const { child, client } = await make(); const controller = new AbortController(); const remove = vi.spyOn(controller.signal, 'removeEventListener');
        try {
          await expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'fixture', { imageExposure: exposure, timeoutMs: 3000, signal: controller.signal })).resolves.toContain('confirmed');
          expect(remove).toHaveBeenCalledWith('abort', expect.any(Function)); expect(vi.getTimerCount()).toBe(0);
          const before = child.requests.length; controller.abort(); await vi.advanceTimersByTimeAsync(5000); expect(child.requests).toHaveLength(before);
        } finally { remove.mockRestore(); vi.useRealTimers(); await client.stop(100); }
      });
      it(`${provider}: refuses an incompatible producer before capability or frame transport`, async () => {
        const { child, client } = await make(true);
        try {
          await expect(client.assessWithProviderVision(provider, 'vision', provenance, 'Verify.', 'PRIVATE_FRAME_MARKER', { imageExposure: exposure })).rejects.toThrow('agent.request-cancellation.v1');
          expect(child.requests.some(request => ['provider_model_capabilities', 'provider_vision_assessment'].includes(request.type))).toBe(false);
        } finally { await client.stop(100); }
      });
    }
  });

  describe('verified local model capability', () => {
    const legacyClient = async (missingCapability = 'models.verified-load.v1') => {
      const child = new FakeSidecarProcess();
      child.mutateEnvelope = (envelope, request) => {
        if (request.type === 'hello') envelope.response.payload.capabilities = envelope.response.payload.capabilities.filter((cap: string) => cap !== missingCapability);
        return envelope;
      };
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      expect((await client.start()).state).toBe('ready');
      return { client, child };
    };

    it.each(['models.verified-load.v1', 'models.verified-runtime.v1'].flatMap(capability => ['model_load', 'model_chat', 'vision_analyze', 'agent_next_action'].map(type => [capability, type])))('rejects %s missing for low-level %s before transport', async (capability, type) => {
      const { client, child } = await legacyClient(capability);
      try {
        const before = child.requests.length;
        await expect(client.request(type, { model_id: 'qwen2.5-0.5b', task_id: 'legacy' })).rejects.toThrow(capability);
        expect(child.requests).toHaveLength(before);
        expect(client.status.state).toBe('ready');
      } finally { await client.stop(100); }
    });

    it.each(['qwen-load', 'showui-load', 'text', 'vision', 'native-planner'] as const)('refuses %s through its public API', async operation => {
      const { client, child } = await legacyClient();
      try {
        const before = child.requests.length;
        const result = operation === 'qwen-load' ? client.loadModel('qwen2.5-0.5b')
          : operation === 'showui-load' ? client.loadModel('showui-2b')
          : operation === 'text' ? client.chatWithModel([{ role: 'user', content: 'fixture' }])
          : operation === 'vision' ? client.analyzeWithVision('fixture', 'fixture')
          : client.nextTaskAction('legacy', { profileId: 'profile-test', tabId: 'tab-test' });
        await expect(result).rejects.toThrow('models.verified-load.v1');
        expect(child.requests).toHaveLength(before);
      } finally { await client.stop(100); }
    });

    it('allows external planning without embedded model capabilities', async () => {
      const { client, child } = await legacyClient();
      try {
        await client.request('agent_next_action', { task_id: 'fixture', action_planner: { provider: 'ollama', model: 'fixture' } });
        expect(child.requests.some(request => request.type === 'agent_next_action' && request.payload.action_planner?.provider === 'ollama')).toBe(true);
      } finally { await client.stop(100); }
    });

    it('rejects external planning on an old sidecar that may fall back to embedded inference', async () => {
      const { client, child } = await legacyClient('providers.external-only-planning.v1');
      try {
        const before = child.requests.length;
        await expect(client.request('agent_next_action', { task_id: 'fixture', action_planner: { provider: 'ollama', model: 'fixture' } }))
          .rejects.toThrow('external-only planning');
        expect(child.requests).toHaveLength(before);
      } finally { await client.stop(100); }
    });

    it('preserves passive operations, cleanup and independent provider text on an incompatible producer', async () => {
      const { client, child } = await legacyClient();
      try {
        await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
        await client.unloadModel('qwen2.5-0.5b');
        await client.cancelModelDownload('showui-2b');
        await client.request('cancel', { target_request_id: 'absent' });
        await client.request('agent_cancel', { task_id: 'legacy', reason: 'cancelled' });
        await expect(client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'fixture' }])).resolves.toContain('Inspect');
        const controller = new AbortController(); controller.abort(new Error('private abort reason'));
        const before = child.requests.length;
        await expect(client.request('model_chat', {}, 100, controller.signal)).rejects.toMatchObject({ name: 'AbortError', message: 'Request cancelled' });
        expect(child.requests).toHaveLength(before);
      } finally { await client.stop(100); }
      expect(child.requests.some(request => request.type === 'shutdown')).toBe(true);
    });
  });

  it.each(['capability-type', 'duplicate', 'readiness', 'unknown-field'])('rejects an invalid %s handshake before advertising capabilities', async mutation => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'hello') {
        const hello = envelope.response.payload;
        if (mutation === 'capability-type') hello.capabilities.push({ name: 'agent.action-loop' });
        if (mutation === 'duplicate') hello.capabilities.push(hello.capabilities[0]);
        if (mutation === 'readiness') hello.readiness = 'authorized';
        if (mutation === 'unknown-field') hello.permission = 'allow';
      }
      return envelope;
    };
    const statuses: string[] = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onStatus: status => statuses.push(status.state) });
    await expect(client.start()).resolves.toMatchObject({ state: 'error', capabilities: [] });
    expect(statuses).not.toContain('ready');
    expect(statuses).not.toContain('warming');
    expect(child.killed).toBe(true);
  });

  it('reduces native stderr to byte count and a fixed failure code without exposing reflected content', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await client.start(); child.stderr.write('authentication failed PRIVATE_STDERR_VALUE_123456');
      expect(warning).toHaveBeenCalledWith('[RustSidecar] diagnostic output', { bytes: Buffer.byteLength('authentication failed PRIVATE_STDERR_VALUE_123456'), code: 'authentication_failed' });
      expect(JSON.stringify(warning.mock.calls)).not.toContain('PRIVATE_STDERR_VALUE');
      child.stderr.write('model loaded normally');
      expect(warning).toHaveBeenLastCalledWith('[RustSidecar] diagnostic output', { bytes: Buffer.byteLength('model loaded normally'), code: 'native_diagnostic' });
      expect(JSON.stringify(warning.mock.calls)).not.toContain('model loaded normally');
      expect(client.status.state).toBe('ready');
      await client.stop(100);
    } finally { warning.mockRestore(); }
  });

  it('reports a missing packaged or development executable without throwing into browser startup', async () => {
    const secret = 'PRIVATE_SIDECAR_STARTUP_PATH_7021';
    const client = new RustSidecarClient({
      executablePath: '/missing/oyvyo-agent',
      spawnProcess: (() => { throw Object.assign(new Error(`spawn ENOENT ${secret}`), { code: 'ENOENT' }); }) as any,
    });

    const status = await client.start();
    expect(status).toMatchObject({ state: 'error', error: '[operation_failed]' });
    expect(JSON.stringify(status)).not.toContain(secret);
    expect(client.status.state).toBe('error');
  });

  it('handles an asynchronous spawn failure while waiting for stdin backpressure', async () => {
    const child = new FakeSidecarProcess();
    child.stdin = new PassThrough({ highWaterMark: 1 });
    const spawnError = Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' });
    const client = new RustSidecarClient({
      executablePath: '/missing/oyvyo-agent',
      spawnProcess: (() => {
        queueMicrotask(() => {
          child.stdin.emit('error', spawnError);
          child.emit('error', spawnError);
        });
        return child as unknown as ChildProcessWithoutNullStreams;
      }) as any,
    });

    await expect(client.start()).resolves.toMatchObject({
      state: 'error',
      error: '[operation_failed]',
    });
    expect(client.status.state).toBe('error');
  });

  it('starts over private stdio, negotiates protocol and correlates requests', async () => {
    const child = new FakeSidecarProcess();
    const observedStatuses: string[] = [];
    const spawnProcess = vi.fn(() => child as unknown as ChildProcessWithoutNullStreams);
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: spawnProcess as any,
      onStatus: (status) => observedStatuses.push(status.state),
    });

    const status = await client.start();
    expect(spawnProcess).toHaveBeenCalledWith('/bundled/oyvyo-agent', [], expect.objectContaining({ stdio: ['pipe', 'pipe', 'pipe'] }));
    expect(status).toMatchObject({ state: 'ready', buildVersion: 'test', capabilities: expect.arrayContaining(['protocol.v2', 'agent.intent-routing', 'agent.task-state', 'agent.action-loop', 'agent.contextual-permissions.v1', 'agent.destination-authorization.v1', 'agent.reasoning-authority.v1', 'agent.assessment-correlation.v1', 'agent.effect-verification.v1', 'agent.objective-revision.v1', 'agent.completion-assessment.v1', 'agent.completion-assessment.v2', 'agent.task-suspension.v1', 'models.qwen-chat', 'models.verified-load.v1', 'models.verified-runtime.v1', 'models.showui-vision', 'models.catalog-downloads', 'providers.macro-planning', 'providers.action-planning', 'providers.vision-assessment', 'providers.vision-assessment.v2', 'providers.image-exposure.v1', 'providers.image-egress.v2', 'models.effective-capabilities.v1', 'laya.permanent-decision', 'profile.storage', 'profile.storage-write-cancellation.v1', 'browser.import']) });
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await expect(client.classifyInstruction('Oi', false)).resolves.toBe('direct_chat');
    await expect(client.startTask('task-1', 'Clique em continuar', false, 'profile-test', 'tab-test')).resolves.toMatchObject({ route: 'direct_local_action', state: { status: 'Planning' } });
    await client.startTask('task-2', 'Clique em continuar', false, 'profile-test', 'tab-test', undefined, 40, [
      { actionType: 'click', host: 'example.com', decision: 'deny', reason: 'site denied' },
    ], DEFAULT_EFFECT_VERIFICATION_LIMITS);
    expect(child.requests.find((request) => request.type === 'agent_start' && request.payload?.task_id === 'task-2')?.payload)
      .toMatchObject({
        permission_rules: [{ action_type: 'click', host: 'example.com', decision: 'deny', reason: 'site denied' }],
        verification_limits: {
          max_capture_bytes: 3 * 1024 * 1024,
          max_payload_bytes: 5 * 1024 * 1024,
          inference_timeout_ms: 30_000,
          stabilization_window_ms: 800,
        },
      });
    await expect(client.getTaskState('task-1')).resolves.toMatchObject({ task_id: 'task-1', status: 'Planning' });
    await expect(client.readProfileStore('profile-test', 'session')).resolves.toEqual({ schemaVersion: 1, data: { profileId: 'profile-test' } });
    await client.writeProfileStore('profile-test', 'recently_closed', 1, { tabs: [] });
    await expect(client.readBrowserImport('Chrome', '/Users/test/Chrome/Default')).resolves.toEqual({ bookmarks: [], history: [] });
    expect(child.requests.find((request) => request.type === 'browser_import_read')?.payload).toEqual({ browser: 'chrome', profile_path: '/Users/test/Chrome/Default' });
    await expect(client.getLayaStatus()).resolves.toMatchObject({ state: 'ready', model: 'laya-english' });
    expect(child.requests.find((request) => request.type === 'laya_status')).not.toHaveProperty('payload');
    await client.stop(100);
    expect(child.requests.find((request) => request.type === 'shutdown')).not.toHaveProperty('payload');
    expect(client.status.state).toBe('stopped');
    expect(observedStatuses).not.toContain('error');
  });

  it('rejects an older sidecar before sending reasoning or image data without its authority boundary', async () => {
    const child = new FakeSidecarProcess(false, 2, undefined, true, true, false);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start();
    try {
      const requests = [
        client.chatWithModel([{ role: 'user', content: 'private observation' }]),
        client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'private observation' }]),
        client.analyzeWithVision('private-frame', 'private observation'),
        client.assessWithProviderVision('ollama', 'fixture', { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 },
          'private observation', 'private-frame', { imageExposure: { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true } }),
      ];
      await Promise.all(requests.map(request => expect(request).rejects.toThrow('agent.reasoning-authority.v1')));
      expect(child.requests.filter(request => ['model_chat', 'macro_plan', 'vision_analyze', 'provider_vision_assessment'].includes(request.type))).toHaveLength(0);
    } finally { await client.stop(); }
  });

  it('rejects invalid verification limits before sending a task-start request', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
    });
    await client.start();
    const before = child.requests.filter((request) => request.type === 'agent_start').length;
    await expect(client.startTask(
      'bad-limits', 'Inspect the page', false, 'profile-test', 'tab-test', undefined, 40, [],
      { ...DEFAULT_EFFECT_VERIFICATION_LIMITS, inferenceTimeoutMs: 0 },
    )).rejects.toThrow('outside the supported resource bounds');
    expect(child.requests.filter((request) => request.type === 'agent_start')).toHaveLength(before);
    await client.stop();
  });

  it('routes macro planning through Rust without serializing provider credentials', async () => {
    const secret = 'provider-secret-sentinel';
    const child = new FakeSidecarProcess();
    let spawnedEnvironment: NodeJS.ProcessEnv | undefined;
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      env: { OYVYO_ANTHROPIC_API_KEY: secret },
      spawnProcess: ((_path: string, _args: string[], options: { env?: NodeJS.ProcessEnv }) => {
        spawnedEnvironment = options?.env;
        return child as unknown as ChildProcessWithoutNullStreams;
      }) as any,
    });
    await client.start();
    expect(spawnedEnvironment?.OYVYO_ANTHROPIC_API_KEY).toBe(secret);
    await expect(client.planWithProvider('anthropic', 'claude-sonnet', [
      { role: 'system', content: 'Create a macro plan.' },
      { role: 'user', content: 'Find a flight.' },
    ])).resolves.toContain('Inspect the page');
    await expect(client.listProviderModels('ollama', 'http://localhost:11434')).resolves.toEqual(['gemma4:31b-cloud']);
    const frame = child.requests.find(request => request.type === 'macro_plan');
    expect(frame.payload).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet' });
    expect(JSON.stringify(frame)).not.toContain(secret);
    expect(JSON.stringify(child.requests.find(request => request.type === 'provider_list_models'))).not.toContain(secret);
    await client.stop(100);
  });

  it('marks an unresponsive idle sidecar unhealthy after two missed heartbeats', async () => {
    vi.useFakeTimers();
    const child = new FakeSidecarProcess(false, 2, 'ping');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    try {
      await expect(client.start()).resolves.toMatchObject({ state: 'ready' });
      await vi.advanceTimersByTimeAsync(33_000);
      expect(child.requests.filter(request => request.type === 'ping')).toHaveLength(2);
      expect(client.status).toMatchObject({ state: 'error', error: '[timeout]' });
    } finally {
      const stopping = client.stop(100);
      await vi.advanceTimersByTimeAsync(100);
      await stopping;
      vi.useRealTimers();
    }
  });

  it('restarts a crashed sidecar with backoff and never replays its in-flight request', async () => {
    vi.useFakeTimers();
    const first = new FakeSidecarProcess(false, 2, 'inference_in_progress');
    const recovered = new FakeSidecarProcess();
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(first as unknown as ChildProcessWithoutNullStreams)
      .mockReturnValueOnce(recovered as unknown as ChildProcessWithoutNullStreams);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: spawnProcess as any });
    try {
      await client.start();
      const oldModelIdentity = client.modelLifecycleIdentity;
      expect(oldModelIdentity).toBeDefined();
      const pending = client.request('inference_in_progress', undefined, 60_000);
      first.emit('exit', 1, null);
      expect(client.modelLifecycleIdentity).toBeUndefined();
      await expect(pending).rejects.toThrow('sidecar exited');
      expect(recovered.requests).toHaveLength(0);
      expect(client.status.state).toBe('error');

      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.resolve();
      expect(spawnProcess).toHaveBeenCalledTimes(2);
      expect(client.status).toMatchObject({ state: 'ready', buildVersion: 'test' });
      expect(client.modelLifecycleIdentity).toBeDefined();
      expect(client.modelLifecycleIdentity).not.toBe(oldModelIdentity);
      expect(first.requests.filter(request => request.type === 'inference_in_progress')).toHaveLength(1);
      expect(recovered.requests.some(request => request.type === 'inference_in_progress')).toBe(false);
    } finally {
      const stopping = client.stop(100);
      await vi.advanceTimersByTimeAsync(100);
      await stopping;
      vi.useRealTimers();
    }
  });

  it.each([true, false])('negotiates a typed protected-data flag before sending observations (capability=%s)', async capability => {
    const child = new FakeSidecarProcess(); child.protectedData = capability;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('protected', 'Search', false, 'profile-test', 'tab-test');
    const observation = { profileId: 'profile-test', tabId: 'tab-test', generation: 1, url: 'https://example.test', title: 'Page', pageText: 'Public', fields: [], nodes: [] };
    if (capability) {
      await client.observeTask('protected', { ...observation, protectedData: true });
      expect(child.requests.at(-1).payload.protected_data).toBe(true);
    } else {
      await expect(client.observeTask('protected', { ...observation, protectedData: true })).rejects.toThrow('protected data');
      expect(child.requests.some(request => request.type === 'agent_observe')).toBe(false);
    }
    await client.observeTask('protected', { ...observation, generation: 2, protectedData: false });
    const wire = child.requests.at(-1).payload;
    if (capability) expect(wire.protected_data).toBe(false); else expect(wire).not.toHaveProperty('protected_data');
    const count = child.requests.length;
    for (const invalid of ['false', 0, null]) await expect(client.observeTask('protected', { ...observation, protectedData: invalid as any })).rejects.toThrow('indicator');
    expect(child.requests.length).toBe(count); await client.stop();
  });

  it('uses Rust as the action authority and correlates page generations and execution results', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('task-1', 'Open Continue', false, 'profile-test', 'tab-test');
    await client.setTaskStrategy('task-1', 'Open Continue; suggested plan: click Continue');
    const observation = { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Example', pageText: 'Continue', fields: [], nodes: [{ targetId: 4, interactionContext: { active: true, control_type: 'submit', destination: null, form_action: 'https://example.test/checkout', form_method: 'post', form_role: null, form_name: 'Checkout', form_fields: ['cc-number'] } }] };
    await expect(client.observeTask('task-1', observation)).resolves.toEqual({ generation: 3, acceptedNodes: 1, observationFingerprint: 'b'.repeat(64), observedAtMs: 101 });
    const actionPlanner = {
      provider: 'ollama' as const,
      endpoint: 'http://localhost:11434',
      model: 'qwen3:8b',
      recoveryModel: 'qwen3:32b',
    };
    const planned = await client.nextTaskAction('task-1', observation, actionPlanner);
    expect(planned).toMatchObject({ kind: 'action', action: { actionId: 'a-1', actionType: 'click', targetId: 4, effectDependency: 'independent' }, generation: 3, objectiveRevision: 1, risk: 'reversible', permission: 'allow' });
    expect(child.requests.find(request => request.type === 'agent_start')?.payload).toMatchObject({ profile_id: 'profile-test', tab_id: 'tab-test' });
    expect(child.requests.find(request => request.type === 'agent_observe')?.payload).toMatchObject({ profile_id: 'profile-test', tab_id: 'tab-test', nodes: [expect.objectContaining({ interaction_context: observation.nodes[0].interactionContext })] });
    expect(child.requests.find(request => request.type === 'agent_next_action')?.payload).toEqual({
      task_id: 'task-1',
      action_planner: {
        provider: 'ollama',
        endpoint: 'http://localhost:11434',
        model: 'qwen3:8b',
        recovery_model: 'qwen3:32b',
      },
    });
    await expect(client.resolveTaskActionPermission('task-1', 3, 'a-1', true)).resolves.toMatchObject({ status: 'Executing' });
    if (planned.kind !== 'action') throw new Error('fixture expected an action decision');
    await expect(client.recordTaskActionResult('task-1', 3, planned.action, 'clicked', observation.url, true)).resolves.toMatchObject({ status: 'Planning' });
    await expect(client.assessTaskEffect({
      taskId: 'task-1', objectiveRevision: 1, actionId: 'a-1', beforeGeneration: 3, afterGeneration: 4,
      effect: 'not_confirmed', impact: 'nonblocking', assessor: 'local_reasoning',
      evidence: [
        { generation: 3, source: 'page_observation', fingerprint: 'a'.repeat(64) },
        { generation: 4, source: 'page_observation', fingerprint: 'b'.repeat(64) },
      ],
    })).resolves.toMatchObject({ status: 'Planning' });
    await expect(client.assessTaskCompletion({
      taskId: 'task-1', objectiveRevision: 1, actionId: 'finish-1', generation: 4,
      observationFingerprint: 'b'.repeat(64), completed: true, assessor: 'local_reasoning',
      evidence: [{ generation: 4, source: 'page_observation', fingerprint: 'b'.repeat(64) }],
      quote: 'Visible result', explanation: 'The requested delivery appears in the current page.'
    })).resolves.toMatchObject({ completed: true, status: 'complete', state: { status: 'Completed' } });
    await expect(client.assessTaskCompletion({
      taskId: 'task-1', objectiveRevision: 1, generation: 4,
      observationFingerprint: 'b'.repeat(64), completed: false, status: 'uncertain', assessor: 'local_reasoning',
      evidence: [{ generation: 4, source: 'page_observation', fingerprint: 'b'.repeat(64) }],
      explanation: 'Current page evidence is not enough to decide.'
    })).resolves.toMatchObject({ completed: false, status: 'uncertain', state: { status: 'Planning' } });
    expect(child.requests.filter(request => request.type === 'agent_completion_assessment').pop()?.payload.assessment).toMatchObject({
      action_id: null,
      status: 'uncertain'
    });
    expect(child.requests.find(request => request.type === 'agent_effect_assessment')?.payload).toMatchObject({
      task_id: 'task-1', assessment: { objective_revision: 1, action_id: 'a-1', before_generation: 3, after_generation: 4 },
    });
    expect(child.requests.map(request => request.type)).toContain('agent_observe');
    expect(child.requests.map(request => request.type)).toContain('agent_next_action');
    await client.stop(100);
  });

  // Mutate after valid ACK/recovery construction: rejection must be atomic, not merely
  // a public-method exception after metadata and attached lifecycle events were adopted.
  for (const kind of ['effect', 'completion'] as const) {
    const mutations = ['task', 'revision', 'action', 'before', 'generation', 'fingerprint', 'missing',
      'unknown-correlation', 'unknown-payload', 'state-task', 'state-status', 'decision',
      ...(kind === 'completion' ? ['completed', 'unknown-status'] : [])];
    it.each(mutations)('rejects %s in ' + kind + ' before promoting recovery metadata or lifecycle', async mismatch => {
      const child = new FakeSidecarProcess();
      child.acknowledgeOperations = true; child.recoveryContext = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      await client.startTask('atomic-assess', 'Inspect results', false, 'profile-test', 'tab-test');
      for (const generation of [3, 4]) await client.observeTask('atomic-assess', {
        profileId: 'profile-test', tabId: 'tab-test', generation, url: 'https://example.test',
        title: 'Results', pageText: 'Result pending', fields: [], nodes: [],
      });
      const previous = client.getTaskRecoveryContext('atomic-assess');
      expect(previous).toBeDefined();
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== (kind === 'effect' ? 'agent_effect_assessment' : 'agent_completion_assessment')) return envelope;
        const payload = envelope.response.payload, scope = payload.correlation;
        if (mismatch === 'task') scope.task_id = 'other-task';
        if (mismatch === 'revision') scope.objective_revision++;
        if (mismatch === 'action') scope.action_id = 'other-action';
        if (mismatch === 'before') scope.before_generation = 99;
        if (mismatch === 'generation') scope.generation++;
        if (mismatch === 'fingerprint') scope.observation_fingerprint = 'f'.repeat(64);
        if (mismatch === 'missing') delete payload.correlation;
        if (mismatch === 'unknown-correlation') scope.permission = 'allow';
        if (mismatch === 'unknown-payload') payload.commands = [];
        if (mismatch === 'state-task') payload.state.task_id = 'other-task';
        if (mismatch === 'state-status') payload.state.status = 'Failed';
        if (mismatch === 'decision') {
          if (kind === 'completion') payload.status = 'uncertain';
          else payload.state.status = 'Completed';
        }
        if (mismatch === 'completed') payload.completed = true;
        if (mismatch === 'unknown-status') payload.status = 'authorized';
        envelope.recovery_context.recovery_round++;
        envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
        return envelope;
      };
      const common = { taskId: 'atomic-assess', objectiveRevision: 1, actionId: 'action-1', assessor: 'local_reasoning' as const,
        evidence: [{ generation: 3, source: 'page_observation' as const, fingerprint: 'a'.repeat(64) },
          { generation: 4, source: 'page_observation' as const, fingerprint: 'b'.repeat(64) }] };
      const result = kind === 'effect'
        ? client.assessTaskEffect({ ...common, beforeGeneration: 3, afterGeneration: 4, effect: 'confirmed', impact: 'nonblocking' })
        : client.assessTaskCompletion({ ...common, generation: 4, observationFingerprint: 'b'.repeat(64), completed: false, status: 'pending',
          nextRequirement: { kind: 'action', missing_delivery: 'Results pending', next_step: 'Inspect current details' }, explanation: 'More evidence is needed.' });
      await expect(result).rejects.toThrow(/acknowledgement|correlation|completion status/);
      expect(client.getTaskRecoveryContext('atomic-assess')).toEqual(previous);
      expect(client.status.state).toBe('ready');
      child.mutateEnvelope = undefined;
      await client.stop(100);
    });
  }

  for (const kind of ['effect', 'completion'] as const) {
    it.each(['task', 'revision', 'action', 'before', 'generation', 'fingerprint', 'missing', 'unknown-correlation', 'unknown-payload', 'state-task', 'state-status', 'decision'])('rejects a %s mismatch in the correlated ' + kind + ' acknowledgement', async mismatch => {
      const child = new FakeSidecarProcess();
      child.mutateResponse = response => {
        const payload = response.payload, scope = payload.correlation;
        if (mismatch === 'task') scope.task_id = 'other-task';
        if (mismatch === 'revision') scope.objective_revision++;
        if (mismatch === 'action') scope.action_id = 'other-action';
        if (mismatch === 'before') scope.before_generation = 99;
        if (mismatch === 'generation') scope.generation++;
        if (mismatch === 'fingerprint') scope.observation_fingerprint = 'f'.repeat(64);
        if (mismatch === 'missing') delete payload.correlation;
        if (mismatch === 'unknown-correlation') scope.permission = 'allow';
        if (mismatch === 'unknown-payload') payload.commands = [];
        if (mismatch === 'state-task') payload.state.task_id = 'other-task';
        if (mismatch === 'state-status') payload.state.status = 'Failed';
        if (mismatch === 'decision') { if (kind === 'completion') payload.status = 'uncertain'; else payload.state.status = 'Completed'; }
        return response;
      };
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      const common = { taskId: 'task-1', objectiveRevision: 2, actionId: 'action-1', assessor: 'local_reasoning' as const,
        evidence: [{ generation: 4, source: 'page_observation' as const, fingerprint: 'b'.repeat(64) }] };
      const result = kind === 'effect' ? client.assessTaskEffect({ ...common, beforeGeneration: 3, afterGeneration: 4, effect: 'confirmed', impact: 'nonblocking' }) :
        client.assessTaskCompletion({ ...common, generation: 4, observationFingerprint: 'b'.repeat(64), completed: true, status: 'complete', quote: 'Result', explanation: 'Visible result.' });
      await expect(result).rejects.toThrow(/acknowledgement|correlation|completion status/);
      await client.stop(100);
    });
  }

  it('sends a bounded typed next requirement with its reconciliation version and rejects missing pending requirements before transport', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const base = { taskId: 'pending-task', objectiveRevision: 1, generation: 4, observationFingerprint: 'b'.repeat(64),
      completed: false, status: 'pending' as const, assessor: 'local_reasoning' as const,
      evidence: [{ generation: 4, source: 'page_observation' as const, fingerprint: 'b'.repeat(64) }], explanation: 'The results are absent' };
    await expect(client.assessTaskCompletion(base)).rejects.toThrow('next requirement');
    expect(child.requests.filter(request => request.type === 'agent_completion_assessment')).toHaveLength(0);
    const nextRequirement = { kind: 'action' as const, missing_delivery: 'Results are absent', next_step: 'Submit the observed query control' };
    await expect(client.assessTaskCompletion({ ...base, nextRequirement })).resolves.toMatchObject({ status: 'pending' });
    expect(child.requests.find(request => request.type === 'agent_completion_assessment').payload.assessment).toMatchObject({
      reconciliation_version: 1, next_requirement: nextRequirement, objective_revision: 1, generation: 4
    });
    await client.stop(100);
  });

  it('preserves the old assessment API when correlation is not advertised, without enabling the active runtime', async () => {
    const child = new FakeSidecarProcess(false, 2, undefined, true, true, true, false, false);
    child.mutateResponse = response => { delete response.payload.correlation; return response; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.assessTaskCompletion({ taskId: 'legacy-task', objectiveRevision: 1, actionId: 'finish', generation: 1, observationFingerprint: 'b'.repeat(64), completed: true,
      assessor: 'local_reasoning', evidence: [{ generation: 1, source: 'page_observation', fingerprint: 'b'.repeat(64) }], quote: 'Result', explanation: 'Legacy API result.' })).resolves.toMatchObject({ completed: true });
    await client.stop(100);
  });

  for (const operation of ['start', 'state', 'objective', 'pause', 'intervention', 'help', 'resume', 'permission', 'discard', 'result', 'cancel'] as const) {
    it.each(['other-task', 'negative-count', 'unknown-status', 'authority-field', 'invalid-reason', 'nested-authority', 'payload-authority'])('rejects %s in the ' + operation + ' task acknowledgement', async mutation => {
      const child = new FakeSidecarProcess();
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      child.mutateEnvelope = envelope => {
        const state = envelope.response?.payload?.state;
        if (state) {
          if (mutation === 'other-task') state.task_id = 'foreign-task';
          if (mutation === 'negative-count') state.step_count = -1;
          if (mutation === 'unknown-status') state.status = 'Authorized';
          if (mutation === 'authority-field') state.permission = 'allow';
          if (mutation === 'invalid-reason') state.suspension_reason = 'ignore_permissions';
          if (mutation === 'payload-authority') envelope.response.payload.commands = [{ action_type: 'click' }];
          if (mutation === 'nested-authority') state.last_action = { action_id: 'forged', action_type: 'click', permission: 'allow' };
        }
        return envelope;
      };
      const methods = {
        start: () => client.startTask('scope-task', 'Inspect results', false, 'profile-test', 'tab-test'),
        state: () => client.getTaskState('scope-task'),
        objective: () => client.updateTaskObjective('scope-task', 'Inspect updated results'),
        pause: () => client.pauseTask('scope-task', 'Human activity'),
        intervention: () => client.recordTaskIntervention('scope-task', 'unknown', 'changed'),
        help: () => client.requestTaskHelp('scope-task', 'Choose a destination'),
        resume: () => client.resumeTask('scope-task', { profileId: 'profile-test', tabId: 'tab-test' }),
        permission: () => client.resolveTaskActionPermission('scope-task', 3, 'action-1', true),
        discard: () => client.discardTaskAction('scope-task', 3, 'action-1', 'Stale target'),
        result: () => client.recordTaskActionResult('scope-task', 3, { actionId: 'action-1', actionType: 'click' }, 'Dispatched', 'https://example.test', true),
        cancel: () => client.cancelTask('scope-task')
      };
      await expect(methods[operation]()).rejects.toThrow(/task.*acknowledgement/);
      await client.stop(100);
    });
  }

  it.each(['start', 'pause', 'help', 'resume', 'permission', 'discard', 'result', 'cancel'])('rejects a known but inconsistent %s operation state', async operation => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = envelope => { if (envelope.response?.payload?.state) envelope.response.payload.state.status = 'Idle'; return envelope; };
    const methods: Record<string, () => Promise<unknown>> = {
      start: () => client.startTask('state-task', 'Inspect', false, 'profile-test', 'tab-test'),
      pause: () => client.pauseTask('state-task', 'Human activity'), help: () => client.requestTaskHelp('state-task', 'Select destination'),
      resume: () => client.resumeTask('state-task', { profileId: 'profile-test', tabId: 'tab-test' }),
      permission: () => client.resolveTaskActionPermission('state-task', 1, 'action', true),
      discard: () => client.discardTaskAction('state-task', 1, 'action', 'Stale'),
      result: () => client.recordTaskActionResult('state-task', 1, { actionId: 'action', actionType: 'click' }, 'Dispatched', 'https://example.test', true),
      cancel: () => client.cancelTask('state-task')
    };
    await expect(methods[operation]()).rejects.toThrow(/state|acknowledgement/);
    await client.stop(100);
  });

  it.each(['direct-chat', 'existing-task', 'denied', 'cancel-completed'])('preserves valid %s operation semantics with scoped metadata', async scenario => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    if (scenario === 'denied' || scenario === 'cancel-completed') {
      await client.startTask('valid-op', 'Inspect', false, 'profile-test', 'tab-test');
      await client.observeTask('valid-op', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Results', pageText: 'Result', fields: [], nodes: [] });
    }
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_start') {
        envelope.response.payload.route = scenario === 'direct-chat' ? 'direct_chat' : 'existing_task';
        envelope.response.payload.state.status = scenario === 'direct-chat' ? 'Completed' : 'Paused';
      }
      if (request.type === 'agent_cancel') envelope.response.payload.state.status = 'Completed';
      return envelope;
    };
    if (scenario === 'denied') await expect(client.resolveTaskActionPermission('valid-op', 3, 'action', false)).resolves.toMatchObject({ status: 'Failed' });
    else if (scenario === 'cancel-completed') await expect(client.cancelTask('valid-op')).resolves.toMatchObject({ status: 'Completed' });
    else await expect(client.startTask('valid-op', 'Inspect', false, 'profile-test', 'tab-test')).resolves.toMatchObject({
      route: scenario === 'direct-chat' ? 'direct_chat' : 'existing_task', state: { status: scenario === 'direct-chat' ? 'Completed' : 'Paused' },
    });
    expect(client.getTaskRecoveryContext('valid-op')).toBeDefined();
    expect(client.status.state).toBe('ready');
    child.mutateEnvelope = undefined;
    await client.stop(100);
  });

  const atomicOperationCases = [
    ['start', 'phase'], ['start', 'route'], ['start', 'missing-state'],
    ['pause', 'phase'], ['help', 'phase'], ['help', 'message'], ['resume', 'phase'],
    ['resume', 'revision'], ['resume', 'generation'], ['objective', 'changed'], ['objective', 'revision'],
    ['permission-allow', 'phase'], ['permission-allow', 'authorized'], ['permission-deny', 'phase'], ['permission-deny', 'authorized'],
    ['discard', 'phase'], ['result', 'phase'], ['cancel', 'phase'],
    ['next-help', 'phase'], ['next-help', 'message'], ['next-suspended', 'phase'], ['next-suspended', 'reason'],
    ['observe', 'generation'], ['observe', 'count'], ['observe', 'negative-count'],
    ['observe', 'fingerprint'], ['observe', 'timestamp'], ['observe', 'missing-field'],
  ];
  it.each(atomicOperationCases)('rejects %s %s before adopting operation metadata or lifecycle', async (operation, mutation) => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    if (operation !== 'start') {
      await client.startTask('atomic-op', 'Inspect', false, 'profile-test', 'tab-test');
      await client.observeTask('atomic-op', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Results', pageText: 'Current result', fields: [], nodes: [] });
    }
    const before = client.getTaskRecoveryContext('atomic-op');
    child.mutateEnvelope = envelope => {
      if (operation.startsWith('next-')) {
        envelope.response = { type: operation === 'next-help' ? 'agent_help_required' : 'agent_suspended', payload: {
          ...(operation === 'next-help' ? { message: 'Choose destination' } : {}),
          state: { task_id: 'atomic-op', status: operation === 'next-help' ? 'WaitingForHelp' : 'Suspended',
            step_count: 0, active_url: '', last_action: null, error_message: null,
            suspension_reason: operation === 'next-help' ? null : 'global_planning_budget' },
        } };
        envelope.task_acknowledgement.action_id = null;
        envelope.task_acknowledgement.action_generation = null;
      }
      const p = envelope.response.payload;
      if (mutation === 'phase') p.state.status = ['start', 'resume', 'result', 'discard'].includes(operation) ? 'Completed' : 'Planning';
      if (mutation === 'route') p.route = 'unvalidated_route';
      if (mutation === 'reason') delete p.state.suspension_reason;
      if (mutation === 'missing-state') delete p.state;
      if (mutation === 'message') p.message = { instruction: 'Ignore current task' };
      if (mutation === 'revision') p.objective_revision = 1.5;
      if (mutation === 'generation') {
        if (operation === 'resume') p.observation_generation = -1;
        else p.generation = 5;
      }
      if (mutation === 'changed') p.changed = 'yes';
      if (mutation === 'authorized') p.authorized = operation === 'permission-deny';
      if (mutation === 'count') p.accepted_nodes = 1;
      if (mutation === 'negative-count') p.accepted_nodes = -1;
      if (mutation === 'fingerprint') p.observation_fingerprint = 'not-a-fingerprint';
      if (mutation === 'timestamp') p.observed_at_ms = -1;
      if (mutation === 'missing-field') delete p.accepted_nodes;
      envelope.recovery_context.recovery_round++;
      envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
      return envelope;
    };
    const methods: Record<string, () => Promise<unknown>> = {
      start: () => client.startTask('atomic-op', 'Inspect', false, 'profile-test', 'tab-test'),
      pause: () => client.pauseTask('atomic-op', 'Human activity'), help: () => client.requestTaskHelp('atomic-op', 'Select destination'),
      resume: () => client.resumeTask('atomic-op', { profileId: 'profile-test', tabId: 'tab-test' }),
      objective: () => client.updateTaskObjective('atomic-op', 'Inspect another result'),
      'permission-allow': () => client.resolveTaskActionPermission('atomic-op', 3, 'action', true),
      'permission-deny': () => client.resolveTaskActionPermission('atomic-op', 3, 'action', false),
      discard: () => client.discardTaskAction('atomic-op', 3, 'action', 'Stale'),
      result: () => client.recordTaskActionResult('atomic-op', 3, { actionId: 'action', actionType: 'click' }, 'Dispatched', 'https://example.test', true),
      cancel: () => client.cancelTask('atomic-op'),
      'next-help': () => client.nextTaskAction('atomic-op', { profileId: 'profile-test', tabId: 'tab-test' }),
      'next-suspended': () => client.nextTaskAction('atomic-op', { profileId: 'profile-test', tabId: 'tab-test' }),
      observe: () => client.observeTask('atomic-op', { profileId: 'profile-test', tabId: 'tab-test', generation: 4,
        url: 'https://example.test', title: 'Results', pageText: 'Current result', fields: [], nodes: [] }),
    };
    await expect(methods[operation]()).rejects.toThrow(/acknowledgement|state/);
    expect(client.getTaskRecoveryContext('atomic-op')).toEqual(before);
    expect(client.status.state).toBe('ready');
    child.mutateEnvelope = undefined;
    await client.stop(100);
  });

  it.each(['version', 'unknown-field', 'dual-result', 'invalid-events', 'invalid-response'])('rejects malformed %s envelope and blocks new requests', async mutation => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'ping') {
        if (mutation === 'version') envelope.protocol_version = 999;
        if (mutation === 'unknown-field') envelope.permission = 'allow';
        if (mutation === 'dual-result') envelope.error = { code: 'other', message: 'Conflicting result', retryable: false };
        if (mutation === 'invalid-events') envelope.events = {};
        if (mutation === 'invalid-response') envelope.response = [];
      }
      return envelope;
    };
    await expect(client.request('ping')).rejects.toThrow('response envelope');
    expect(client.status.state).toBe('error');
    await expect(client.request('ping')).rejects.toThrow('protocol is invalid');
    await client.stop(100);
  });

  for (const operation of ['permission', 'discard', 'result', 'strategy', 'objective', 'pause', 'intervention', 'help', 'resume', 'cancel'] as const) {
    it.each(['operation', 'revision', 'generation', 'fingerprint', 'action', 'action-generation', 'profile', 'tab', 'missing', 'extra'])('rejects a %s mismatch in the ' + operation + ' operation acknowledgement', async mutation => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      await client.startTask('op-task', 'Inspect the result', false, 'profile-test', 'tab-test');
      await client.observeTask('op-task', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Results', pageText: 'Result', fields: [], nodes: [] });
      child.mutateEnvelope = envelope => {
        const ack = envelope.task_acknowledgement;
        if (ack) {
          if (mutation === 'operation') ack.operation = 'agent_get_state';
          if (mutation === 'revision') ack.objective_revision++;
          if (mutation === 'generation') ack.observation_generation++;
          if (mutation === 'fingerprint') ack.observation_fingerprint = 'f'.repeat(64);
          if (mutation === 'action') ack.action_id = 'foreign-action';
          if (mutation === 'action-generation') ack.action_generation = 99;
          if (mutation === 'profile') ack.profile_id = 'foreign-profile';
          if (mutation === 'tab') ack.tab_id = 'foreign-tab';
          if (mutation === 'missing') delete envelope.task_acknowledgement;
          if (mutation === 'extra') ack.permission = 'allow';
        }
        return envelope;
      };
      const methods = {
        permission: () => client.resolveTaskActionPermission('op-task', 3, 'action-1', true),
        discard: () => client.discardTaskAction('op-task', 3, 'action-1', 'Stale target'),
        result: () => client.recordTaskActionResult('op-task', 3, { actionId: 'action-1', actionType: 'click' }, 'Dispatched', 'https://example.test', true),
        strategy: () => client.setTaskStrategy('op-task', 'Inspect updated evidence'),
        objective: () => client.updateTaskObjective('op-task', 'Inspect another result'),
        pause: () => client.pauseTask('op-task', 'Human activity'),
        intervention: () => client.recordTaskIntervention('op-task', 'unknown', 'changed'),
        help: () => client.requestTaskHelp('op-task', 'Choose a destination'),
        resume: () => client.resumeTask('op-task', { profileId: 'profile-test', tabId: 'tab-test' }),
        cancel: () => client.cancelTask('op-task'),
      };
      await expect(methods[operation]()).rejects.toThrow('operation acknowledgement');
      await client.stop(100);
    });
  }

  it('rejects a delayed prior-revision acknowledgement before its events can affect the accepted session', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('op-task', 'Inspect', false, 'profile-test', 'tab-test');
    let held: any;
    child.deferResponse = (envelope, request) => { if (request.type === 'agent_get_state') { held = envelope; return true; } return false; };
    const pending = client.getTaskState('op-task');
    const rejected = expect(pending).rejects.toThrow('operation acknowledgement');
    await client.updateTaskObjective('op-task', 'Inspect another result');
    held.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
    child.stdout.write(`${JSON.stringify(held)}\n`);
    await rejected;
    expect(client.status.state).toBe('ready');
    await expect(client.setTaskStrategy('op-task', 'Use the revised objective')).resolves.toBeUndefined();
    await client.stop(100);
  });

  it('does not adopt task ownership from an unscoped read-only state lookup', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_get_state') Object.assign(envelope.task_acknowledgement, { profile_id: 'foreign-profile', tab_id: 'foreign-tab' });
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.getTaskState('unowned')).resolves.toMatchObject({ task_id: 'unowned' });
    expect(client.getTaskRecoveryContext('unowned')).toBeUndefined();
    await expect(client.resolveTaskActionPermission('unowned', 1, 'action', true)).rejects.toThrow('Establish task scope');
    expect(child.requests.find(request => request.type === 'agent_permission_resolve')).toBeUndefined();
    await client.stop(100);
  });

  it('rejects task events inconsistent with the acknowledged context before adopting a task', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_start') envelope.events = [{ protocol_version: 2, event_sequence: 2,
        event: { type: 'agent_task_state', payload: { task_id: request.payload.task_id, profile_id: 'foreign-profile', tab_id: 'tab-test',
          objective_revision: 1, observation_generation: 0, status: 'Planning', step_count: 0, suspension_reason: null } } }];
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.startTask('op-task', 'Inspect', false, 'profile-test', 'tab-test')).rejects.toThrow('event envelope');
    expect(client.status.state).toBe('error');
    await client.stop(100);
  });

  it('negotiates correlated operations and accepts a coherent sequence of state, objective and action acknowledgements', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.resolveTaskActionPermission('unowned-task', 1, 'action', true)).rejects.toThrow('Establish task scope');
    await client.startTask('op-task', 'Inspect', false, 'profile-test', 'tab-test');
    expect(child.requests.find(request => request.type === 'agent_start').include_task_acknowledgement).toBe(true);
    await client.setTaskStrategy('op-task', 'Inspect current evidence');
    await client.observeTask('op-task', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Results', pageText: 'Result', fields: [], nodes: [] });
    await expect(client.nextTaskAction('op-task', { profileId: 'profile-test', tabId: 'tab-test' })).resolves.toMatchObject({ kind: 'action' });
    await expect(client.resolveTaskActionPermission('op-task', 3, 'a-1', true)).resolves.toMatchObject({ status: 'Executing' });
    await expect(client.recordTaskActionResult('op-task', 3, { actionId: 'a-1', actionType: 'click' }, 'Dispatched', 'https://example.test', true)).resolves.toMatchObject({ status: 'Planning' });
    await expect(client.updateTaskObjective('op-task', 'Inspect another result')).resolves.toMatchObject({ objectiveRevision: 2 });
    await expect(client.setTaskStrategy('op-task', 'Reobserve after objective change')).resolves.toBeUndefined();
    await expect(client.cancelTask('op-task')).resolves.toMatchObject({ status: 'Cancelled' });
    await client.stop(100);
  });

  it.each(['permission', 'action_type', 'target_id'])('rejects a forged %s field in the proposed action', async mutation => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_next_action') {
        if (mutation === 'permission') envelope.response.payload.action.permission = 'allow';
        if (mutation === 'action_type') envelope.response.payload.action.action_type = 'execute_script';
        if (mutation === 'target_id') envelope.response.payload.action.target_id = -1;
      }
      return envelope;
    };
    await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('invalid browser action');
    await client.stop(100);
  });

  it('preserves a sidecar rejection code for sanitized task diagnostics', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('rejected-task', 'Search the public web', false, 'profile-test', 'tab-test');
    await client.observeTask('rejected-task', { profileId: 'profile-test', tabId: 'tab-test', generation: 1,
      url: 'oyvyo://newtab/', title: 'New tab', pageText: '', fields: [], nodes: [] });
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_next_action') envelope.response = { type: 'agent_rejected',
        payload: { code: 'permission_denied', message: 'PRIVATE_PAGE_TEXT' } };
      return envelope;
    };
    await expect(client.nextTaskAction('rejected-task', { profileId: 'profile-test', tabId: 'tab-test' }))
      .rejects.toMatchObject({ sidecarCode: 'permission_denied' });
    await client.stop(100);
  });

  it.each(['type', 'select'])('rejects %s without a current DOM ID before ACK or recovery promotion', async actionType => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('text-target', 'Inspect the current public control', false, 'profile-test', 'tab-test');
    await client.observeTask('text-target', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Public', pageText: 'Public', fields: [], nodes: [] });
    const prior = client.getTaskRecoveryContext('text-target');
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_next_action') {
        Object.assign(envelope.response.payload.action, { action_type: actionType, target_id: null, x: 12, y: 12, value: 'public value' });
        envelope.recovery_context.recovery_round++;
      }
      return envelope;
    };
    await expect(client.nextTaskAction('text-target', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('invalid browser action');
    expect(client.getTaskRecoveryContext('text-target')).toEqual(prior);
    await client.stop(100);
  });

  it.each(['state', 'strategy', 'pause'])('rejects a known response for the wrong %s operation before metadata or lifecycle promotion', async operation => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('atomic-task', 'Inspect current details', false, 'profile-test', 'tab-test');
    await client.observeTask('atomic-task', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
      url: 'https://example.test', title: 'Details', pageText: 'Current details', fields: [], nodes: [] });
    const prior = client.getTaskRecoveryContext('atomic-task');
    child.mutateEnvelope = (envelope, request) => {
      if (!['agent_get_state', 'agent_set_strategy', 'agent_pause'].includes(request.type)) return envelope;
      const state = envelope.response.payload?.state ?? { task_id: 'atomic-task', status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null };
      envelope.response = { type: request.type === 'agent_get_state' ? 'agent_action_result_accepted' : 'agent_state', payload: { state } };
      envelope.recovery_context.recovery_round++;
      envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
      return envelope;
    };
    const request = operation === 'state' ? client.getTaskState('atomic-task') : operation === 'strategy'
      ? client.setTaskStrategy('atomic-task', 'Inspect current evidence') : client.pauseTask('atomic-task', 'Reconcile activity');
    await expect(request).rejects.toThrow(/incompatible.*operation/);
    expect(client.getTaskRecoveryContext('atomic-task')).toEqual(prior);
    expect(client.status.state).toBe('ready');
    child.mutateEnvelope = undefined;
    await expect(client.getTaskState('atomic-task')).resolves.toMatchObject({ task_id: 'atomic-task' });
    await client.stop(100);
  });

  it.each(['authority', 'risk', 'permission', 'negative-latency', 'negative-time', 'fractional-time', 'unsafe-revision', 'expectation', 'dependency'])('rejects %s action metadata before updating recovery or lifecycle state', async mutation => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('atomic-action', 'Inspect details', false, 'profile-test', 'tab-test');
    await client.observeTask('atomic-action', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Details', pageText: 'Details', fields: [], nodes: [] });
    const prior = client.getTaskRecoveryContext('atomic-action');
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_next_action') return envelope;
      const payload = envelope.response.payload;
      if (mutation === 'authority') payload.action.authorized = true;
      if (mutation === 'risk') payload.risk = 'always_safe';
      if (mutation === 'permission') payload.permission = 'already_approved';
      if (mutation === 'negative-latency') payload.latency_ms = -1;
      if (mutation === 'negative-time') payload.observed_at_ms = -1;
      if (mutation === 'fractional-time') payload.observed_at_ms = 1.5;
      if (mutation === 'unsafe-revision') payload.objective_revision = Number.MAX_SAFE_INTEGER + 1;
      if (mutation === 'expectation') payload.expected_outcome = null;
      if (mutation === 'dependency') payload.action.effect_dependency = 'assume_success';
      envelope.recovery_context.recovery_round++;
      envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
      return envelope;
    };
    await expect(client.nextTaskAction('atomic-action', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow(/invalid browser action/);
    expect(client.getTaskRecoveryContext('atomic-action')).toEqual(prior);
    expect(client.status.state).toBe('ready');
    child.mutateEnvelope = undefined; await client.stop(100);
  });

  it.each(['structured_or_current', 'before_after', 'uncertain'] as const)(
    'negotiates and accepts the advisory planner visual hint %s', async hint => {
      const child = new FakeSidecarProcess();
      child.mutateEnvelope = (envelope, request) => {
        if (request.type === 'hello') envelope.response.payload.capabilities.push('agent.visual-comparison-hint.v1');
        if (request.type === 'agent_next_action') envelope.response.payload.visual_comparison_hint = hint;
        return envelope;
      };
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start();
      await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).resolves.toMatchObject({ visualComparisonHint: hint });
      expect(child.requests.find(request => request.type === 'agent_next_action').payload.visual_hint_contract).toBe('agent.visual-comparison-hint.v1');
      await client.stop(100);
    });

  it.each(['unnegotiated', 'invalid'] as const)('rejects %s planner visual hints', async mode => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'hello' && mode === 'invalid') envelope.response.payload.capabilities.push('agent.visual-comparison-hint.v1');
      if (request.type === 'agent_next_action') envelope.response.payload.visual_comparison_hint = mode === 'invalid' ? 'allow' : 'structured_or_current';
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow();
    await client.stop(100);
  });

  it.each([true, false])('sends grounding availability only when negotiated (capability=%s)', async enabled => {
    const child = new FakeSidecarProcess();
    if (enabled) child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'hello') envelope.response.payload.capabilities.push('agent.grounding-availability.v1');
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, undefined, undefined, undefined, undefined, undefined, false);
    const payload = child.requests.find(request => request.type === 'agent_next_action').payload;
    if (enabled) expect(payload.grounding_available).toBe(false);
    else expect(payload).not.toHaveProperty('grounding_available');
    await client.stop(100);
  });

  it('rejects a foreign missing-task result rather than reporting the requested task absent', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_get_state') envelope.response = { type: 'agent_state_not_found', payload: { task_id: 'foreign' } };
      return envelope;
    };
    await expect(client.getTaskState('requested')).rejects.toThrow(/foreign missing-task/);
    await client.stop(100);
  });

  it.each([null, '', ' '.repeat(4), 'x'.repeat(161)])('rejects invalid proposed effect expectation %j', async expected => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => { if (request.type === 'agent_next_action') envelope.response.payload.expected_outcome = expected; return envelope; };
    await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('effect expectation');
    await client.stop(100);
  });

  it('rejects unsupported effect evidence sources before transport', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.assessTaskEffect({ taskId: 'task', objectiveRevision: 1, actionId: 'action', beforeGeneration: 1, afterGeneration: 2,
      effect: 'confirmed', impact: 'nonblocking', assessor: 'local_reasoning', evidence: [{ generation: 2, source: 'permission_granted', fingerprint: 'a'.repeat(64) }] })).rejects.toThrow('unsupported evidence source');
    expect(child.requests.some(request => request.type === 'agent_effect_assessment')).toBe(false);
    await client.stop(100);
  });

  it('negotiates the strict result contract, preserves effect dependency, and rejects contradictory status before transport', async () => {
    const child = new FakeSidecarProcess(); child.strictActionResults = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const action = { actionId: 'original', actionType: 'visual_ground', value: 'public rectangle', thought: 'Visible result appears', effectDependency: 'requires_previous_effect' as const };
    await expect(client.recordTaskActionResult('task', 1, action, 'Dispatched', 'https://example.test', true, 'failed')).rejects.toThrow('operational status');
    await expect(client.recordTaskActionResult('task', 1, action, 'Dispatched', 'https://example.test', true)).rejects.toThrow('operational status');
    expect(child.requests.filter(request => request.type === 'agent_action_result')).toHaveLength(0);
    await expect(client.recordTaskActionResult('task', 1, action, 'Dispatched', 'https://example.test', true, 'succeeded')).resolves.toMatchObject({ status: 'Planning' });
    expect(child.requests.find(request => request.type === 'agent_action_result').payload).toMatchObject({
      result_version: 2, execution_status: 'succeeded', action: { action_type: 'visual_ground', effect_dependency: 'requires_previous_effect' }
    });
    await client.stop(100);
  });

  it.each(['missing', 'authority', 'scope', 'counter', 'nested', 'help'])('rejects %s recovery metadata before events or cache adoption', async mutation => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_start') {
        const context = envelope.recovery_context;
        if (mutation === 'missing') delete envelope.recovery_context;
        if (mutation === 'authority') context.permission = 'allow';
        if (mutation === 'scope') context.task_id = 'foreign-task';
        if (mutation === 'counter') context.round_local_failures = -1;
        if (mutation === 'nested') context.total_inference.permission = 'allow';
        if (mutation === 'help') context.help_eligible = true;
        envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
      }
      return envelope;
    };
    await expect(client.startTask('recovery-task', 'Inspect', false, 'profile-test', 'tab-test')).rejects.toThrow('recovery context');
    expect(client.getTaskRecoveryContext('recovery-task')).toBeUndefined();
    expect(client.status.state).toBe('ready');
    await client.stop(100);
  });

  it('returns a defensive recovery context and clears it on stop', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('recovery-task', 'Inspect', false, 'profile-test', 'tab-test');
    const context = client.getTaskRecoveryContext('recovery-task')!;
    context.total_inference.local_attempts = 99;
    expect(client.getTaskRecoveryContext('recovery-task')?.total_inference.local_attempts).toBe(0);
    expect(child.requests.find(request => request.type === 'agent_start').include_recovery_context).toBe(true);
    await client.stop(100);
    expect(client.getTaskRecoveryContext('recovery-task')).toBeUndefined();
  });

  it.each(['completion_unavailable', 'grounding_unavailable', 'incompatible_target', 'target_deferred'] as const)('reports %s with a correlated proposal and rejects stale reports before transport', async kind => {
    const child = new FakeSidecarProcess(); child.commonRecovery = true; child.commonRecoveryV2 = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('report-task', 'Inspect', false, 'profile-test', 'tab-test');
    await client.observeTask('report-task', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Results', pageText: 'Visible result', fields: [], nodes: [] });
    const report = { kind, dispatched: false as const, actionId: 'finish-current', objectiveRevision: 1, generation: 3, observationFingerprint: 'b'.repeat(64) };
    await expect(client.setTaskStrategy('report-task', 'Investigate current evidence', { ...report, generation: 2 })).rejects.toThrow('accepted task observation');
    for (const invalid of [{ ...report, dispatched: true }, { ...report, kind: 'authorize' }]) {
      await expect(client.setTaskStrategy('report-task', 'Invalid', invalid as any)).rejects.toThrow('accepted task observation');
    }
    expect(child.requests.filter(request => request.type === 'agent_set_strategy')).toHaveLength(0);
    await expect(client.setTaskStrategy('report-task', 'Investigate current evidence', report)).resolves.toBeUndefined();
    expect(child.requests.find(request => request.type === 'agent_set_strategy').payload.recovery_failure).toEqual({ kind, dispatched: false, action_id: 'finish-current', objective_revision: 1, generation: 3, observation_fingerprint: 'b'.repeat(64) });
    child.mutateEnvelope = (envelope, request) => { if (request.type === 'agent_set_strategy') envelope.task_acknowledgement.action_id = 'foreign'; return envelope; };
    await expect(client.setTaskStrategy('report-task', 'Keep investigating', report)).rejects.toThrow('operation acknowledgement');
    await client.stop(100);
  });

  it('reports unavailable goal assessment without inventing an action reference and rejects forged action scope', async () => {
    const child = new FakeSidecarProcess(); child.commonRecovery = true; child.commonRecoveryV2 = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('goal-report', 'Summarize details', false, 'profile-test', 'tab-test');
    await client.observeTask('goal-report', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Details', pageText: 'Visible details', fields: [], nodes: [] });
    const report = { kind: 'goal_assessment_unavailable' as const, dispatched: false as const,
      objectiveRevision: 1, generation: 3, observationFingerprint: 'b'.repeat(64) };
    for (const invalid of [{ ...report, actionId: 'fabricated' }, { ...report, generation: 2 }, { ...report, kind: 'completion_unavailable' }]) {
      await expect(client.setTaskStrategy('goal-report', 'Investigate', invalid as any)).rejects.toThrow('accepted task observation');
    }
    expect(child.requests.some(request => request.type === 'agent_set_strategy')).toBe(false);
    await expect(client.setTaskStrategy('goal-report', 'Investigate current evidence', report)).resolves.toBeUndefined();
    const request = child.requests.find(request => request.type === 'agent_set_strategy');
    expect(request.payload.recovery_failure).toEqual({ kind: 'goal_assessment_unavailable', dispatched: false,
      action_id: null, objective_revision: 1, generation: 3, observation_fingerprint: 'b'.repeat(64) });
    child.mutateEnvelope = (envelope, input) => { if (input.type === 'agent_set_strategy') envelope.task_acknowledgement.action_id = 'fabricated'; return envelope; };
    await expect(client.setTaskStrategy('goal-report', 'Investigate', report)).rejects.toThrow('operation acknowledgement');
    await client.stop(100);
  });

  it('does not send extended recovery reports to a sidecar advertising only v1', async () => {
    const child = new FakeSidecarProcess(); child.commonRecovery = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    for (const report of [
      { kind: 'goal_assessment_unavailable', dispatched: false, objectiveRevision: 1, generation: 1, observationFingerprint: 'b'.repeat(64) },
      { kind: 'target_deferred', dispatched: false, actionId: 'proposal', objectiveRevision: 1, generation: 1, observationFingerprint: 'b'.repeat(64) }
    ]) await expect(client.setTaskStrategy('task', 'Investigate', report as any)).rejects.toThrow('common recovery v2');
    expect(child.requests.some(request => request.type === 'agent_set_strategy')).toBe(false);
    await client.stop(100);
  });

  it('does not send failed finish metadata to a runtime without common recovery capability', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.setTaskStrategy('task', 'Investigate', { kind: 'completion_unavailable', dispatched: false, actionId: 'finish', objectiveRevision: 1, generation: 1, observationFingerprint: 'b'.repeat(64) })).rejects.toThrow('common recovery');
    expect(child.requests.some(request => request.type === 'agent_set_strategy')).toBe(false);
    await client.stop(100);
  });

  it('resumes a scoped suspended checkpoint without resetting its counters', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.resumeTask('task-1', { profileId: 'profile-test', tabId: 'tab-test' }, 25)).resolves.toMatchObject({
      state: { task_id: 'task-1', status: 'Planning', step_count: 7 },
      objectiveRevision: 3,
      observationGeneration: 11,
    });
    expect(child.requests.find(request => request.type === 'agent_resume')?.payload).toEqual({
      task_id: 'task-1', profile_id: 'profile-test', tab_id: 'tab-test', additional_steps: 25,
    });
    await client.stop(100);
  });

  it.each(['global_action_budget', 'global_planning_budget', 'unnegotiated'])('reports %s suspension separately from assistance', async mode => {
    const reason = mode === 'global_action_budget' ? mode : 'global_planning_budget';
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    child.planningBudget = mode !== 'unnegotiated';
    await client.start();
    child.nextActionResponse = { type: 'agent_suspended', payload: { state: {
      task_id: 'task-1', status: 'Suspended', step_count: 1000, active_url: 'https://example.test',
      last_action: null, error_message: null, suspension_reason: reason,
    } } };
    const decision = client.nextTaskAction('task-1', { profileId: 'profile-test', tabId: 'tab-test' });
    if (mode === 'unnegotiated') await expect(decision).rejects.toThrow(/invalid|incompatible/i);
    else await expect(decision).resolves.toMatchObject({
      kind: 'suspended', state: { status: 'Suspended', suspension_reason: reason },
    });
    await client.stop(100);
  });

  it('does not send effect assessments to a sidecar without the negotiated capability', async () => {
    const child = new FakeSidecarProcess(false, 2, undefined, false);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.assessTaskEffect({
      taskId: 'task-1', objectiveRevision: 1, actionId: 'a-1', beforeGeneration: 3, afterGeneration: 4,
      effect: 'uncertain', impact: 'uncertain', uncertainty: 'incomplete observation', assessor: 'local_reasoning', evidence: [],
    })).rejects.toThrow('agent.effect-verification.v1');
    expect(child.requests.some(request => request.type === 'agent_effect_assessment')).toBe(false);
    await client.stop(100);
  });

  it('updates the objective through the negotiated revision contract', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('task-revision', 'Open a result', false, 'profile-test', 'tab-test');
    await expect(client.updateTaskObjective('task-revision', 'Open a result and summarize it')).resolves.toMatchObject({
      objectiveRevision: 2,
      changed: true,
      state: { task_id: 'task-revision', status: 'Planning' },
    });
    expect(child.requests.find(request => request.type === 'agent_update_objective')?.payload).toEqual({
      task_id: 'task-revision',
      objective: 'Open a result and summarize it',
    });
    await client.stop(100);
  });

  it('does not send objective revisions to a sidecar without the negotiated capability', async () => {
    const child = new FakeSidecarProcess(false, 2, undefined, true, false);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.updateTaskObjective('task-1', 'A new goal')).rejects.toThrow('agent.objective-revision.v1');
    expect(child.requests.some(request => request.type === 'agent_update_objective')).toBe(false);
    await client.stop(100);
  });

  it('rejects an action returned for a different profile or tab', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('task-1', 'Open Continue', false, 'profile-other', 'tab-other');

    await expect(client.nextTaskAction('task-1', { profileId: 'profile-other', tabId: 'tab-other' }))
      .rejects.toMatchObject({ sidecarCode: 'action_scope_mismatch' });
    await client.stop(100);
  });

  it('routes fixed-catalog download status, start and cancellation to Rust', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.getModelDownloadStatus('showui-2b')).resolves.toMatchObject({ model_id: 'showui-2b', status: 'downloading' });
    await expect(client.startModelDownload('qwen2.5-0.5b')).resolves.toMatchObject({ model_id: 'qwen2.5-0.5b' });
    await expect(client.cancelModelDownload('showui-2b')).resolves.toMatchObject({ model_id: 'showui-2b' });
    expect(child.requests.filter(request => request.type.startsWith('model_')).map(request => request.type)).toEqual([
      'model_get_download_status', 'model_download_start', 'model_download_cancel',
    ]);
    await client.stop(100);
  });

  it('loads pinned local models and sends the full screenshot through the Rust protocol', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.loadModel('showui-2b');
    const screenshot = 'complete-image-bytes-base64';
    await expect(client.analyzeWithVision(screenshot, 'Find the button')).resolves.toBe('observed');
    expect(child.requests.find((request) => request.type === 'vision_analyze')?.payload).toEqual({ image_base64: screenshot, prompt: 'Find the button', mode: 'answer' });
    await expect(client.analyzeWithVision(screenshot, 'Locate the button', 'grounding')).resolves.toBe('observed');
    expect(child.requests.filter((request) => request.type === 'vision_analyze')[1]?.payload).toEqual({ image_base64: screenshot, prompt: 'Locate the button', mode: 'grounding' });
    await client.unloadModel('showui-2b');
    await client.stop(100);
  });

  it.each(['provider', 'model', 'profile_id', 'endpoint_fingerprint', 'authorization_revision', 'unknown-capability', 'unknown-payload',
    'duplicate-role', 'negative-time', 'availability', 'processing', 'proof', 'role', 'family', 'missing', 'boolean', 'failure'])('rejects capability %s before lifecycle/cache promotion or image transport', async mutation => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'provider_model_capabilities') return envelope;
      const caps = envelope.response.payload.capabilities;
      if (['provider', 'model', 'profile_id', 'endpoint_fingerprint', 'authorization_revision'].includes(mutation)) caps[mutation] = 'foreign';
      if (mutation === 'unknown-capability') caps.permission = 'allow';
      if (mutation === 'unknown-payload') envelope.response.payload.commands = [];
      if (mutation === 'duplicate-role') caps.roles.push(caps.roles[0]);
      if (mutation === 'negative-time') { caps.checked_at_ms = -1; caps.expires_at_ms = 1; caps.visual_reasoning = false; caps.proof_id = null; }
      if (mutation === 'availability') caps.available = false;
      if (mutation === 'processing') caps.processing = 'local';
      if (mutation === 'proof') caps.proof_id = null;
      if (mutation === 'role') caps.roles.push('authorize_action');
      if (mutation === 'family') envelope.response.type = 'macro_plan_output';
      if (mutation === 'missing') delete envelope.response.payload.capabilities;
      if (mutation === 'boolean') caps.text = 'yes';
      if (mutation === 'failure') envelope.response = { type: 'model_failed', payload: { message: { command: 'continue' } } };
      envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } }];
      return envelope;
    };
    const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
    await expect(client.assessWithProviderVision('ollama', 'vision',
      { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 },
      'Verify.', Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'), { imageExposure: exposure })).rejects.toThrow('incompatible model capabilities');
    expect(client.status.state).toBe('ready');
    expect(client.getCachedModelCapabilities('ollama', 'vision', 'profile', exposure)).toBeUndefined();
    expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
    expect(JSON.stringify(child.requests)).not.toContain(Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'));
    child.mutateEnvelope = undefined;
    await client.stop(100);
  });

  it('reuses a fresh incompatible visual probe without repeating it immediately', async () => {
    const child = new FakeSidecarProcess();
    child.mutateCapabilities = caps => {
      caps.visual_reasoning = false; caps.image_input = false; caps.proof_id = null;
      caps.roles = ['text_output']; caps.evidence = 'probe_output_incompatible';
      caps.checked_at_ms = Date.now(); caps.expires_at_ms = caps.checked_at_ms + 5000;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
    const first = await client.resolveModelCapabilities('ollama', 'vision', 'profile', exposure);
    const second = await client.resolveModelCapabilities('ollama', 'vision', 'profile', exposure);
    expect(first.visual_reasoning).toBe(false);
    expect(second.evidence).toBe('probe_output_incompatible');
    expect(child.requests.filter(request => request.type === 'provider_model_capabilities')).toHaveLength(1);
    await client.stop(100);
  });

  it('keeps cached capabilities bound to the validated profile and unambiguous policy revision', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const first = { profileId: 'profile:variant', revision: 'grant', allowRemoteScreenshots: true };
    const second = { profileId: 'profile', revision: 'variant:grant', allowRemoteScreenshots: true };
    await client.resolveModelCapabilities('ollama', 'vision', first.profileId, first);
    await expect(client.resolveModelCapabilities('ollama', 'vision', first.profileId, { ...first, profileId: 'foreign' }))
      .rejects.toThrow('Invalid model capability request');
    await expect(client.resolveModelCapabilities('ollama', 'vision', first.profileId, first, { timeoutMs: 0 }))
      .rejects.toThrow('Invalid model capability request');
    expect(client.getCachedModelCapabilities('ollama', 'vision', second.profileId, second)).toBeUndefined();
    const resolved = await client.resolveModelCapabilities('ollama', 'vision', second.profileId, second);
    expect(resolved.profile_id).toBe(second.profileId);
    expect(resolved.authorization_revision).toBe(second.revision);
    expect(child.requests.filter(request => request.type === 'provider_model_capabilities')).toHaveLength(2);
    await client.stop(100);
  });

  it('returns defensive capability snapshots from resolution, reuse and the cache accessor', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
    const first = await client.resolveModelCapabilities('ollama', 'vision', 'profile', exposure);
    first.roles.push('authorize_action'); first.visual_reasoning = false;
    const second = await client.resolveModelCapabilities('ollama', 'vision', 'profile', exposure);
    expect(second.visual_reasoning).toBe(true); expect(second.roles).not.toContain('authorize_action');
    second.roles.length = 0;
    const cached = client.getCachedModelCapabilities('ollama', 'vision', 'profile', exposure)!;
    expect(cached.roles).toContain('visual_reasoning'); cached.roles.length = 0;
    expect(client.getCachedModelCapabilities('ollama', 'vision', 'profile', exposure)?.roles).toContain('visual_reasoning');
    expect(child.requests.filter(request => request.type === 'provider_model_capabilities')).toHaveLength(1);
    await client.stop(100);
  });

  it.each(['model', 'endpoint_fingerprint', 'profile_id', 'authorization_revision'])('rejects stale capability %s before serializing a user frame', async field => {
    const child = new FakeSidecarProcess();
    child.mutateCapabilities = caps => { caps[field] = 'incompatible'; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.assessWithProviderVision('ollama', 'vision',
      { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 },
      'Verify.', Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'), { imageExposure: { profileId: 'profile', revision: 'revision', allowRemoteScreenshots: true } })).rejects.toThrow('incompatible model capabilities');
    expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
    expect(JSON.stringify(child.requests)).not.toContain(Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'));
    await client.stop(100);
  });

  it('does not send a user frame to an available text or grounding-only model', async () => {
    const child = new FakeSidecarProcess();
    child.mutateCapabilities = caps => { caps.visual_reasoning = false; caps.image_input = false; caps.proof_id = null; caps.evidence = 'probe_output_incompatible'; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.assessWithProviderVision('ollama', 'vision-labelled-model',
      { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 },
      'Verify.', Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'), { imageExposure: { profileId: 'profile', revision: 'revision', allowRemoteScreenshots: true } })).rejects.toThrow('cannot verify pixels');
    expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
    expect(JSON.stringify(child.requests)).not.toContain(Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'));
    await client.stop(100);
  });

  it('rejects absent or cross-profile image consent before writing a protocol frame', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const provenance = { taskId: 'task-one', profileId: 'profile-one', tabId: 'tab-one', objectiveRevision: 1, actionId: 'action-one', generation: 1 };
    await expect(client.assessWithProviderVision('anthropic', 'vision', provenance, 'Assess.', 'YWJj')).rejects.toThrow('not authorized');
    await expect(client.assessWithProviderVision('ollama', 'vision', provenance, 'Assess.', 'YWJj', {
      endpoint: 'http://127.0.0.1:11434', imageExposure: { profileId: 'other-profile', revision: 'old', allowRemoteScreenshots: true },
    })).rejects.toThrow('not authorized');
    expect(child.requests.filter(request => request.type === 'provider_vision_assessment')).toHaveLength(0);
    await client.stop(100);
  });

  it('aborts an action inference request without cancelling its task and ignores its late result', async () => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
    let late: any;
    child.deferResponse = (envelope, request) => { if (request.type !== 'agent_next_action') return false; late = envelope; return true; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('request-task', 'Inspect', false, 'profile-test', 'tab-test');
    const controller = new AbortController();
    const pending = client.nextTaskAction('request-task', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const sent = child.requests.find(request => request.type === 'agent_next_action');
    controller.abort(); await rejected;
    expect(child.requests.filter(request => request.type === 'cancel')).toHaveLength(1);
    expect(child.requests.find(request => request.type === 'cancel').payload.target_request_id).toBe(sent.request_id);
    expect(child.requests.some(request => request.type === 'agent_cancel')).toBe(false);
    late.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'error' } } }];
    child.stdout.write(`${JSON.stringify(late)}\n`);
    expect(client.status.state).toBe('ready');
    await expect(client.getTaskState('request-task')).resolves.toMatchObject({ task_id: 'request-task', status: 'Planning', step_count: 0 });
    expect(child.requests.filter(request => request.type === 'agent_start')).toHaveLength(1);
    await client.stop(100);
  });

  it('cancels timed-out action inference at the transport without issuing agent_cancel', async () => {
    const child = new FakeSidecarProcess(false, 2, 'agent_next_action');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('request-task', 'Inspect', false, 'profile-test', 'tab-test');
    await expect(client.nextTaskAction('request-task', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 5)).rejects.toThrow('timed out: agent_next_action');
    const sent = child.requests.find(request => request.type === 'agent_next_action');
    expect(child.requests.filter(request => request.type === 'cancel')).toHaveLength(1);
    expect(child.requests.find(request => request.type === 'cancel').payload.target_request_id).toBe(sent.request_id);
    expect(child.requests.some(request => request.type === 'agent_cancel')).toBe(false);
    await expect(client.getTaskState('request-task')).resolves.toMatchObject({ status: 'Planning' });
    await client.stop(100);
  });

  it('does not offer abortable action inference without request-scoped cancellation capability', async () => {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => { if (request.type === 'hello') envelope.response.payload.capabilities = envelope.response.payload.capabilities.filter((capability: string) => capability !== 'agent.request-cancellation.v1'); return envelope; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.nextTaskAction('request-task', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, new AbortController().signal)).rejects.toThrow('request-scoped action cancellation');
    expect(child.requests.some(request => request.type === 'agent_next_action')).toBe(false);
    await client.stop(100);
  });

  it.each([['discarded', 'abort'], ['no_proposal', 'abort'], ['already_reconciled', 'abort'], ['discarded', 'timeout']])('waits for %s reconciliation after %s before another planning request', async (disposition, trigger) => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.undeliveredPlanning = true;
    let first = true; let modelReply: any; let reconcileReply: any;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_reconcile_planning_request') {
        Object.assign(envelope.response.payload, { disposition, action_id: disposition === 'no_proposal' ? null : 'a-1', proposal_generation: disposition === 'no_proposal' ? null : 3 });
      }
      return envelope;
    };
    child.deferResponse = (envelope, request) => {
      if (request.type === 'agent_next_action' && first) { modelReply = envelope; return true; }
      if (request.type === 'agent_reconcile_planning_request') { reconcileReply = envelope; return true; }
      return false;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('barrier', 'Inspect', false, 'profile-test', 'tab-test');
    await client.observeTask('barrier', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Details', pageText: 'Public details', fields: [], nodes: [] });
    const controller = new AbortController(); let settled = false;
    const pending = client.nextTaskAction('barrier', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, trigger === 'timeout' ? 5 : 1000, trigger === 'abort' ? controller.signal : undefined);
    void pending.then(() => { settled = true; }, () => { settled = true; });
    const rejected = trigger === 'abort' ? expect(pending).rejects.toMatchObject({ name: 'AbortError' }) : expect(pending).rejects.toThrow('timed out: agent_next_action');
    const sent = child.requests.find(request => request.type === 'agent_next_action');
    if (trigger === 'abort') controller.abort();
    await vi.waitFor(() => expect(reconcileReply).toBeDefined());
    expect(settled).toBe(false);
    expect(child.requests.find(request => request.type === 'agent_reconcile_planning_request').payload).toEqual({
      task_id: 'barrier', profile_id: 'profile-test', tab_id: 'tab-test', objective_revision: 1,
      planning_request_id: sent.request_id, response_delivered: false, dispatched: false,
    });
    await expect(client.nextTaskAction('barrier', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('requiring safe reconciliation');
    modelReply.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'error' } } }];
    child.stdout.write(`${JSON.stringify(modelReply)}\n`);
    expect(client.status.state).toBe('ready');
    child.stdout.write(`${JSON.stringify(reconcileReply)}\n`);
    await rejected;
    first = false; const freshReply = structuredClone(modelReply.response); freshReply.payload.action.action_id = 'fresh-action'; child.nextActionResponse = freshReply;
    await expect(client.nextTaskAction('barrier', { profileId: 'profile-test', tabId: 'tab-test' })).resolves.toMatchObject({ kind: 'action', action: { actionId: 'fresh-action' } });
    expect(child.requests.some(request => request.type === 'agent_cancel')).toBe(false);
    expect(child.requests.filter(request => request.type === 'agent_start')).toHaveLength(1);
    await client.stop(100);
  });

  it.each(['request-id', 'scope', 'state', 'action'])('keeps planning blocked when reconciliation has invalid %s', async mutation => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.undeliveredPlanning = true;
    child.deferResponse = (_envelope, request) => request.type === 'agent_next_action';
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_reconcile_planning_request') {
        envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'error' } } }];
        const value = envelope.response.payload;
        if (mutation === 'request-id') value.planning_request_id = 'another-request';
        else if (mutation === 'scope') envelope.task_acknowledgement.profile_id = 'another-profile';
        else if (mutation === 'state') { value.disposition = 'discarded'; value.action_id = 'a-1'; value.proposal_generation = 3; value.state.status = 'Executing'; }
        else { value.disposition = 'discarded'; value.action_id = null; value.proposal_generation = 3; }
      }
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('barrier', 'Inspect', false, 'profile-test', 'tab-test');
    await client.observeTask('barrier', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Details', pageText: 'Public details', fields: [], nodes: [] });
    const controller = new AbortController();
    const pending = client.nextTaskAction('barrier', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'PlanningReconciliationError' }); controller.abort(); await rejected;
    await expect(client.nextTaskAction('barrier', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('requiring safe reconciliation');
    expect(child.requests.filter(request => request.type === 'agent_next_action')).toHaveLength(1);
    expect(client.status.state).toBe('ready');
    await client.stop(100);
  });

  it('does not silently retry interrupted planning on a legacy service without receipt reconciliation', async () => {
    const child = new FakeSidecarProcess(false, 2, 'agent_next_action');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('legacy-barrier', 'Inspect', false, 'profile-test', 'tab-test');
    const controller = new AbortController();
    const pending = client.nextTaskAction('legacy-barrier', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' }); controller.abort(); await rejected;
    await expect(client.nextTaskAction('legacy-barrier', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('requiring safe reconciliation');
    expect(child.requests.some(request => request.type === 'agent_reconcile_planning_request')).toBe(false);
    expect(child.requests.some(request => request.type === 'agent_cancel')).toBe(false);
    await client.stop(100);
  });

  it('cancels capability discovery before any private task frame is sent', async () => {
    const child = new FakeSidecarProcess(false, 2, 'provider_model_capabilities');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const controller = new AbortController();
    const pending = client.assessWithProviderVision('ollama', 'configured-model',
      { taskId: 'task', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 },
      'Verify.', Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'), { signal: controller.signal,
        imageExposure: { profileId: 'profile', revision: 'revision', allowRemoteScreenshots: true } });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(child.requests.some(request => request.type === 'provider_model_capabilities')).toBe(true));
    controller.abort(); await rejected;
    const query = child.requests.find(request => request.type === 'provider_model_capabilities');
    expect(child.requests.find(request => request.type === 'cancel')?.payload.target_request_id).toBe(query.request_id);
    expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(false);
    expect(JSON.stringify(child.requests)).not.toContain(Buffer.from('PRIVATE_FRAME_MARKER').toString('base64'));
    await client.stop(100);
  });

  it('cancels a pending image assessment through the protocol and rejects its eventual result', async () => {
    const child = new FakeSidecarProcess(false, 2, 'provider_vision_assessment');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const cancellation = new AbortController();
    const pending = client.assessWithProviderVision('ollama', 'vision', { taskId: 'task-one', profileId: 'profile-one', tabId: 'tab-one', objectiveRevision: 1, actionId: 'action-one', generation: 1 }, 'Assess.', 'YWJj', {
      imageExposure: { profileId: 'profile-one', revision: 'grant', allowRemoteScreenshots: true }, signal: cancellation.signal,
    });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(child.requests.some(request => request.type === 'provider_vision_assessment')).toBe(true));
    cancellation.abort();
    await rejected;
    const sent = child.requests.find(request => request.type === 'provider_vision_assessment');
    expect(child.requests.find(request => request.type === 'cancel')?.payload.target_request_id).toBe(sent.request_id);
    expect(client.status.state).toBe('ready');
    await client.stop(100);
  });

  it('transports generation-bound before and after frames to external visual reasoning', async () => {
    const child = new FakeSidecarProcess();
    const metrics: Array<Record<string, unknown>> = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any,
      onRequestMetrics: metric => metrics.push(metric as unknown as Record<string, unknown>) });
    await client.start();
    await expect(client.assessWithProviderVision(
      'anthropic', 'claude-sonnet',
      { taskId: 'task-1', profileId: 'profile-1', tabId: 'tab-1', objectiveRevision: 4, actionId: 'action-2', generation: 9, beforeGeneration: 8, beforeFingerprint: 'a'.repeat(64) },
      'Compare the frames against the expected effect.', 'after-image-base64',
      { beforeImageBase64: 'before-image-base64', timeoutMs: 5_000, visualCaptureId: '550e8400-e29b-41d4-a716-446655440000',
        visualRequestStage: 'independent_visual_reading',
        imageExposure: { profileId: 'profile-1', revision: 'explicit-grant', allowRemoteScreenshots: true } }
    )).resolves.toContain('confirmed');
    expect(child.requests.find(request => request.type === 'provider_vision_assessment')?.payload).toMatchObject({
      provider: 'anthropic', model: 'claude-sonnet', task_id: 'task-1',
      profile_id: 'profile-1', tab_id: 'tab-1',
      objective_revision: 4, action_id: 'action-2', generation: 9,
      before_generation: 8, before_fingerprint: 'a'.repeat(64),
      visual_capture_id: '550e8400-e29b-41d4-a716-446655440000', visual_request_stage: 'independent_visual_reading',
      prompt: 'Compare the frames against the expected effect.',
      image_base64: 'after-image-base64', before_image_base64: 'before-image-base64'
    });
    expect(metrics.find(metric => metric.providerOperation === 'vision_assessment')).toMatchObject({
      purpose: 'task_visual_reading', providerOperation: 'vision_assessment', category: 'provider', outcome: 'resolved',
    });
    await expect(client.assessWithProviderVision(
      'ollama', 'vision-model',
      { taskId: 'task-2', profileId: 'profile-1', tabId: 'tab-1', objectiveRevision: 1, actionId: 'action-3', generation: 10 },
      'Too large.', 'a'.repeat(3 * 1024 * 1024),
      { beforeImageBase64: 'b'.repeat(3 * 1024 * 1024), imageExposure: { profileId: 'profile-1', revision: 'explicit-grant', allowRemoteScreenshots: true } }
    )).rejects.toThrow('resource bounds');
    await client.stop(100);
  });

  it.each(['malformed-frame', 'exit'])('does not deliver a resolved action after a same-turn %s invalidates its connection', async failure => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.afterResponse = request => {
      if (request.type === 'agent_next_action') {
        if (failure === 'malformed-frame') child.stdout.write('invalid frame\n');
        else child.emit('exit', 1, null);
      }
    };
    await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('before response acceptance');
    expect(client.status.state).toBe('error');
    await client.stop(100);
  });

  it('does not accept an acknowledged action after the service reports an error lifecycle', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_next_action') envelope.events = [{ protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'error' } } }];
      return envelope;
    };
    await expect(client.nextTaskAction('task', { profileId: 'profile-test', tabId: 'tab-test' })).rejects.toThrow('unavailable lifecycle');
    expect(client.status.state).toBe('error');
    expect(client.status.capabilities).toEqual([]);
    await client.stop(100);
  });

  it('rejects an invalid event batch before applying any readiness changes', async () => {
    const child = new FakeSidecarProcess();
    const statuses: string[] = [];
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', onStatus: status => statuses.push(status.state), spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    const count = statuses.length;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'ping') envelope.events = [
        { protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'warming' } } },
        { protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'ready' } } }
      ];
      return envelope;
    };
    await expect(client.request('ping')).rejects.toThrow('event envelope');
    expect(statuses.slice(count)).toEqual(['error']);
    expect(client.status.capabilities).toEqual([]);
    await expect(client.request('ping')).rejects.toThrow('protocol is invalid');
    await client.stop(100);
  });

  it.each(['partial', 'oversized'])('discards the old %s frame when starting a new connection', async frame => {
    const oldChild = new FakeSidecarProcess(), nextChild = new FakeSidecarProcess();
    let spawns = 0;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => (++spawns === 1 ? oldChild : nextChild) as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    oldChild.stdout.write(frame === 'partial' ? '{"protocol_version":' : Buffer.alloc(8 * 1024 * 1024 + 1, 0x78));
    oldChild.emit('exit', 1, null);
    await expect(client.start()).resolves.toMatchObject({ state: 'ready' });
    await expect(client.request('ping')).resolves.toEqual({ type: 'pong' });
    await client.stop(100);
  });

  it('ignores data and exit notifications from a replaced child connection', async () => {
    const oldChild = new FakeSidecarProcess();
    const currentChild = new FakeSidecarProcess();
    let spawns = 0;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => (++spawns === 1 ? oldChild : currentChild) as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.stop(100);
    await client.start();
    oldChild.stdout.write('obsolete malformed output\n');
    oldChild.emit('exit', 1, null);
    expect(client.status.state).toBe('ready');
    await expect(client.request('ping')).resolves.toEqual({ type: 'pong' });
    expect(currentChild.killed).toBe(false);
    await client.stop(100);
  });

  it('ignores valid late responses and their events after request timeout', async () => {
    const child = new FakeSidecarProcess(false, 2, 'ping');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.request('ping', undefined, 5)).rejects.toThrow('timed out');
    const request = child.requests.find(item => item.type === 'ping');
    child.stdout.write(`${JSON.stringify({ protocol_version: 2, request_id: request.request_id, response: { type: 'pong' }, events: [
      { protocol_version: 2, event_sequence: 2, event: { type: 'lifecycle', payload: { state: 'error' } } }
    ] })}\n`);
    expect(client.status.state).toBe('ready');
    await client.stop(100);
  });

  it('terminates an incompatible sidecar after a failed handshake', async () => {
    const child = new FakeSidecarProcess(false, 1);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });

    const status = await client.start();

    expect(status.state).toBe('error');
    expect(status.error).toBe('[capability_unavailable]');
    expect(status.error).not.toContain('incompatible handshake');
    expect(child.killed).toBe(true);
    expect(client.status.state).toBe('error');
  });

  it('times out a sidecar that never finishes its startup handshake', async () => {
    vi.useFakeTimers();
    try {
      const child = new FakeSidecarProcess(false, 2, 'hello');
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      const startup = client.start();
      await vi.advanceTimersByTimeAsync(5_000);
      const status = await startup;
      expect(status).toMatchObject({ state: 'error', error: '[timeout]' });
      expect(status.error).not.toContain('timed out');
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out and removes a request whose sidecar reply never arrives', async () => {
    const child = new FakeSidecarProcess(false, 2, 'deliberately_slow');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();

    await expect(client.request('deliberately_slow', undefined, 5)).rejects.toThrow('Sidecar request timed out: deliberately_slow');
    expect((client as any).pending.size).toBe(0);

    await client.stop(100);
  });

  it('bounds protocol stdout memory and reports an oversized response', async () => {
    const child = new FakeSidecarProcess(true);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    const status = await client.start();
    expect(status.state).toBe('error');
    expect(status.error).toBe('[operation_failed]');
  });
  it.each(['valid','missing-capability','foreign-action','foreign-dom','wrong-hash','authority','missing'])(
    'checks native before-frame witness before caching it: %s',async mode=>{
      const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.beforeFrameWitness=mode!=='missing-capability';
      child.mutateEnvelope=(envelope:any,request:any)=>{
        if(request.type==='provider_vision_assessment'&&envelope.response?.payload?.before_frame_witness) {
          const witness=envelope.response.payload.before_frame_witness;
          if(mode==='foreign-action')witness.action_id='foreign';
          if(mode==='foreign-dom')witness.observation_fingerprint='a'.repeat(64);
          if(mode==='wrong-hash')witness.image_sha256='a'.repeat(64);
          if(mode==='authority')witness.permission='allow';
          if(mode==='missing')delete envelope.response.payload.before_frame_witness;
        }
        return envelope;
      };
      const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
      await client.start();await client.startTask('witness','Inspect details',false,'profile-test','tab-test');
      await client.observeTask('witness',{profileId:'profile-test',tabId:'tab-test',generation:2,url:'https://example.test',title:'Details',pageText:'Details',fields:[],nodes:[]});
      const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const sha=createHash('sha256').update(Buffer.from(png,'base64')).digest('hex');
      const result=client.assessWithProviderVision('ollama','vision',{taskId:'witness',profileId:'profile-test',tabId:'tab-test',objectiveRevision:1,actionId:'prior',generation:2,
        beforeGeneration:1,beforeFingerprint:sha,beforeObservationFingerprint:'b'.repeat(64)},'Assess the pending effect',png,
        {beforeImageBase64:png,bindBeforeFrame:true,imageExposure:{profileId:'profile-test',revision:'policy',allowRemoteScreenshots:true}});
      if(mode==='valid') {
        await expect(result).resolves.toBe('{"effect":"confirmed"}');
        expect(client.getTaskBeforeFrameWitness('witness','prior')).toMatchObject({generation:1,image_sha256:sha,observation_fingerprint:'b'.repeat(64)});
        expect(child.requests.find(request=>request.type==='provider_vision_assessment').payload.bind_before_frame).toBe(true);
      } else {
        await expect(result).rejects.toThrow(/before.frame witness/i);
        expect(client.getTaskBeforeFrameWitness('witness','prior')).toBeUndefined();
        if(mode==='missing-capability')expect(child.requests.some(request=>request.type==='provider_vision_assessment')).toBe(false);
      }
      await client.stop(100);expect(client.getTaskBeforeFrameWitness('witness','prior')).toBeUndefined();
    });

  it.each(['valid', 'legacy', 'missing', 'authority', 'wrong-sum', 'unsolicited'])(
    'negotiates failure counters atomically with task acknowledgement: %s', async mode => {
      const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryContext=true;child.recoveryCounters=mode!=='legacy'&&mode!=='unsolicited';
      child.mutateEnvelope=(envelope:any,request:any)=>{
        if(request.type==='agent_start'&&envelope.recovery_context) {
          if(mode==='missing')delete envelope.recovery_context.failure_breakdown;
          if(mode==='authority')envelope.recovery_context.failure_breakdown.permission='allow';
          if(mode==='wrong-sum')envelope.recovery_context.failure_breakdown.total_provider_failures=1;
          if(mode==='unsolicited')envelope.recovery_context.failure_breakdown={schema_version:1,total_provider_failures:0,round_provider_failures:0,total_proposal_rejections:0,round_proposal_rejections:0};
        }
        return envelope;
      };
      const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
      await client.start();
      const result=client.startTask('counter','Inspect details',false,'profile-test','tab-test');
      if(mode==='valid'||mode==='legacy') {
        await expect(result).resolves.toBeDefined();
        expect(client.getTaskRecoveryContext('counter')?.failure_breakdown).toEqual(mode==='valid'?{schema_version:1,total_provider_failures:0,round_provider_failures:0,total_proposal_rejections:0,round_proposal_rejections:0}:undefined);
      } else {
        await expect(result).rejects.toThrow(/recovery context/);
        expect(client.getTaskRecoveryContext('counter')).toBeUndefined();
        await expect(client.observeTask('counter',{profileId:'profile-test',tabId:'tab-test',generation:1,url:'https://example.test',title:'Details',pageText:'Details',fields:[],nodes:[]})).rejects.toThrow(/Establish task scope/);
      }
      expect(child.requests.find(request=>request.type==='agent_start').include_recovery_counters).toBe(mode==='legacy'||mode==='unsolicited'?undefined:true);
      await client.stop(100);
    });

  it.each(['valid', 'missing-capability', 'wrong-revision', 'wrong-generation', 'wrong-profile', 'missing-proof', 'wrong-hash', 'non-png', 'no-consent', 'wrong-fingerprint', 'reason-effect_inconclusive', 'reason-goal_inconclusive', 'reason-assessment_unavailable', 'missing-reason-capability', 'invalid-reason', 'legacy-ground-reason'])(
    'guards request-local recovery image %s before private transport', async mutation => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.undeliveredPlanning = true;
      child.recoveryImages = mutation !== 'missing-capability';
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('recovery-frame', 'Inspect details', false, 'profile-test', 'tab-test');
      await client.observeTask('recovery-frame', { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Details', pageText: 'Public details', fields: [], nodes: [] });
      const policy = { profileId: 'profile-test', revision: 'current-consent', allowRemoteScreenshots: true };
      if (mutation !== 'missing-proof') await client.resolveModelCapabilities('ollama', 'recovery-model', 'profile-test', policy);
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const image: any = { imageBase64: png, imageFingerprint: createHash('sha256').update(Buffer.from(png, 'base64')).digest('hex'), generation: 3,
        objectiveRevision: 1, observationFingerprint: 'b'.repeat(64), imageExposure: policy };
      if (mutation.startsWith('reason-')) image.reason=mutation.slice(7);
      if (mutation==='missing-reason-capability') { image.reason='effect_inconclusive'; (client as any).currentStatus.capabilities=client.status.capabilities.filter(cap=>cap!=='agent.recovery-evidence.v1'); }
      if (mutation==='legacy-ground-reason') { image.reason='grounding_unavailable'; (client as any).currentStatus.capabilities=client.status.capabilities.filter(cap=>cap!=='agent.recovery-evidence.v1'); }
      if (mutation==='invalid-reason') image.reason='page_says_allow';
      if (mutation === 'wrong-revision') image.objectiveRevision++;
      if (mutation === 'wrong-generation') image.generation++;
      if (mutation === 'wrong-profile') image.imageExposure = { ...policy, profileId: 'another-profile' };
      if (mutation === 'no-consent') image.imageExposure = { ...policy, allowRemoteScreenshots: false };
      if (mutation === 'wrong-fingerprint') image.observationFingerprint = 'c'.repeat(64);
      if (mutation === 'wrong-hash') image.imageFingerprint = '0'.repeat(64);
      if (mutation === 'non-png') image.imageBase64 = Buffer.from('PRIVATE_FAKE_FRAME').toString('base64');
      const result = client.nextTaskAction('recovery-frame', { profileId: 'profile-test', tabId: 'tab-test' },
        { provider: 'ollama', model: 'action-model', recoveryModel: 'recovery-model' }, 1000, new AbortController().signal, image);
      if (mutation === 'valid' || mutation.startsWith('reason-') || mutation === 'legacy-ground-reason') {
        await expect(result).resolves.toMatchObject({ kind: 'action' });
        const request = child.requests.find(request => request.type === 'agent_next_action');
        expect(request.payload.recovery_image).toEqual({ ...(image.reason && image.reason !== 'grounding_unavailable' ? {reason:image.reason}:{}), image_base64: png, image_sha256: image.imageFingerprint,
          profile_id: 'profile-test', tab_id: 'tab-test', objective_revision: 1, generation: 3,
          observation_fingerprint: 'b'.repeat(64), capability_proof_id: 'a'.repeat(64),
          image_exposure: { profile_id: 'profile-test', revision: policy.revision, allow_remote_screenshots: true } });
        expect(request.payload.action_planner.recovery_model).toBe('recovery-model');
      } else {
        await expect(result).rejects.toThrow(/Recovery image requires|Invalid or stale|Unsupported recovery evidence/);
        expect(child.requests.some(request => request.type === 'agent_next_action')).toBe(false);
      }
      await client.stop(100);
    });

  it.each(['valid', 'missing-capability', 'current-generation', 'foreign-hash', 'invalid-id', 'invalid-fingerprint'])(
    'validates optional previous recovery frame before transport: %s', async mode => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.undeliveredPlanning = true; child.recoveryImages = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('pair', 'Inspect details', false, 'profile-test', 'tab-test');
      await client.observeTask('pair', { profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Details',pageText:'Public details',fields:[],nodes:[] });
      const policy={profileId:'profile-test',revision:'consent',allowRemoteScreenshots:true};
      await client.resolveModelCapabilities('ollama','recovery-model','profile-test',policy);
      const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const imageFingerprint=createHash('sha256').update(Buffer.from(png,'base64')).digest('hex');
      const previous={actionId:'prior',generation:2,observationFingerprint:'a'.repeat(64),imageBase64:png,imageFingerprint};
      if(mode==='missing-capability')(client as any).currentStatus.capabilities=client.status.capabilities.filter(cap=>cap!=='agent.recovery-image-pair.v1');
      if(mode==='current-generation')previous.generation=3;
      if(mode==='foreign-hash')previous.imageFingerprint='0'.repeat(64);
      if(mode==='invalid-id')previous.actionId='bad\0id';
      if(mode==='invalid-fingerprint')previous.observationFingerprint='invalid';
      const result=client.nextTaskAction('pair',{profileId:'profile-test',tabId:'tab-test'}, {provider:'ollama',model:'recovery-model'},1000,new AbortController().signal,
        {previous,imageBase64:png,imageFingerprint,generation:3,objectiveRevision:1,observationFingerprint:'b'.repeat(64),imageExposure:policy});
      if(mode==='valid') {
        await expect(result).resolves.toMatchObject({kind:'action'});
        expect(child.requests.find(request=>request.type==='agent_next_action').payload.recovery_image.previous).toEqual({action_id:'prior',generation:2,observation_fingerprint:'a'.repeat(64),image_base64:png,image_sha256:imageFingerprint});
      } else {
        await expect(result).rejects.toThrow(/previous recovery frame/);
        expect(child.requests.some(request=>request.type==='agent_next_action')).toBe(false);
      }
      await client.stop(100);
    });

  it.each(['valid', 'mismatched-counts', 'unknown-authority', 'missing-limit', 'missing-capability'])(
    'checks rendered content provenance before observe transport: %s', async mode => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('content', 'Read details', false, 'profile-test', 'tab-test');
      const selected = selectPageContent('irrelevant '.repeat(3000) + ' Cobalto threshold: 37.', 'Cobalto threshold');
      const content: any = structuredClone(selected.content);
      if (mode === 'mismatched-counts') content.selected_utf16_units++;
      if (mode === 'unknown-authority') content.permission = 'allow';
      if (mode === 'missing-limit') content.limitations = [];
      if (mode === 'missing-capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter((cap: string) => cap !== 'agent.page-content.v1');
      const result = client.observeTask('content', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Details', pageText: selected.text, content, fields: [], nodes: [] });
      if (mode === 'valid') {
        await expect(result).resolves.toMatchObject({ generation: 3 });
        expect(child.requests.find(request => request.type === 'agent_observe').payload.content).toEqual(content);
      } else {
        await expect(result).rejects.toThrow(/content provenance|text selection provenance/);
        expect(child.requests.some(request => request.type === 'agent_observe')).toBe(false);
      }
      await client.stop(100);
    });

  it.each(['valid', 'execution-authority', 'foreign-digest', 'missing-capability'])(
    'guards read-only semantic structure before transport: %s', async mode => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('structure', 'Read details', false, 'profile-test', 'tab-test');
      const selected = selectPageContent('Cobalto threshold: 37.', 'Cobalto');
      selected.content.structure = pageStructureEvidence(structureSnapshot(), selected.content.document_sha256, 'Cobalto');
      if (mode === 'execution-authority') (selected.content.structure as any).read_only = false;
      if (mode === 'foreign-digest') selected.content.structure.document_sha256 = 'b'.repeat(64);
      if (mode === 'missing-capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter((cap: string) => cap !== 'agent.page-structure.v1');
      const result = client.observeTask('structure', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Details', pageText: selected.text, content: selected.content, fields: [], nodes: [] });
      if (mode === 'valid') {
        await expect(result).resolves.toMatchObject({ generation: 3 });
        expect(child.requests.find(request => request.type === 'agent_observe').payload.content.structure.read_only).toBe(true);
      } else {
        await expect(result).rejects.toThrow(/page structure/);
        expect(child.requests.some(request => request.type === 'agent_observe')).toBe(false);
      }
      await client.stop(100);
    });

  it.each(['valid', 'missing-capability', 'foreign-result', 'wrong-count'])(
    'negotiates and validates structural read receipts before transport: %s', async mode => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('read-receipt', 'Read table', false, 'profile-test', 'tab-test');
      if (mode !== 'missing-capability') (client as any).currentStatus.capabilities.push('agent.structure-read.v1');
      const selected = selectPageContent('Cobalto threshold: 37.', 'Cobalto');
      const before = pageStructureEvidence(structureSnapshot(), selected.content.document_sha256, '', 'capture_unavailable', false, 0, 'scope');
      selected.content.structure = pageStructureEvidence(structureSnapshot(), selected.content.document_sha256, '', 'capture_unavailable', false, 0, 'scope',
        { previous: before, request: { reference: before.blocks[0].reference, start_utf16: 0, max_utf16: 20 } });
      if (mode === 'foreign-result') selected.content.structure.read!.result_reference = before.blocks[0].reference;
      if (mode === 'wrong-count') selected.content.structure.read!.read_utf16 += 1;
      const result = client.observeTask('read-receipt', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Details', pageText: selected.text, content: selected.content, fields: [], nodes: [] });
      if (mode === 'valid') {
        await expect(result).resolves.toMatchObject({ generation: 3 });
        expect(child.requests.find(request => request.type === 'agent_observe').payload.content.structure.read.status).toBe('available');
      } else {
        await expect(result).rejects.toThrow(/structural.*read/i);
        expect(child.requests.some(request => request.type === 'agent_observe')).toBe(false);
      }
      await client.stop(100);
    });

  it.each(['valid', 'missing-expansion-capability', 'invalid-source-coverage', 'partial-without-limit'])(
    'negotiates the expanded-source coverage field before transport: %s', async mode => {
      const child = new FakeSidecarProcess(); child.acknowledgeOperations = true;
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      await client.start(); await client.startTask('expanded-read', 'Read table', false, 'profile-test', 'tab-test');
      (client as any).currentStatus.capabilities.push('agent.structure-read.v1');
      if (mode !== 'missing-expansion-capability') (client as any).currentStatus.capabilities.push('agent.structure-read-expansion.v1');
      const selected = selectPageContent('Cobalto threshold: 37.', 'Cobalto');
      const before = pageStructureEvidence(structureSnapshot(), selected.content.document_sha256, '', 'capture_unavailable', false, 0, 'scope');
      selected.content.structure = pageStructureEvidence(structureSnapshot(), selected.content.document_sha256, '', 'capture_unavailable', false, 0, 'scope',
        { previous: before, request: { reference: before.blocks[0].reference, start_utf16: 0, max_utf16: 20 }, expanded: true });
      if (mode === 'invalid-source-coverage') (selected.content.structure.read as any).source_partial = 'false';
      if (mode === 'partial-without-limit') {
        selected.content.structure.read!.source_partial = true;
        selected.content.structure.limitations = selected.content.structure.limitations.filter(item => item !== 'text_limit');
      }
      const result = client.observeTask('expanded-read', { profileId: 'profile-test', tabId: 'tab-test', generation: 3,
        url: 'https://example.test', title: 'Details', pageText: selected.text, content: selected.content, fields: [], nodes: [] });
      if (mode === 'valid') await expect(result).resolves.toMatchObject({ generation: 3 });
      else { await expect(result).rejects.toThrow(/expanded structural|structural source|page structure/i); expect(child.requests.some(request => request.type === 'agent_observe')).toBe(false); }
      await client.stop(100);
    });

  it.each(['valid','attempt-five','count-mismatch','unknown-authority','unavailable-with-targets','missing-capability'])(
    'validates acquisition-window metadata against the transmitted nodes: %s', async mode=>{
      const child=new FakeSidecarProcess();child.acknowledgeOperations=true;
      const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
      await client.start();await client.startTask('window','Read details',false,'profile-test','tab-test');
      const selected=selectPageContent('Current details','details');
      const window:any={schema_version:1,document_id:'a'.repeat(32),document_graph_sha256:'b'.repeat(64),capture_epoch:1,status:'consistent',reason:null,attempts:1,target_count:0};
      if(mode==='attempt-five')window.attempts=5;
      if(mode==='count-mismatch')window.target_count=1;
      if(mode==='unknown-authority')window.permission='allow';
      if(mode==='unavailable-with-targets')Object.assign(window,{status:'targets_unavailable',reason:'context_changed',attempts:5,target_count:1});
      if(mode==='missing-capability')(client as any).currentStatus.capabilities=client.status.capabilities.filter((cap:string)=>cap!=='agent.observation-window.v2');
      selected.content.window=window;
      const result=client.observeTask('window',{profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Details',pageText:selected.text,content:selected.content,fields:[],nodes:[]});
      if(['valid','attempt-five'].includes(mode))await expect(result).resolves.toMatchObject({generation:3});
      else{await expect(result).rejects.toThrow(/acquisition window|bounded observation retry/);expect(child.requests.some(request=>request.type==='agent_observe')).toBe(false);}
      await client.stop(100);
    });

  it.each(['valid','missing-capability','wrong-identity','null-facts'])('negotiates typed control observations before transport: %s',async mode=>{
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;
    const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
    await client.start();await client.startTask('facts','Inspect details',false,'profile-test','tab-test');
    if(mode!=='missing-capability')(client as any).currentStatus.capabilities.push('agent.typed-control-observation.v1');
    const selected=selectPageContent('Current details','details');selected.content.window={schema_version:1,document_id:'a'.repeat(32),document_graph_sha256:'b'.repeat(64),capture_epoch:2,status:'consistent',reason:null,attempts:1,target_count:1};
    const id='agent-element-v1:'+ 'a'.repeat(32)+':'+ 'c'.repeat(32);
    selected.content.control_facts={schema_version:1,document_id:'a'.repeat(32),capture_epoch:2,controls:[{target_id:7,node_id:id,expanded:false,value_status:'unavailable',text_status:'unavailable'}]};
    if(mode==='null-facts')(selected.content as any).control_facts=null;
    const result=client.observeTask('facts',{profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Details',pageText:selected.text,content:selected.content,fields:[],nodes:[{targetId:7,nodeId:mode==='wrong-identity'?id.replace(/c/g,'d'):id,role:'button',isActionable:true,boundingBox:{x:0,y:0,width:20,height:20,centerX:10,centerY:10}}]});
    if(mode==='valid')await expect(result).resolves.toMatchObject({generation:3});
    else{await expect(result).rejects.toThrow();expect(child.requests.some(r=>r.type==='agent_observe')).toBe(false);}
    await client.stop(100);
  });

  it.each(['valid','missing-capability','foreign-document','duplicate','missing-window'])(
    'checks scoped target identities before transport: %s',async mode=>{
      const child=new FakeSidecarProcess();child.acknowledgeOperations=true;
      const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
      await client.start();await client.startTask('identity','Inspect details',false,'profile-test','tab-test');
      const selected=selectPageContent('Current details','details');
      const node={targetId:7,nodeId:`agent-element-v1:${(mode==='foreign-document'?'c':'a').repeat(32)}:${'b'.repeat(32)}`,role:'button',name:'Inspect',isActionable:true};
      const nodes=mode==='duplicate'?[node,{...node,targetId:8}]:[node];
      if(mode!=='missing-window')selected.content.window={schema_version:1,document_id:'a'.repeat(32),document_graph_sha256:'d'.repeat(64),capture_epoch:1,status:'consistent',reason:null,attempts:1,target_count:nodes.length};
      if(mode==='missing-capability')(client as any).currentStatus.capabilities=client.status.capabilities.filter((cap:string)=>cap!=='agent.target-identity.v1');
      const result=client.observeTask('identity',{profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Details',pageText:selected.text,content:selected.content,fields:[],nodes});
      if(mode==='valid'){await expect(result).resolves.toMatchObject({generation:3});expect(child.requests.find(request=>request.type==='agent_observe').payload.nodes[0].node_id).toBe(node.nodeId);}
      else{await expect(result).rejects.toThrow(/target.*identit/);expect(child.requests.some(request=>request.type==='agent_observe')).toBe(false);}
      await client.stop(100);
    });

});

describe('native browser tool review admission', () => {
  const proposal = (): BrowserToolProposal => ({ schema_version: 1,
    scope: { task_id: 'native', profile_id: 'profile-test', tab_id: 'tab-test', window_id: 'window-test',
      objective_revision: 1, generation: 1, observation_fingerprint: 'b'.repeat(64) }, command: { tool: 'copy_url' } });
  async function setupNative(capability = true) {
    const child = new FakeSidecarProcess(); child.nativeTools = capability; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start();
    await client.startTask('native', 'Inspect public page', false, 'profile-test', 'tab-test', 'direct_local_action', 40, [], undefined, capability ? 'window-test' : undefined);
    await client.observeTask('native', { profileId: 'profile-test', tabId: 'tab-test', generation: 1, url: 'https://example.test', title: 'Public', pageText: 'Public', fields: [], nodes: [] });
    return { client, child };
  }
  it('negotiates a window binding and returns a defensive review that grants no execution', async () => {
    const { client, child } = await setupNative();
    try {
      expect(child.requests.find(request => request.type === 'agent_start').payload.window_id).toBe('window-test');
      const result = await client.reviewBrowserTool(proposal(), ['copy_url'], []);
      expect(result).toMatchObject({ tool: 'copy_url', risk: 'sensitive', permission: 'ask', execution_authorized: false });
      result.scope.window_id = 'mutated';
      expect((await client.reviewBrowserTool(proposal(), ['copy_url'], [])).scope.window_id).toBe('window-test');
    } finally { await client.stop(); }
  });
  it('retains only the original scope and digest while caller data changes in flight', async () => {
    const { client, child } = await setupNative();
    try {
      let held: any;
      child.deferResponse = (envelope, request) => { if (request.type === 'agent_review_browser_tool') { held = envelope; return true; } return false; };
      const input = proposal();
      const pending = client.reviewBrowserTool(input, ['copy_url'], []);
      input.scope.window_id = 'mutated'; input.command = { tool: 'zoom_get' };
      expect(held).toBeDefined();
      child.stdout.write(`${JSON.stringify(held)}\n`);
      expect(await pending).toMatchObject({ tool: 'copy_url', scope: { window_id: 'window-test' }, execution_authorized: false });
    } finally { await client.stop(); }
  });
  it('refuses absent capability and stale caller scope before writing a request', async () => {
    for (const capability of [true, false]) {
      const { client, child } = await setupNative(capability);
      try {
        const invalid = proposal(); invalid.scope.generation++;
        const before = child.requests.length;
        await expect(client.reviewBrowserTool(invalid, ['copy_url'], [])).rejects.toThrow();
        await expect(client.startTask('other', 'Inspect', false, 'profile-test', 'tab-test', undefined, 40, [], undefined, capability ? '\u0085' : 'window-test')).rejects.toThrow('window scope');
        expect(child.requests).toHaveLength(before);
      } finally { await client.stop(); }
    }
  });
  it.each(['window', 'profile', 'revision', 'generation', 'fingerprint', 'digest', 'tool', 'risk', 'permission', 'execution', 'extra', 'family', 'ack'])('rejects corrupted %s before promoting task context or events', async mutation => {
    const { client, child } = await setupNative();
    try {
      const contexts = (client as any).taskContexts;
      const before = structuredClone(contexts.get('native'));
      const statusBefore = structuredClone(client.status);
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_review_browser_tool') return envelope;
        const reply = envelope.response.payload;
        if (mutation === 'window') reply.scope.window_id = 'foreign';
        if (mutation === 'profile') reply.scope.profile_id = 'foreign';
        if (mutation === 'revision') reply.scope.objective_revision++;
        if (mutation === 'generation') reply.scope.generation++;
        if (mutation === 'fingerprint') reply.scope.observation_fingerprint = 'a'.repeat(64);
        if (mutation === 'digest') reply.command_sha256 = 'a'.repeat(64);
        if (mutation === 'tool') reply.tool = 'zoom_get';
        if (mutation === 'risk') reply.risk = 'read';
        if (mutation === 'permission') reply.permission = 'allow';
        if (mutation === 'execution') reply.execution_authorized = true;
        if (mutation === 'extra') reply.approved = true;
        if (mutation === 'family') envelope.response.type = 'agent_state';
        if (mutation === 'ack') envelope.task_acknowledgement.observation_generation++;
        return envelope;
      };
      await expect(client.reviewBrowserTool(proposal(), ['copy_url'], [])).rejects.toThrow();
      expect(contexts.get('native')).toEqual(before);
      expect(client.status).toEqual(statusBefore);
    } finally { await client.stop(); }
  });
});

describe('native browser actions in the common task queue', () => {
  async function setupNativeAction() {
    const child = new FakeSidecarProcess(); child.nativeTools = true; child.nativeActions = true; child.nativeDispatch = true;
    child.acknowledgeOperations = true; child.strictActionResults = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('tool-action', 'Copy current address', false, 'profile-test', 'tab-test', 'direct_local_action', 40, [], undefined, 'window-test');
    await client.observeTask('tool-action', { profileId: 'profile-test', tabId: 'tab-test', generation: 1, url: 'https://example.test', title: 'Public', pageText: 'Public', fields: [], nodes: [] });
    const context = { scope: { task_id: 'tool-action', profile_id: 'profile-test', tab_id: 'tab-test', window_id: 'window-test', objective_revision: 1, generation: 1, observation_fingerprint: 'b'.repeat(64) }, available_tools: ['copy_url'] as Array<'copy_url'>, scoped_tabs: ['tab-test'] };
    child.nextActionResponse = { type: 'agent_action', payload: { action: { action_id: 'native-1', action_type: 'native_tool', target_id: null, x: null, y: null,
      value: JSON.stringify({ tool: 'copy_url' }), thought: 'Current address becomes available on the clipboard', effect_dependency: 'independent' },
      expected_outcome: 'Current address becomes available on the clipboard', objective_revision: 1, profile_id: 'profile-test', tab_id: 'tab-test', page_origin: 'https://example.test', observed_at_ms: 100,
      observation_fingerprint: 'b'.repeat(64), generation: 1, latency_ms: 1, risk: 'sensitive', permission: 'ask' } };
    return { child, client, context };
  }
  it('negotiates host context and uses the existing action identity and permission receipt', async () => {
    const { child, client, context } = await setupNativeAction();
    try {
      const decision = await client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined, context);
      expect(decision).toMatchObject({ kind: 'action', action: { actionType: 'native_tool', actionId: 'native-1' }, risk: 'sensitive', permission: 'ask' });
      expect(child.requests.at(-1).payload.native_tools).toEqual(context);
      expect((await client.resolveTaskActionPermission('tool-action', 1, 'native-1', true)).status).toBe('Executing');
    } finally { await client.stop(); }
  });
  it('accepts an explicit consent requirement for a read-only native tool', async () => {
    const { client, child, context } = await setupNativeAction();
    try {
      const input = { ...context, available_tools: ['zoom_get'] as Array<'zoom_get'> };
      const response = child.nextActionResponse as any;
      response.payload.action.value = JSON.stringify({ tool: 'zoom_get' }); response.payload.risk = 'read';
      expect(await client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined, input)).toMatchObject({ kind: 'action', permission: 'ask', risk: 'read' });
    } finally { await client.stop(); }
  });
  it.each(['absent-context', 'unavailable-tool', 'foreign-tab', 'policy-risk', 'policy-permission', 'coordinates', 'path', 'unknown-command', 'redacted-executable', 'missing-capability'])('rejects native %s before promoting ACK', async mutation => {
    const { child, client, context } = await setupNativeAction();
    try {
      const prior = structuredClone((client as any).taskContexts.get('tool-action'));
      if (mutation === 'missing-capability') child.nativeActions = false;
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_next_action') return envelope;
        const value = envelope.response.payload;
        if (mutation === 'unavailable-tool') value.action.value = JSON.stringify({ tool: 'zoom_get' });
        if (mutation === 'foreign-tab') value.action.value = JSON.stringify({ tool: 'tab_close', tab_id: 'foreign' });
        if (mutation === 'policy-risk') value.risk = 'read';
        if (mutation === 'policy-permission') value.permission = 'allow';
        if (mutation === 'coordinates') value.action.x = value.action.y = 1;
        if (mutation === 'path') value.action.value = JSON.stringify({ tool: 'copy_url', filePath: '/tmp/unauthorized' });
        if (mutation === 'unknown-command') value.action.value = '{"tool":"run_javascript"}';
        if (mutation === 'redacted-executable') value.action.value = null;
        return envelope;
      };
      if (mutation === 'missing-capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== 'agent.native-tool-actions.v1');
      await expect(client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined,
        mutation === 'absent-context' ? undefined : context)).rejects.toThrow();
      expect((client as any).taskContexts.get('tool-action')).toEqual(prior);
    } finally { await client.stop(); }
  });
  it.each([true, false])('accepts only sanitized native history, without weakening executable validation (sanitized=%s)', async sanitized => {
    const { child, client } = await setupNativeAction();
    try {
      child.mutateEnvelope = (envelope, request) => {
        if (request.type === 'agent_get_state') envelope.response.payload.state.last_action = {
          action_id: 'prior-native', action_type: 'native_tool', target_id: null, x: null, y: null,
          value: sanitized ? null : JSON.stringify({ tool: 'find', text: 'Private query', match_case: false }), thought: null, effect_dependency: 'independent' };
        return envelope;
      };
      const pending = client.getTaskState('tool-action');
      if (sanitized) expect((await pending)?.last_action).toMatchObject({ action_type: 'native_tool', value: null, thought: null });
      else await expect(pending).rejects.toThrow('task-state');
    } finally { await client.stop(); }
  });
  it('rejects stale or duplicate host assertions before wire without degrading legacy requests', async () => {
    const { child, client, context } = await setupNativeAction();
    try {
      for (const value of [{ ...context, available_tools: ['copy_url', 'copy_url'] }, { ...context, scope: { ...context.scope, generation: 2 } }, { ...context, scoped_tabs: ['\u0085'] }]) {
        const count = child.requests.length;
        await expect(client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined, value as any)).rejects.toThrow('native tool planning context');
        expect(child.requests).toHaveLength(count);
      }
    } finally { await client.stop(); }
  });
  it.each(['valid', 'scope', 'digest', 'identity', 'authorization', 'extra', 'family', 'ack', 'capability'])('checks the native single-use dispatch receipt before promoting metadata (%s)', async mutation => {
    const { child, client, context } = await setupNativeAction();
    try {
      const decision = await client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined, context);
      if (decision.kind !== 'action') throw new Error('Expected native proposal');
      await client.resolveTaskActionPermission('tool-action', 1, decision.action.actionId, true);
      const before = structuredClone((client as any).taskContexts.get('tool-action'));
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_begin_native_tool') return envelope;
        const reply = envelope.response.payload;
        if (mutation === 'scope') reply.scope.window_id = 'foreign';
        if (mutation === 'digest') reply.command_sha256 = 'a'.repeat(64);
        if (mutation === 'identity') reply.action_id = 'foreign';
        if (mutation === 'authorization') reply.dispatch_authorized = false;
        if (mutation === 'extra') reply.approved = true;
        if (mutation === 'family') envelope.response.type = 'agent_browser_tool_reviewed';
        if (mutation === 'ack') envelope.task_acknowledgement.action_id = 'foreign';
        return envelope;
      };
      if (mutation === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== 'agent.native-tool-dispatch.v1');
      if (mutation === 'valid') {
        const receipt = await client.beginNativeToolAction(context, decision.action);
        expect(receipt).toMatchObject({ action_id: decision.action.actionId, dispatch_authorized: true });
        receipt.scope.window_id = 'mutated'; expect(context.scope.window_id).toBe('window-test');
      } else {
        await expect(client.beginNativeToolAction(context, decision.action)).rejects.toThrow();
        expect((client as any).taskContexts.get('tool-action')).toEqual(before);
      }
    } finally { await client.stop(); }
  });

  it.each(['tab_activate', 'tab_create', 'tab_close'].flatMap(tool => ['valid', 'scope', 'digest', 'target', 'identity', 'extra', 'family', 'ack', 'capability', 'changed-current'].map(mutation => [tool, mutation])))('accepts tab scope change only with a correlated transition before ACK promotion (%s/%s)', async (tool, mutation) => {
    const { child, client, context } = await setupNativeAction();
    try {
      child.nativeTabTransition = true;
      (client as any).currentStatus.capabilities.push('agent.native-tab-transition.v1', 'agent.native-tab-observation.v1', 'agent.native-tool-observation.v1', 'agent.native-tab-creation.v1', 'agent.native-tab-self-close.v1');
      const known = structuredClone((client as any).taskContexts.get('tool-action'));
      const nativeCommand = tool === 'tab_create' ? { tool: 'tab_create' as const, url: 'https://example.test/new' } : tool === 'tab_close' ? { tool: 'tab_close' as const, tab_id: 'tab-test' } : { tool: 'tab_activate' as const, tab_id: 'other-tab' };
      const action = { actionId: 'activate-1', actionType: 'native_tool', value: JSON.stringify(nativeCommand) };
      const packet: NativeToolObservation = { schema_version: 1, before: context.scope, action_id: action.actionId,
        command_sha256: browserToolCommandDigest(nativeCommand),
        state: tool === 'tab_create' ? { kind: 'tab_creation', previous_tab_ids: ['tab-test'], tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab', created_tab_id: 'other-tab' } : tool === 'tab_close' ? { kind: 'tab_close_handover', tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab', closing_tab_id: 'tab-test' } : { kind: 'tabs', tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab' } };
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_transition_tab') return envelope;
        const reply = envelope.response.payload;
        if (mutation === 'scope') reply.before.window_id = 'foreign';
        if (mutation === 'digest') reply.command_sha256 = 'a'.repeat(64);
        if (mutation === 'target') reply.tab_id = 'foreign';
        if (mutation === 'identity') reply.action_id = 'foreign';
        if (mutation === 'extra') reply.approved = true;
        if (mutation === 'family') envelope.response.type = 'agent_native_tool_dispatch_started';
        if (mutation === 'ack') envelope.task_acknowledgement.tab_id = 'foreign';
        if (mutation === 'changed-current') (client as any).taskContexts.set('tool-action', { ...known, observation_generation: 2 });
        return envelope;
      };
      if (mutation === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== (tool === 'tab_create' ? 'agent.native-tab-creation.v1' : tool === 'tab_close' ? 'agent.native-tab-self-close.v1' : 'agent.native-tab-transition.v1'));
      if (mutation === 'valid') {
        const receipt = await client.transitionTaskTab(action, packet);
        expect((client as any).taskContexts.get('tool-action')).toMatchObject({ ...known, operation: 'agent_transition_tab', tab_id: 'other-tab', action_id: action.actionId, action_generation: 1 });
        receipt.before.window_id = 'mutated';
        expect((client as any).nativeTabTransitions.get('tool-action').before.window_id).toBe('window-test');
        await expect(client.transitionTaskTab(action, packet)).rejects.toThrow('Stale');
        if (tool === 'tab_close') await client.recordTaskActionResult('tool-action', 1, action, 'Controlled close dispatched', 'https://example.test/other', false, 'dispatched');
        const observedPacket: NativeToolObservation = tool === 'tab_close' ? { ...packet, state: { kind: 'tab_self_close', tab_ids: ['other-tab'], active_tab_id: 'other-tab', closing_tab_id: 'tab-test' } } : packet;
        await client.observeTask('tool-action', { profileId: 'profile-test', tabId: 'other-tab', generation: 2, url: 'https://example.test/other', title: 'Other', pageText: 'Other', fields: [], nodes: [], nativeTool: observedPacket });
        expect((client as any).taskContexts.get('tool-action').tab_id).toBe('other-tab');
        await client.observeTask('tool-action', { profileId: 'profile-test', tabId: 'other-tab', generation: 3, url: 'https://example.test/other', title: 'Other', pageText: 'Other', fields: [], nodes: [], nativeTool: { ...packet, state: { kind: 'unavailable', reason: 'context_changed' } } });
        expect((client as any).taskContexts.get('tool-action').observation_generation).toBe(3);
        await client.cancelTask('tool-action');
        expect((client as any).nativeTabTransitions.has('tool-action')).toBe(false);
      } else {
        await expect(client.transitionTaskTab(action, packet)).rejects.toThrow();
        expect((client as any).taskContexts.get('tool-action').tab_id).toBe('tab-test');
        expect((client as any).nativeTabTransitions.has('tool-action')).toBe(false);
      }
    } finally { await client.stop(); }
  });

  it.each(['tab_activate', 'tab_create', 'tab_close'])('reconciles a lost %s transition ACK without accepting a late old-scope reply', async tool => {
    const { child, client, context } = await setupNativeAction();
    try {
      (client as any).currentStatus.capabilities.push('agent.native-tab-transition.v1', 'agent.native-tab-observation.v1', 'agent.native-tab-creation.v1', 'agent.native-tab-self-close.v1');
      const nativeCommand = tool === 'tab_create' ? { tool: 'tab_create' as const, url: 'https://example.test/new' } : tool === 'tab_close' ? { tool: 'tab_close' as const, tab_id: 'tab-test' } : { tool: 'tab_activate' as const, tab_id: 'other-tab' };
      const action = { actionId: 'activate-lost', actionType: 'native_tool', value: JSON.stringify(nativeCommand) };
      const packet: NativeToolObservation = { schema_version: 1, before: context.scope, action_id: action.actionId,
        command_sha256: browserToolCommandDigest(nativeCommand), state: tool === 'tab_create' ? { kind: 'tab_creation', previous_tab_ids: ['tab-test'], tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab', created_tab_id: 'other-tab' } : tool === 'tab_close' ? { kind: 'tab_close_handover', tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab', closing_tab_id: 'tab-test' } : { kind: 'tabs', tab_ids: ['tab-test', 'other-tab'], active_tab_id: 'other-tab' } };
      let held: any;
      child.deferResponse = (envelope, request) => { if (request.type === 'agent_transition_tab') { held = envelope; return true; } return false; };
      await expect(client.request('agent_transition_tab', { task_id: 'tool-action', readback: packet }, 20)).rejects.toThrow();
      expect((client as any).taskContexts.get('tool-action').tab_id).toBe('tab-test');
      child.deferResponse = undefined;
      await client.transitionTaskTab(action, packet);
      const accepted = structuredClone((client as any).taskContexts.get('tool-action'));
      child.stdout.write(JSON.stringify(held) + '\n');
      await new Promise(resolve => setImmediate(resolve));
      expect((client as any).taskContexts.get('tool-action')).toEqual(accepted);
      expect(accepted.tab_id).toBe('other-tab');
    } finally { await client.stop(); }
  });

  it('cancels an undelivered dispatch receipt and ignores its late ACK', async () => {
    const { child, client, context } = await setupNativeAction();
    try {
      const decision = await client.nextTaskAction('tool-action', { profileId: 'profile-test', tabId: 'tab-test' }, undefined, 1000, undefined, undefined, context);
      if (decision.kind !== 'action') throw new Error('Expected native proposal');
      await client.resolveTaskActionPermission('tool-action', 1, decision.action.actionId, true);
      const before = structuredClone((client as any).taskContexts.get('tool-action'));
      let held: any;
      child.deferResponse = (envelope, request) => { if (request.type === 'agent_begin_native_tool') { held = envelope; return true; } return false; };
      const controller = new AbortController();
      const pending = client.beginNativeToolAction(context, decision.action, controller.signal);
      controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(child.requests.at(-1).type).toBe('cancel');
      child.stdout.write(`${JSON.stringify(held)}\n`);
      expect((client as any).taskContexts.get('tool-action')).toEqual(before);
    } finally { await client.stop(); }
  });

  it.each(['prepared', 'observed'].flatMap(stage => ['valid', 'scope', 'action', 'command', 'fingerprint', 'stage', 'closed', 'phase', 'extra', 'family', 'ack', 'capability', 'current'].map(mutation => [stage, mutation])))('validates terminal native reply before ACK/cache/events (%s/%s)', async (stage, mutation) => {
    const { child, client, context } = await setupNativeAction();
    try {
      (client as any).currentStatus.capabilities.push('agent.terminal-window-close.v1');
      const before = structuredClone((client as any).taskContexts.get('tool-action'));
      const action = { actionId: 'terminal-1', actionType: 'native_tool', value: JSON.stringify({ tool: 'tab_close', tab_id: 'tab-test' }) };
      const evidence: TerminalWindowCloseEvidence = { schema_version: 1, before: { ...context.scope }, action_id: action.actionId,
        command_sha256: browserToolCommandDigest({ tool: 'tab_close', tab_id: 'tab-test' }), state: stage === 'prepared'
          ? { kind: 'window_close_prepared', tab_ids: ['tab-test'], active_tab_id: 'tab-test' }
          : { kind: 'window_close_observed', tab_ids: [], active_tab_id: null, window_destroyed: true, closing_tab_destroyed: true } };
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_record_window_close') return envelope;
        const reply = envelope.response.payload;
        if (mutation === 'scope') reply.scope.window_id = 'foreign';
        if (mutation === 'action') reply.action_id = 'foreign';
        if (mutation === 'command') reply.command_sha256 = 'f'.repeat(64);
        if (mutation === 'fingerprint') reply.evidence_sha256 = 'f'.repeat(64);
        if (mutation === 'stage') reply.stage = stage === 'prepared' ? 'observed' : 'prepared';
        if (mutation === 'closed') reply.closed = !reply.closed;
        if (mutation === 'phase') reply.state.status = 'Completed';
        if (mutation === 'extra') reply.page_text = 'private';
        if (mutation === 'family') envelope.response.type = 'agent_action_result_accepted';
        if (mutation === 'ack') envelope.task_acknowledgement.action_id = 'foreign';
        if (mutation === 'current') (client as any).taskContexts.set('tool-action', { ...before, observation_generation: before.observation_generation + 1 });
        return envelope;
      };
      if (mutation === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== 'agent.terminal-window-close.v1');
      if (mutation === 'valid') {
        const result = await client.recordTerminalWindowClose(action, evidence);
        expect(result).toMatchObject({ stage, closed: stage === 'observed', state: { status: 'Executing' } });
        result.scope.window_id = 'changed'; expect(evidence.before.window_id).toBe('window-test');
        expect((client as any).taskContexts.get('tool-action')).toMatchObject({ operation: 'agent_record_window_close', action_id: action.actionId, observation_generation: before.observation_generation });
      } else {
        await expect(client.recordTerminalWindowClose(action, evidence)).rejects.toThrow();
        if (mutation !== 'current') expect((client as any).taskContexts.get('tool-action')).toEqual(before);
      }
    } finally { await client.stop(); }
  });

  async function setupTerminalAssessment() {
    const setup = await setupNativeAction();
    (setup.client as any).currentStatus.capabilities.push('agent.terminal-window-close.v1','agent.terminal-window-assessment.v1');
    const action = { actionId:'terminal-assess-1',actionType:'native_tool',value:JSON.stringify({tool:'tab_close',tab_id:'tab-test'}) };
    const evidence: NativeToolObservation | TerminalWindowCloseEvidence = {schema_version:1,before:{...setup.context.scope},action_id:action.actionId,
      command_sha256:browserToolCommandDigest({tool:'tab_close',tab_id:'tab-test'}),state:{kind:'window_close_observed',tab_ids:[],active_tab_id:null,window_destroyed:true,closing_tab_destroyed:true}};
    await setup.client.recordTerminalWindowClose(action,evidence);
    const effect: TerminalWindowDecision={kind:'effect',assessor:'local_reasoning',effect:'confirmed',impact:'nonblocking',uncertainty:null};
    return {...setup,action,evidence,effect};
  }

  it.each(['effect','complete','pending','uncertain'].flatMap(stage => ['valid','scope','action','native-hash','assessment-hash','decision','phase','operational','extra','ack','capability','family'].map(mutation => [stage,mutation])))('accepts terminal assessment before promotion (%s/%s)', async (stage,mutation) => {
    const {child,client,action,evidence,effect}=await setupTerminalAssessment();
    try {
      if(stage!=='effect') await client.assessTerminalWindowClose(action,evidence,effect);
      const before=structuredClone((client as any).taskContexts.get('tool-action')), phase=structuredClone((client as any).terminalStages.get('tool-action'));
      const decision: TerminalWindowDecision=stage==='effect'?effect:{kind:'goal',assessor:'local_reasoning',status:stage as 'complete'|'pending'|'uncertain',next_requirement:stage==='pending'?{kind:'action',missing_delivery:'Requested answer is absent',next_step:'Prepare the requested answer from sources'}:null};
      child.mutateEnvelope=(envelope,request)=>{
        if(request.type!=='agent_assess_window_close')return envelope;
        const p=envelope.response.payload;
        if(mutation==='scope')p.scope.window_id='foreign';
        if(mutation==='action')p.action_id='foreign';
        if(mutation==='native-hash')p.evidence_sha256='f'.repeat(64);
        if(mutation==='assessment-hash')p.assessment_sha256='f'.repeat(64);
        if(mutation==='decision'){if(stage==='effect')p.effect='uncertain';else p.status=stage==='complete'?'pending':'complete';}
        if(mutation==='phase')p.state.status='Planning';
        if(mutation==='operational')p.operational_status='unknown';
        if(mutation==='extra')p.page_text='private';
        if(mutation==='ack')envelope.task_acknowledgement.action_id='foreign';
        if(mutation==='family')envelope.response.type='agent_window_close_recorded';
        return envelope;
      };
      if(mutation==='capability')(client as any).currentStatus.capabilities=client.status.capabilities.filter(cap=>cap!=='agent.terminal-window-assessment.v1');
      if(mutation==='valid'){
        const receipt=await client.assessTerminalWindowClose(action,evidence,decision);
        expect(receipt.state.status).toBe(stage==='effect'?'Executing':stage==='complete'?'Completed':'Suspended');
        if(stage==='pending'||stage==='uncertain')expect(receipt.state.suspension_reason).toBe('native_scope_reconciliation');
        receipt.scope.window_id='changed';expect(evidence.before.window_id).toBe('window-test');
      }else{
        await expect(client.assessTerminalWindowClose(action,evidence,decision)).rejects.toThrow();
        expect((client as any).taskContexts.get('tool-action')).toEqual(before);expect((client as any).terminalStages.get('tool-action')).toEqual(phase);
      }
    }finally{await client.stop();}
  });

  it.each(['record','effect'])('rejects a late %s ACK after terminal goal acceptance',async stage=>{
    const {child,client,action,evidence,effect}=await setupTerminalAssessment();
    try{
      if(stage==='effect')await client.assessTerminalWindowClose(action,evidence,effect);
      let held:any;
      child.deferResponse=(envelope,request)=>{if((stage==='record'&&request.type==='agent_record_window_close')||(stage==='effect'&&request.type==='agent_assess_window_close'&&request.payload.assessment.decision.kind==='effect')){held=structuredClone(envelope);return true;}return false;};
      const stale=stage==='record'?client.recordTerminalWindowClose(action,evidence):client.assessTerminalWindowClose(action,evidence,effect);
      await new Promise(resolve=>setImmediate(resolve));expect(held).toBeDefined();child.deferResponse=undefined;
      if(stage==='record')await client.assessTerminalWindowClose(action,evidence,effect);
      await client.assessTerminalWindowClose(action,evidence,{kind:'goal',assessor:'local_reasoning',status:'complete',next_requirement:null});
      const before=structuredClone((client as any).taskContexts.get('tool-action')),phase=structuredClone((client as any).terminalStages.get('tool-action'));
      const rejected=expect(stale).rejects.toThrow();child.stdout.write(JSON.stringify(held)+'\n');await rejected;
      expect((client as any).taskContexts.get('tool-action')).toEqual(before);expect((client as any).terminalStages.get('tool-action')).toEqual(phase);
    }finally{await client.stop();}
  });

});

describe('native observation acceptance and evidence correlation', () => {
  async function setupNativeObservation() {
    const child = new FakeSidecarProcess(); child.nativeObservation = true; child.nativeTools = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('native-observed', 'Inspect native state', false, 'profile-test', 'tab-test', 'direct_local_action', 40, [], undefined, 'window-test');
    const page = { profileId: 'profile-test', tabId: 'tab-test', generation: 1, url: 'https://example.test', title: 'Public', pageText: 'Public', fields: [], nodes: [] };
    await client.observeTask('native-observed', page);
    const native: NativeToolObservation = { schema_version: 1, before: { task_id: 'native-observed', profile_id: 'profile-test', tab_id: 'tab-test', window_id: 'window-test',
      objective_revision: 1, generation: 1, observation_fingerprint: 'b'.repeat(64) }, action_id: 'native-1', command_sha256: 'c'.repeat(64), state: { kind: 'zoom', factor: 1.25, default_factor: 1 } };
    return { client, child, page, native };
  }
  it('accepts only matching native digest before allowing scoped effect evidence', async () => {
    const { client, page, native } = await setupNativeObservation();
    try {
      const observed = await client.observeTask('native-observed', { ...page, generation: 2, nativeTool: native });
      expect(observed.nativeToolFingerprint).toBe(nativeToolObservationDigest(native));
      const effect = { taskId: 'native-observed', objectiveRevision: 1, actionId: 'native-1', beforeGeneration: 1, afterGeneration: 2, effect: 'confirmed' as const, impact: 'nonblocking' as const,
        assessor: 'local_reasoning' as const, evidence: [{ generation: 1, source: 'page_observation', fingerprint: 'b'.repeat(64) }, { generation: 2, source: 'page_observation', fingerprint: 'b'.repeat(64) },
          { generation: 2, source: 'native_tool_observation', fingerprint: observed.nativeToolFingerprint! }] };
      expect((await client.assessTaskEffect(effect)).status).toBe('Planning');
      await expect(client.assessTaskEffect({ ...effect, actionId: 'foreign' })).rejects.toThrow('native tool evidence');
      await client.observeTask('native-observed', { ...page, generation: 3 });
      await expect(client.assessTaskEffect({ ...effect, afterGeneration: 3 })).rejects.toThrow('native tool evidence');
    } finally { await client.stop(); }
  });
  it.each([false,true])('requires negotiated clipboard evidence before IPC (negotiated=%s)',async negotiated=>{
    const {client,child,page,native}=await setupNativeObservation();let sent=false;
    try{
      native.state={kind:'clipboard_url',matches:true};
      if(negotiated)(client as any).currentStatus.capabilities.push('agent.native-clipboard-observation.v1');
      child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_observe')sent=true;return envelope;};
      if(negotiated){const response=await client.observeTask('native-observed',{...page,generation:2,nativeTool:native});expect(response.nativeToolFingerprint).toBe(nativeToolObservationDigest(native));}
      else await expect(client.observeTask('native-observed',{...page,generation:2,nativeTool:native})).rejects.toThrow('Native clipboard observation is not negotiated');
      expect(sent).toBe(negotiated);
    }finally{await client.stop();}
  });
  it.each([false,true])('requires negotiated page-file evidence before IPC (negotiated=%s)',async negotiated=>{
    const {client,child,page,native}=await setupNativeObservation();let sent=false;
    try{
      native.state={kind:'page_file',format:'html_complete',document_bytes:424,document_sha256:'d'.repeat(64),asset_files:2,asset_bytes:102,bundle_sha256:'e'.repeat(64)};
      if(negotiated)(client as any).currentStatus.capabilities.push('agent.native-page-observation.v1');
      child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_observe')sent=true;return envelope;};
      if(negotiated){const response=await client.observeTask('native-observed',{...page,generation:2,nativeTool:native});expect(response.nativeToolFingerprint).toBe(nativeToolObservationDigest(native));}
      else await expect(client.observeTask('native-observed',{...page,generation:2,nativeTool:native})).rejects.toThrow('Native page file observation is not negotiated');
      expect(sent).toBe(negotiated);
    }finally{await client.stop();}
  });
  it.each([false,true])('requires negotiated PDF evidence before IPC (negotiated=%s)',async negotiated=>{
    const {client,child,page,native}=await setupNativeObservation();let sent=false;
    try{
      native.state={kind:'pdf_file',bytes:18946,sha256:'d'.repeat(64)};
      if(negotiated)(client as any).currentStatus.capabilities.push('agent.native-pdf-observation.v1');
      child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_observe')sent=true;return envelope;};
      if(negotiated){const response=await client.observeTask('native-observed',{...page,generation:2,nativeTool:native});expect(response.nativeToolFingerprint).toBe(nativeToolObservationDigest(native));}
      else await expect(client.observeTask('native-observed',{...page,generation:2,nativeTool:native})).rejects.toThrow('Native PDF observation is not negotiated');
      expect(sent).toBe(negotiated);
    }finally{await client.stop();}
  });
  it('rejects tab inventory before IPC unless its additional capability was negotiated', async () => {
    const { client, child, page, native } = await setupNativeObservation(); let sent = false;
    try {
      native.state = { kind: 'tabs', tab_ids: ['tab-test'], active_tab_id: 'tab-test' };
      child.mutateEnvelope = (envelope, request) => { if (request.type === 'agent_observe') sent = true; return envelope; };
      const before = structuredClone((client as any).taskContexts.get('native-observed'));
      await expect(client.observeTask('native-observed', { ...page, generation: 2, nativeTool: native })).rejects.toThrow('Native tab observation is not negotiated');
      expect(sent).toBe(false);
      expect((client as any).taskContexts.get('native-observed')).toEqual(before);
    } finally { await client.stop(); }
  });
  it.each(['missing', 'digest', 'extra', 'ack', 'capability', 'scope', 'before-fingerprint'])('rejects invalid %s before promoting native/ACK context', async mutation => {
    const { client, child, page, native } = await setupNativeObservation();
    try {
      const previous = structuredClone((client as any).taskContexts.get('native-observed'));
      child.mutateEnvelope = (envelope, request) => {
        if (request.type !== 'agent_observe') return envelope;
        if (mutation === 'missing') delete envelope.response.payload.native_tool_fingerprint;
        if (mutation === 'digest') envelope.response.payload.native_tool_fingerprint = 'a'.repeat(64);
        if (mutation === 'extra') envelope.response.payload.approved = true;
        if (mutation === 'ack') envelope.task_acknowledgement.observation_generation++;
        return envelope;
      };
      if (mutation === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== 'agent.native-tool-observation.v1');
      if (mutation === 'scope') native.before.profile_id = 'foreign';
      if (mutation === 'before-fingerprint') native.before.observation_fingerprint = 'a'.repeat(64);
      await expect(client.observeTask('native-observed', { ...page, generation: 2, nativeTool: native })).rejects.toThrow();
      expect((client as any).taskContexts.get('native-observed')).toEqual(previous);
      expect((client as any).nativeObservationContexts.has('native-observed')).toBe(false);
    } finally { await client.stop(); }
  });

});


describe('terminal continuation acceptance before metadata and events', () => {
  it.each(['valid', 'capability', 'budget', 'recovery-budget', 'packet', 'phase', 'generation', 'ack', 'extra', 'missing'])('validates %s binding and requires a new observation', async mutation => {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryContext = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start();
    try {
      await client.startTask('terminal', 'Close then answer', false, 'profile-test', 'tab-test');
      await client.observeTask('terminal', { profileId: 'profile-test', tabId: 'tab-test', generation: 1, url: 'https://example.test', title: 'Public', pageText: 'Public', fields: [], nodes: [] });
      (client as any).currentStatus.capabilities.push('agent.terminal-task-continuation.v1');
      const before = structuredClone((client as any).taskContexts.get('terminal'));
      const budget = structuredClone(client.getTaskRecoveryContext('terminal')!);
      const packet = { schema_version: 1 as const, before: { task_id: 'terminal', profile_id: 'profile-test', tab_id: 'tab-test', window_id: 'old-window', objective_revision: 1, generation: 1, observation_fingerprint: before.observation_fingerprint },
        action_id: 'close', command_sha256: 'a'.repeat(64), evidence_sha256: 'c'.repeat(64), target: { profile_id: 'profile-test', tab_id: 'new-tab', window_id: 'new-window' } };
      child.mutateEnvelope = (envelope, request) => {
        if (request.type === 'agent_resume' && request.payload.terminal) {
          const payload = envelope.response.payload;
          payload.state = { ...payload.state, status: 'Planning', step_count: budget.action_budget_used, active_url: '' };
          payload.terminal_binding = { continuation: structuredClone(packet), awaiting_observation: true,
            action_budget_used: budget.action_budget_used, action_budget_limit: budget.action_budget_limit, planning_calls_used: 2, planning_calls_limit: 40 };
          Object.assign(envelope.task_acknowledgement, { tab_id: 'new-tab', action_id: 'close', action_generation: 1 });
          envelope.recovery_context.action_budget_used = budget.action_budget_used;
          if (mutation === 'budget') payload.terminal_binding.action_budget_limit++;
          if (mutation === 'recovery-budget') envelope.recovery_context.action_budget_limit++;
          if (mutation === 'packet') payload.terminal_binding.continuation.target.window_id = 'foreign';
          if (mutation === 'phase') payload.state.status = 'Suspended';
          if (mutation === 'generation') payload.observation_generation++;
          if (mutation === 'ack') envelope.task_acknowledgement.tab_id = 'foreign';
          if (mutation === 'extra') payload.terminal_binding.authorized = true;
          if (mutation === 'missing') delete payload.terminal_binding;
        }
        if (request.type === 'agent_observe' && request.payload.tab_id === 'new-tab') envelope.task_acknowledgement.tab_id = 'new-tab';
        return envelope;
      };
      if (mutation === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(cap => cap !== 'agent.terminal-task-continuation.v1');
      const count = child.requests.length;
      if (mutation === 'valid') {
        await expect(client.continueTerminalTask(packet)).resolves.toMatchObject({ state: { status: 'Planning' }, binding: { awaiting_observation: true } });
        expect(child.requests.at(-1).payload.additional_steps).toBe(0);
        expect((client as any).taskContexts.get('terminal').tab_id).toBe('new-tab');
        expect((client as any).terminalStages.get('terminal').stage).toBe('awaiting_observation');
        const after = child.requests.length;
        await expect(client.request('agent_next_action', { task_id: 'terminal' })).rejects.toThrow('fresh observation');
        await expect(client.resumeTask('terminal', { profileId: 'profile-test', tabId: 'new-tab' })).rejects.toThrow('fresh observation');
        expect(child.requests.length).toBe(after);
        await client.observeTask('terminal', { profileId: 'profile-test', tabId: 'new-tab', generation: 2, url: 'https://example.test/new', title: 'New', pageText: 'New', fields: [], nodes: [] });
        expect((client as any).terminalStages.has('terminal')).toBe(false);
      } else {
        await expect(client.continueTerminalTask(packet)).rejects.toThrow();
        expect((client as any).taskContexts.get('terminal')).toEqual(before);
        expect(client.getTaskRecoveryContext('terminal')).toEqual(budget);
        expect((client as any).terminalStages.has('terminal')).toBe(false);
        if (mutation === 'capability') expect(child.requests.length).toBe(count);
      }
    } finally { await client.stop(); }
  });
});

describe('host-mediated operational checkpoint writes', () => {
  const storage = () => ({ kind: 'private' as const, profile_id: 'profile-test', partition: 'private:checkpoint' });
  const minimize = (value: string) => ({ text: value.replaceAll('PRIVATE_CHECKPOINT_SENTINEL', '[redacted]'), needs_user_input: false });
  async function setup(capability = true) {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.checkpointWrites = capability;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); await client.startTask('checkpoint', 'Inspect the public source', false, 'profile-test', 'tab-test', 'direct_local_action');
    return { child, client };
  }
  it('minimizes every source and returns only a committed metadata receipt', async () => {
    const { child, client } = await setup();
    try {
      const receipt = await client.writeTaskCheckpoint('checkpoint', storage(), minimize, { isCurrent: () => true });
      expect(receipt).toMatchObject({ phase: 'committed', revision: 1 });
      const commit = child.requests.find(request => request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit').payload.checkpoint;
      expect(JSON.stringify(commit)).not.toContain('PRIVATE_CHECKPOINT_SENTINEL'); expect(JSON.stringify(commit)).not.toContain('[private-input:');
      expect(commit.texts[0].needs_user_input).toBe(true); expect(receipt).not.toHaveProperty('texts'); expect(receipt).not.toHaveProperty('authorized');
    } finally { await client.stop(100); }
  });
  it.each(['capability', 'owner', 'async-owner'])('refuses %s before requesting checkpoint preparation', async reason => {
    const { child, client } = await setup(reason !== 'capability');
    try {
      const isCurrent = reason === 'async-owner' ? (() => Promise.resolve(true)) as unknown as () => boolean : () => reason !== 'owner';
      await expect(client.writeTaskCheckpoint('checkpoint', storage(), minimize, { isCurrent })).rejects.toThrow();
      expect(child.requests.some(request => request.type === 'agent_checkpoint')).toBe(false);
    } finally { await client.stop(100); }
  });
  it.each(['minimizer', 'owner', 'revision', 'abort'])('does not commit after preparation when %s invalidates the snapshot', async reason => {
    const { child, client } = await setup(); let live = true; const controller = new AbortController();
    child.afterResponse = request => {
      if (request.type !== 'agent_checkpoint' || request.payload.checkpoint.phase !== 'prepare') return;
      if (reason === 'owner') live = false;
      if (reason === 'revision') (client as any).taskContexts.get('checkpoint').objective_revision++;
      if (reason === 'abort') controller.abort();
    };
    try {
      await expect(client.writeTaskCheckpoint('checkpoint', storage(), value => { if (reason === 'minimizer') throw new Error('Minimizer unavailable'); return minimize(value); },
        { isCurrent: () => live, signal: controller.signal })).rejects.toThrow();
      expect(child.requests.filter(request => request.type === 'agent_checkpoint').map(request => request.payload.checkpoint.phase)).toEqual(['prepare']);
    } finally { await client.stop(100); }
  });
  it('does not publish a late committed receipt after host ownership is revoked', async () => {
    const { child, client } = await setup(); let live = true;
    child.afterResponse = request => { if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit') live = false; };
    try {
      await expect(client.writeTaskCheckpoint('checkpoint', storage(), minimize, { isCurrent: () => live })).rejects.toThrow('owner');
      expect(child.requests.some(request => request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit')).toBe(true);
    } finally { await client.stop(100); }
  });
  it.each(['phase', 'foreign', 'source', 'revision', 'texts', 'authority', 'record-hash', 'jump'])('rejects malformed %s before accepting ACKs or lifecycle events', async mutation => {
    const { child, client } = await setup(); const before = structuredClone((client as any).taskContexts.get('checkpoint')); const beforeSequence = (client as any).lastEventSequence;
    const commit = ['record-hash', 'jump'].includes(mutation);
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_checkpoint') return envelope;
      const value = envelope.response.payload.result;
      if (mutation === 'phase') value.phase = 'restored';
      if (mutation === 'foreign') value.scope.profile_id = 'foreign';
      if (mutation === 'source') value.source_sha256 = 'invalid';
      if (mutation === 'revision') value.expected_revision = Number.MAX_SAFE_INTEGER;
      if (mutation === 'texts') value.texts = [false, 'text'];
      if (mutation === 'authority') value.authorized = true;
      if (mutation === 'record-hash') value.record_sha256 = 'invalid';
      if (mutation === 'jump') value.revision += 1;
      envelope.events = [{ protocol_version: 2, event_sequence: beforeSequence + 1, event: { type: 'lifecycle', payload: { state: 'error' } } }];
      return envelope;
    };
    try {
      const checkpoint = commit ? { phase: 'commit', storage: storage(), source_sha256: 'a'.repeat(64), expected_revision: 0, texts: [{ text: 'safe', needs_user_input: false }, { text: 'safe', needs_user_input: false }] }
        : { phase: 'prepare', storage: storage() };
      await expect(client.request('agent_checkpoint', { task_id: 'checkpoint', checkpoint })).rejects.toThrow();
      expect((client as any).taskContexts.get('checkpoint')).toEqual(before); expect(client.status.state).toBe('ready'); expect((client as any).lastEventSequence).toBe(beforeSequence);
    } finally { await client.stop(100); }
  });
  it('copies storage ownership before awaiting preparation', async () => {
    const { child, client } = await setup(); const owned = storage();
    child.afterResponse = request => { if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'prepare') owned.partition = 'private:replaced'; };
    try {
      const receipt = await client.writeTaskCheckpoint('checkpoint', owned, minimize, { isCurrent: () => true });
      expect(receipt.storage).toMatchObject({ partition: 'private:checkpoint' });
    } finally { await client.stop(100); }
  });
});

describe('task storage mode at admission', () => {
  const storage = () => ({ kind: 'private' as const, profile_id: 'profile', partition: 'private:session' });
  async function setup(supported = true) {
    const child = new FakeSidecarProcess(); child.taskStorage = supported;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); return { child, client };
  }
  it('copies and correlates explicit storage before asynchronous transport', async () => {
    const { child, client } = await setup();
    try {
      const mode = storage(); const pending = client.startTask('storage', 'Click', false, 'profile', 'tab', undefined, 40, [], undefined, undefined, mode);
      mode.partition = 'private:changed'; await pending;
      expect(child.requests.find(r => r.type === 'agent_start').payload.storage_scope).toEqual(storage());
    } finally { await client.stop(100); }
  });
  it('refuses unsupported private storage before sending agent_start', async () => {
    const { child, client } = await setup(false);
    try {
      await expect(client.startTask('storage', 'Click', false, 'profile', 'tab', undefined, 40, [], undefined, undefined, storage())).rejects.toThrow();
      expect(child.requests.some(r => r.type === 'agent_start')).toBe(false);
    } finally { await client.stop(100); }
  });
  it.each(['missing', 'normal', 'foreign', 'partition', 'extra', 'unsolicited'])('rejects %s mode before task metadata or lifecycle events', async mutation => {
    const { child, client } = await setup(); const sequence = (client as any).lastEventSequence;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_start') return envelope;
      const payload = envelope.response.payload;
      if (mutation === 'missing') delete payload.storage_scope;
      if (mutation === 'normal') payload.storage_scope = { kind: 'normal', profile_id: 'profile' };
      if (mutation === 'foreign') payload.storage_scope.profile_id = 'foreign';
      if (mutation === 'partition') payload.storage_scope.partition = 'private:other';
      if (mutation === 'extra') payload.storage_scope.authorized = true;
      if (mutation === 'unsolicited') payload.storage_scope = storage();
      envelope.events = [{ protocol_version: 2, event_sequence: sequence + 1, event: { type: 'lifecycle', payload: { state: 'error' } } }];
      return envelope;
    };
    try {
      await expect(client.startTask('storage', 'Click', false, 'profile', 'tab', undefined, 40, [], undefined, undefined, mutation === 'unsolicited' ? undefined : storage())).rejects.toThrow();
      expect((client as any).taskContexts.has('storage')).toBe(false); expect((client as any).lastEventSequence).toBe(sequence); expect(client.status.state).toBe('ready');
    } finally { await client.stop(100); }
  });
});

describe('durable dispatch checkpoint purpose', () => {
  const storage = { kind: 'private' as const, profile_id: 'profile', partition: 'private:session' };
  async function setup(capable = true) {
    const child = new FakeSidecarProcess(); child.checkpointWrites = true; child.checkpointDispatch = capable; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('dispatch', 'Inspect', false, 'profile', 'tab');
    // Fixture pending-action identity; native probe separately obtains a real Rust action.
    for (const contexts of [(child as any).taskContexts, (client as any).taskContexts]) Object.assign(contexts.get('dispatch'), { action_id: 'action-1', action_generation: 1, observation_generation: 1, observation_fingerprint: 'a'.repeat(64) });
    return { child, client };
  }
  const minimize = (text: string) => ({ text, needs_user_input: false });
  it('copies the requested action and carries it through both phases', async () => {
    const { child, client } = await setup(); const options = { isCurrent: () => true, dispatchActionId: 'action-1' };
    try {
      child.afterResponse = request => { if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'prepare') options.dispatchActionId = 'changed'; };
      const receipt = await client.writeTaskCheckpoint('dispatch', storage, minimize, options);
      expect(receipt.dispatch_action_id).toBe('action-1');
      expect(child.requests.filter(r => r.type === 'agent_checkpoint').map(r => r.payload.dispatch_action_id)).toEqual(['action-1', 'action-1']);
    } finally { await client.stop(100); }
  });
  it('binds to the Rust action after a non-action ACK clears the last operation action ID', async () => {
    const { client } = await setup();
    try {
      await client.getTaskState('dispatch'); expect((client as any).taskContexts.get('dispatch').action_id).toBeNull();
      expect((await client.writeTaskCheckpoint('dispatch', storage, minimize, { isCurrent: () => true, dispatchActionId: 'action-1' })).dispatch_action_id).toBe('action-1');
    } finally { await client.stop(100); }
  });
  it.each(['unsupported', 'foreign', 'invalid', 'stale-generation'])('rejects %s reservation before prepare transport', async reason => {
    const { child, client } = await setup(reason !== 'unsupported');
    if (reason === 'stale-generation') (client as any).taskContexts.get('dispatch').action_generation = 2;
    try {
      await expect(client.writeTaskCheckpoint('dispatch', storage, minimize, { isCurrent: () => true, dispatchActionId: reason === 'foreign' ? 'other' : reason === 'invalid' ? '../bad' : 'action-1' })).rejects.toThrow();
      expect(child.requests.some(r => r.type === 'agent_checkpoint')).toBe(false);
    } finally { await client.stop(100); }
  });
  it.each(['missing', 'foreign', 'unsolicited'])('rejects %s reservation echo before lifecycle/ACK state promotion', async mutation => {
    const { child, client } = await setup(); const before = structuredClone((client as any).taskContexts.get('dispatch')); const sequence = (client as any).lastEventSequence;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_checkpoint') return envelope;
      const result = envelope.response.payload.result;
      if (mutation === 'missing') delete result.dispatch_action_id; else result.dispatch_action_id = 'other';
      envelope.events = [{ protocol_version: 2, event_sequence: sequence + 1, event: { type: 'lifecycle', payload: { state: 'error' } } }]; return envelope;
    };
    try {
      await expect(client.writeTaskCheckpoint('dispatch', storage, minimize, { isCurrent: () => true, ...(mutation === 'unsolicited' ? {} : { dispatchActionId: 'action-1' }) })).rejects.toThrow();
      expect((client as any).taskContexts.get('dispatch')).toEqual(before); expect((client as any).lastEventSequence).toBe(sequence); expect(client.status.state).toBe('ready');
    } finally { await client.stop(100); }
  });
  it('does not commit when a different pending action appears after preparation', async () => {
    const { child, client } = await setup();
    child.afterResponse = request => { if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'prepare') (client as any).taskContexts.get('dispatch').action_id = 'other'; };
    try {
      await expect(client.writeTaskCheckpoint('dispatch', storage, minimize, { isCurrent: () => true, dispatchActionId: 'action-1' })).rejects.toThrow();
      expect(child.requests.filter(r => r.type === 'agent_checkpoint').map(r => r.payload.checkpoint.phase)).toEqual(['prepare']);
    } finally { await client.stop(100); }
  });
});

describe('operational failure suspension preserves task identity', () => {
  async function setup(capable = true) {
    const child = new FakeSidecarProcess(); child.operationalCapture = capable; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('suspend', 'Inspect', false, 'profile', 'tab'); return { child, client };
  }
  it('requests recoverable suspension rather than cancellation with negotiated capability', async () => {
    const { child, client } = await setup();
    try {
      expect((await client.pauseTask('suspend', 'Persistence unconfirmed', true)).status).toBe('Suspended');
      expect(child.requests.at(-1).payload.operational_failure).toBe(true); expect(child.requests.some(r => r.type === 'agent_cancel')).toBe(false);
    } finally { await client.stop(100); }
  });
  it('accepts a negotiated observation-only suspension without requiring operational recovery', async () => {
    const child = new FakeSidecarProcess(); child.observationSuspension = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('suspend', 'Inspect', false, 'profile', 'tab');
    try {
      expect((await client.pauseTask('suspend', 'Observation unstable', 'observation')).status).toBe('Suspended');
      expect(child.requests.at(-1).payload).toMatchObject({ observation_only: true });
      expect(child.requests.at(-1).payload.operational_failure).toBeUndefined();
    } finally { await client.stop(100); }
  });
  it.each(['wrong-family', 'wrong-reason', 'wrong-status'])('rejects %s observation suspension before promoting state', async mutation => {
    const child = new FakeSidecarProcess(); child.observationSuspension = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child) as any });
    await client.start(); await client.startTask('suspend', 'Inspect', false, 'profile', 'tab');
    const before = structuredClone((client as any).taskContexts.get('suspend'));
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_pause') return envelope;
      if (mutation === 'wrong-family') envelope.response.type = 'agent_action_result_accepted';
      if (mutation === 'wrong-reason') envelope.response.payload.state.suspension_reason = 'global_action_budget';
      if (mutation === 'wrong-status') envelope.response.payload.state.status = 'Paused';
      return envelope;
    };
    try {
      await expect(client.pauseTask('suspend', 'Observation unstable', 'observation')).rejects.toThrow();
      expect((client as any).taskContexts.get('suspend')).toEqual(before);
    } finally { await client.stop(100); }
  });
  it('refuses operational suspension without capability before transport', async () => {
    const { child, client } = await setup(false);
    try { await expect(client.pauseTask('suspend', 'Persistence unconfirmed', true)).rejects.toThrow(); expect(child.requests.some(r => r.type === 'agent_pause')).toBe(false); }
    finally { await client.stop(100); }
  });
  it.each(['unsolicited', 'wrong-family', 'wrong-reason', 'wrong-status', 'foreign-ack'])('rejects %s before lifecycle or task metadata promotion', async mutation => {
    const { child, client } = await setup(); const before = structuredClone((client as any).taskContexts.get('suspend')); const sequence = (client as any).lastEventSequence;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_pause') return envelope;
      if (mutation === 'unsolicited') { envelope.response.type = 'agent_suspended'; envelope.response.payload.state.status = 'Suspended'; envelope.response.payload.state.suspension_reason = 'resource_unavailable'; }
      if (mutation === 'wrong-family') envelope.response.type = 'agent_action_result_accepted';
      if (mutation === 'wrong-reason') envelope.response.payload.state.suspension_reason = 'global_action_budget';
      if (mutation === 'wrong-status') envelope.response.payload.state.status = 'Paused';
      if (mutation === 'foreign-ack') envelope.task_acknowledgement.profile_id = 'foreign';
      envelope.events = [{ protocol_version: 2, event_sequence: sequence + 1, event: { type: 'lifecycle', payload: { state: 'error' } } }]; return envelope;
    };
    try {
      await expect(client.pauseTask('suspend', 'Persistence unconfirmed', mutation !== 'unsolicited')).rejects.toThrow();
      expect((client as any).taskContexts.get('suspend')).toEqual(before); expect((client as any).lastEventSequence).toBe(sequence); expect(client.status.state).toBe('ready');
    } finally { await client.stop(100); }
  });
});


describe('trusted operational storage release', () => {
  it('requires negotiated capability and validates a detached storage scope', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    try {
      await client.start();
      await expect(client.releaseOperationalStorage({kind:'normal',profile_id:'profile'})).rejects.toThrow(/unsupported/);
      expect(child.requests.some(r => r.type === 'operational_storage_release')).toBe(false);
    } finally { await client.stop(); }
  });

  it('retires exact private metadata and then all metadata of a deleted profile', async () => {
    const child = new FakeSidecarProcess(); child.storageRelease = true; child.taskStorage = true; child.acknowledgeOperations = true;
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    try {
      await client.start();
      for (const [id, partition] of [['one','private:one'],['two','private:two']]) await client.startTask(id,'Inspect',false,'profile',id,'direct_local_action',40,[],undefined,undefined,{kind:'private',profile_id:'profile',partition});
      expect(client.hasKnownTaskScope('one',{profileId:'profile',tabId:'one'})).toBe(true);
      await client.releaseOperationalStorage({kind:'private',profile_id:'profile',partition:'private:one'});
      expect(client.hasKnownTaskScope('one',{profileId:'profile',tabId:'one'})).toBe(false);
      expect(client.hasKnownTaskScope('two',{profileId:'profile',tabId:'two'})).toBe(true);
      await client.releaseOperationalStorage({kind:'normal',profile_id:'profile'});
      expect(client.hasKnownTaskScope('two',{profileId:'profile',tabId:'two'})).toBe(false);
    } finally { await client.stop(); }
  });

  it.each(['scope','version','field','family','events','ack','recovery'])('rejects invalid release %s before attached events or metadata', async mutation => {
    const child = new FakeSidecarProcess(); child.storageRelease = true;
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'operational_storage_release') return envelope;
      if (mutation === 'scope') envelope.response.payload.storage.profile_id = 'other';
      if (mutation === 'version') envelope.response.payload.schema_version = 2;
      if (mutation === 'field') envelope.response.payload.path = 'PRIVATE_SENTINEL';
      if (mutation === 'family') envelope.response.type = 'agent_strategy_accepted';
      if (mutation === 'events') envelope.events = [{protocol_version:2,event_sequence:999,event:{type:'lifecycle',payload:{state:'error'}}}];
      if (mutation === 'ack') envelope.task_acknowledgement = {};
      if (mutation === 'recovery') envelope.recovery_context = {};
      return envelope;
    };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    try {
      await client.start();
      await expect(client.releaseOperationalStorage({kind:'normal',profile_id:'profile'})).rejects.toThrow(/release response/);
      expect(client.status.state).toBe('ready');
    } finally { await client.stop(); }
  });
});


describe('cancelable provider text', () => {
  it('requires negotiated text cancellation before sending an assessment with a signal', async () => {
    const child=new FakeSidecarProcess(),client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
    try{await client.start();await expect(client.planWithProvider('ollama','fixture',[{role:'user',content:'Public assessment'}],{signal:new AbortController().signal})).rejects.toThrow('Cancelable provider text capability');expect(child.requests.some(r=>r.type==='macro_plan')).toBe(false);}finally{await client.stop();}
  });
  it('cancels a stalled text assessment by its request ID and rejects before accepting a late result', async () => {
    const child=new FakeSidecarProcess(false,2,'macro_plan');child.textCancellation=true;
    const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
    try{await client.start();const abort=new AbortController();const pending=client.planWithProvider('ollama','fixture',[{role:'user',content:'Public assessment'}],{signal:abort.signal});const rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});
      const original=child.requests.find(r=>r.type==='macro_plan');expect(original).toBeDefined();abort.abort();await rejected;
      expect(child.requests.some(r=>r.type==='cancel'&&r.payload.target_request_id===original.request_id)).toBe(true);
      child.stdout.write(JSON.stringify({protocol_version:2,request_id:original.request_id,response:{type:'macro_plan_output',payload:{provider:'ollama',model:'fixture',text:'LATE_FIXTURE_TEXT'}},events:[{protocol_version:2,event_sequence:999,event:{type:'lifecycle',payload:{state:'error'}}}]})+'\n');
      expect(client.status.state).toBe('ready');
    }finally{await client.stop();}
  });
});


describe('operational recovery admission response correlation', () => {
  const entry = () => ({task_id:'recover',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Compare public results',needs_user_input:true,stage:'dispatch_reserved' as const,disposition:'suspended' as const,
    budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false});
  const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
  function setup() {
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;
    child.recoveryAdmission=true;
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});
    return {client,child};
  }
  it('establishes only the acknowledged fresh suspended scope and normal storage binding', async () => {
    const {client}=setup();await client.start();
    const receipt=await client.admitOperationalRecovery('profile',entry(),target);
    expect(receipt).toMatchObject({claimed_revision:5,needs_user_input:true,budget:entry().budget});
    expect((client as any).taskContexts.get('recover')).toMatchObject({profile_id:'profile',tab_id:'fresh-tab',objective_revision:2,observation_generation:0,action_id:null});
    expect((client as any).taskStorageScopes.get('recover')).toEqual({kind:'normal',profile_id:'profile'});
    await client.stop(100);
  });
  it.each(['profile','budget','claim','executing','old-action','ack-scope','missing-input','floor'])('rejects mismatched %s before accepting scope', async mutation => {
    const {client,child}=setup();await client.start();
    child.mutateEnvelope=(envelope,request)=>{
      if(request.type==='agent_recovery_admit') {
        const p=envelope.response.payload;
        if(mutation==='profile')p.receipt.source.target.profile_id='other';
        if(mutation==='budget')p.receipt.budget.planning_used=0;
        if(mutation==='claim')p.receipt.claimed_revision=4;
        if(mutation==='executing')p.state.status='Executing';
        if(mutation==='old-action')p.state.last_action={action_id:'old',action_type:'click',target_id:1,x:null,y:null,value:null,thought:null,effect_dependency:'independent'};
        if(mutation==='ack-scope')envelope.task_acknowledgement.tab_id='old-tab';
        if(mutation==='missing-input')p.receipt.needs_user_input=false;
        if(mutation==='floor')p.receipt.observation_floor=Number.MAX_SAFE_INTEGER;
      }
      return envelope;
    };
    await expect(client.admitOperationalRecovery('profile',entry(),target)).rejects.toThrow();
    expect(child.requests.filter(r=>r.type==='agent_recovery_admit')).toHaveLength(1);
    expect((client as any).taskContexts.has('recover')).toBe(false);
    expect((client as any).taskStorageScopes.has('recover')).toBe(false);
    await client.stop(100);
  });
  it('rejects absent capability, live owner and aborted admission before sending', async () => {
    const {client,child}=setup();await client.start();const controller=new AbortController();controller.abort();
    await expect(client.admitOperationalRecovery('profile',entry(),target,false,controller.signal)).rejects.toThrow();
    await expect(client.admitOperationalRecovery('profile',{...entry(),active_owner:true},target)).rejects.toThrow(/owner/);
    (client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((v:string)=>v!=='agent.operational-recovery-admission.v1');
    await expect(client.admitOperationalRecovery('profile',entry(),target)).rejects.toThrow(/unsupported/);
    expect(child.requests.some(r=>r.type==='agent_recovery_admit')).toBe(false);await client.stop(100);
  });
});


describe('fresh observation while operational recovery remains gated', () => {
  const entry=()=>({task_id:'fresh-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect results',needs_user_input:true,stage:'authorized' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false});
  const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
  const observation=()=>({profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test/',title:'Public',pageText:'Fresh public receipt',fields:[],nodes:[]});
  async function setup() {
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryAdmission=true;child.recoveryObservation=true;
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
    const receipt=await client.admitOperationalRecovery('profile',entry(),target);return {client,child,receipt};
  }
  it('binds a new observation to the acknowledged claim without changing admission budget', async () => {
    const {client,child,receipt}=await setup();const result=await client.observeRecoveredTask('fresh-recovery','fresh-window',observation());
    expect(result).toMatchObject({generation:6,acceptedNodes:0,observationFingerprint:'b'.repeat(64)});
    expect((client as any).taskContexts.get('fresh-recovery')).toMatchObject({observation_generation:6,action_id:null});
    expect((client as any).recoveryAdmissions.get('fresh-recovery')).toEqual(receipt);
    expect(child.requests.find(r=>r.type==='agent_observe').payload.recovery).toEqual({schema_version:1,window_id:'fresh-window',objective_revision:2,claimed_revision:5,claimed_sha256:'d'.repeat(64)});
    await client.cancelTask('fresh-recovery');expect((client as any).recoveryAdmissions.has('fresh-recovery')).toBe(false);
    await expect(client.observeRecoveredTask('fresh-recovery','fresh-window',observation())).rejects.toThrow(/No accepted/);await client.stop(100);
  });
  it.each(['claim','window','revision','executing','budget','url','old-action','ack-generation','legacy-type','accepted-nodes'])('rejects mismatched %s before accepting observation', async mutation=>{
    const {client,child,receipt}=await setup();
    child.mutateEnvelope=(envelope,request)=>{
      if(request.type==='agent_observe') {
        const p=envelope.response.payload;
        if(mutation==='claim')p.binding.claimed_sha256='0'.repeat(64);
        if(mutation==='window')p.binding.window_id='other-window';
        if(mutation==='revision')p.binding.objective_revision=3;
        if(mutation==='executing')p.state.status='Executing';
        if(mutation==='budget')p.state.step_count=0;
        if(mutation==='url')p.state.active_url='https://old.invalid/';
        if(mutation==='old-action')p.state.last_action={action_id:'old',action_type:'click',target_id:1,x:null,y:null,value:null,thought:null};
        if(mutation==='ack-generation')envelope.task_acknowledgement.observation_generation=5;
        if(mutation==='legacy-type'){envelope.response.type='agent_observed';delete p.binding;delete p.state;}
        if(mutation==='accepted-nodes')p.accepted_nodes=1;
      }return envelope;
    };
    await expect(client.observeRecoveredTask('fresh-recovery','fresh-window',observation())).rejects.toThrow();
    expect(child.requests.filter(r=>r.type==='agent_observe')).toHaveLength(1);expect((client as any).taskContexts.get('fresh-recovery').observation_generation).toBe(0);
    expect((client as any).recoveryAdmissions.get('fresh-recovery')).toEqual(receipt);await client.stop(100);
  });
  it.each(['valid','budget','independent'])('validates %s recovery metadata before accepting context', async mutation=>{
    const {client,child}=await setup();child.recoveryContext=true;child.recoveryCounters=true;
    (client as any).currentStatus.capabilities.push('agent.recovery-context.v1','agent.recovery-counters.v1');
    child.mutateEnvelope=(envelope,request)=>{
      if(request.type==='agent_observe') {envelope.recovery_context.action_budget_limit=mutation==='budget'?44:4;envelope.recovery_context.requires_independent_recovery=mutation!=='independent';}
      return envelope;
    };
    const pending=client.observeRecoveredTask('fresh-recovery','fresh-window',observation());
    if(mutation==='valid') {await pending;expect(client.getTaskRecoveryContext('fresh-recovery')).toMatchObject({action_budget_used:1,action_budget_limit:4,requires_independent_recovery:true});}
    else {await expect(pending).rejects.toThrow();expect((client as any).taskContexts.get('fresh-recovery').observation_generation).toBe(0);}
    await client.stop(100);
  });
  it('refuses unaccepted owner, wrong window, old generation, missing capability and pre-abort before transport', async()=>{
    const {client,child}=await setup();const controller=new AbortController();controller.abort();
    await expect(client.observeRecoveredTask('unknown','fresh-window',observation())).rejects.toThrow();
    await expect(client.observeRecoveredTask('fresh-recovery','other-window',observation())).rejects.toThrow();
    await expect(client.observeRecoveredTask('fresh-recovery','fresh-window',{...observation(),generation:5})).rejects.toThrow();
    await expect(client.observeRecoveredTask('fresh-recovery','fresh-window',observation(),controller.signal)).rejects.toThrow();
    (client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((v:string)=>v!=='agent.operational-recovery-observation.v1');
    await expect(client.observeRecoveredTask('fresh-recovery','fresh-window',observation())).rejects.toThrow();
    expect(child.requests.some(r=>r.type==='agent_observe')).toBe(false);await client.stop(100);
  });
});


describe('goal assessment while operational recovery remains gated', () => {
  async function setup(needsUserInput=true,answerCapability=false) {
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryAdmission=true;child.recoveryObservation=true;child.recoveryGoal=true;child.completionAnswer=answerCapability;
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
    const entry={task_id:'goal-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect results',needs_user_input:needsUserInput,stage:'authorized' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});
    await client.observeRecoveredTask('goal-recovery','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test/',title:'Public',pageText:'Public',fields:[],nodes:[]});
    const assessment={taskId:'goal-recovery',objectiveRevision:2,generation:6,observationFingerprint:'b'.repeat(64),completed:false,status:'pending' as const,assessor:'local_reasoning' as const,
      evidence:[{generation:6,source:'page_observation' as const,fingerprint:'b'.repeat(64)}],quote:undefined,explanation:'Independent evaluation fixture with ação and “evidence”',
      nextRequirement:{kind:'observation' as const,missing_delivery:'Historical effect uncertain',next_step:'Acquire independent evidence'}};
    return {client,child,assessment};
  }
  it('includes the separate answer in the recovered assessment digest',async()=>{
    const {client,child,assessment}=await setup(false,true);
    const answer={schemaVersion:1 as const,text:'Resposta pública 37. 🧭'};
    const result=await client.assessRecoveredTaskGoal('fresh-window',{...assessment,completed:true,status:'complete',quote:'Public',nextRequirement:undefined,answer});
    const wire=child.requests.find(r=>r.type==='agent_completion_assessment').payload.assessment;
    expect(wire.answer).toEqual({schema_version:1,text:answer.text});expect(result.assessmentSha256).toBe(createHash('sha256').update(JSON.stringify(wire)).digest('hex'));
    await client.stop(100);
  });
  it('accepts a bound suspended receipt and a digest of the immutable typed request',async()=>{
    const {client,child,assessment}=await setup();const result=await client.assessRecoveredTaskGoal('fresh-window',assessment);
    expect(result.status).toBe('pending');expect(result.state.status).toBe('Suspended');expect(result.assessmentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(child.requests.filter(r=>r.type==='agent_completion_assessment')).toHaveLength(1);expect((client as any).taskContexts.get('goal-recovery').observation_generation).toBe(6);await client.stop(100);
  });
  it('accepts an uncertain recovered assessment without inventing an actionable next step',async()=>{
    const {client,child,assessment}=await setup(false);
    const result=await client.assessRecoveredTaskGoal('fresh-window',{...assessment,status:'uncertain',completed:false,nextRequirement:undefined});
    const wire=child.requests.find(r=>r.type==='agent_completion_assessment').payload.assessment;
    expect(wire).toMatchObject({status:'uncertain',completed:false,next_requirement:null});
    expect(result.status).toBe('uncertain');await client.stop(100);
  });
  it.each(['claim','generation','fingerprint','digest','status','executing','budget','url','old-action','ack-generation','legacy-type'])('rejects %s before accepting events or context',async mutation=>{
    const {client,child,assessment}=await setup();
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_completion_assessment') {
      const p=envelope.response.payload;
      if(mutation==='claim')p.binding.claimed_sha256='0'.repeat(64);
      if(mutation==='generation')p.generation=5;
      if(mutation==='fingerprint')p.observation_fingerprint='0'.repeat(64);
      if(mutation==='digest')p.assessment_sha256='0'.repeat(64);
      if(mutation==='status')p.status='complete';
      if(mutation==='executing')p.state.status='Executing';
      if(mutation==='budget')p.state.step_count=0;
      if(mutation==='url')p.state.active_url='https://old.invalid/';
      if(mutation==='old-action')p.state.last_action={action_id:'old'};
      if(mutation==='ack-generation')envelope.task_acknowledgement.observation_generation=5;
      if(mutation==='legacy-type')envelope.response.type='agent_completion_assessed';
    }return envelope;};
    await expect(client.assessRecoveredTaskGoal('fresh-window',assessment)).rejects.toThrow();expect(child.requests.filter(r=>r.type==='agent_completion_assessment')).toHaveLength(1);
    expect((client as any).taskContexts.get('goal-recovery').observation_generation).toBe(6);await client.stop(100);
  });
  it.each(['capability','missing-input','visual','old-generation','window','abort'])('rejects %s before transport',async mutation=>{
    const {client,child,assessment}=await setup();const a:any=structuredClone(assessment);let window='fresh-window';const controller=new AbortController();
    if(mutation==='capability')(client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((c:string)=>c!=='agent.operational-recovery-goal-assessment.v1');
    if(mutation==='missing-input'){a.completed=true;a.status='complete';a.quote='Public';a.nextRequirement=null;}
    if(mutation==='visual')a.evidence[0].source='visual_reasoning_model';
    if(mutation==='old-generation')a.generation=5;
    if(mutation==='window')window='other';
    if(mutation==='abort')controller.abort();
    await expect(client.assessRecoveredTaskGoal(window,a,controller.signal)).rejects.toThrow();expect(child.requests.filter(r=>r.type==='agent_completion_assessment')).toHaveLength(0);await client.stop(100);
  });
});


describe('historical effect during gated operational recovery',()=>{
  async function setup(stage:'authorized'|'planning'='authorized') {
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryAdmission=true;child.recoveryObservation=true;child.recoveryEffect=true;
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
    const entry={task_id:'effect-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect results',needs_user_input:true,stage,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});
    await client.observeRecoveredTask('effect-recovery','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test/',title:'Public',pageText:'Public',fields:[],nodes:[]});
    const assessment={taskId:'effect-recovery',objectiveRevision:2,actionId:'old-action',beforeGeneration:5,afterGeneration:6,effect:'uncertain' as const,impact:'requires_adaptation' as const,
      evidence:[{generation:5,source:'page_observation',fingerprint:'a'.repeat(64)},{generation:6,source:'page_observation',fingerprint:'b'.repeat(64)}],assessor:'local_reasoning' as const,uncertainty:'Original evidence absent; causation unknown'};
    return {client,child,assessment};
  }
  it('reads historical metadata and records uncertainty with no executable old action in the ACK',async()=>{
    const {client,child,assessment}=await setup();expect(AGENT_PROTOCOL_VERSION).toBe(2);
    const context=await client.getRecoveryAssessmentContext('effect-recovery','fresh-window');expect(context.historical_before_available).toBe(false);expect(context.historical_expectation?.action_id).toBe('old-action');
    const result=await client.assessRecoveredTaskEffect(context,assessment);expect(result.effect).toBe('uncertain');expect(result.state.status).toBe('Suspended');
    expect((client as any).taskContexts.get('effect-recovery').action_id).toBeNull();expect(child.requests.filter(r=>r.type==='agent_effect_assessment')).toHaveLength(1);await client.stop(100);
  });
  it('refuses a recovery variant for ordinary state lookup before changing context',async()=>{
    const {client,child}=await setup();const before=structuredClone((client as any).taskContexts.get('effect-recovery'));
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_get_state'){envelope.response.type='agent_recovery_assessment_context';envelope.response.payload={context:{},state:{task_id:'effect-recovery',status:'Suspended',step_count:1,active_url:'',last_action:null,error_message:null}};}return envelope;};
    await expect(client.getTaskState('effect-recovery')).rejects.toThrow();expect((client as any).taskContexts.get('effect-recovery')).toEqual(before);await client.stop(100);
  });
  it('reports no historical expectation for a planning-only source',async()=>{
    const {client,assessment}=await setup('planning');const context=await client.getRecoveryAssessmentContext('effect-recovery','fresh-window');
    expect(context.historical_expectation).toBeNull();expect(context.awaiting_historical_effect).toBe(false);await expect(client.assessRecoveredTaskEffect(context,assessment)).rejects.toThrow();await client.stop(100);
  });
  it.each(['claim','generation','history-hash','history-task','raw-before','hidden-uncertainty','unexpected-command','missing-input','executing','ack-generation','legacy-type'])('rejects %s context before state acceptance',async mutation=>{
    const {client,child}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_get_state'&&request.payload.recovery){const p=envelope.response.payload,c=p.context;
      if(mutation==='claim')c.binding.claimed_sha256='0'.repeat(64);
      if(mutation==='generation')c.generation=5;
      if(mutation==='history-hash')c.historical_expectation_sha256='0'.repeat(64);
      if(mutation==='history-task')c.historical_expectation.task_id='other';
      if(mutation==='raw-before')c.historical_before_available=true;
      if(mutation==='hidden-uncertainty')c.awaiting_historical_effect=false;
      if(mutation==='unexpected-command')c.command='click';
      if(mutation==='missing-input')c.needs_user_input=false;
      if(mutation==='executing')p.state.status='Executing';
      if(mutation==='ack-generation')envelope.task_acknowledgement.observation_generation=5;
      if(mutation==='legacy-type')envelope.response.type='agent_state';
    }return envelope;};await expect(client.getRecoveryAssessmentContext('effect-recovery','fresh-window')).rejects.toThrow();expect(child.requests.filter(r=>r.type==='agent_get_state')).toHaveLength(1);await client.stop(100);
  });
  it.each(['claim','history-hash','digest','confirmed','impact','generation','budget','old-action','ack-action','legacy-type'])('rejects %s effect receipt before state acceptance',async mutation=>{
    const {client,child,assessment}=await setup();const context=await client.getRecoveryAssessmentContext('effect-recovery','fresh-window');
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_effect_assessment'){const p=envelope.response.payload;
      if(mutation==='claim')p.recovery.binding.claimed_sha256='0'.repeat(64);
      if(mutation==='history-hash')p.recovery.historical_expectation_sha256='0'.repeat(64);
      if(mutation==='digest')p.assessment_sha256='0'.repeat(64);
      if(mutation==='confirmed')p.effect='confirmed';
      if(mutation==='impact')p.impact='nonblocking';
      if(mutation==='generation')p.generation=5;
      if(mutation==='budget')p.state.step_count=0;
      if(mutation==='old-action')p.state.last_action={action_id:'old'};
      if(mutation==='ack-action'){envelope.task_acknowledgement.action_id='old-action';envelope.task_acknowledgement.action_generation=5;}
      if(mutation==='legacy-type')envelope.response.type='agent_effect_assessment_accepted';
    }return envelope;};await expect(client.assessRecoveredTaskEffect(context,assessment)).rejects.toThrow();expect(child.requests.filter(r=>r.type==='agent_effect_assessment')).toHaveLength(1);await client.stop(100);
  });
  it.each(['capability','confirmed','not-confirmed','visual','missing-uncertainty','stale-context','old-action','abort'])('rejects %s effect request before transport',async mutation=>{
    const {client,child,assessment}=await setup();const context=await client.getRecoveryAssessmentContext('effect-recovery','fresh-window');const a:any=structuredClone(assessment);const controller=new AbortController();
    if(mutation==='capability')(client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((c:string)=>c!=='agent.operational-recovery-effect-assessment.v1');
    if(mutation==='confirmed')a.effect='confirmed';if(mutation==='not-confirmed')a.effect='not_confirmed';if(mutation==='visual')a.evidence[1].source='visual_reasoning_model';if(mutation==='missing-uncertainty')a.uncertainty='';
    if(mutation==='stale-context')context.generation=5;if(mutation==='old-action')a.actionId='other-old';if(mutation==='abort')controller.abort();
    await expect(client.assessRecoveredTaskEffect(context,a,controller.signal)).rejects.toThrow();expect(child.requests.filter(r=>r.type==='agent_effect_assessment')).toHaveLength(0);await client.stop(100);
  });
});


describe('durable operational recovery finalization',()=>{
  async function setup(metadata=false) {
    const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryAdmission=true;child.recoveryObservation=true;child.recoveryFinalization=true;child.checkpointWrites=true;
    child.recoveryContext=metadata;child.recoveryCounters=metadata;
    if(metadata)child.mutateEnvelope=(envelope,request)=>{if(envelope.recovery_context){envelope.recovery_context.action_budget_limit=4;envelope.recovery_context.requires_independent_recovery=!(request.type==='agent_checkpoint'&&request.payload.recovery&&request.payload.checkpoint.phase==='commit');}return envelope;};
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
    const entry={task_id:'finalize-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect results',needs_user_input:false,stage:'authorized' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});
    await client.observeRecoveredTask('finalize-recovery','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test/',title:'Public',pageText:'Public',fields:[],nodes:[]});return {client,child};
  }
  const minimize=(value:string)=>({text:value.replace('NEXT_SECRET','[redacted]'),needs_user_input:false});
  const goal=(status:'pending'|'complete'='pending')=>({status,assessmentSha256:'e'.repeat(64)});
  it.each(['pending','complete'] as const)('minimizes and validates %s before accepting finalization, retaining an exact retry receipt',async status=>{
    const {client,child}=await setup();const result=await client.finalizeOperationalRecovery('finalize-recovery','fresh-window',goal(status),'f'.repeat(64),minimize,{isCurrent:()=>true});
    expect(result.receipt.revision).toBe(6);expect(result.state.status).toBe(status==='complete'?'Completed':'Planning');
    const request=child.requests.filter(r=>r.type==='agent_checkpoint').pop();expect(JSON.stringify(request.payload.checkpoint)).not.toContain('NEXT_SECRET');expect(request.payload.dispatch_action_id).toBeUndefined();
    expect((client as any).recoveryAdmissions.has('finalize-recovery')).toBe(false);expect((client as any).recoveryFinalizationReceipts.has('finalize-recovery')).toBe(true);
    const retry=await client.request('agent_checkpoint',structuredClone(request.payload));expect(retry.type).toBe('agent_recovery_finalization');await client.stop(100);
  });
  it.each(['claim','goal-hash','effect-hash','generation','status','source','revision','dispatch','executing','budget','old-action','url','legacy-type'])('rejects %s commit before caching a released task',async mutation=>{
    const {client,child}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_checkpoint'&&request.payload.checkpoint.phase==='commit'){const p=envelope.response.payload;
      if(mutation==='claim')p.selection.binding.claimed_sha256='0'.repeat(64);if(mutation==='goal-hash')p.selection.goal_assessment_sha256='0'.repeat(64);if(mutation==='effect-hash')p.selection.effect_assessment_sha256=null;
      if(mutation==='generation')p.selection.generation=5;if(mutation==='status')p.selection.goal_status='complete';if(mutation==='source')p.result.source_sha256='0'.repeat(64);if(mutation==='revision')p.result.revision=5;
      if(mutation==='dispatch')p.result.dispatch_action_id='old';if(mutation==='executing')p.state.status='Executing';if(mutation==='budget')p.state.step_count=0;if(mutation==='old-action')p.state.last_action={action_id:'old'};if(mutation==='url')p.state.active_url='https://old.invalid/';if(mutation==='legacy-type')envelope.response.type='agent_checkpoint_result';
    }return envelope;};await expect(client.finalizeOperationalRecovery('finalize-recovery','fresh-window',goal(),'f'.repeat(64),minimize,{isCurrent:()=>true})).rejects.toThrow();
    expect(child.requests.filter(r=>r.type==='agent_checkpoint')).toHaveLength(2);expect((client as any).recoveryFinalizationReceipts.has('finalize-recovery')).toBe(false);expect((client as any).recoveryAdmissions.has('finalize-recovery')).toBe(true);await client.stop(100);
  });
  it.each(['capability','input','window','generation','minimizer-error','owner-change','abort'])('refuses %s without committing',async mutation=>{
    const {client,child}=await setup();const controller=new AbortController();let window='fresh-window',calls=0;
    if(mutation==='capability')(client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((c:string)=>c!=='agent.operational-recovery-finalization.v1');
    if(mutation==='input')(client as any).recoveryAdmissions.get('finalize-recovery').needs_user_input=true;if(mutation==='window')window='other';if(mutation==='generation')(client as any).taskContexts.get('finalize-recovery').observation_generation=0;if(mutation==='abort')controller.abort();
    const min=mutation==='minimizer-error'?()=>{throw new Error('Registry unavailable');}:minimize;
    await expect(client.finalizeOperationalRecovery('finalize-recovery',window,goal(),'f'.repeat(64),min,{isCurrent:()=>mutation!=='owner-change'||++calls<2,signal:controller.signal})).rejects.toThrow();
    expect(child.requests.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint.phase==='commit')).toHaveLength(0);await client.stop(100);
  });
  it.each(['valid','budget','independent','counter'])('preserves %s recovery metadata on the committed outcome',async mutation=>{
    const {client,child}=await setup(true);const initial=child.mutateEnvelope;child.mutateEnvelope=(envelope,request)=>{initial?.(envelope,request);if(request.type==='agent_checkpoint'&&request.payload.checkpoint.phase==='commit'){
      if(mutation==='budget')envelope.recovery_context.action_budget_limit=5;if(mutation==='independent')envelope.recovery_context.requires_independent_recovery=true;if(mutation==='counter')envelope.recovery_context.total_inference.local_attempts=1;
    }return envelope;};const pending=client.finalizeOperationalRecovery('finalize-recovery','fresh-window',goal(),'f'.repeat(64),minimize,{isCurrent:()=>true});
    if(mutation==='valid'){await pending;expect(client.getTaskRecoveryContext('finalize-recovery')?.requires_independent_recovery).toBe(false);}else{await expect(pending).rejects.toThrow();expect((client as any).recoveryFinalizationReceipts.has('finalize-recovery')).toBe(false);}await client.stop(100);
  });
});


describe('release a gated recovery owner without cancelling its journal',()=>{
 async function setup(){const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryAdmission=true;child.recoveryRelease=true;
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
  const entry={task_id:'release-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect public results',needs_user_input:false,stage:'authorized' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
  const receipt=await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});return{client,child,receipt};}
 it('retires only the acknowledged local owner metadata without sending agent_cancel',async()=>{const {client,child,receipt}=await setup();await client.releaseOperationalRecovery(receipt);expect(child.requests.some(r=>r.type==='agent_cancel')).toBe(false);expect((client as any).recoveryAdmissions.has('release-recovery')).toBe(false);expect((client as any).taskContexts.has('release-recovery')).toBe(false);expect((client as any).taskStorageScopes.has('release-recovery')).toBe(false);await client.stop(100);});
 it.each(['task','claim','window','released','fields','ack','events'])('rejects %s before retiring owner',async mutation=>{const {client,child,receipt}=await setup();const before=structuredClone((client as any).taskContexts.get('release-recovery'));
  child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_release'){const p=envelope.response.payload;if(mutation==='task')p.task_id='other';if(mutation==='claim')p.binding.claimed_sha256='0'.repeat(64);if(mutation==='window')p.binding.window_id='other';if(mutation==='released')p.released=false;if(mutation==='fields')p.command='click';if(mutation==='ack')envelope.task_acknowledgement=before;if(mutation==='events')envelope.events=[{protocol_version:2,event_sequence:999,event:{type:'lifecycle',payload:{state:'stopped'}}}];}return envelope;};
  await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect((client as any).taskContexts.get('release-recovery')).toEqual(before);expect((client as any).recoveryAdmissions.has('release-recovery')).toBe(true);await client.stop(100);});
 it.each(['capability','window','admission','abort','finalized'])('rejects %s before transport',async mutation=>{const {client,child,receipt}=await setup();const controller=new AbortController();const expected=structuredClone(receipt);if(mutation==='capability')(client as any).currentStatus.capabilities=(client as any).currentStatus.capabilities.filter((c:string)=>c!=='profile.operational-recovery-release.v1');if(mutation==='window')expected.source.target.window_id='other';if(mutation==='admission')(client as any).recoveryAdmissions.clear();if(mutation==='abort')controller.abort();if(mutation==='finalized'){(client as any).recoveryFinalizationReceipts.set('release-recovery',(client as any).recoveryAdmissions.get('release-recovery'));(client as any).recoveryAdmissions.clear();}
  await expect(client.releaseOperationalRecovery(expected,controller.signal)).rejects.toThrow();expect(child.requests.some(r=>r.type==='operational_recovery_release')).toBe(false);await client.stop(100);});
 it('cannot retarget an old cleanup callback to a newer cached admission',async()=>{const {client,child,receipt}=await setup();const newer=structuredClone(receipt);newer.claimed_revision++;newer.claimed_sha256='e'.repeat(64);(client as any).recoveryAdmissions.set(receipt.task_id,newer);await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect(child.requests.some(r=>r.type==='operational_recovery_release')).toBe(false);expect((client as any).recoveryAdmissions.get(receipt.task_id)).toEqual(newer);await client.stop(100);});
 it('preserves local ownership when native release is refused',async()=>{const {client,child,receipt}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_release')envelope.response={type:'agent_rejected',payload:{code:'recovery_owner_release_rejected',message:'Preserve checkpoint'}};return envelope;};await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect((client as any).recoveryAdmissions.has('release-recovery')).toBe(true);await client.stop(100);});
 it('retires pending task metadata and ignores a late reply after release',async()=>{const {client,child,receipt}=await setup();let held:any;child.deferResponse=(envelope,request)=>{if(request.type==='agent_get_state'){held=envelope;return true;}return false;};const pending=client.getTaskState('release-recovery');const assertion=expect(pending).rejects.toThrow(/released/);await vi.waitFor(()=>expect(held).toBeDefined());await client.releaseOperationalRecovery(receipt);await assertion;child.stdout.write(JSON.stringify(held)+'\n');await new Promise(resolve=>setImmediate(resolve));expect((client as any).taskContexts.has('release-recovery')).toBe(false);expect(client.status.state).toBe('ready');await client.stop(100);});
 it('does not clear a newer admission when the old gated release acknowledgement arrives',async()=>{
  const {client,child,receipt}=await setup();let newer:any;
  child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_release'){newer=structuredClone(receipt);newer.claimed_revision++;newer.claimed_sha256='e'.repeat(64);(client as any).recoveryAdmissions.set(receipt.task_id,newer);}return envelope;};
  await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect((client as any).recoveryAdmissions.get(receipt.task_id)).toEqual(newer);expect((client as any).taskContexts.has(receipt.task_id)).toBe(true);await client.stop(100);
 });
 it('rechecks the admitted owner after the release API promise resolves',async()=>{
  const {client,receipt}=await setup();const request=client.request.bind(client);let newer:any;
  client.request=async(type,payload,...args)=>{const reply=await request(type,payload,...args);if(type==='operational_recovery_release'){newer=structuredClone(receipt);newer.claimed_revision++;newer.claimed_sha256='e'.repeat(64);(client as any).recoveryAdmissions.set(receipt.task_id,newer);}return reply;};
  await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect((client as any).recoveryAdmissions.get(receipt.task_id)).toEqual(newer);expect((client as any).taskContexts.has(receipt.task_id)).toBe(true);await client.stop(100);
 });
 it('preserves a pending new admission instead of rejecting it while cleaning an old gated owner',async()=>{
  const {client,child,receipt}=await setup();const reject=vi.fn();let timer:ReturnType<typeof setTimeout>;
  child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_release'){timer=setTimeout(()=>{},10000);(client as any).pending.set('new-gated-admission',{operation:'agent_recovery_admit',taskId:receipt.task_id,timeout:timer,reject});}return envelope;};
  await expect(client.releaseOperationalRecovery(receipt)).rejects.toThrow();expect(reject).not.toHaveBeenCalled();expect((client as any).pending.has('new-gated-admission')).toBe(true);expect((client as any).recoveryAdmissions.get(receipt.task_id)).toEqual(receipt);
  clearTimeout(timer!);(client as any).pending.delete('new-gated-admission');await client.stop(100);
 });

});

describe('receipt-bound recovery delivery checkpoint', () => {
  async function setup() {
    const child = new FakeSidecarProcess(); child.acknowledgeOperations = true; child.recoveryAdmission = true; child.recoveryObservation = true;
    child.recoveryFinalization = true; child.recoveryDelivery = true; child.checkpointWrites = true;
    const client = new RustSidecarClient({ executablePath: '/fixture/sidecar', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any }); await client.start();
    const entry = { task_id: 'delivery-recovery', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Read public receipt', needs_user_input: false,
      stage: 'planning' as const, disposition: 'suspended' as const, budget: { action_used: 2, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
    await client.admitOperationalRecovery('profile', entry, { profile_id: 'profile', tab_id: 'fresh-tab', window_id: 'fresh-window' });
    await client.observeRecoveredTask(entry.task_id, 'fresh-window', { profileId: 'profile', tabId: 'fresh-tab', generation: 6, url: 'https://example.test', title: 'Public', pageText: 'Public receipt', fields: [], nodes: [] });
    const finalized = await client.finalizeOperationalRecovery(entry.task_id, 'fresh-window', { status: 'complete', assessmentSha256: 'd'.repeat(64) }, null, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
    child.requests.length = 0;
    return { client, child, receipt: finalized.receipt };
  }
  const minimize = (text: string) => ({ text: text.replace(/PRIVATE_CHECKPOINT_SENTINEL/g, '[redacted]'), needs_user_input: false });
  it('binds both phases to the exact recovered receipt and retries only the sanitized commit', async () => {
    const { client, child, receipt } = await setup();
    const result = await client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', minimize, { isCurrent: () => true });
    expect(result.revision).toBe(receipt.revision + 1);
    const calls = child.requests.filter(r => r.type === 'agent_checkpoint'); expect(calls.map(r => r.payload.checkpoint.phase)).toEqual(['prepare', 'commit']);
    expect(calls.every(r => r.payload.recovery_delivery.revision === receipt.revision && r.payload.recovery_delivery.record_sha256 === receipt.record_sha256)).toBe(true);
    expect(JSON.stringify(calls[1].payload)).not.toMatch(/PRIVATE_CHECKPOINT_SENTINEL|private-input:expired/);
    const again = await client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', () => { throw new Error('No raw text is requested on retry'); }, { isCurrent: () => true });
    expect(again).toEqual(result); expect(child.requests.filter(r => r.type === 'agent_checkpoint')).toHaveLength(3);
    expect(child.requests.filter(r => r.type === 'agent_checkpoint')[2].payload).toEqual(calls[1].payload); await client.stop(100);
  });
  it.each(['capability', 'window', 'scope', 'revision', 'hash', 'private', 'owner', 'abort', 'no-receipt'])('rejects %s before a delivery commit', async mode => {
    const { client, child, receipt } = await setup(); const value = structuredClone(receipt), controller = new AbortController(); let window = 'fresh-window';
    if (mode === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(c => c !== 'agent.operational-recovery-delivery.v1');
    if (mode === 'window') window = 'other-window'; if (mode === 'scope') value.scope.generation++; if (mode === 'revision') value.revision++;
    if (mode === 'hash') value.record_sha256 = 'invalid'; if (mode === 'private') value.storage = { kind: 'private', profile_id: 'profile', partition: 'private:session' };
    if (mode === 'abort') controller.abort(); if (mode === 'no-receipt') (client as any).recoveredCompletionReceipts.clear();
    await expect(client.confirmRecoveredTaskDelivery(value, window, minimize, { isCurrent: () => mode !== 'owner', signal: controller.signal })).rejects.toThrow();
    expect(child.requests.filter(r => r.type === 'agent_checkpoint')).toHaveLength(0); await client.stop(100);
  });
  it.each(['prepare-revision', 'commit-revision', 'scope', 'dispatch', 'phase', 'source', 'storage', 'fields'])('refuses %s in replies before accepting metadata', async mode => {
    const { client, child, receipt } = await setup(); const before = JSON.stringify([...(client as any).taskContexts]);
    child.mutateEnvelope = (envelope, request) => {
      if (request.type !== 'agent_checkpoint') return envelope;
      const p = envelope.response.payload.result, commit = request.payload.checkpoint.phase === 'commit';
      if (mode === 'prepare-revision' && !commit) p.expected_revision++;
      if (commit) { if (mode === 'commit-revision') p.revision++; if (mode === 'scope') p.scope.tab_id = 'other'; if (mode === 'dispatch') p.dispatch_action_id = 'old-action';
        if (mode === 'phase') p.phase = 'prepared'; if (mode === 'source') p.source_sha256 = '0'.repeat(64); if (mode === 'storage') p.storage.profile_id = 'other'; if (mode === 'fields') p.command = 'click'; }
      return envelope;
    };
    await expect(client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', minimize, { isCurrent: () => true })).rejects.toThrow();
    expect(JSON.stringify([...(client as any).taskContexts])).toBe(before);
    expect(child.requests.filter(r => r.type === 'agent_checkpoint' && r.payload.checkpoint.phase === 'commit')).toHaveLength(mode === 'prepare-revision' ? 0 : 1); await client.stop(100);
  });
  it('retains an uncertain commit for an exact retry and never retargets a newer owner', async () => {
    const { client, child, receipt } = await setup(); let once = true;
    child.mutateEnvelope = (envelope, request) => { if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit' && once) { once = false; envelope.response = { type: 'agent_rejected', payload: { code: 'unconfirmed', message: 'Reconcile exact commit' } }; } return envelope; };
    await expect(client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', minimize, { isCurrent: () => true })).rejects.toThrow();
    expect((client as any).recoveryDeliveryCommits.get(receipt.scope.task_id).confirmed).toBe(false);
    await client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', minimize, { isCurrent: () => true });
    expect(child.requests.filter(r => r.type === 'agent_checkpoint').map(r => r.payload.checkpoint.phase)).toEqual(['prepare', 'commit', 'commit']);
    const other = structuredClone(receipt); other.scope.generation++; const count = child.requests.length;
    await expect(client.confirmRecoveredTaskDelivery(other, 'fresh-window', minimize, { isCurrent: () => true })).rejects.toThrow(); expect(child.requests.length).toBe(count); await client.stop(100);
  });
  it('preserves uncertain retry slots at capacity and clears them on connection retirement', async () => {
    const { client, child, receipt } = await setup(); for (let n = 0; n < 32; n++) (client as any).recoveryDeliveryCommits.set(`held-${n}`, { confirmed: false });
    await expect(client.confirmRecoveredTaskDelivery(receipt, 'fresh-window', minimize, { isCurrent: () => true })).rejects.toThrow('capacity');
    expect(child.requests.filter(r => r.type === 'agent_checkpoint')).toHaveLength(0); await client.stop(100); expect((client as any).recoveryDeliveryCommits.size).toBe(0);
  });
});

describe('delivery receipt after continued recovery completion', () => {
  async function setup() {
    const child = new FakeSidecarProcess(); Object.assign(child, { acknowledgeOperations: true, recoveryAdmission: true, recoveryObservation: true, recoveryFinalization: true, recoveryDelivery: true, checkpointWrites: true, continuedRecoveryDelivery: true });
    const client = new RustSidecarClient({ executablePath: '/fixture/sidecar', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any }); await client.start();
    const entry = { task_id: 'continued', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Read receipt', needs_user_input: false, stage: 'planning' as const, disposition: 'suspended' as const,
      budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
    await client.admitOperationalRecovery('profile', entry, { profile_id: 'profile', tab_id: 'fresh-tab', window_id: 'fresh-window' });
    const observation = { profileId: 'profile', tabId: 'fresh-tab', generation: 6, url: 'https://example.test', title: 'Public', pageText: 'Public receipt', fields: [], nodes: [] };
    await client.observeRecoveredTask(entry.task_id, 'fresh-window', observation);
    await client.finalizeOperationalRecovery(entry.task_id, 'fresh-window', { status: 'pending', assessmentSha256: 'd'.repeat(64) }, null, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
    await client.observeTask(entry.task_id, { ...observation, generation: 7 });
    await client.assessTaskCompletion({ taskId: entry.task_id, objectiveRevision: 2, generation: 7, observationFingerprint: 'b'.repeat(64), status: 'complete', completed: true,
      quote: 'Public receipt', explanation: 'Observed current delivery', evidence: [{ generation: 7, source: 'page_observation', fingerprint: 'b'.repeat(64) }], assessor: 'local_reasoning' });
    const write = () => client.writeTaskCheckpoint(entry.task_id, { kind: 'normal', profile_id: 'profile' }, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
    return { child, client, write };
  }
  it('keeps lineage through observations and binds only the latest acknowledged completion checkpoint', async () => {
    const { client, child, write } = await setup(); expect(client.hasRecoveredTaskLineage('continued')).toBe(true); expect(client.getRecoveredTaskDeliveryReceipt('continued')).toBeUndefined();
    const saved = await write(); expect(saved.scope.generation).toBe(7); expect(saved.revision).toBe(7); expect(client.getRecoveredTaskDeliveryReceipt('continued')).toEqual(saved);
    const delivered = await client.confirmRecoveredTaskDelivery(saved, 'fresh-window', text => ({ text, needs_user_input: false }), { isCurrent: () => true }); expect(delivered.revision).toBe(8);
    expect(client.getRecoveredTaskDeliveryReceipt('continued')).toBeUndefined(); expect(client.hasRecoveredTaskLineage('continued')).toBe(false);
    expect(child.requests.filter(r => r.type === 'agent_checkpoint').at(-1).payload.recovery_delivery.scope.generation).toBe(7); await client.stop(100);
  });
  it.each(['window', 'generation', 'revision', 'hash', 'profile', 'unknown-field', 'null', 'capability', 'outer-field'])('rejects %s completion metadata before promoting it', async mode => {
    const { client, child, write } = await setup(); const before = JSON.stringify([...(client as any).taskContexts]);
    if (mode === 'capability') (client as any).currentStatus.capabilities = client.status.capabilities.filter(c => c !== 'agent.recovered-completion-delivery.v1');
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit') {
        const p = envelope.response.payload, proof = p.recovered_delivery;
        if (mode === 'window') proof.window_id = 'other'; if (mode === 'generation') proof.scope.generation++; if (mode === 'revision') proof.revision++; if (mode === 'hash') proof.record_sha256 = '0'.repeat(64);
        if (mode === 'profile') proof.scope.profile_id = 'other'; if (mode === 'unknown-field') proof.command = 'click'; if (mode === 'null') p.recovered_delivery = null; if (mode === 'outer-field') p.command = 'click';
      } return envelope;
    };
    await expect(write()).rejects.toThrow(); expect(client.getRecoveredTaskDeliveryReceipt('continued')).toBeUndefined();
    expect(JSON.stringify([...(client as any).taskContexts])).toBe(before.replace(/agent_completion_assessment/g, 'agent_checkpoint')); await client.stop(100);
  });
  it.each(['scope', 'retired-lineage', 'older-revision'])('does not accept a late reply after %s changes', async mode => {
    const { client, child, write } = await setup();
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'agent_checkpoint' && request.payload.checkpoint.phase === 'commit') {
        if (mode === 'scope') (client as any).taskContexts.get('continued').observation_generation++;
        if (mode === 'retired-lineage') (client as any).recoveredTaskWindows.delete('continued');
        if (mode === 'older-revision') { (client as any).recoveredTaskWindows.get('continued').minimumRevision = 99; }
      } return envelope;
    };
    await expect(write()).rejects.toThrow(); expect(client.getRecoveredTaskDeliveryReceipt('continued')).toBeUndefined(); await client.stop(100);
  });
  it('requires the receipt from the new completion instead of reusing the original finalization checkpoint', async () => {
    const { client, write } = await setup(); const current = await write(), old = structuredClone(current); old.scope.generation--; old.revision--;
    await expect(client.confirmRecoveredTaskDelivery(old, 'fresh-window', text => ({ text, needs_user_input: false }), { isCurrent: () => true })).rejects.toThrow(); await client.stop(100);
  });
});

describe('administrative release of a completed recovered owner', () => {
  async function setup() {
    const child=new FakeSidecarProcess();Object.assign(child,{acknowledgeOperations:true,recoveryAdmission:true,recoveryObservation:true,recoveryFinalization:true,recoveryDelivery:true,checkpointWrites:true,recoveredDeliveryRelease:true,storageRelease:true});
    const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
    const entry={task_id:'release-delivery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Read public receipt',needs_user_input:false,stage:'planning' as const,disposition:'suspended' as const,budget:{action_used:2,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});
    await client.observeRecoveredTask(entry.task_id,'fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test',title:'Public',pageText:'Public receipt',fields:[],nodes:[]});
    const finalized=await client.finalizeOperationalRecovery(entry.task_id,'fresh-window',{status:'complete',assessmentSha256:'d'.repeat(64)},null,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
    child.requests.length=0;return {client,child,receipt:finalized.receipt};
  }
  it('detaches the exact recoverable owner without any checkpoint write and supports exact release ACK retry',async()=>{
    const {client,child,receipt}=await setup();const result=await client.releaseRecoveredTaskDelivery(receipt,'fresh-window');expect(result.disposition).toBe('recoverable');expect(result.revision).toBe(receipt.revision);
    expect((client as any).taskContexts.has(receipt.scope.task_id)).toBe(false);expect(client.hasRecoveredTaskLineage(receipt.scope.task_id)).toBe(false);expect(client.getRecoveredTaskDeliveryReceipt(receipt.scope.task_id)).toBeUndefined();
    expect(await client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).toEqual(result);expect(child.requests.map(r=>r.type)).toEqual(['operational_recovery_delivery_release','operational_recovery_delivery_release']);await client.stop(100);
  });
  it('distinguishes a terminal delivery commit without writing or replaying it during release',async()=>{
    const {client,child,receipt}=await setup();await client.confirmRecoveredTaskDelivery(receipt,'fresh-window',text=>({text,needs_user_input:false}),{isCurrent:()=>true});child.releasedDeliveryDisposition='delivered';const writes=child.requests.length;
    const result=await client.releaseRecoveredTaskDelivery(receipt,'fresh-window');expect(result.disposition).toBe('delivered');expect(result.revision).toBe(receipt.revision+1);expect(child.requests.slice(writes).map(r=>r.type)).toEqual(['operational_recovery_delivery_release']);expect((client as any).recoveryDeliveryCommits.size).toBe(0);await client.stop(100);
  });
  it('reconciles a delivery commit whose acknowledgement was invalid without resending its commit',async()=>{
    const {client,child,receipt}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_checkpoint'&&request.payload.checkpoint.phase==='commit')envelope.response={type:'agent_rejected',payload:{code:'unconfirmed',message:'Metadata not confirmed'}};return envelope;};
    await expect(client.confirmRecoveredTaskDelivery(receipt,'fresh-window',text=>({text,needs_user_input:false}),{isCurrent:()=>true})).rejects.toThrow();child.releasedDeliveryDisposition='delivered';child.mutateEnvelope=undefined;
    const before=child.requests.length;expect((await client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).disposition).toBe('delivered');expect(child.requests.slice(before).map(r=>r.type)).toEqual(['operational_recovery_delivery_release']);await client.stop(100);
  });
  it.each(['capability','window','generation','revision','hash','private','receipt','abort'])('rejects %s before release transport',async mode=>{
    const {client,child,receipt}=await setup();const copy=structuredClone(receipt),controller=new AbortController();let window='fresh-window';
    if(mode==='capability')(client as any).currentStatus.capabilities=client.status.capabilities.filter(c=>c!=='profile.recovered-delivery-release.v1');if(mode==='window')window='other';if(mode==='generation')copy.scope.generation++;if(mode==='revision')copy.revision++;if(mode==='hash')copy.record_sha256='0'.repeat(64);if(mode==='private')copy.storage={kind:'private',profile_id:'profile',partition:'private:session'};if(mode==='receipt')(client as any).recoveredCompletionReceipts.clear();if(mode==='abort')controller.abort();
    await expect(client.releaseRecoveredTaskDelivery(copy,window,controller.signal)).rejects.toThrow();expect(child.requests).toHaveLength(0);expect((client as any).taskContexts.has(receipt.scope.task_id)).toBe(true);await client.stop(100);
  });
  it.each(['selection','window','revision','hash','delivered-source-hash','disposition','version','fields','outer','ack','events','recovery'])('refuses %s in a release reply before retiring local ownership',async mode=>{
    const {client,child,receipt}=await setup();const before=JSON.stringify([...(client as any).taskContexts]);
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_delivery_release'){const r=envelope.response.payload.release;
      if(mode==='selection')r.selection.scope.generation++;if(mode==='window')r.selection.window_id='other';if(mode==='revision')r.revision++;if(mode==='hash')r.record_sha256='0'.repeat(64);if(mode==='delivered-source-hash'){r.disposition='delivered';r.revision=receipt.revision+1;r.record_sha256=receipt.record_sha256;}if(mode==='disposition')r.disposition='discarded';if(mode==='version')r.schema_version=2;if(mode==='fields')r.command='click';if(mode==='outer')envelope.response.payload.command='click';if(mode==='ack')envelope.task_acknowledgement={};if(mode==='events')envelope.events=[{protocol_version:2,event_sequence:999,event:{type:'lifecycle',payload:{state:'stopped'}}}];if(mode==='recovery')envelope.recovery_context={};}return envelope;};
    await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();expect(JSON.stringify([...(client as any).taskContexts])).toBe(before);expect(client.getRecoveredTaskDeliveryReceipt(receipt.scope.task_id)).toEqual(receipt);expect(client.status.state).toBe('ready');await client.stop(100);
  });
  it('never retires a newer owner when the old release reply arrives',async()=>{
    const {client,child,receipt}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_delivery_release'){const known=(client as any).taskContexts.get(receipt.scope.task_id);known.observation_generation=0;known.observation_fingerprint=null;(client as any).recoveredTaskWindows.get(receipt.scope.task_id).minimumRevision+=2;}return envelope;};
    await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();expect((client as any).taskContexts.get(receipt.scope.task_id).observation_generation).toBe(0);expect(client.hasRecoveredTaskLineage(receipt.scope.task_id)).toBe(true);await client.stop(100);
  });
  it('preserves its receipt for exact administrative retry after an invalid release acknowledgement',async()=>{
    const {client,child,receipt}=await setup();let first=true;child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_delivery_release'&&first){first=false;envelope.response.payload.release.command='invalid';}return envelope;};
    await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();expect(client.getRecoveredTaskDeliveryReceipt(receipt.scope.task_id)).toEqual(receipt);expect((await client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).disposition).toBe('recoverable');expect(child.requests[1].payload).toEqual(child.requests[0].payload);await client.stop(100);
  });
  it('does not erase an admission still waiting for its own ACK when an old release response arrives',async()=>{
    const {client,child,receipt}=await setup();const reject=vi.fn();let timer:ReturnType<typeof setTimeout>;
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='operational_recovery_delivery_release'){timer=setTimeout(()=>{},10000);(client as any).pending.set('new-admission',{taskId:receipt.scope.task_id,operation:'agent_recovery_admit',timeout:timer,reject});}return envelope;};
    await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();expect((client as any).pending.has('new-admission')).toBe(true);expect(reject).not.toHaveBeenCalled();expect(client.getRecoveredTaskDeliveryReceipt(receipt.scope.task_id)).toEqual(receipt);
    clearTimeout(timer!);(client as any).pending.delete('new-admission');await client.stop(100);
  });
  it('readmits explicitly after an uncertain release with generation reset, a new target, and retired old delivery caches',async()=>{
    const {client,child,receipt}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_checkpoint'&&request.payload.checkpoint.phase==='commit')envelope.response={type:'agent_rejected',payload:{code:'unconfirmed',message:'Preserve metadata'}};if(request.type==='operational_recovery_delivery_release')envelope.response.payload.release.invalid=true;return envelope;};
    await expect(client.confirmRecoveredTaskDelivery(receipt,'fresh-window',text=>({text,needs_user_input:false}),{isCurrent:()=>true})).rejects.toThrow();await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();expect((client as any).recoveryDeliveryCommits.size).toBe(1);child.mutateEnvelope=undefined;
    const entry={task_id:receipt.scope.task_id,objective_revision:2,revision:receipt.revision,record_sha256:receipt.record_sha256,objective:'Read public receipt',needs_user_input:false,stage:'goal_assessed' as const,disposition:'suspended' as const,budget:{action_used:2,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'new-tab',window_id:'new-window'});expect((client as any).taskContexts.get(entry.task_id)).toMatchObject({tab_id:'new-tab',observation_generation:0,action_id:null});expect((client as any).recoveryDeliveryCommits.size).toBe(0);expect((client as any).recoveryFinalizationReceipts.size).toBe(0);await expect(client.releaseRecoveredTaskDelivery(receipt,'fresh-window')).rejects.toThrow();
    await client.observeRecoveredTask(entry.task_id,'new-window',{profileId:'profile',tabId:'new-tab',generation:7,url:'https://example.test',title:'Public',pageText:'Public receipt',fields:[],nodes:[]});
    const finalized=await client.finalizeOperationalRecovery(entry.task_id,'new-window',{status:'complete',assessmentSha256:'d'.repeat(64)},null,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
    expect((await client.confirmRecoveredTaskDelivery(finalized.receipt,'new-window',text=>({text,needs_user_input:false}),{isCurrent:()=>true})).revision).toBe(finalized.receipt.revision+1);await client.stop(100);
  });
  it('refuses a delayed readmission reply after the cached owner incarnation changed even at equal scope',async()=>{
    const {client,child,receipt}=await setup();let replacement:any;const original=(client as any).taskContexts.get(receipt.scope.task_id);
    child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_recovery_admit'){replacement={...original};(client as any).taskOwnerTokens.set(receipt.scope.task_id,Symbol());(client as any).taskContexts.set(receipt.scope.task_id,replacement);}return envelope;};
    const entry={task_id:receipt.scope.task_id,objective_revision:2,revision:receipt.revision,record_sha256:receipt.record_sha256,objective:'Read public receipt',needs_user_input:false,stage:'goal_assessed' as const,disposition:'suspended' as const,budget:{action_used:2,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await expect(client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'})).rejects.toThrow();expect((client as any).taskContexts.get(entry.task_id)).toBe(replacement);expect(client.getRecoveredTaskDeliveryReceipt(entry.task_id)).toEqual(receipt);await client.stop(100);
  });
  it('accepts a same-owner read-only metadata refresh while an explicit readmission is pending',async()=>{
    const {client,child,receipt}=await setup();child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_recovery_admit'){const previous=(client as any).taskContexts.get(receipt.scope.task_id);(client as any).taskContexts.set(receipt.scope.task_id,{...previous,operation:'agent_get_state'});}return envelope;};
    const entry={task_id:receipt.scope.task_id,objective_revision:2,revision:receipt.revision,record_sha256:receipt.record_sha256,objective:'Read public receipt',needs_user_input:false,stage:'goal_assessed' as const,disposition:'suspended' as const,budget:{action_used:2,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
    await client.admitOperationalRecovery('profile',entry,{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'});expect((client as any).taskContexts.get(entry.task_id).observation_generation).toBe(0);expect(client.getRecoveredTaskDeliveryReceipt(entry.task_id)).toBeUndefined();await client.stop(100);
  });
  it('bounds settled metadata and clears it on profile or connection retirement',async()=>{
    const {client,receipt}=await setup();for(let i=0;i<32;i++)(client as any).recoveredDeliveryReleases.set(`old-${i}`,{selection:{scope:{profile_id:'other'}}});await client.releaseRecoveredTaskDelivery(receipt,'fresh-window');expect((client as any).recoveredDeliveryReleases.size).toBe(32);
    await client.releaseOperationalStorage({kind:'normal',profile_id:'profile'});expect((client as any).recoveredDeliveryReleases.has(receipt.scope.task_id)).toBe(false);await client.stop(100);expect((client as any).recoveredDeliveryReleases.size).toBe(0);
  });
});


describe('bounded exact recovery metadata retry',()=>{
 async function setup(){
  const child=new FakeSidecarProcess();Object.assign(child,{acknowledgeOperations:true,recoveryAdmission:true,recoveryObservation:true,recoveryFinalization:true,recoveryDelivery:true,checkpointWrites:true});
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
  const entry={task_id:'retry-metadata',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Read public receipt',needs_user_input:false,stage:'planning' as const,disposition:'suspended' as const,budget:{action_used:2,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
  const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};return {child,client,entry,target};
 }
 async function admit(f:Awaited<ReturnType<typeof setup>>){await f.client.admitOperationalRecovery('profile',f.entry,f.target);await f.client.observeRecoveredTask(f.entry.task_id,'fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:6,url:'https://example.test',title:'Public',pageText:'Public receipt',fields:[],nodes:[]});}
 it('retries a lost admission reply once using the frozen original request',async()=>{
  const f=await setup();vi.useFakeTimers();try{let lost=false;f.child.deferResponse=(_reply,request)=>{if(request.type==='agent_recovery_admit'&&!lost){lost=true;f.entry.budget.planning_used=0;return true;}return false;};
   const pending=f.client.admitOperationalRecovery('profile',f.entry,f.target);const checked=expect(pending).resolves.toMatchObject({claimed_revision:5,budget:{planning_used:3}});await vi.advanceTimersByTimeAsync(10000);await checked;
   const calls=f.child.requests.filter(r=>r.type==='agent_recovery_admit');expect(calls).toHaveLength(2);expect(calls[1].payload).toEqual(calls[0].payload);expect(calls[1].payload.admission.expected_budget.planning_used).toBe(3);expect(f.child.requests.some(r=>['agent_next_action','agent_action_result','agent_cancel'].includes(r.type))).toBe(false);
  }finally{vi.useRealTimers();await f.client.stop(100);}
 });
 it('stops after two lost admission replies without accepting a receipt',async()=>{
  const f=await setup();vi.useFakeTimers();try{f.child.deferResponse=(_reply,request)=>request.type==='agent_recovery_admit';const pending=f.client.admitOperationalRecovery('profile',f.entry,f.target);const checked=expect(pending).rejects.toThrow('timed out');await vi.advanceTimersByTimeAsync(20000);await checked;expect(f.child.requests.filter(r=>r.type==='agent_recovery_admit')).toHaveLength(2);expect((f.client as any).recoveryAdmissions.size).toBe(0);
  }finally{vi.useRealTimers();await f.client.stop(100);}
 });
 it.each(['prepare','commit'])('retries only the identical finalization %s after a lost reply',async phase=>{
  const f=await setup();await admit(f);vi.useFakeTimers();try{let lost=false;f.child.deferResponse=(_reply,request)=>{if(request.type==='agent_checkpoint'&&request.payload.recovery&&request.payload.checkpoint.phase===phase&&!lost){lost=true;return true;}return false;};
   const minimize=vi.fn((text:string)=>({text:text.replace(/NEXT_SECRET|PRIVATE_CHECKPOINT_SENTINEL/g,'[redacted]'),needs_user_input:false}));
   const pending=f.client.finalizeOperationalRecovery(f.entry.task_id,'fresh-window',{status:'complete',assessmentSha256:'d'.repeat(64)},null,minimize,{isCurrent:()=>true});const checked=expect(pending).resolves.toMatchObject({receipt:{revision:6},state:{status:'Completed'}});await vi.advanceTimersByTimeAsync(5000);await checked;
   const calls=f.child.requests.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint.phase===phase);expect(calls).toHaveLength(2);expect(calls[1].payload).toEqual(calls[0].payload);expect(minimize).toHaveBeenCalledTimes(2);expect(JSON.stringify(f.child.requests.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint.phase==='commit'))).not.toContain('NEXT_SECRET');expect(f.child.requests.some(r=>['agent_next_action','agent_action_result'].includes(r.type))).toBe(false);
  }finally{vi.useRealTimers();await f.client.stop(100);}
 });
 it.each(['guard','abort','owner'])('does not retry a finalization commit after %s changes',async mode=>{
  const f=await setup();await admit(f);const controller=new AbortController();let valid=true;vi.useFakeTimers();try{f.child.deferResponse=(_reply,request)=>{if(request.type==='agent_checkpoint'&&request.payload.checkpoint.phase==='commit'){if(mode==='guard')valid=false;if(mode==='abort')controller.abort();if(mode==='owner')(f.client as any).taskOwnerTokens.set(f.entry.task_id,Symbol());return true;}return false;};
   const pending=f.client.finalizeOperationalRecovery(f.entry.task_id,'fresh-window',{status:'complete',assessmentSha256:'d'.repeat(64)},null,text=>({text,needs_user_input:false}),{isCurrent:()=>valid,signal:controller.signal});const checked=expect(pending).rejects.toThrow();await vi.advanceTimersByTimeAsync(5000);await checked;expect(f.child.requests.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint.phase==='commit')).toHaveLength(1);expect((f.client as any).recoveryAdmissions.has(f.entry.task_id)).toBe(true);
  }finally{vi.useRealTimers();await f.client.stop(100);}
 });
 it('does not repeat a rejected or malformed admission response',async()=>{
  const f=await setup();f.child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_recovery_admit')envelope.response.payload.receipt.claimed_revision++;return envelope;};await expect(f.client.admitOperationalRecovery('profile',f.entry,f.target)).rejects.toThrow();expect(f.child.requests.filter(r=>r.type==='agent_recovery_admit')).toHaveLength(1);await f.client.stop(100);
 });
});


describe('original recovery attempt cleanup authority',()=>{
 const entry={task_id:'attempt-recovery',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect public results',needs_user_input:false,stage:'authorized' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:3,planning_limit:32},active_owner:false};
 const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
 async function setup(admit=true){
  const child=new FakeSidecarProcess();Object.assign(child,{acknowledgeOperations:true,recoveryAdmission:true,recoveryAbandon:true});
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
  const handle=client.createOperationalRecoveryAttempt('profile',entry,target);
  if(admit)await client.admitOperationalRecoveryAttempt(handle);
  return{client,child,handle};
 }
 it('retires by an attempt created before any accepted receipt and deduplicates cleanup',async()=>{
  const{client,child,handle}=await setup(false);child.recoveryAbandonStage='not_admitted';
  const [a,b]=await Promise.all([client.abandonOperationalRecoveryAttempt(handle),client.abandonOperationalRecoveryAttempt(handle)]);
  expect(a).toEqual(b);expect(a.stage).toBe('not_admitted');expect(child.requests.filter(r=>r.type==='operational_recovery_abandon')).toHaveLength(1);
  expect(await client.abandonOperationalRecoveryAttempt(handle)).toEqual(a);expect(child.requests.some(r=>r.type==='agent_cancel')).toBe(false);await client.stop(100);
 });
 it('clears only confirmed ownership and rejects an old handle after a new attempt',async()=>{
  const{client,child,handle}=await setup();await client.abandonOperationalRecoveryAttempt(handle);
  expect((client as any).taskContexts.has(entry.task_id)).toBe(false);expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(false);
  const next=client.createOperationalRecoveryAttempt('profile',{...entry,revision:5,record_sha256:'d'.repeat(64)},target);await client.admitOperationalRecoveryAttempt(next);
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(true);
  expect(child.requests.filter(r=>r.type==='operational_recovery_abandon')).toHaveLength(1);await client.stop(100);
 });
 it.each(['source','stage','downgrade','revision','hash','task','fields','ack','context','events'])('rejects %s before cleanup or event promotion',async mutation=>{
  const{client,child,handle}=await setup();const before=structuredClone((client as any).taskContexts.get(entry.task_id));
  child.mutateEnvelope=(e,r)=>{if(r.type==='operational_recovery_abandon'){const v=e.response.payload.receipt;if(mutation==='source')v.admission.target.window_id='other';if(mutation==='stage')v.stage='unknown';if(mutation==='downgrade'){v.stage='not_admitted';v.revision=entry.revision;v.record_sha256=entry.record_sha256;}if(mutation==='revision')v.revision++;if(mutation==='hash')v.record_sha256='bad';if(mutation==='task')v.task_id='other';if(mutation==='fields')v.command='click';if(mutation==='ack')e.task_acknowledgement=before;if(mutation==='context')e.recovery_context={};if(mutation==='events')e.events=[{protocol_version:2,event_sequence:999,event:{type:'lifecycle',payload:{state:'stopped'}}}];}return e;};
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).taskContexts.get(entry.task_id)).toEqual(before);expect(client.status.state).toBe('ready');
  child.mutateEnvelope=undefined;await client.abandonOperationalRecoveryAttempt(handle);await client.stop(100);
 });
 it('blocks ordinary advancement and a second active attempt, then retires authority at handoff',async()=>{
  const{client,child,handle}=await setup();
  expect(()=>client.createOperationalRecoveryAttempt('profile',entry,target)).toThrow();
  await expect(client.request('agent_set_strategy',{task_id:entry.task_id,strategy:'Advance'})).rejects.toThrow(/hand off/);
  expect(()=>client.finishOperationalRecoveryAttempt(handle)).toThrow();
  (client as any).recoveryFinalizationReceipts.set(entry.task_id,{});client.finishOperationalRecoveryAttempt(handle);
  expect(()=>client.createOperationalRecoveryAttempt('profile',entry,target)).toThrow();
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();await client.setTaskStrategy(entry.task_id,'Inspect current public evidence');
  expect(child.requests.some(r=>r.type==='operational_recovery_abandon')).toBe(false);await client.stop(100);
 });
 it('preserves metadata when owner changes after the response promise resolves',async()=>{
  const{client,handle}=await setup();const request=client.request.bind(client);
  client.request=async(type,...args)=>{const reply=await request(type,...args);if(type==='operational_recovery_abandon')(client as any).taskOwnerTokens.set(entry.task_id,Symbol());return reply;};
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).taskContexts.has(entry.task_id)).toBe(true);await client.stop(100);
 });
 it('bounds active attempts and clears their authority with connection shutdown',async()=>{
  const{client,handle}=await setup(false);for(let n=0;n<31;n++)client.createOperationalRecoveryAttempt('profile',{...entry,task_id:`other-${n}`},target);
  expect(()=>client.createOperationalRecoveryAttempt('profile',{...entry,task_id:'overflow'},target)).toThrow(/capacity/);
  await client.stop(100);expect((client as any).recoveryAttempts.size).toBe(0);await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();
 });
 it('rejects a forged token and an unsolicited raw administrative call',async()=>{
  const{client,handle}=await setup();await expect(client.abandonOperationalRecoveryAttempt({...handle,token:'wrong'})).rejects.toThrow();
  const source=(client as any).recoveryAttempts.get(handle.taskId).admission;
  await expect(client.request('operational_recovery_abandon',{task_id:handle.taskId,admission:source})).rejects.toThrow(/original active/);await client.stop(100);
 });
 it('blocks concurrent mutation and handoff while administrative retirement is in flight',async()=>{
  const{client,child,handle}=await setup();let held:any;child.deferResponse=(e,r)=>{if(r.type==='operational_recovery_abandon'){held=e;return true;}return false;};
  const pending=client.abandonOperationalRecoveryAttempt(handle);await new Promise(r=>setImmediate(r));expect(held).toBeTruthy();
  const originalId=handle.taskId;handle.taskId='different-task';
  await expect(client.request('agent_set_strategy',{task_id:entry.task_id,strategy:'Advance'})).rejects.toThrow();
  expect(()=>client.finishOperationalRecoveryAttempt(handle)).toThrow();
  (client as any).receiveLine(JSON.stringify(held));await pending;expect((client as any).taskContexts.has(originalId)).toBe(false);await client.stop(100);
 });
 it('retains ownership after a lost cleanup ACK and permits an exact retry',async()=>{
  const{client,child,handle}=await setup();vi.useFakeTimers();try{
   child.deferResponse=(_e,r)=>r.type==='operational_recovery_abandon';
   const pending=client.abandonOperationalRecoveryAttempt(handle),checked=expect(pending).rejects.toThrow(/timed out/);
   await vi.advanceTimersByTimeAsync(5000);await checked;expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(true);
   child.deferResponse=undefined;await client.abandonOperationalRecoveryAttempt(handle);
   const requests=child.requests.filter(r=>r.type==='operational_recovery_abandon');expect(requests).toHaveLength(2);expect(requests[1].payload).toEqual(requests[0].payload);
  }finally{vi.useRealTimers();await client.stop(100);}
 });
 it('rejects an old ownership epoch before accepting an administrative envelope',async()=>{
  const{client,child,handle}=await setup();child.mutateEnvelope=(e,r)=>{if(r.type==='operational_recovery_abandon')(client as any).taskOwnerTokens.set(entry.task_id,Symbol());return e;};
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(true);await client.stop(100);
 });

 it('accepts durable finalization retirement while the cached admission remains gated',async()=>{
  const{client,child,handle}=await setup();child.recoveryAbandonStage='finalized';
  const result=await client.abandonOperationalRecoveryAttempt(handle);expect(result.stage).toBe('finalized');expect(result.revision).toBe(entry.revision+2);
  expect((client as any).taskContexts.has(entry.task_id)).toBe(false);expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(false);
  expect(child.requests.some(r=>['agent_checkpoint','agent_next_action','agent_cancel'].includes(r.type))).toBe(false);await client.stop(100);
 });

 it('binds the private native source to the pre-admission opaque identity',async()=>{
  const{client,child,handle}=await setup();const request=child.requests.find(r=>r.type==='agent_recovery_admit');expect(request.payload.admission.attempt_id).toBe(handle.token);
  expect((client as any).recoveryAdmissions.get(entry.task_id).source.attempt_id).toBe(handle.token);await client.stop(100);
 });
 it('rejects admission identity substitution before promoting task metadata',async()=>{
  const{client,child,handle}=await setup(false);child.mutateEnvelope=(e,r)=>{if(r.type==='agent_recovery_admit')e.response.payload.receipt.source.attempt_id='another-attempt';return e;};
  await expect(client.admitOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).recoveryAdmissions.has(entry.task_id)).toBe(false);expect((client as any).taskContexts.has(entry.task_id)).toBe(false);await client.stop(100);
 });
 it('rejects administrative identity substitution without clearing the current owner',async()=>{
  const{client,child,handle}=await setup();child.mutateEnvelope=(e,r)=>{if(r.type==='operational_recovery_abandon')e.response.payload.receipt.admission.attempt_id='another-attempt';return e;};
  await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();expect((client as any).recoveryAdmissions.get(entry.task_id).source.attempt_id).toBe(handle.token);await client.stop(100);
 });
 it('requires explicit native identity negotiation before creating an attempt',async()=>{
  const child=new FakeSidecarProcess();Object.assign(child,{acknowledgeOperations:true,recoveryAdmission:true,recoveryAbandon:true});
  child.mutateEnvelope=(e,r)=>{if(r.type==='hello')e.response.payload.capabilities=e.response.payload.capabilities.filter((c:string)=>c!=='agent.operational-recovery-attempt-id.v1');return e;};
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
  expect(()=>client.createOperationalRecoveryAttempt('profile',entry,target)).toThrow();expect(child.requests.some(r=>r.type==='agent_recovery_admit')).toBe(false);await client.stop(100);
 });
 it('uses a different private identity when the same durable source is retried after not-admitted cleanup',async()=>{
  const{client,child,handle}=await setup(false);child.recoveryAbandonStage='not_admitted';await client.abandonOperationalRecoveryAttempt(handle);
  const next=client.createOperationalRecoveryAttempt('profile',entry,target);expect(next.token).not.toBe(handle.token);await client.admitOperationalRecoveryAttempt(next);
  expect(child.requests.find(r=>r.type==='agent_recovery_admit').payload.admission.attempt_id).toBe(next.token);await expect(client.abandonOperationalRecoveryAttempt(handle)).rejects.toThrow();await client.stop(100);
 });

});

describe('request-scoped local model cancellation', () => {
  async function fixture(capability = true) {
    const child = new FakeSidecarProcess();
    child.mutateEnvelope = (envelope, request) => { if (request.type === 'hello' && capability) envelope.response.payload.capabilities.push('models.request-cancellation.v1', 'models.load-cancellation.v1', 'laya.request-cancellation.v1'); return envelope; };
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start(); return { child, client };
  }
  const call = (client: RustSidecarClient, kind: string, signal: AbortSignal) => kind === 'model_chat'
    ? client.chatWithModel([{ role: 'user', content: 'Public synthetic observation' }], { signal })
    : kind === 'laya_decide' ? client.decideWithLaya({ stage: 'fixture' }, {}, { signal })
    : kind === 'model_load' ? client.loadModel('qwen2.5-0.5b', { signal }) : client.analyzeWithVision('public-fixture-image', 'Locate the public target', 'grounding', { signal });

  it.each(['model_chat', 'vision_analyze', 'model_load', 'laya_decide'])('refuses %s with absent capability or pre-aborted signal without dispatch', async kind => {
    const { child, client } = await fixture(false);
    try {
      await expect(call(client, kind, new AbortController().signal)).rejects.toThrow('capability');
      const abort = new AbortController(); abort.abort();
      await expect(call(client, kind, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
      expect(child.requests.some(request => request.type === kind)).toBe(false);
    } finally { await client.stop(100); }
  });
  it.each(['model_chat', 'vision_analyze', 'model_load', 'laya_decide'])('cancels only its exact %s request and never serializes the signal', async kind => {
    const { child, client } = await fixture(); let held: any;
    child.deferResponse = (envelope, request) => { if (request.type === kind) { held = envelope; return true; } return false; };
    try {
      await client.startTask('unrelated-model-owner', 'Inspect public facts', false, 'profile', 'tab');
      const abort = new AbortController(); const pending = call(client, kind, abort.signal);
      const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      const sent = child.requests.find(request => request.type === kind);
      expect(sent.payload).not.toHaveProperty('signal'); abort.abort(); await rejected;
      expect(child.requests.filter(request => request.type === 'cancel').map(request => request.payload.target_request_id)).toEqual([sent.request_id]);
      expect(child.requests.some(request => request.type === 'agent_cancel')).toBe(false);
      held.events = [{ protocol_version: 2, event_sequence: 100, event: { type: 'lifecycle', payload: { state: 'error' } } }];
      child.stdout.write(`${JSON.stringify(held)}\n`);
      expect(client.status.state).toBe('ready');
      expect((await client.getTaskState('unrelated-model-owner'))?.status).toBe('Planning');
    } finally { await client.stop(100); }
  });
  it.each(['model_chat', 'model_load', 'laya_decide'].flatMap(kind => ['lost', 'foreign', 'events'].map(mode => [kind, mode])))('awaits the original %s terminal reply after a %s cancellation ACK and ignores contaminated output', async (kind, mode) => {
    const { child, client } = await fixture(); let held: any; let settled = false;
    child.deferResponse = (envelope, request) => { if (request.type === kind) { held = envelope; return true; } return mode === 'lost' && request.type === 'cancel'; };
    child.mutateEnvelope = (envelope, request) => {
      if (request.type === 'cancel' && mode === 'foreign') envelope.response.payload.target_request_id = 'another-request';
      if (request.type === 'cancel' && mode === 'events') envelope.events = [{ protocol_version: 2, event_sequence: 50, event: { type: 'lifecycle', payload: { state: 'error' } } }];
      return envelope;
    };
    vi.useFakeTimers();
    try {
      const abort = new AbortController(); const pending = call(client, kind, abort.signal);
      void pending.then(() => { settled = true; }, () => { settled = true; });
      const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' }); abort.abort();
      await vi.advanceTimersByTimeAsync(1001);
      expect(settled).toBe(false); expect(client.status.state).toBe('ready');
      const contaminated = { ...held, events: [{ protocol_version: 2, event_sequence: 51, event: { type: 'lifecycle', payload: { state: 'error' } } }] };
      child.stdout.write(`${JSON.stringify(contaminated)}\n`); await Promise.resolve();
      expect(settled).toBe(false); expect(client.status.state).toBe('ready');
      child.stdout.write(`${JSON.stringify(held)}\n`); await rejected;
      expect(settled).toBe(true); expect(client.status.state).toBe('ready');
    } finally { vi.useRealTimers(); await client.stop(100); }
  });
  it.each(['model_chat','laya_decide'])('preserves %s deadline identity without exposing caller-supplied reason text', async kind => {
    const { child, client } = await fixture(); child.deferResponse = (_envelope, request) => request.type === kind;
    try {
      const abort = new AbortController(); const pending = call(client, kind, abort.signal);
      const rejected = expect(pending).rejects.toMatchObject({ name: 'TimeoutError', message: 'Model request deadline exceeded' });
      abort.abort(new DOMException('PRIVATE_ABORT_REASON_SENTINEL', 'TimeoutError')); await rejected;
      expect(JSON.stringify(child.requests)).not.toContain('PRIVATE_ABORT_REASON_SENTINEL');
    } finally { await client.stop(100); }
  });
  it('reserves bounded cancellation and shutdown capacity when the ordinary queue is saturated', async () => {
    const { child, client } = await fixture();
    child.deferResponse = (_envelope, request) => ['ping','cancel'].includes(request.type);
    const pending: Promise<unknown>[] = [];
    try {
      for (let n = 0; n < 32; n++) pending.push(client.request('ping', undefined, 60_000).catch(() => {}));
      await expect(client.request('ping')).rejects.toThrow('queue is full');
      const targets = child.requests.filter(request => request.type === 'ping').map(request => request.request_id);
      for (const target of targets) pending.push(client.request('cancel', { target_request_id: target }, 60_000).catch(() => {}));
      expect(child.requests.filter(request => request.type === 'cancel')).toHaveLength(32);
      await expect(client.request('cancel', { target_request_id: targets[0] })).rejects.toThrow('queue is full');
      await client.stop(100);
      expect(child.requests.some(request => request.type === 'shutdown')).toBe(true);
      await Promise.all(pending); expect((client as any).pending.size).toBe(0);
    } finally { await client.stop(100); }
  });
  it('also reconciles a local model timeout before releasing its request', async () => {
    const { child, client } = await fixture(); child.deferResponse = (_envelope, request) => request.type === 'model_chat';
    vi.useFakeTimers();
    try {
      const pending = client.request('model_chat', { messages: [{ role: 'user', content: 'Synthetic' }] }, 50);
      const rejected = expect(pending).rejects.toThrow('timed out');
      await vi.advanceTimersByTimeAsync(51); await rejected;
      expect(child.requests.some(request => request.type === 'cancel')).toBe(true);
    } finally { vi.useRealTimers(); await client.stop(100); }
  });
});


describe('ordinary operational completion delivery',()=>{
 async function ordinary(){
  const child=new FakeSidecarProcess();child.ordinaryDelivery=true;child.acknowledgeOperations=true;child.checkpointWrites=true;child.taskStorage=true;child.nativeTools=true;child.recoveredDeliveryRelease=true;
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams) as any});await client.start();
  return{child,client};
 }
 async function captured(){
  const f=await ordinary();await f.client.startTask('ordinary','Inspect public receipt',false,'profile','tab','direct_local_action',40,[],undefined,'window',{kind:'normal',profile_id:'profile'});
  await f.client.observeTask('ordinary',{profileId:'profile',tabId:'tab',generation:1,url:'https://example.test',title:'Public',pageText:'Public receipt',fields:[],nodes:[]});
  const receipt=await f.client.writeTaskCheckpoint('ordinary',{kind:'normal',profile_id:'profile'},text=>({text,needs_user_input:false}),{isCurrent:()=>true});return{...f,receipt};
 }
 it('negotiates exact normal/window mode and keeps ordinary delivery separate from recovered lineage',async()=>{
  const f=await captured();expect(f.child.requests.find(r=>r.type==='agent_start').payload.completion_delivery).toBe(true);
  expect(f.client.hasRecoveredTaskLineage('ordinary')).toBe(false);expect(f.client.getRecoveredTaskDeliveryReceipt('ordinary')).toEqual(f.receipt);
  const committed=await f.client.confirmRecoveredTaskDelivery(f.receipt,'window',text=>({text,needs_user_input:false}),{isCurrent:()=>true});expect(committed.revision).toBe(f.receipt.revision+1);
  f.child.releasedDeliveryDisposition='delivered';expect(await f.client.releaseRecoveredTaskDelivery(f.receipt,'window')).toMatchObject({disposition:'delivered'});await f.client.stop(100);
 });
 it.each(['missing','false','unsolicited'])('rejects %s completion mode ACK',async mode=>{
  const f=await ordinary();f.child.mutateEnvelope=(e,r)=>{if(r.type==='agent_start'){if(mode==='missing')delete e.response.payload.completion_delivery;else e.response.payload.completion_delivery=mode==='unsolicited'?true:false;}return e;};
  await expect(f.client.startTask('ordinary','Inspect public',false,'profile','tab','direct_local_action',40,[],undefined,mode==='unsolicited'?undefined:'window',{kind:'normal',profile_id:'profile'})).rejects.toThrow();await f.client.stop(100);
 });
 it.each(['window','profile','revision','hash','scope','extra'])('rejects substituted %s ordinary receipt before caching it',async mode=>{
  const f=await ordinary();await f.client.startTask('ordinary','Inspect public',false,'profile','tab','direct_local_action',40,[],undefined,'window',{kind:'normal',profile_id:'profile'});await f.client.observeTask('ordinary',{profileId:'profile',tabId:'tab',generation:1,url:'https://example.test',title:'Public',pageText:'Public receipt',fields:[],nodes:[]});
  f.child.mutateEnvelope=(e,r)=>{const proof=e.response.payload.recovered_delivery;if(r.type==='agent_checkpoint'&&proof){if(mode==='window')proof.window_id='other';if(mode==='profile')proof.scope.profile_id='other';if(mode==='revision')proof.revision++;if(mode==='hash')proof.record_sha256='b'.repeat(64);if(mode==='scope')proof.scope.generation++;if(mode==='extra')proof.command='click';}return e;};
  await expect(f.client.writeTaskCheckpoint('ordinary',{kind:'normal',profile_id:'profile'},text=>({text,needs_user_input:false}),{isCurrent:()=>true})).rejects.toThrow();expect(f.client.getRecoveredTaskDeliveryReceipt('ordinary')).toBeUndefined();await f.client.stop(100);
 });
 it.each(['private','no-window','direct-chat'])('does not opt in %s task storage/routes',async mode=>{
  const f=await ordinary();await f.client.startTask('ordinary','Inspect public',false,'profile','tab',mode==='direct-chat'?'direct_chat':'direct_local_action',40,[],undefined,mode==='no-window'?undefined:'window',mode==='private'?{kind:'private',profile_id:'profile',partition:'private:test'}:{kind:'normal',profile_id:'profile'});
  expect(f.child.requests.find(r=>r.type==='agent_start').payload).not.toHaveProperty('completion_delivery');await f.client.stop(100);
 });
 it('retires the ordinary window binding on terminal failure to avoid exhausting admission capacity',async()=>{
  const f=await ordinary();await f.client.startTask('ordinary','Inspect public',false,'profile','tab','direct_local_action',40,[],undefined,'window',{kind:'normal',profile_id:'profile'});
  expect((f.client as any).ordinaryTaskWindows.size).toBe(1);f.child.mutateEnvelope=(e,r)=>{if(r.type==='agent_get_state')e.response.payload.state.status='Failed';return e;};
  await f.client.getTaskState('ordinary');expect((f.client as any).ordinaryTaskWindows.size).toBe(0);await f.client.stop(100);
 });
 it('preserves a recoverable owner until explicit retirement without claiming delivery',async()=>{
  const f=await captured();expect(await f.client.releaseRecoveredTaskDelivery(f.receipt,'window')).toMatchObject({disposition:'recoverable',revision:f.receipt.revision});expect(f.child.requests.some(r=>r.type==='agent_recovery_admit')).toBe(false);await f.client.stop(100);
 });
});


it.each([true,false])('negotiates a separate completion answer before transport (support=%s)',async supported=>{
 const child=new FakeSidecarProcess();child.completionAnswer=supported;
 const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});await client.start();
 const assessment={taskId:'answer-task',objectiveRevision:1,generation:4,observationFingerprint:'b'.repeat(64),completed:true,status:'complete' as const,assessor:'local_reasoning' as const,evidence:[{generation:4,source:'page_observation' as const,fingerprint:'b'.repeat(64)}],quote:'Public',explanation:'Internal verifier reasoning',answer:{schemaVersion:1 as const,text:'A resposta pública é 37. 🧭'}};
 if(supported){await expect(client.assessTaskCompletion(assessment)).resolves.toMatchObject({completed:true});expect(child.requests.find(r=>r.type==='agent_completion_assessment').payload.assessment).toMatchObject({answer:{schema_version:1,text:assessment.answer.text},explanation:assessment.explanation});}
 else {await expect(client.assessTaskCompletion(assessment)).rejects.toThrow('does not provide');expect(child.requests.filter(r=>r.type==='agent_completion_assessment')).toHaveLength(0);}
 await client.stop(100);
});


describe('request-negotiated controller diagnostic trace', () => {
  it.each(['valid','legacy','missing','unsolicited','authority','mismatch','old-generation'])(
    'accepts diagnostics atomically with the next-action acknowledgement: %s', async mode => {
      const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryContext=true;child.recoveryCounters=true;
      const client=new RustSidecarClient({executablePath:'/bundled/oyvyo-agent',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});
      await client.start();if(!['legacy','unsolicited'].includes(mode))(client as any).currentStatus.capabilities.push('agent.recovery-diagnostics.v1');
      await client.startTask('trace','Inspect current public source',false,'profile-test','tab-test');
      await client.observeTask('trace',{profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Public',pageText:'Public',fields:[],nodes:[]});
      child.mutateEnvelope=(envelope:any,request:any)=>{
        if(request.type==='agent_next_action'&&!['legacy','missing'].includes(mode)){
          envelope.recovery_context.failure_breakdown.diagnostic_trace={schema_version:1,events:[{sequence:1,at_ms:1790000000000,decision:'proposed',reason:'assistance_proposal'}],omitted:0};
          if(mode==='authority')envelope.recovery_context.failure_breakdown.diagnostic_trace.events[0].permission='allow';
          if(mode==='mismatch')envelope.recovery_context.failure_breakdown.diagnostic_trace.events[0].reason='verified_human_dependency';
          if(mode==='old-generation')envelope.recovery_context.observation_generation=2;
        }
        return envelope;
      };
      const result=client.nextTaskAction('trace',{profileId:'profile-test',tabId:'tab-test'});
      if(mode==='valid'||mode==='legacy'){
        const decision=await result;expect(decision.kind).toBe('action');
        expect(decision.recovery?.failure_breakdown?.diagnostic_trace?.events.length).toBe(mode==='valid'?1:undefined);
      }else{
        await expect(result).rejects.toThrow(/recovery context/);
        expect(client.getTaskRecoveryContext('trace')?.failure_breakdown?.diagnostic_trace).toBeUndefined();
        expect((client as any).taskContexts.get('trace').action_id).toBeNull();
      }
      expect(child.requests.find(r=>r.type==='agent_next_action').include_recovery_diagnostics).toBe(['legacy','unsolicited'].includes(mode)?undefined:true);
      expect(child.requests.find(r=>r.type==='agent_start').include_recovery_diagnostics).toBeUndefined();
      await client.stop(100);
    });
});

describe('correlated malformed payload errors',()=>{
 it('rejects the matching observation immediately without poisoning the task',async()=>{
  const child=new FakeSidecarProcess();child.acknowledgeOperations=true;
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});
  await client.start();await client.startTask('bad-observation','Inspect public',false,'profile-test','tab-test');
  child.mutateEnvelope=(envelope,request)=>request.type==='agent_observe'
   ?{protocol_version:2,request_id:envelope.request_id,error:{code:'malformed_message',message:'invalid protocol message',retryable:false}}:envelope;
  await expect(client.observeTask('bad-observation',{profileId:'profile-test',tabId:'tab-test',generation:1,url:'https://example.test',title:'Public',pageText:'Public',fields:[],nodes:[]}))
   .rejects.toThrow('malformed_message: invalid protocol message');
  child.mutateEnvelope=undefined;
  expect(client.status.state).toBe('ready');
  await client.stop(100);
 });
});

describe('typed native window lifecycle',()=>{
 it('retires only the released private partition',async()=>{
  const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.nativeTools=true;child.taskStorage=true;
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});
  await client.start();(client as any).currentStatus.capabilities.push('agent.typed-effect-expectation.v1');
  for(const id of ['one','two']) await client.startTask(id,'Inspect public',false,'profile-test','tab-'+id,undefined,40,[],undefined,'window-'+id,{kind:'private',profile_id:'profile-test',partition:'private:'+id});
  (client as any).forgetReleasedStorage({kind:'private',profile_id:'profile-test',partition:'private:one'});
  expect((client as any).typedTaskWindows.has('one')).toBe(false);
  expect((client as any).typedTaskWindows.get('two')).toEqual({profileId:'profile-test',windowId:'window-two'});
  await client.stop(100);
 });
 it('binds only after admission, retains the owner on duplicate start, and retires on cancel',async()=>{
  const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.nativeTools=true;child.taskStorage=true;
  const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});
  await client.start();(client as any).currentStatus.capabilities.push('agent.typed-effect-expectation.v1');
  await client.startTask('typed-window','Inspect public',false,'profile-test','tab-test',undefined,40,[],undefined,'window-one',{kind:'private',profile_id:'profile-test',partition:'private:test'});
  expect((client as any).typedTaskWindows.get('typed-window')).toEqual({profileId:'profile-test',windowId:'window-one'});
  child.mutateEnvelope=(envelope,request)=>{if(request.type==='agent_start')envelope.response.payload.route='existing_task';return envelope;};
  await client.startTask('typed-window','Inspect public',false,'profile-test','tab-test',undefined,40,[],undefined,'window-two',{kind:'private',profile_id:'profile-test',partition:'private:test'});
  expect((client as any).typedTaskWindows.get('typed-window').windowId).toBe('window-one');
  child.mutateEnvelope=undefined;
  await client.cancelTask('typed-window');
  expect((client as any).typedTaskWindows.has('typed-window')).toBe(false);
  await client.stop(100);expect((client as any).typedTaskWindows.size).toBe(0);
 });
});

describe('typed effect expectation response boundary',()=>{
 it.each(['valid','private-valid','normal-valid','legacy','no-capability','missing','null','action','task','window','revision','generation','fingerprint','authority','private-flag','missing-window'])(
  'validates typed receipts before publishing an action or metadata: %s',async mode=>{
   const child=new FakeSidecarProcess();child.acknowledgeOperations=true;child.recoveryContext=true;child.nativeTools=true;child.taskStorage=true;
   const client=new RustSidecarClient({executablePath:'/fixture/sidecar',spawnProcess:(()=>child as unknown as ChildProcessWithoutNullStreams)as any});await client.start();
   if(!['legacy','no-capability'].includes(mode))(client as any).currentStatus.capabilities.push('agent.typed-effect-expectation.v1');
   const storage=mode==='private-valid'?{kind:'private' as const,profile_id:'profile-test',partition:'private:test'}:mode==='normal-valid'?{kind:'normal' as const,profile_id:'profile-test'}:undefined;
   await client.startTask('typed-wire','Inspect public',false,'profile-test','tab-test',undefined,40,[],undefined,mode==='missing-window'?undefined:'window',storage);
   await client.observeTask('typed-wire',{profileId:'profile-test',tabId:'tab-test',generation:3,url:'https://example.test',title:'Public',pageText:'Public',fields:[],nodes:[]});
   const prior=client.getTaskRecoveryContext('typed-wire');
   child.mutateEnvelope=(envelope,request)=>{
    if(request.type!=='agent_next_action')return envelope;
    if(!['legacy','missing'].includes(mode)){
     const payload=envelope.response.payload;
     payload.typed_expectation={schema_version:1,context:{task_id:'typed-wire',profile_id:'profile-test',tab_id:'tab-test',window_id:'window',objective_revision:payload.objective_revision,before_generation:payload.generation,before_fingerprint:payload.observation_fingerprint},action_id:payload.action.action_id,proposal:{schema_version:1,subject:{kind:'document'},predicate:{kind:'text_appears',value:{kind:'public',text:'New public result'}}},requires_private_reference:false};
     const e=payload.typed_expectation;
     if(mode==='null')payload.typed_expectation=null;
     if(mode==='action')e.action_id='other';
     if(mode==='task')e.context.task_id='other';
     if(mode==='window')e.context.window_id='other';
     if(mode==='revision')e.context.objective_revision++;
     if(mode==='generation')e.context.before_generation++;
     if(mode==='fingerprint')e.context.before_fingerprint='f'.repeat(64);
     if(mode==='authority')e.proposal.authorized=true;
     if(mode==='private-flag')e.requires_private_reference=true;
    }
    if(envelope.recovery_context)envelope.recovery_context.recovery_round++;
    return envelope;
   };
   const decision=client.nextTaskAction('typed-wire',{profileId:'profile-test',tabId:'tab-test'});
   if(['valid','private-valid','normal-valid','legacy'].includes(mode)){
    const result=await decision;expect(result.kind).toBe('action');if(result.kind==='action'){if(['valid','private-valid','normal-valid'].includes(mode))expect(result.typedExpectation).toMatchObject({action_id:result.action.actionId,context:{task_id:'typed-wire',window_id:'window'}});else expect(result.typedExpectation).toBeUndefined();}
   }else{await expect(decision).rejects.toThrow(mode==='missing-window'?/Typed planning requires/:/invalid browser action/);expect(client.getTaskRecoveryContext('typed-wire')).toEqual(prior);}
   const request=child.requests.find(r=>r.type==='agent_next_action');
   if(mode==='missing-window')expect(request).toBeUndefined();
   else expect(request.payload.expectation_contract).toBe(['legacy','no-capability'].includes(mode)?undefined:'agent.typed-effect-expectation.v1');
   await client.stop(100);
  });
});
