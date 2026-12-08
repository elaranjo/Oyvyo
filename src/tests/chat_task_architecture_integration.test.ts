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
    registerChatRuntimeForTest({ getExtensions: () => ({ isBusy: false, aiControl: { getMode: () => 'AI' }, browserManager: manager,
      decisionGate: gate, actionAgent: { visualPerception: { invalidateObservation: vi.fn(), markInteractiveElements: async () => [],
        unmarkElements: async () => {} }, scheduleCursorDismissal: async () => {} },
      embeddedModels: { pinActiveTask: () => {}, unpinActiveTask: () => {} } }) as any,
      getSidecar: () => sidecar, appendSessionLog: vi.fn() });
    fixture.run.mockImplementation(options => actual.runBrowserTask(options));
    return { sidecar, captureScreenshot, lateCompletionStarted,
      releaseLate: (value = completionResponse(true)) => releaseLateCompletion(value) };
  }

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
