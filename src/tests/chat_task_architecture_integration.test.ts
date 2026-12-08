import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const context = { id: 'profile-one', partition: 'persist:profile-profile-one', name: 'One', status: 'active', isDefault: true };
  const tab = { id: 'tab-one', profileId: context.id, partition: context.partition, windowId: 'window-one', url: 'https://example.test',
    title: 'Fixture', messages: [] as any[], view: { webContents: { once: vi.fn(), isDestroyed: () => false } } };
  return { context, tab, run: vi.fn(), push: vi.fn(), ownerAvailable: true, window: { isDestroyed: () => false, webContents: { send: vi.fn() } } };
});

vi.mock('../core/browser_task_runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('../core/browser_task_runtime')>()),
  runBrowserTask: fixture.run,
}));
vi.mock('../main/ipc', () => ({ syncAgentChatOpenState: vi.fn() }));
vi.mock('../main/settings', () => ({ settingsCache: {
  provider: 'anthropic', models: { controller: 'configured-model', action: 'configured-model' }, language: 'en',
} }));
vi.mock('../profiles/window_context_registry', () => ({ windowContextRegistry: {
  getContextForSender: () => fixture.context,
  getWindowLifecycle: () => ({ revision: 1, state: 'active', ownerProfileId: fixture.context.id, partition: fixture.context.partition }),
} }));
vi.mock('../main/tabs', () => ({
  getActiveTabIdForWindow: () => fixture.tab.id,
  getActiveTab: () => fixture.tab,
  getBrowserTab: (id: string) => id === fixture.tab.id ? fixture.tab : undefined,
  getBrowserTabs: () => new Map([[fixture.tab.id, fixture.tab]]),
  getMainWindowRef: () => fixture.ownerAvailable ? fixture.window : null,
  pushTabMessage: fixture.push,
  suspendInactiveTabs: vi.fn(),
  updateOverlayState: vi.fn(),
  getTabInteractionSnapshot: () => ({ sequence: 0, lastAt: 0, origin: 'unknown' }),
  beginAgentTabAction: () => () => {},
  pinTabDebugger: () => true,
  releaseTabDebugger: async () => undefined,
  transferTabDebuggerPin: async () => true,
  waitForTabCdpIdle: async () => undefined,
}));

import { attachmentVault } from '../main/attachment_continuity';
import { abortCurrentChat, restoreAttachmentChat, suspendedSourceIds, handleChatInput, registerChatRuntime } from '../main/chat';
import { configureAgentDataPolicies } from '../security/agent_data_policy';
import type { ChatRuntime } from '../main/chat';

function isIntentTriage(options?: { schema?: { properties?: Record<string, unknown> } }): boolean {
  return Boolean(options?.schema?.properties && Object.hasOwn(options.schema.properties, 'kind'));
}

function registerChatRuntimeForTest(runtime: ChatRuntime): void {
  const getSidecar = runtime.getSidecar;
  const defaultProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: any }) => {
    if (isIntentTriage(options)) return JSON.stringify({ kind: 'browser_task' });
    const objective = messages.at(-1)?.content ?? '';
    return JSON.stringify({ schema_version: 1, objective, deliveries: ['browser_action'], required_context: ['current_page'], clarification: null });
  });
  registerChatRuntime({ ...runtime, getSidecar: () => {
    const sidecar = getSidecar?.();
    if (!sidecar) return { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider: defaultProvider } as any;
    if (typeof sidecar.planWithProvider !== 'function') Object.defineProperty(sidecar, 'planWithProvider', { value: defaultProvider, configurable: true });
    Object.defineProperty(sidecar, 'status', { configurable: true, value: { ...sidecar.status, state: sidecar.status?.state ?? 'ready',
      capabilities: [...new Set([...(sidecar.status?.capabilities ?? []), 'providers.macro-planning'])] } });
    return sidecar;
  } });
}

describe('production browser task through chat', () => {
  beforeEach(() => {
    fixture.tab.id = crypto.randomUUID();
    for (const [event, listener] of fixture.tab.view.webContents.once.mock.calls) if (event === 'destroyed') listener();
    fixture.tab.view.webContents = { once: vi.fn(), isDestroyed: () => false };
    fixture.tab.messages = [];
    fixture.ownerAvailable = true;
    fixture.context.status = 'active';
    fixture.context.partition = 'persist:profile-profile-one';
    fixture.tab.partition = fixture.context.partition;
    fixture.window.webContents.send.mockClear();
    fixture.push.mockReset();
    fixture.run.mockReset();
    configureAgentDataPolicies({ openStore: async () => ({ read: async () => null, write: async () => {} }) } as any);
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' },
      actionAgent: { visualPerception: { invalidateObservation: vi.fn(), markInteractiveElements: async () => [], unmarkElements: async () => {} },
        scheduleCursorDismissal: async () => {} }, embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } }) as any,
      appendSessionLog: () => {} });
  });

  it('refreshes a recovered task from local sources without contacting a provider or dispatching on startup', async () => {
    const provider = vi.fn();
    registerChatRuntime({getExtensions:vi.fn(),getSidecar:provider,appendSessionLog:vi.fn()});
    const conversationId=crypto.randomUUID(), sourceId=crypto.randomUUID();
    const binding={version:1 as const,conversationId,taskId:'old-task',revision:1,sourceIds:[sourceId],locations:[]};
    const info={id:sourceId,name:'ficha.txt',size:3,kind:'text' as const,mode:'text' as const};
    const load=vi.spyOn(attachmentVault,'load').mockResolvedValue({manifest:{version:1,conversationId,owner:'tab-'+fixture.tab.id,
      files:[info],tasks:[{binding,objective:'Preencher a ficha',stepCount:2,status:'suspended',fillOnly:true}]},
      files:[{info,data:Buffer.from('abc'),lifetime:new AbortController()}]});
    try {
      await restoreAttachmentChat(fixture.tab.id, fixture.context as any, conversationId);
      expect(suspendedSourceIds(fixture.tab.id)).toEqual([sourceId]);
      expect(fixture.push).toHaveBeenCalledWith(fixture.tab.id,expect.objectContaining({text:expect.stringContaining('recuperados')}));
      expect(provider).not.toHaveBeenCalled();
      expect(fixture.run).not.toHaveBeenCalled();
    } finally { load.mockRestore(); }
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
    const extensions = { isBusy: false, aiControl: { getMode: () => 'AI' }, browserManager: manager,
      decisionGate: gate, actionAgent: { visualPerception: { invalidateObservation: vi.fn(), markInteractiveElements: async () => [],
        unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } };
    registerChatRuntimeForTest({ getExtensions: () => extensions as any, getSidecar: () => sidecar, appendSessionLog: vi.fn() });
    fixture.run.mockImplementation(options => actual.runBrowserTask(options));
    return { sidecar, captureScreenshot, lateCompletionStarted,
      releaseLate: (value = completionResponse(true)) => releaseLateCompletion(value) };
  }

  it('handles a status question and a one-time selection inside the same active task', async () => {
    const { sidecar } = await installProductionChatHarness('pending');
    let ready!: () => void, finish!: () => void;
    const waiting = new Promise<void>(done => { ready = done; });
    const completed = new Promise<void>(done => { finish = done; });
    let readGuidance!: () => string[];
    fixture.run.mockImplementationOnce(async options => {
      await options.onTaskStarted('live-task');
      const current = fixture.tab.messages.at(-1);
      options.deps.progress({ type: 'pageSettling', waiting: true });
      expect(current.text).toContain('automatically');
      options.deps.progress({ type: 'pageSettling', waiting: false });
      const wait = { type: 'interactionWait', reason: 'native_input_active', waiting: true, taskId: 'live-task', objectiveRevision: 1, generation: 1 };
      options.deps.progress(wait);
      expect(current.text).toContain('Finish interacting on the page');
      options.deps.progress({ ...wait, waiting: false });
      const observing = { type: 'phase', phase: 'observation', round: 1 };
      options.deps.progress(observing);
      options.deps.progress(observing);
      expect(current.progressLog.filter((p: any) => p.stage === 'observation')).toHaveLength(1);
      options.deps.progress({ type: 'sourceRead', title: 'Evening syllabus', partial: false });
      options.deps.progress({ type: 'waitingForHelp', message: 'Which class? Both fit six hours. I will prepare your choice.' });
      options.deps.progress({ type: 'waitingForHelp', message: 'Which class? Both fit six hours. I will prepare your choice.' });
      expect(current.text).toContain('Reply in the chat');
      readGuidance = options.takeUserGuidance;
      ready();
      await completed;
      options.deps.progress({ type: 'guidanceApplied', objective: 'Check evening exercises', changed: true });
      options.deps.progress({ type: 'phase', phase: 'verification', round: 2 });
      return { success: true, reply: 'Done', execution: [] };
    });
    const task = handleChatInput('Compare classes up to six hours', fixture.tab.id);
    await waiting;
    try {
      const interactionId = fixture.tab.messages.find(turn => turn.interactionId)?.interactionId;
      expect(interactionId).toBeTruthy();
      sidecar.planWithProvider.mockResolvedValueOnce('{"route":"status"}');
      await handleChatInput({ text: 'Where did you get to?', interactionId }, fixture.tab.id);
      expect(fixture.tab.messages.at(-1).text).toContain('Both fit six hours');
      expect(readGuidance()).toEqual([]);
      sidecar.planWithProvider.mockResolvedValueOnce('{"route":"guidance"}');
      const choice = { text: 'Check practical exercises for the evening class first', interactionId };
      expect((await handleChatInput(choice, fixture.tab.id)).queued).toBe(true);
      expect((await handleChatInput(choice, fixture.tab.id)).success).toBe(false);
      expect(readGuidance()).toEqual([choice.text]);
    } finally {
      finish();
      await task;
    }
    const entries = fixture.tab.messages.filter(message => message.entryKind);
    expect(entries.map(message => message.entryKind)).toEqual(['discovery', 'question', 'answer', 'answer', 'guidance']);
    expect(entries[0].text).toContain('Evening syllabus');
    expect(entries[1].text).toContain('Which class?');
    expect(entries[3].text).toContain('practical exercises');
    expect(entries[4].text).toContain('Check evening exercises');
    expect(entries.every(entry => entry.taskTurnId === fixture.tab.messages.at(-1).id)).toBe(true);
  });

  it('renders the composed options only on their active task and consumes the bound action once', async () => {
    const {sidecar} = await installProductionChatHarness('pending');
    let ready!: () => void, finish!: () => void;
    const waiting = new Promise<void>(resolve => {ready=resolve;});
    const completed = new Promise<void>(resolve => {finish=resolve;});
    let take!: () => string[];
    fixture.run.mockImplementationOnce(async options => {
      await options.onTaskStarted('task-with-choices');
      sidecar.planWithProvider.mockResolvedValueOnce(JSON.stringify({components:[
        {id:'root',component:'Button',child:'label'}, {id:'label',component:'Text',text:'evening'}]}));
      options.deps.progress({type:'waitingForHelp',message:'Morning or evening? I need the class to check the schedule.'});
      take=options.takeUserGuidance;
      ready(); await completed;
      return {success:true,reply:'Done',execution:[]};
    });
    const task = handleChatInput('Inspect two classes',fixture.tab.id);
    try {
      await waiting;
      await vi.waitFor(() => expect(fixture.tab.messages.find(entry => entry.surface)).toBeTruthy());
      const {surface} = fixture.tab.messages.find(entry => entry.surface);
      const action = {name:'answer',surfaceId:surface.id,sourceComponentId:'root',context:{},timestamp:new Date().toISOString()};
      const input = {interactionId:surface.id,text:'untrusted replacement',surfaceEvent:{version:'1.0',action}};
      expect((await handleChatInput(input,'foreign-tab')).success).toBe(false);
      expect((await handleChatInput({...input,surfaceEvent:{version:'1.0',action:{...action,name:'approve'}}}, fixture.tab.id)).success).toBe(false);
      expect(take()).toEqual([]);
      expect((await handleChatInput(input,fixture.tab.id)).queued).toBe(true);
      expect(take()).toEqual(['evening']);
      expect((await handleChatInput(input,fixture.tab.id)).success).toBe(false);
    } finally { finish(); await task; }
  });

  it('retains a partial form answer and consumes concurrent controls or prose once', async () => {
    const {sidecar} = await installProductionChatHarness('pending');
    let finish!:()=>void, take!:()=>string[];
    const completed = new Promise<void>(resolve => {finish=resolve;});
    fixture.run.mockImplementationOnce(async options => {
      await options.onTaskStarted('preferences');
      sidecar.planWithProvider.mockResolvedValueOnce(JSON.stringify({fields:[
        {kind:'text',label:'City',required:true},{kind:'single',label:'Shift',required:true,options:['morning','evening']}
      ]}));
      options.deps.progress({type:'waitingForHelp',message:'City? Shift: morning or evening?'});
      take = options.takeUserGuidance;
      await completed;
      return {success:true,reply:'Done',execution:[]};
    });
    const task = handleChatInput('Inspect two classes',fixture.tab.id);
    try {
      await vi.waitFor(() => expect(fixture.tab.messages.find(m => m.surface?.form)).toBeTruthy());
      const id = fixture.tab.messages.find(m => m.surface?.form).surface.id;
      const prose = (text:string,entries:unknown[]) => {
        sidecar.planWithProvider.mockResolvedValueOnce('{"route":"guidance"}').mockResolvedValueOnce(JSON.stringify({entries,redirect:false}));
        return handleChatInput({interactionId:id,text},fixture.tab.id);
      };
      await prose('I live in Recife',[{id:'field_0',quote:'in Recife',value:'Recife'}]);
      expect(take()).toEqual([]);
      expect(fixture.tab.messages.at(-1).text).toMatch(/Shift/);
      expect(fixture.tab.messages.at(-1).text).not.toMatch(/City/);
      expect(fixture.tab.messages.find(m=>m.surface?.form)?.surface.formDraft).toEqual({field_0:'Recife'});
      const action = {name:'submitForm',surfaceId:id,sourceComponentId:'root',timestamp:new Date().toISOString(),
        context:{values:{field_0:'Recife',field_1:'option_1'}}};
      const input = {interactionId:id,text:'submit',surfaceEvent:{version:'1.0',action}};
      const results = await Promise.all([prose('after work please',[{id:'field_1',quote:'after work',value:'evening'}]), handleChatInput(input,fixture.tab.id)]);
      expect(results.filter(result => result.success)).toHaveLength(1);
      expect(take()).toEqual(['City = Recife\nShift = evening']);
      expect((await handleChatInput(input,fixture.tab.id)).success).toBe(false);
    } finally { finish(); await task; }
  });

  it('keeps the user-selected source identities on a follow-up during an active comparison', async () => {
    const {sidecar} = await installProductionChatHarness('pending');
    let ready!:()=>void, finish!:()=>void;
    const waiting=new Promise<void>(resolve=>{ready=resolve;});
    const completed=new Promise<void>(resolve=>{finish=resolve;});
    let take!:()=>string[];
    fixture.run.mockImplementationOnce(async options=>{
      await options.onTaskStarted('comparison-task');
      sidecar.planWithProvider.mockResolvedValueOnce('{"fields":["Hours"],"facts":[]}');
      for (const title of ['Physics','Arts']) options.deps.progress({type:'sourceRead',title,partial:false,total:3,
        url:'https://example.test/'+title,excerpt:'Public course schedule for '+title});
      take=options.takeUserGuidance; ready(); await completed;
      return {success:true,reply:'Done',execution:[]};
    });
    const task=handleChatInput('Compare public courses within six hours',fixture.tab.id);
    try {
      await waiting;
      const surface=fixture.tab.messages.find(message=>message.surface)?.surface;
      expect(surface.sources.map((source:any)=>source.title)).toEqual(['Arts','Physics']);
      const selection={surfaceId:surface.id,ids:surface.sources.map((source:any)=>source.id)};
      expect((await handleChatInput({text:'Find exercises',selection:{...selection,ids:[crypto.randomUUID()]}},fixture.tab.id)).success).toBe(false);
      sidecar.planWithProvider.mockResolvedValueOnce('{"route":"status"}');
      await handleChatInput('How is it going?',fixture.tab.id);
      expect(fixture.tab.messages.at(-1).text).toContain('2 / 3');
      const statusEntry = fixture.tab.messages.at(-1);
      sidecar.planWithProvider.mockResolvedValueOnce('{"route":"guidance"}');
      await handleChatInput({text:'Find exercises',selection},fixture.tab.id);
      sidecar.planWithProvider.mockResolvedValueOnce('{"fields":["Hours"],"facts":[]}');
      fixture.run.mock.calls[0][0].deps.progress({type:'sourceRead',title:'Third',url:'https://example.test/Third',
        excerpt:'Observed after the question',partial:false,total:3});
      expect(surface.progress).toEqual({read:3,total:3});
      expect(fixture.tab.messages).toContain(statusEntry);
      expect(statusEntry.text).toContain('2 / 3');
      const [guidance]=take();
      expect(guidance).toContain('Find exercises');
      expect(guidance).toContain('https://example.test/Arts');
      expect(guidance).toContain('https://example.test/Physics');
    } finally{finish();await task;}
  });

  it('keeps the prepared summary and avoids a dispatch entry when consent was unavailable', async () => {
    await installProductionChatHarness('pending');
    fixture.run.mockImplementationOnce(async options=>{
      options.deps.progress({type:'formOutcome',result:'prepared'});
      await options.deps.requestApproval({type:'clickId',data:{id:1}}, {tabId:fixture.tab.id},
        {reviewFields:[{label:'Class',value:'Evening'}]});
      return {success:false,mode:'suspended',suspended:true,reply:'Paused',execution:[]};
    });
    await handleChatInput('Submit the chosen class',fixture.tab.id);
    expect(fixture.tab.messages.filter(message=>message.entryKind==='review').map(message=>message.text).join()).toContain('Evening');
    expect(fixture.tab.messages.filter(message=>message.entryKind==='effect').map(message=>message.text)).toEqual(['I prepared the form for submission.']);
  });

  it('retains failed presentation in the owning transcript', async () => {
    await installProductionChatHarness('pending');
    fixture.run.mockImplementationOnce(async options => {
      const decision = await options.deps.requestApproval({type:'clickId', data:{id:1}}, { tabId: fixture.tab.id });
      expect(decision.outcome).toBe('unavailable');
      return { success: false, reply: decision.reason, consentOutcome: decision.outcome, mode: 'aborted', execution: [] };
    });
    await handleChatInput('Submit the selected course', fixture.tab.id);
    expect(fixture.tab.messages.at(-1)).toMatchObject({role:'assistant', consentOutcome:'unavailable', text:expect.stringContaining('apresentar')});
  });

  it('delivers a confirmed completion to the owning chat window', async () => {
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
  });

  it('keeps an unconfirmed result suspended with the checkpoint available', async () => {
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

  it('ignores a late completion response after cancellation by the owning window', async () => {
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
});
