import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const context = { id: 'profile-one', partition: 'persist:profile-profile-one', name: 'One', status: 'active', isDefault: true };
  const tab = { id: 'tab-one', profileId: context.id, partition: context.partition, windowId: 'window-one', url: 'https://example.test', title: 'Fixture', messages: [] as any[], view: { webContents: { once: vi.fn(), isDestroyed: () => false } } };
  return { push: vi.fn(), context, tab, ownerAvailable:true, lifecycleRevision:1, lifecycleState:'active', run: vi.fn(), window: { isDestroyed: () => false, webContents: { send: vi.fn() } } };
});
vi.mock('../core/browser_task_runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('../core/browser_task_runtime')>()),
  runBrowserTask: fixture.run,
}));
vi.mock('../main/ipc', () => ({ syncAgentChatOpenState: vi.fn() }));
vi.mock('../main/settings', () => ({ settingsCache: {
  provider: 'anthropic', models: { controller: 'configured-model', action: 'configured-model' }, language: 'en',
  // A legacy/global grant must not become a grant for this profile.
  allowRemoteScreenshotAnalysis: true,
} }));
vi.mock('../profiles/window_context_registry', () => ({ windowContextRegistry: { getContextForSender: () => fixture.context, getWindowLifecycle: () => ({ revision:fixture.lifecycleRevision,state: fixture.lifecycleState, ownerProfileId: fixture.context.id, partition: fixture.context.partition }) } }));
vi.mock('../main/tabs', () => ({
  getActiveTabIdForWindow: () => fixture.tab.id, getActiveTab: () => fixture.tab,
  getBrowserTab: (id: string) => id === fixture.tab.id ? fixture.tab : undefined,
  getBrowserTabs: () => new Map([[fixture.tab.id, fixture.tab]]),
  getMainWindowRef: () => fixture.ownerAvailable?fixture.window:null, pushTabMessage: fixture.push, suspendInactiveTabs: vi.fn(), updateOverlayState: vi.fn(),
  getTabInteractionSnapshot: () => ({ sequence: 0, lastAt: 0, origin: 'unknown' }), beginAgentTabAction: () => () => {},
  pinTabDebugger: () => true, releaseTabDebugger: async () => undefined, transferTabDebuggerPin: async () => true, waitForTabCdpIdle: async () => undefined,
}));

import { handleChatInput, handleOperationalChatRecovery, registerChatRuntime, getChatStatusProgress, getChatInteractionWait, abortCurrentChat } from '../main/chat';
import { settingsCache } from '../main/settings';
import { agentShutdownBarrier } from '../main/agent_shutdown_barrier';
import { configureAgentDataPolicies, getAgentDataPolicies } from '../security/agent_data_policy';
import type { ChatRuntime } from '../main/chat';

function isIntentTriage(options?: { schema?: { properties?: Record<string, unknown> } }): boolean {
  return Boolean(options?.schema?.properties && Object.hasOwn(options.schema.properties, 'kind'));
}

const defaultIntentProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: { properties?: Record<string, unknown> } }) => {
  if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
  const latestUserMessage = [...messages].reverse().find(message => message.role === 'user')?.content ?? '';
  return JSON.stringify({ schema_version: 1, objective: latestUserMessage, deliveries: ['browser_action'],
    required_context: ['current_page'], clarification: null });
});
const defaultIntentSidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider: defaultIntentProvider };

function registerChatRuntimeForTest(runtime: ChatRuntime): void {
  const getSidecar = runtime.getSidecar;
  registerChatRuntime({ ...runtime, getSidecar: () => {
    const sidecar = getSidecar?.();
    if (!sidecar) return defaultIntentSidecar as any;
    if (typeof sidecar.planWithProvider !== 'function') {
      Object.defineProperty(sidecar, 'planWithProvider', { value: defaultIntentProvider, configurable: true });
    }
    Object.defineProperty(sidecar, 'status', { configurable: true, value: { ...sidecar.status, state: sidecar.status?.state ?? 'ready',
      capabilities: [...new Set([...(sidecar.status?.capabilities ?? []), 'providers.macro-planning'])] } });
    return sidecar;
  } });
}

describe('chat image exposure boundary', () => {
  beforeEach(() => {
    fixture.tab.id = crypto.randomUUID();
    // Each test opens a new physical tab. Closing the previous one releases its checkpoint.
    for (const [event, listener] of fixture.tab.view.webContents.once.mock.calls) {
      if (event === 'destroyed') listener();
    }
    fixture.tab.view.webContents = { once: vi.fn(), isDestroyed: () => false };
    settingsCache.language = 'en';
    fixture.push.mockReset();
    fixture.run.mockReset().mockResolvedValue({ reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null });
    fixture.tab.messages = [];delete (fixture.tab as any).closing;fixture.ownerAvailable=true;fixture.lifecycleRevision=1;fixture.lifecycleState='active';fixture.context.status='active';fixture.window.webContents.send.mockClear();
    fixture.context.partition = 'persist:profile-profile-one';
    fixture.tab.partition = fixture.context.partition;
    configureAgentDataPolicies({ openStore: async () => ({ read: async () => null, write: async () => {} }) } as any);
    defaultIntentProvider.mockClear();
    registerChatRuntimeForTest({ getExtensions: () => ({
      isBusy: false,
      aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { invalidateObservation: vi.fn(), unmarkElements: async () => {} } },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} },
    }) as any, appendSessionLog: () => {} });
  });

  async function installProductionChatHarness(mode: 'complete' | 'pending' | 'late') {
    const actual = await vi.importActual<typeof import('../core/browser_task_runtime')>('../core/browser_task_runtime');
    const page = { documentStats: { documentId: 'a'.repeat(32), mutationEpoch: 0 }, url: fixture.tab.url,
      title: 'Fixture', text: 'Visible results', fields: [], width: 1000, height: 800, scrollY: 0, scrollHeight: 800 };
    Object.assign(fixture.tab.view.webContents, { getURL: () => fixture.tab.url });
    const captureScreenshot = vi.fn(async () => 'synthetic-image-must-not-be-used');
    const source = fixture.tab.view.webContents;
    const manager = { attachToTab: vi.fn(async () => {}), disconnect: vi.fn(async () => {}),
      evaluate: vi.fn(async () => page), evaluateAgent: vi.fn(async () => page), getAgentScopeRevision: () => 0,
      getCurrentTabId: () => fixture.tab.id, getCurrentProfileId: () => fixture.context.id, captureScreenshot,
      isAgentScopeCurrent: (scope: { profileId: string; tabId: string }) => fixture.ownerAvailable &&
        scope.profileId === fixture.context.id && scope.tabId === fixture.tab.id && fixture.tab.view.webContents === source && !source.isDestroyed(),
      waitForStability: vi.fn(async () => true) };
    const gate = { evaluate: vi.fn(async ({ fallback }: any) => ({ applied: true, effectiveBranch: fallback })) };
    const state = { task_id: 'fixture-task', status: 'Planning', step_count: 0 };
    let releaseLateCompletion!: (value: string) => void;
    let markLateCompletionStarted!: () => void;
    const lateCompletionStarted = new Promise<void>(resolve => { markLateCompletionStarted = resolve; });
    const completionResponse = (completed: boolean) => JSON.stringify({
      next_requirement: completed ? null : { kind: 'action', missing_delivery: 'The requested result still needs an action', next_step: 'Continue from the current observation' },
      status: completed ? 'complete' : 'pending', completed, quote: 'Visible results', confidence: 0.96,
      evidence: ['page_after'], explanation: completed ? 'Current page evidence confirms the requested delivery.' : 'The requested result is not yet confirmed.'
    });
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: any; metricPurpose?: string }) => {
      if (options?.schema?.properties?.kind) return JSON.stringify({ kind: 'browser_task' });
      if (options?.metricPurpose === 'task_review_intent') return JSON.stringify({ requested_delivery: 'status_report', explanation: 'The user requests a status report.' });
      if (options?.metricPurpose === 'task_review') return JSON.stringify({ requested_delivery: 'status_report', observed_delivery: 'present',
        answer_accurate: true, verdict: 'supported', explanation: 'The current observation supports the answer.',
        claims: [{ answer_segment: 'Visible results', evidence_quote: 'Visible results', support: 'supported' }] });
      if (messages.some(message => message.content.includes('TASK COMPLETION ASSESSMENT'))) {
        if (mode === 'late') {
          markLateCompletionStarted();
          return await new Promise<string>(resolve => { releaseLateCompletion = resolve; });
        }
        return completionResponse(mode === 'complete');
      }
      const objective = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective, deliveries: ['browser_action'], required_context: ['current_page'], clarification: null });
    });
    const sidecar: any = { status: { state: 'ready', capabilities: ['agent.action-loop', 'agent.contextual-permissions.v1',
      'agent.destination-authorization.v1', 'agent.reasoning-authority.v1', 'agent.assessment-correlation.v1', 'agent.goal-reconciliation.v1',
      'agent.task-scope.v1', 'agent.operation-ack.v1', 'agent.action-result.v2', 'agent.recovery-context.v1', 'agent.observation-window.v1',
      'agent.observation-window.v2', 'agent.target-identity.v1', 'agent.common-recovery.v1', 'agent.common-recovery.v2',
      'agent.assistance-policy.v1', 'models.effective-capabilities.v1', 'agent.objective-revision.v1', 'agent.completion-assessment.v1',
      'agent.completion-assessment.v2', 'agent.task-suspension.v1', 'providers.action-planning', 'providers.vision-assessment.v2',
      'providers.image-exposure.v1'] }, planWithProvider, startTask: vi.fn(async () => ({ state })), setTaskStrategy: vi.fn(async () => {}),
      getTaskState: vi.fn(async () => state), cancelTask: vi.fn(async () => state),
      observeTask: vi.fn(async (_id: string, observation: any) => ({ generation: observation.generation,
        observationFingerprint: 'a'.repeat(64), acceptedNodes: 0, observedAtMs: Date.now() })),
      getTaskRecoveryContext: vi.fn(() => undefined), nextTaskAction: vi.fn(async () => ({ kind: 'suspended',
        state: { ...state, status: 'Suspended' }, reason: 'No safe action in synthetic fixture' })),
      pauseTask: vi.fn(async () => ({ ...state, status: 'Suspended' })), assessWithProviderVision: vi.fn(),
      assessTaskCompletion: vi.fn(async (assessment: any) => ({ completed: assessment.completed, status: assessment.status, state })) };
    fixture.push.mockImplementation((_tabId: string, message: any) => { fixture.tab.messages.push(message); return true; });
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' }, browserManager: manager,
      decisionGate: gate, actionAgent: { visualPerception: { invalidateObservation: vi.fn(), markInteractiveElements: async () => [],
        unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } }) as any,
      getSidecar: () => sidecar, appendSessionLog: vi.fn() });
    fixture.run.mockImplementation(options => actual.runBrowserTask(options));
    return { actual, manager, captureScreenshot, gate, sidecar, lateCompletionStarted,
      releaseLate: (value = completionResponse(true)) => releaseLateCompletion(value) };
  }

  it('confirms a task through chat using the production runtime and only the owning window', async () => {
    const harness = await installProductionChatHarness('complete');
    const result = await handleChatInput('Inspect the visible results', fixture.tab.id);
    const assistant = fixture.tab.messages.filter(message => message.role === 'assistant').at(-1) as any;
    expect(result.success).toBe(true);
    expect(assistant).toMatchObject({ success: true, taskOutcome: 'completed' });
    expect(assistant.text).toContain('Current page evidence confirms the requested delivery.');
    expect(harness.sidecar.startTask).toHaveBeenCalledOnce();
    expect(harness.sidecar.assessTaskCompletion).toHaveBeenCalledWith(expect.objectContaining({ completed: true, status: 'complete' }));
    expect(harness.sidecar.startTask.mock.calls[0]).toEqual(expect.arrayContaining([
      expect.any(String), 'Inspect the visible results', true, fixture.context.id, fixture.tab.id,
    ]));
    expect(fixture.window.webContents.send.mock.calls.every(([channel, payload]: any[]) =>
      channel !== 'tab-messages-updated' || payload.tabId === fixture.tab.id)).toBe(true);
    expect(harness.captureScreenshot).not.toHaveBeenCalled();
    expect(harness.sidecar.assessWithProviderVision).not.toHaveBeenCalled();
  });

  it('presents an unconfirmed runtime result as a recoverable suspension in chat', async () => {
    const harness = await installProductionChatHarness('pending');
    const result = await handleChatInput('Inspect the visible results', fixture.tab.id);
    const assistant = fixture.tab.messages.filter(message => message.role === 'assistant').at(-1) as any;
    expect(result.success).toBe(true);
    expect(assistant.taskOutcome).toBe('suspended');
    expect(assistant.success).not.toBe(true);
    expect(harness.sidecar.assessTaskCompletion).toHaveBeenCalledWith(expect.objectContaining({ completed: false, status: 'pending' }));
    expect(harness.sidecar.nextTaskAction).toHaveBeenCalledOnce();
    expect(assistant.text).toMatch(/checkpoint permanece disponível/i);
  });

  it('discards a late completion response after chat cancellation', async () => {
    const harness = await installProductionChatHarness('late');
    const pending = handleChatInput('Inspect the visible results', fixture.tab.id);
    await harness.lateCompletionStarted;
    expect(abortCurrentChat(fixture.tab.windowId)).toBe(true);
    harness.releaseLate();
    const result = await pending;
    const assistant = fixture.tab.messages.filter(message => message.role === 'assistant').at(-1) as any;
    expect(result.success).toBe(false);
    expect(assistant.taskOutcome).toBe('cancelled');
    expect(assistant.success).not.toBe(true);
    expect(assistant.text).toMatch(/cancelled/i);
    expect(assistant.text).not.toContain('Current page evidence confirms the requested delivery.');
    expect(harness.sidecar.assessTaskCompletion).not.toHaveBeenCalled();
  });

  it.each([true, false])('hands only the relevant user turns to the action runtime after clarification (continue=%s)', async continues => {
    fixture.push.mockImplementation((_tab: string, message: any) => { fixture.tab.messages.push(message); return true; });
    const original = 'Pesquise Opeth no buscador, abra o terceiro link e resuma a página.';
    const preference = 'Apenas os resultados orgânicos.';
    const last = continues ? 'Tanto faz.' : 'Abra o site do museu.';
    const turns = [original, preference, last];
    const questions = ['Quais resultados devo contar?', 'Qual domínio devo usar?', null];
    let index = 0;
    const planWithProvider = vi.fn(async (_provider, _model, messages, options) => {
      if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
      const turn = index++;
      expect(messages.at(-1).content).toBe(turns[turn]);
      expect(Boolean(options.schema.properties.continues_pending_request)).toBe(turn > 0);
      return JSON.stringify({ schema_version: 1, objective: turns[turn], deliveries: turn === 2 && !continues ? ['open_source'] : ['search_web','open_source','read_current_page'],
        required_context: ['external_sources'], clarification: questions[turn],
        ...(turn > 0 ? { continues_pending_request: turn === 1 || continues } : {}) });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { invalidateObservation: vi.fn() } } }) as any,
      getSidecar: () => sidecar as any,
      appendSessionLog: vi.fn() });
    for (const turn of turns.slice(0, 2)) {
      await handleChatInput(turn, fixture.tab.id);
      expect(fixture.tab.messages.at(-1)).toMatchObject({ taskOutcome: 'awaiting_clarification' });
      expect(fixture.run).not.toHaveBeenCalled();
    }
    await handleChatInput(last, fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledOnce();
    expect(fixture.run.mock.calls[0][0].instruction).toBe(continues ? turns.join('\n\n') : last);
  });

  it('resolves an older reference for an action without replaying the old instruction as the new objective', async () => {
    fixture.push.mockImplementation((_tab, message) => { fixture.tab.messages.push(message); return true; });
    const readAgentPdf = vi.fn(async () => ({ status: 'no_text' }));
    const url = 'https://museum.example/colecao';
    const request = 'Abra o endereço da coleção que vimos no começo.';
    fixture.tab.messages.push({ id: 'first', role: 'assistant', text: 'O endereço da coleção é ' + url });
    for (let index = 0; index < 20; index++) {
      fixture.tab.messages.push({ id: 'unrelated-' + index, role: 'user', text: 'Outro assunto ' + index });
    }
    const provider = { status: { state: 'ready', capabilities: ['providers.macro-planning'] },
      planWithProvider: vi.fn(async (_provider, _model, messages, options) => {
        expect(JSON.stringify(messages)).toContain(url);
        if (options.schema.properties.ids) {
          const { candidates } = JSON.parse(messages.at(-1).content);
          return JSON.stringify({ ids: candidates.filter((p: any) => p.text.includes(url)).map((p: any) => p.id) });
        }
        return JSON.stringify({ schema_version: 1, objective: request, deliveries: ['open_source'],
          required_context: ['conversation_history', 'external_sources'], clarification: null });
      }) };
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      browserManager: { readAgentPdf, getCurrentTabId: () => fixture.tab.id, disconnect: async () => {} },
      actionAgent: { visualPerception: { invalidateObservation: vi.fn(), unmarkElements: async () => {} } } }) as any,
      getSidecar: () => provider as any, appendSessionLog: vi.fn() });
    await handleChatInput(request, fixture.tab.id);
    await fixture.run.mock.calls[0][0].deps.browserManager.readAgentPdf(url);
    expect(readAgentPdf).toHaveBeenCalledWith(url);
    expect(fixture.run.mock.calls[0][0]).toMatchObject({ instruction: request, webContentOnly: true, conversationReferences: JSON.stringify(['O endereço da coleção é ' + url]) });
  });

  it.each(['other-window','lifecycle','partition','closing','cancel','resume'])('keeps wait snapshots scoped and ephemeral: %s', async scenario => {
    const wait = {type:'interactionWait',waiting:true,reason:'native_input_active',taskId:'fixture-task',objectiveRevision:1,generation:2};
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress(wait);
      expect(getChatInteractionWait(fixture.window as any)).toEqual(wait);
      const copy=getChatInteractionWait(fixture.window as any)!;copy.waiting=false;
      expect(getChatInteractionWait(fixture.window as any)?.waiting).toBe(true);
      if(scenario==='other-window') expect(getChatInteractionWait({isDestroyed:()=>false} as any)).toBeUndefined();
      if(scenario==='lifecycle')fixture.lifecycleRevision++;
      if(scenario==='partition')fixture.tab.partition='persist:another-profile';
      if(scenario==='closing')(fixture.tab as any).closing=true;
      if(scenario==='cancel')abortCurrentChat(fixture.tab.windowId);
      if(scenario==='resume')options.deps.progress({...wait,waiting:false});
      if(scenario!=='other-window')expect(getChatInteractionWait(fixture.window as any)).toBeUndefined();
      return {reply:'Pending',mode:'parsed',execution:[],success:false,parsed:null};
    });
    await handleChatInput('Inspect current public results',fixture.tab.id);
    expect(getChatInteractionWait(fixture.window as any)).toBeUndefined();
  });

  it.each(['other-window','lifecycle','partition','closing','cancel','finished'])(
    'hydrates activity only for its live owner: %s', async scenario => {
      let checked = false;
      fixture.run.mockImplementationOnce(async options => {
        options.deps.progress({ type: 'phase', phase: 'verification', round: 2, raw: 'PRIVATE_TARGET' });
        expect(getChatStatusProgress(fixture.window as any)).toEqual({ type: 'activity', activity: 'verification' });
        const snapshot = getChatStatusProgress(fixture.window as any)!;
        (snapshot as any).activity = 'execution';
        expect(getChatStatusProgress(fixture.window as any)).toEqual({ type: 'activity', activity: 'verification' });
        expect(getChatInteractionWait(fixture.window as any)).toBeUndefined();
        if (scenario === 'other-window') expect(getChatStatusProgress({ isDestroyed: () => false } as any)).toBeUndefined();
        if (scenario === 'lifecycle') fixture.lifecycleRevision++;
        if (scenario === 'partition') fixture.tab.partition = 'persist:another-profile';
        if (scenario === 'closing') (fixture.tab as any).closing = true;
        if (scenario === 'cancel') abortCurrentChat(fixture.tab.windowId);
        if (!['other-window', 'finished'].includes(scenario)) expect(getChatStatusProgress(fixture.window as any)).toBeUndefined();
        checked = true;
        return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
      });
      await handleChatInput('Inspect current public results', fixture.tab.id);
      expect(checked).toBe(true);
      expect(getChatStatusProgress(fixture.window as any)).toBeUndefined();
    });

  it('stores a bounded safe progress trail and clears waiting when the task resumes', async () => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    let checked = false;
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'narration', stage: 'recovery', issue: 'invalid_model_output', raw: 'PRIVATE_PROMPT' } as any);
      options.deps.progress({ type: 'waitingForRecovery', issue: 'invalid_model_output', waitFor: 'page_change_or_guidance' });
      const message = fixture.tab.messages.at(-1)!;
      expect(message.taskOutcome).toBe('waiting');
      expect(message.text).toBe('The configured model did not return a next step I could validate. Would you like to reformulate the instruction or check the model configuration?');
      expect(message.progressLog).toEqual([
        { stage: 'recovery', issue: 'invalid_model_output' },
        { stage: 'waiting', issue: 'invalid_model_output' }
      ]);
      expect(JSON.stringify(message.progressLog)).not.toContain('PRIVATE_PROMPT');
      options.deps.progress({ type: 'narration', stage: 'recovery', issue: 'completion_assessment_inconclusive' });
      expect(message.progressLog?.at(-1)).toEqual({ stage: 'recovery', issue: 'completion_assessment_inconclusive' });
      options.deps.progress({ type: 'narration', stage: 'planning', issue: 'external_model_request' });
      expect(message.progressLog?.at(-1)).toEqual({ stage: 'planning', issue: 'external_model_request' });
      const privateCommand = { type: 'type', data: { text: 'PRIVATE_FIELD_VALUE' } };
      options.deps.progress({ type: 'commandStart', index: 0, total: 1, command: privateCommand, attempt: 1 } as any);
      options.deps.progress({ type: 'commandEnd', index: 0, total: 1, summary: {
        command: privateCommand, result: 'error', error: 'PRIVATE_RAW_ERROR',
        verification: { outcome: 'failed', detail: 'PRIVATE_PAGE_DETAIL' }, attempt: 1,
      }, attempt: 1 } as any);
      expect(message.progressLog?.slice(-2)).toEqual([
        { stage: 'execution', action: 'fill', result: 'started' },
        { stage: 'execution', action: 'fill', result: 'failed' },
      ]);
      expect(JSON.stringify(message.progressLog)).not.toMatch(/PRIVATE_(?:FIELD_VALUE|RAW_ERROR|PAGE_DETAIL)/);
      for (let index = 0; index < 20; index++) {
        options.deps.progress({ type: 'narration', stage: index % 2 ? 'planning' : 'recovery' });
      }
      expect(message.progressLog).toHaveLength(12);
      options.deps.progress({ type: 'phase', phase: 'observation', round: 2 });
      expect(message.taskOutcome).toBeUndefined();
      checked = true;
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(checked).toBe(true);
  });

  it('prioritizes wait snapshots, then rechecks instead of restoring stale execution or help', async () => {
    let checked = false;
    fixture.run.mockImplementationOnce(async options => {
      const send = options.deps.progress;
      send({ type: 'commandStart', command: { type: 'click', data: 'PRIVATE_TARGET' }, index: 0, total: 1, attempt: 1 });
      expect(getChatStatusProgress(fixture.window as any)).toEqual({ type: 'activity', activity: 'execution' });
      const wait = { type: 'interactionWait', waiting: true, reason: 'native_input_active', taskId: 'task', objectiveRevision: 1, generation: 2 };
      send(wait);send({ type: 'phase', phase: 'planning', round: 2 });
      expect(getChatStatusProgress(fixture.window as any)).toEqual(wait);
      send({ ...wait, waiting: false });
      expect(getChatStatusProgress(fixture.window as any)).toEqual({ type: 'activity', activity: 'observation' });
      send({ type: 'waitingForHelp', message: 'PRIVATE_HELP' });
      expect(getChatStatusProgress(fixture.window as any)).toEqual({ type: 'activity', activity: 'assistance' });
      checked = true;
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(checked).toBe(true);
  });

  it.each([
    [{ success: true, mode: 'parsed' }, 'completed'],
    [{ success: false, mode: 'aborted' }, 'failed'],
    [{ success: false, mode: 'suspended', suspended: true }, 'suspended'],
    [{ success: false, mode: 'suspended' }, 'suspended'],
  ])('publishes an explicit task outcome from the actual chat result: %j', async (result, outcome) => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockResolvedValueOnce({ reply: 'Result', execution: [], parsed: null, ...result });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe(outcome);
  });

  it('does not label a generic aborted model result as user cancellation, but does label an explicit cancel', async () => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockImplementationOnce(async () => {
      abortCurrentChat(fixture.tab.windowId);
      return { reply: 'Late result', mode: 'parsed', success: true, execution: [], parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe('cancelled');
  });

  it.each(['en', 'pt-BR'] as const)('localizes only the canonical explicit cancellation body in %s', async locale => {
    settingsCache.language = locale;
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    for (const reply of ['[cancelled] A tarefa foi cancelada.', 'Uncertain dispatched effect; reconcile before continuing.']) {
      fixture.run.mockImplementationOnce(async () => {
        abortCurrentChat(fixture.tab.windowId);
        return { reply, mode: 'aborted', success: false, execution: [], parsed: null };
      });
      await handleChatInput('Inspect current public results', fixture.tab.id);
      const message = fixture.tab.messages.at(-1);
      expect(message?.taskOutcome).toBe('cancelled');
      expect(message?.text).toBe(reply.startsWith('[cancelled]') && locale === 'en'
        ? '[cancelled] The task was cancelled.' : reply);
    }
  });

  it('marks caught infrastructure failure explicitly instead of leaving only an untyped error message', async () => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockRejectedValueOnce(new Error('Synthetic unavailable model'));
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe('failed');
  });

  it.each([
    ['en', 'global_action_budget'], ['pt-BR', 'global_action_budget'],
    ['en', 'global_planning_budget'], ['pt-BR', 'global_planning_budget'],
    ['en', 'resource_unavailable'], ['pt-BR', 'resource_unavailable'],
  ] as const)('presents %s suspension for %s while preserving uncategorized details', async (locale, reason) => {
    settingsCache.language = locale; fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockImplementationOnce(async options => {
      if (reason === 'global_planning_budget') {
        options.deps.progress({ type: 'narration', stage: 'recovery', issue: 'repeated_action' });
      }
      options.deps.progress({ type: 'suspended', taskId: 'task', objective: 'Inspect', strategy: 'Observe', objectiveRevision: 1, stepCount: 3, reason });
      return { reply: 'KEEP_UNCERTAIN_DETAIL', mode: 'suspended', suspended: true, execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    const message = fixture.tab.messages.at(-1)!;
    expect(message.taskOutcome).toBe('suspended'); expect(message.success).toBeUndefined();
    if (reason === 'resource_unavailable') expect(message.text).toBe('KEEP_UNCERTAIN_DETAIL');
    else {
      expect(message.text).toContain(locale === 'en' ? 'The task was suspended' : 'A tarefa foi suspensa');
      expect(message.text).toContain('checkpoint');
      expect(message.text).not.toContain('KEEP_UNCERTAIN_DETAIL');
      if (reason === 'global_action_budget') expect(message.text).toContain('(3)');
      else if (reason === 'global_planning_budget') expect(message.text).toContain(locale === 'en' ? 'repetition' : 'repetição');
      else expect(message.text).toContain(locale === 'en' ? 'planning' : 'planejamento');
    }
  });

  it('shows a recoverable wait and clears it when the runtime resumes', async () => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    let checked = false;
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'waitingForRecovery', issue: 'provider_unavailable', waitFor: 'page_change_or_guidance' });
      const message = fixture.tab.messages.at(-1)!;
      expect(message.taskOutcome).toBe('waiting');
      expect(message.success).toBeUndefined();
      expect(message.text).toContain('waiting for an observable page change');
      options.deps.progress({ type: 'phase', phase: 'observation', round: 2 });
      expect(message.taskOutcome).toBeUndefined();
      checked = true;
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(checked).toBe(true);
  });

  it('asks what changed when the agent cannot find a safe alternative to a repeated action', async () => {
    settingsCache.language = 'pt-BR';
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'narration', stage: 'recovery', issue: 'repeated_action' });
      options.deps.progress({ type: 'waitingForRecovery', issue: 'repeated_action', waitFor: 'page_change_or_guidance' });
      const message = fixture.tab.messages.at(-1)!;
      expect(message.taskOutcome).toBe('waiting');
      expect(message.text).toBe('A mesma ação foi proposta novamente e não encontrei outro passo sustentado pela página. Não vou repeti-la. O que mudou na página ou qual alternativa você quer que eu considere?');
      expect(message.progressLog?.at(-1)).toEqual({ stage: 'waiting', issue: 'repeated_action' });
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
  });

  it('explains that it is diagnosing a repeated action before its bounded correction retry', async () => {
    settingsCache.language = 'pt-BR';
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'waitingForRecovery', issue: 'repeated_action', waitFor: 'planning_correction_retry' });
      const message = fixture.tab.messages.at(-1)!;
      expect(message.taskOutcome).toBe('waiting');
      expect(message.text).toContain('analisar por que ela foi rejeitada');
      expect(message.text).toContain('tentar uma alternativa segura uma vez');
      expect(message.text).not.toContain('qual alternativa você quer');
      expect(message.progressLog?.at(-1)).toEqual({ stage: 'waiting', issue: 'repeated_action' });
      return { reply: 'The task remains in progress.', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
  });

  it('preserves the suspension contract when a private value equals a progress field name', async () => {
    fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'suspended', taskId: 'task-progress', objective: 'Public goal', strategy: 'Observe objective', objectiveRevision: 1, stepCount: 2, reason: 'resource_unavailable' });
      expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe('suspended');
      const sent = fixture.window.webContents.send.mock.calls.flatMap((call: any[]) => call);
      expect(JSON.stringify(sent)).toContain('"objective":"Public goal"');
      expect(JSON.stringify(sent)).toContain('"strategy":"Observe [redacted]"');
      return { reply: 'Paused', mode: 'suspended', suspended: true, execution: [], success: false, parsed: null };
    });
    await handleChatInput('Preencha senha="objective" e depois examine a página', fixture.tab.id);
    expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe('suspended');
  });

  it.each([[true, true], [true, false], [false, false]])(
    'keeps recovered delivery pending until its store confirms: available=%s confirmed=%s', async (available, confirmed) => {
      fixture.push.mockImplementation((_id, message) => fixture.tab.messages.push(message));
      let publishedOutcome: string | undefined;
      const client = { status: { state: 'ready', capabilities: ['agent.operational-recovery-delivery.v1'] } };
      const prepare = vi.fn((options: any) => {
        let finish!: (confirmed: boolean) => void;
        const done = new Promise<boolean>(resolve => { finish = resolve; });
        return { reference: { messageId: options.messageId, token: '0'.repeat(64), textSha256: options.textSha256 }, done,
          published: () => { publishedOutcome = fixture.tab.messages.at(-1)?.taskOutcome; finish(confirmed); }, dispose: () => {} };
      });
      registerChatRuntimeForTest({ getSidecar: () => client as any,
        getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
          actionAgent: { visualPerception: { unmarkElements: async () => {} } },
          embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } }) as any,
        recoveredTaskDeliveries: available ? { prepare } as any : undefined, appendSessionLog: () => {} });
      fixture.run.mockImplementationOnce(async options => {
        options.privateInputs.bindTask('recovered-task');
        options.onRecoveredTaskComplete({ scope: { task_id: 'recovered-task', profile_id: fixture.context.id, tab_id: fixture.tab.id } });
        return { reply: 'Recovered answer', mode: 'parsed', execution: [], success: true, parsed: null };
      });
      await handleChatInput('Inspect current public results', fixture.tab.id);
      expect(prepare).toHaveBeenCalledTimes(available ? 1 : 0);
      if (available) expect(publishedOutcome).toBe('delivery_pending');
      expect(fixture.tab.messages.at(-1)?.taskOutcome).toBe(available && confirmed ? 'completed' : 'delivery_pending');
      expect(fixture.tab.messages.at(-1)?.recoveredDelivery).toBeUndefined();
    });

  it.each(['surviving-shell','changed-profile','changed-lifecycle','closing-window','inactive-profile'])(
    'uses retained shell ownership only for scoped final unlock after lost tab mapping: %s',async scenario=>{
      fixture.run.mockImplementationOnce(async()=>{
        // The original view was destroyed or removed from the tab registry.
        fixture.ownerAvailable=false;fixture.window.webContents.send.mockClear();
        if(scenario==='changed-profile')fixture.context.partition='persist:profile-foreign';
        if(scenario==='changed-lifecycle')fixture.lifecycleRevision++;
        if(scenario==='closing-window')fixture.lifecycleState='closing';
        if(scenario==='inactive-profile')fixture.context.status='closing';
        return {reply:'Recovery preserved',mode:'suspended',suspended:true,execution:[],success:false,parsed:null};
      });
      await handleChatInput('Inspect current public results',fixture.tab.id);
      const unlocks=fixture.window.webContents.send.mock.calls.filter(([channel,data])=>channel==='agent-status'&&data.busy===false);
      expect(unlocks).toHaveLength(scenario==='surviving-shell'?1:0);
      // A changed profile/lifecycle must receive neither content nor an old unlock.
      if(scenario!=='surviving-shell')expect(fixture.window.webContents.send).not.toHaveBeenCalled();
    }
  );

  it('forwards live scope and private node-graph leases from the real chat entry with their manager receiver', async () => {
    const reference = Object.freeze({ kind: 'agent-node-graph-v1' as const });
    const manager = { revision: 4, released: 0, disconnect: vi.fn(async () => {}),
      getCurrentTabId: () => fixture.tab.id, getCurrentProfileId: () => fixture.context.id,
      getAgentScopeRevision() { expect(this).toBe(manager); return this.revision; },
      async captureAgentNodeGraph() { expect(this).toBe(manager); return reference; },
      async isAgentNodeGraphCurrent(value: unknown) { expect(this).toBe(manager); expect(value).toBe(reference); return true; },
      releaseAgentNodeGraph(value: unknown) { expect(this).toBe(manager); expect(value).toBe(reference); this.released++; },
    };
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' }, browserManager: manager,
      actionAgent: { visualPerception: { unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } }) as any, appendSessionLog: () => {} });
    fixture.run.mockImplementationOnce(async options => {
      const adapter = options.deps.browserManager;
      expect(adapter.getAgentScopeRevision()).toBe(4); manager.revision = 6; expect(adapter.getAgentScopeRevision()).toBe(6);
      const captured = await adapter.captureAgentNodeGraph(); expect(captured).toBe(reference);
      expect(await adapter.isAgentNodeGraphCurrent(captured)).toBe(true); adapter.releaseAgentNodeGraph(captured);
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    await handleChatInput('Inspect current public results', fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledOnce(); expect(manager.released).toBe(1);
  });

  it.each([true, false])('uses context to distinguish resuming a task from discussing it (resume=%s)', async resume => {
    const objective = 'Compare the two public notices.';
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'suspended', taskId: 'same-execution', objective, strategy: 'Read notices',
        objectiveRevision: 1, stepCount: 2, reason: 'resource_unavailable' });
      return { reply: 'Paused', mode: 'parsed', execution: [], success: false, suspended: true, parsed: null };
    });
    await handleChatInput(objective, fixture.tab.id);
    const nextMessage = resume ? 'Pode pegar de onde a gente parou?' : 'Explique por que a tarefa parou.';
    defaultIntentProvider.mockImplementationOnce(async (_provider, _model, messages) => {
      const packet = JSON.parse(messages.at(-1)!.content);
      expect(packet.suspendedObjective).toBe(objective);
      expect(packet.message).toBe(nextMessage);
      return JSON.stringify({resume});
    });
    await handleChatInput(nextMessage, fixture.tab.id);
    expect(fixture.run.mock.calls[1]?.[0].resumeTaskId).toBe(resume ? 'same-execution' : undefined);
  });

  it('resumes the exact suspended task even when its identifier matches a protected value', async () => {
    const taskId = 'SyntheticTaskSecret_4935'; let owner: unknown, reference: string | undefined;
    fixture.run.mockImplementationOnce(async options => {
      owner = options.privateInputs;
      reference = options.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)?.[0];
      options.deps.progress({ type: 'suspended', taskId, objective: 'Inspect public results', strategy: 'Observe', objectiveRevision: 1, stepCount: 3, reason: 'resource_unavailable' });
      return { reply: 'Paused', mode: 'suspended', execution: [], success: false, suspended: true, parsed: null };
    });
    await handleChatInput(`Preencha senha="${taskId}" e examine a página`, fixture.tab.id);
    defaultIntentProvider.mockImplementationOnce(async () => JSON.stringify({ resume: true }));
    fixture.run.mockImplementationOnce(async options => {
      expect(options.privateInputs.hasValues).toBe(true);
      return { reply: 'Continued', mode: 'parsed', execution: [], success: true, parsed: null };
    });
    await handleChatInput('Continue a tarefa', fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledTimes(2);
    expect(fixture.run.mock.calls[1][0].resumeTaskId).toBe(taskId);
    expect(fixture.run.mock.calls[1][0].privateInputs).toBe(owner);
    expect(reference).toBeDefined();
    expect(fixture.run.mock.calls[1][0].resumeObjective).toBe('Inspect public results');
    expect(JSON.stringify(fixture.window.webContents.send.mock.calls)).not.toContain(taskId);
  });

  it('resumes a suspended task when a protected value equals the objective field name', async () => {
    fixture.run.mockImplementationOnce(async options => {
      options.deps.progress({ type: 'suspended', taskId: 'same-task', objective: 'Inspect public results', strategy: 'Observe', objectiveRevision: 1, stepCount: 2, reason: 'resource_unavailable' });
      return { reply: 'Paused', mode: 'suspended', execution: [], success: false, suspended: true, parsed: null };
    });
    await handleChatInput('Preencha senha="objective" e examine a página', fixture.tab.id);
    defaultIntentProvider.mockImplementationOnce(async () => JSON.stringify({ resume: true }));
    fixture.run.mockResolvedValueOnce({ reply: 'Continued', mode: 'parsed', execution: [], success: true, parsed: null });
    await handleChatInput('Continue a tarefa', fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledTimes(2);
    expect(fixture.run.mock.calls[1][0]).toMatchObject({ resumeTaskId: 'same-task', resumeObjective: 'Inspect public results' });
  });

  it('discards suspended private inputs on scoped cancellation before teardown or another continuation', async () => {
    fixture.context.partition='private:cancelled-session';fixture.tab.partition=fixture.context.partition;
    let release!:()=>void;let options:any;
    fixture.run.mockImplementation(async value=>{options=value;await new Promise<void>(resolve=>release=resolve);return {reply:'Cancelled',mode:'aborted',execution:[],success:false,parsed:null};});
    const chat=handleChatInput('Preencha senha="PRIVATE_CANCELLED_CHECKPOINT_VALUE"',fixture.tab.id);
    await vi.waitFor(()=>expect(options).toBeDefined());
    const suspended={type:'suspended',taskId:'old-task',objective:'Inspect',strategy:'Observe',objectiveRevision:1,stepCount:1,reason:'global_action_budget'};
    options.deps.progress(suspended);expect(options.privateInputs.hasValues).toBe(true);
    const teardown=vi.fn(async()=>{expect(options.privateInputs.hasValues).toBe(false);expect(()=>options.privateInputs.prepare('continue')).toThrow();});
    const drain=agentShutdownBarrier.runAfterScopeDrain({profileId:fixture.context.id,partition:fixture.context.partition},teardown);
    options.deps.progress(suspended);release();await chat;await drain;expect(teardown).toHaveBeenCalledOnce();
    fixture.run.mockResolvedValue({reply:'Pending',mode:'parsed',execution:[],success:false,parsed:null});
    await handleChatInput('continuar',fixture.tab.id);
    expect(fixture.run.mock.calls[1][0].resumeTaskId).toBeUndefined();
    expect(JSON.stringify(fixture.tab.messages)).not.toContain('PRIVATE_CANCELLED_CHECKPOINT_VALUE');
  });

  it.each([
    {enabled:undefined,finalize:true,deliver:true,available:false},
    {enabled:false,finalize:true,deliver:true,available:false},
    {enabled:true,finalize:false,deliver:true,available:false},
    {enabled:true,finalize:true,deliver:false,available:false},
    {enabled:true,finalize:true,deliver:true,available:true},
  ])('requires explicit physical-close capability independently of installed delivery: %j',async config=>{
    registerChatRuntimeForTest({terminalWindowCloseEnabled:config.enabled,getExtensions:()=>({isBusy:false,
      actionAgent:{visualPerception:{unmarkElements:async()=>{}}},embeddedModels:{pinActiveTask:()=>{},unpinActiveTask:()=>{}}}) as any,
      terminalJournal:{prepare:async()=>{},forgetPrivateRecord:()=>{},...(config.finalize?{finalize:async()=>{}}:{})},
      ...(config.deliver?{deliverTerminalResult:async()=>{}}:{}),appendSessionLog:()=>{}});
    await handleChatInput('Inspect the current page',fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledOnce();
    expect(typeof fixture.run.mock.calls[0][0].onTerminalWindowReconciled==='function').toBe(config.available);
  });

  it.each(['persist:profile-profile-one', 'private:session'])('passes trusted storage mode from chat partition %s', async partition => {
    fixture.context.partition = partition;
    try {
      await handleChatInput('Inspect the current page', fixture.tab.id);
      expect(fixture.run).toHaveBeenCalledOnce();
      expect(fixture.run.mock.calls[0][0].taskStorage).toEqual(partition.startsWith('private:')
        ? { kind: 'private', profile_id: fixture.context.id, partition }
        : { kind: 'normal', profile_id: fixture.context.id });
    } finally { fixture.context.partition = 'persist:profile-profile-one'; }
  });

  it('requires the live original view/profile/task and retires the checkpoint guard after chat cleanup', async () => {
    let guard: any; const scope = { taskId: 'main-task', profileId: fixture.context.id, tabId: fixture.tab.id, phase: 'capture' };
    fixture.run.mockImplementation(async options => {
      guard = options.operationalCheckpoints.isCurrent;
      expect(guard(scope)).toBe(true);
      expect(guard({ ...scope, phase: 'dispatch' })).toBe(true);
      for (const key of ['taskId', 'profileId', 'tabId']) expect(guard({ ...scope, [key]: 'foreign' })).toBe(false);
      const original = fixture.tab.view.webContents;
      fixture.tab.view.webContents = { ...original, isDestroyed: () => false };
      expect(guard(scope)).toBe(false); fixture.tab.view.webContents = original;
      return { reply: 'Pending', mode: 'parsed', execution: [], success: false, parsed: null };
    });
    registerChatRuntimeForTest({ operationalCheckpointsEnabled: true, getExtensions: () => ({ isBusy: false, embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} }, actionAgent: { visualPerception: { unmarkElements: async () => {} } } }) as any, appendSessionLog: () => {} });
    await handleChatInput('Inspect the current page', fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledOnce(); expect(guard).toBeTypeOf('function'); expect(guard(scope)).toBe(false);
  });

  it('passes the profile denial through the real chat entry despite a global legacy grant', async () => {
    await handleChatInput('Inspect the current page', fixture.tab.id);
    expect(fixture.run).toHaveBeenCalledTimes(1);
    expect(fixture.run.mock.calls[0][0].getImageExposurePolicy()).toMatchObject({ profileId: fixture.context.id, allowRemoteScreenshots: false });
  });

  it('routes a simple authorized browser action through the scoped task runtime', async () => {
    const objective = 'Clique no botão de pesquisa da página.';
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: { properties?: Record<string, unknown> } }) => {
      if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
      expect(options?.schema).toBeDefined();
      const requested = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective: requested, deliveries: ['browser_action'], required_context: ['current_page'], clarification: null });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} } }) as any,
      getSidecar: () => sidecar as any, appendSessionLog: () => {} });
    fixture.run.mockResolvedValueOnce({ reply: 'Ação autorizada executada.', mode: 'parsed', execution: [], success: true, parsed: null });
    const result = await handleChatInput(objective, fixture.tab.id);
    expect(result.success).toBe(true);
    expect(planWithProvider).toHaveBeenCalledOnce();
    expect(isIntentTriage(planWithProvider.mock.calls[0][3])).toBe(false);
    expect(planWithProvider.mock.calls[0][3]?.schema?.properties).toHaveProperty('deliveries');
    expect(fixture.run).toHaveBeenCalledOnce();
    const options = fixture.run.mock.calls[0][0];
    expect(options.instruction).toBe(objective);
    expect(options.browserScope).toMatchObject({ profileId: fixture.context.id, tabId: fixture.tab.id, windowId: fixture.tab.windowId });
    expect(options.deps.authorizeCommand).toBeTypeOf('function');
    expect(options.deps.requestApproval).toBeTypeOf('function');
  });

  it.each([
    [['open_source', 'read_current_page'], true],
    [['browser_action', 'read_current_page'], false],
  ] as const)('retains the read-only boundary for classified deliveries %s', async (deliveries, readOnly) => {
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: { properties?: Record<string, unknown> } }) => {
      if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
      return JSON.stringify({schema_version:1,objective:messages.at(-1)!.content,deliveries,required_context:['current_page'],clarification:null});
    });
    const log=vi.fn();
    const sidecar={status:{state:'ready',capabilities:['providers.macro-planning']},planWithProvider};
    registerChatRuntimeForTest({getExtensions:()=>({isBusy:false,aiControl:{getMode:()=> 'AI'},
      actionAgent:{visualPerception:{unmarkElements:async()=>{}},scheduleCursorDismissal:async()=>{}}}) as any,
      getSidecar:()=>sidecar as any,appendSessionLog:log});
    const outcome=await handleChatInput('Abra a fonte e relate o conteúdo solicitado.',fixture.tab.id);
    expect(planWithProvider).toHaveBeenCalledOnce();
    expect(isIntentTriage(planWithProvider.mock.calls[0][3])).toBe(false);
    expect(planWithProvider.mock.calls[0][2][0].content).toContain('Opening an observed link or document as a source to read is open_source');
    expect(fixture.run,JSON.stringify([outcome,log.mock.calls])).toHaveBeenCalledOnce();
    expect(fixture.run.mock.calls[0][0].webContentOnly).toBe(readOnly);
  });

  it.each([
    [null, 'https://catalog.example/busca?texto=c%C3%A9u%20azul'],
    ['Acervo', 'https://acervo.example/consulta/c%C3%A9u%20azul'],
    ['Outro buscador', undefined],
  ])('routes an initial search through the selected profile provider (%s)', async (engine, expectedUrl) => {
    const objective = 'Pesquise por que o céu é azul, abra uma fonte e resuma o conteúdo.';
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: { properties?: Record<string, unknown> } }) => {
      if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
      const requested = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective: requested, deliveries: ['search_web', 'open_source', 'read_current_page'],
        required_context: ['external_sources', 'current_page'], clarification: null, first_search: { query: 'céu azul', engine } });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntimeForTest({ getSearchSettings: async () => ({ defaultProviderId: 'principal', providers: [
      { id: 'principal', name: 'Catálogo', searchUrlTemplate: 'https://catalog.example/busca?texto={searchTerms}' },
      { id: 'alternativo', name: 'Acervo', searchUrlTemplate: 'https://acervo.example/consulta/{searchTerms}' },
    ] }), getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} } }) as any,
      getSidecar: () => sidecar as any, appendSessionLog: () => {} });
    fixture.run.mockResolvedValueOnce({ reply: 'Resumo baseado na fonte aberta.', mode: 'parsed', execution: [], success: true, parsed: null });
    const result = await handleChatInput(objective, fixture.tab.id);
    expect(result.success).toBe(true);
    expect(planWithProvider).toHaveBeenCalledOnce();
    expect(isIntentTriage(planWithProvider.mock.calls[0][3])).toBe(false);
    expect(fixture.run).toHaveBeenCalledOnce();
    expect(fixture.run.mock.calls[0][0].initialSearchUrl).toBe(expectedUrl);
    expect(fixture.run.mock.calls[0][0].instruction).toBe(objective);
    expect(fixture.run.mock.calls[0][0].browserScope).toMatchObject({ profileId: fixture.context.id, tabId: fixture.tab.id });
    expect(fixture.run.mock.calls[0][0].navigationRequested).toBe(true);
  });

  it.each(['unconfirmed', 'cancelled', 'verified'] as const)(
    'renders the task outcome from runtime evidence rather than the dispatched command: %s', async scenario => {
      const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: { properties?: Record<string, unknown> } }) => {
        if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
        const requested = messages.at(-1)?.content ?? '';
        return JSON.stringify({ schema_version: 1, objective: requested, deliveries: ['browser_action'], required_context: ['current_page'], clarification: null });
      });
      const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
      registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
        actionAgent: { visualPerception: { unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} } }) as any,
        getSidecar: () => sidecar as any, appendSessionLog: () => {} });
      const execution = [{ command: { type: 'clickId', data: { id: 10 } }, result: 'success', attempt: 1,
        verification: { outcome: scenario === 'verified' ? 'passed' : 'inconclusive', detail: 'synthetic effect evidence' } }];
      fixture.run.mockImplementationOnce(async () => {
        if (scenario === 'cancelled') expect(abortCurrentChat(fixture.tab.windowId)).toBe(true);
        return { reply: scenario === 'verified' ? 'Resultados encontrados e confirmados.' :
          scenario === 'cancelled' ? 'A tarefa foi cancelada.' : 'O clique foi enviado, mas seu efeito não foi confirmado.',
        mode: scenario === 'cancelled' ? 'aborted' : 'parsed', execution, success: scenario === 'verified', parsed: null };
      });
      const result = await handleChatInput('Clique no botão de pesquisa.', fixture.tab.id);
      const assistant = fixture.push.mock.calls.at(-1)?.[1] as any;
      expect(result.success, JSON.stringify({ assistant, runCalls: fixture.run.mock.calls.length })).toBe(scenario === 'verified');
      expect(assistant.success).toBe(scenario === 'verified');
      expect(assistant.taskOutcome).toBe(scenario === 'verified' ? 'completed' : scenario === 'cancelled' ? 'cancelled' : 'failed');
      expect(assistant.execution).toEqual(execution);
      if (scenario === 'unconfirmed') expect(assistant.text).toContain('efeito não foi confirmado');
      if (scenario === 'verified') expect(assistant.text).toContain('Resultados encontrados e confirmados');
    }
  );

  it('enters the actual runtime through chat and never captures or transmits a denied frame', async () => {
    const actual = await vi.importActual<typeof import('../core/browser_task_runtime')>('../core/browser_task_runtime');
    const frame = { documentStats: { documentId: 'a'.repeat(32), mutationEpoch: 0 }, url: fixture.tab.url, title: 'Fixture', text: 'Visible results', fields: [],
      width: 1000, height: 800, scrollY: 0, scrollHeight: 800 };
    Object.assign(fixture.tab.view.webContents, { getURL: () => fixture.tab.url });
    const captureScreenshot = vi.fn(async () => 'sensitive-original-frame');
    const source = fixture.tab.view.webContents;
    const manager = { attachToTab: vi.fn(async () => {}), disconnect: vi.fn(async () => {}),
      evaluate: vi.fn(async () => frame), evaluateAgent: vi.fn(async () => frame), getAgentScopeRevision: () => 0, getCurrentTabId: () => fixture.tab.id,
      getCurrentProfileId: () => fixture.context.id, captureScreenshot,
      isAgentScopeCurrent: (scope: { profileId: string; tabId: string }) => fixture.ownerAvailable &&
        scope.profileId === fixture.context.id && scope.tabId === fixture.tab.id && fixture.tab.view.webContents === source && !source.isDestroyed(),
      waitForStability: vi.fn(async () => true) };
    const gate = { evaluate: vi.fn(async ({ gate, fallback }: any) => ({ applied: true,
      effectiveBranch: gate === 'completion-triage' ? 'visual_needed' : fallback })) };
    const state = { task_id: 'fixture-task', status: 'Planning', step_count: 0 };
    const sidecar = { status: { state: 'ready', capabilities: ['agent.action-loop', 'agent.contextual-permissions.v1', 'agent.destination-authorization.v1', 'agent.reasoning-authority.v1', 'agent.assessment-correlation.v1', 'agent.goal-reconciliation.v1', 'agent.task-scope.v1', 'agent.operation-ack.v1', 'agent.action-result.v2', 'agent.recovery-context.v1', 'agent.observation-window.v1', 'agent.observation-window.v2', 'agent.target-identity.v1', 'agent.common-recovery.v1', 'agent.common-recovery.v2', 'agent.assistance-policy.v1', 'models.effective-capabilities.v1', 'agent.objective-revision.v1',
      'agent.completion-assessment.v1', 'agent.completion-assessment.v2', 'agent.task-suspension.v1',
      'providers.action-planning', 'providers.vision-assessment.v2', 'providers.image-exposure.v1'] },
      classifyInstruction: vi.fn(async () => 'direct_local_action'), startTask: vi.fn(async () => ({ state })),
      setTaskStrategy: vi.fn(async () => {}), getTaskState: vi.fn(async () => state), cancelTask: vi.fn(async () => state),
      observeTask: vi.fn(async (_id, observation) => ({ generation: observation.generation, observationFingerprint: 'a'.repeat(64), acceptedNodes: 0, observedAtMs: Date.now() })),
      getTaskRecoveryContext: vi.fn(() => undefined),
      nextTaskAction: vi.fn().mockResolvedValueOnce({ kind: 'action', action: { actionId: 'finish', actionType: 'finish',
        value: 'Visible results', thought: 'Inspect current evidence', effectDependency: 'independent' },
        profileId: fixture.context.id, tabId: fixture.tab.id, pageOrigin: 'https://example.test',
        observedAtMs: Date.now(), observationFingerprint: 'a'.repeat(64), generation: 1, objectiveRevision: 1,
        expectedOutcome: 'Results are verified', risk: 'reversible', permission: 'allow' })
        .mockRejectedValue(new Error('Fixture complete; no further action')),
      assessWithProviderVision: vi.fn(), assessTaskCompletion: vi.fn() };
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      browserManager: manager, decisionGate: gate,
      actionAgent: { visualPerception: { invalidateObservation: vi.fn(), markInteractiveElements: async () => [], unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {}, chat: async () => ({ response: '{}' }) },
    }) as any, getSidecar: () => sidecar as any, appendSessionLog: () => {} });
    fixture.run.mockImplementation(options => actual.runBrowserTask(options));
    await handleChatInput('Inspect the visible results', fixture.tab.id);
    expect(sidecar.observeTask).toHaveBeenCalled();
    expect(manager.evaluateAgent).toHaveBeenCalledWith(actual.TASK_OBSERVATION);
    expect(manager.evaluate).not.toHaveBeenCalledWith(actual.TASK_OBSERVATION);
    expect(gate.evaluate).toHaveBeenCalledWith(expect.objectContaining({ gate: 'completion-triage' }));
    expect(captureScreenshot).not.toHaveBeenCalled();
    expect(sidecar.assessWithProviderVision).not.toHaveBeenCalled();
    expect(sidecar.assessTaskCompletion).not.toHaveBeenCalled();
  });

  it('passes a live policy getter so revocation and another profile cannot reuse the grant', async () => {
    await getAgentDataPolicies().set(fixture.context as any, true);
    await handleChatInput('Inspect the current page', fixture.tab.id);
    const options = fixture.run.mock.calls[0][0];
    const grant = options.getImageExposurePolicy();
    expect(grant.allowRemoteScreenshots).toBe(true);
    await getAgentDataPolicies().set(fixture.context as any, false);
    expect(options.getImageExposurePolicy()).toMatchObject({ allowRemoteScreenshots: false });
    expect(options.getImageExposurePolicy().revision).not.toBe(grant.revision);
    expect((await getAgentDataPolicies().get({ ...fixture.context, id: 'profile-two', partition: 'persist:profile-profile-two' } as any)).allowRemoteScreenshots).toBe(false);
  });
  function privateReentryChat() {
    const logs: unknown[] = [], secret = 'CHAT_PRIVATE_RECOVERY_VALUE';
    const caps = ['agent.recovery-input-reference.v1','agent.private-input.v1','profile.recovered-delivery-release.v1','profile.operational-recovery-abandon.v1','agent.operational-recovery-attempt-id.v1'];
    const sidecar = { status: { state: 'ready', capabilities: caps } };
    const extensions = { isBusy: false, aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } };
    registerChatRuntimeForTest({ operationalCheckpointsEnabled: true, getExtensions: () => extensions as any, getSidecar: () => sidecar as any, appendSessionLog: value => { logs.push(value); } });
    const entry = { task_id: 'recovered', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Read [redacted]', needs_user_input: true,
      stage: 'planning' as const, disposition: 'suspended' as const, budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
    const target = { profile_id: fixture.context.id, tab_id: fixture.tab.id, window_id: fixture.tab.windowId };
    const lease = { target, origin: 'https://example.test', signal: new AbortController().signal, current: vi.fn(() => true), release: vi.fn() };
    const input = { values: [secret], destination: { ...target, origin: lease.origin } };
    return { logs, secret, sidecar, extensions, entry, lease, input };
  }
  it('prepares re-entry only in the volatile registry and never records the raw values as chat text', async () => {
    const f = privateReentryChat(); let inputs: any;
    fixture.run.mockImplementationOnce(async options => {
      inputs = options.privateInputs;
      const restored = inputs.readRecoveryInput(options.recoverOperational.privateInput, f.entry, options.browserScope);
      expect(restored.objective).toMatch(/^Read \[private-input:v1:[a-f0-9]{32}\]$/);
      expect(f.input.values).toEqual(['']);
      expect(JSON.stringify(fixture.tab.messages)).not.toContain(f.secret);
      return { reply: 'Suspended fixture', mode: 'parsed', success: false, execution: [], parsed: null };
    });
    await handleOperationalChatRecovery(fixture.context as any, f.entry, f.lease, f.input);
    expect(fixture.run).toHaveBeenCalledOnce();expect(fixture.run.mock.calls[0][0].recoverOperational.entry).toEqual(f.entry);
    expect(JSON.stringify([fixture.tab.messages, f.logs])).not.toContain(f.secret);expect(f.input.values).toEqual(['']);expect(inputs.hasValues).toBe(false);
  });
  it.each(['origin','tab','capability','busy','private','lease','slots'])('rejects %s re-entry before creating a conversation and clears transit values', async mode => {
    const f = privateReentryChat();
    if(mode==='origin')f.input.destination.origin='https://foreign.test';
    if(mode==='tab')f.input.destination.tab_id='other-tab';
    if(mode==='capability')f.sidecar.status.capabilities=[];
    if(mode==='busy')f.extensions.isBusy=true;
    if(mode==='private')fixture.context.partition='private:session';
    if(mode==='lease')f.lease.current.mockReturnValue(false);
    if(mode==='slots')f.input.values.push(f.secret);
    const result=await handleOperationalChatRecovery(fixture.context as any,f.entry,f.lease,f.input);
    expect(result.success).toBe(false);expect(fixture.run).not.toHaveBeenCalled();expect(fixture.tab.messages).toEqual([]);expect(f.input.values.every(v=>v==='')).toBe(true);
  });
  it('clears the new private registry and transit values when the runtime fails after preparation', async () => {
    const f=privateReentryChat();let inputs:any;
    fixture.run.mockImplementationOnce(async options=>{inputs=options.privateInputs;throw new Error(f.secret);});
    await handleOperationalChatRecovery(fixture.context as any,f.entry,f.lease,f.input);
    expect(fixture.run).toHaveBeenCalledOnce();expect(inputs.hasValues).toBe(false);expect(f.input.values).toEqual(['']);expect(JSON.stringify([fixture.tab.messages,f.logs])).not.toContain(f.secret);
  });

});
