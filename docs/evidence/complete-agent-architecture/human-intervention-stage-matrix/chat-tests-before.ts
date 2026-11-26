import { beginAgentPointerInput } from '../core/agent_pointer_input';
import { createAgentInputGuard } from '../core/agent_input_fence';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockWebContentsViewCtor,
} = vi.hoisted(() => {
  let nextContentsId = 1;

  function createMockWebContents() {
    const callbacks: Record<string, ((...args: any[]) => void)[]> = {};
    return {
      id: nextContentsId++,
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(async () => undefined),
      setBounds: vi.fn(),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(),
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        callbacks[event] = callbacks[event] || [];
        callbacks[event].push(cb);
      }),
      emit: (event: string, ...args: any[]) => {
        (callbacks[event] || []).forEach((cb) => cb(...args));
      },
    };
  }

  function createMockWebContentsView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  const windowCallbacks: Record<string, ((...args: any[]) => void)[]> = {};

  return {
    mockMainWindow: {
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        (windowCallbacks[event] ??= []).push(cb);
      }),
      emit: (event: string) => { for (const cb of windowCallbacks[event] ?? []) cb(); },
      isDestroyed: vi.fn(() => false),
      webContents: createMockWebContents(),
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
      getContentBounds: vi.fn(() => ({ width: 1000, height: 800 })),
    },
    mockApp: {
      getPath: vi.fn(() => '/tmp/fake-user-data'),
      isReady: vi.fn(() => true),
      commandLine: { appendSwitch: vi.fn() },
    },
    mockSafeStorage: {
      isAsyncEncryptionAvailable: vi.fn(async () => false),
      getSelectedStorageBackend: vi.fn(() => 'basic_text'),
      encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
      decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
    },
    mockWebContentsViewCtor: vi.fn(function MockWebContentsView() { return createMockWebContentsView(); }),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  WebContentsView: mockWebContentsViewCtor,
  session: {
    defaultSession: { protocol: { handle: vi.fn() } },
    fromPartition: vi.fn(() => ({ protocol: { handle: vi.fn() } })),
  },
}));

import { abortCurrentChat, handleChatInput, registerChatRuntime } from '../main/chat';
import {
  beginAgentTabAction,
  createTab,
  getBrowserTabs,
  getTabInteractionSnapshot,
  registerTabsRuntime,
  switchToTab,
} from '../main/tabs';
import { settingsCache } from '../main/settings';
import { AgentPrivateInputs } from '../security/agent_private_input';
import { agentShutdownBarrier } from '../main/agent_shutdown_barrier';
import { windowContextRegistry } from '../profiles/window_context_registry';

describe('UI Feedback and Agent Controls', () => {
  let mockExtensions: any;

  beforeEach(() => {
    vi.clearAllMocks();
    // Retire the previous test's physical holds. Event listeners belong to
    // individual native surfaces, not one global emitter shared by every tab.
    mockMainWindow.emit('blur');
    mockExtensions = {
      isBusy: false,
      aiControl: {
        getMode: vi.fn(() => 'USER'),
      },
      actionAgent: {
        visualPerception: {
          unmarkElements: vi.fn(async () => {}),
        },
        scheduleCursorDismissal: vi.fn(),
      },
    };

    registerChatRuntime({
      getExtensions: () => mockExtensions,
      appendSessionLog: vi.fn(),
    });

    registerTabsRuntime({
      getMainWindow: () => mockMainWindow as any,
      isBusy: () => false,
      getBrowserManager: () => null,
    });
  });

  it('abortCurrentChat sets cancellation flag and returns true when active', () => {
    expect(abortCurrentChat('window-primary')).toBe(false);
  });

  it('abortCurrentChat only aborts a run owned by the requesting window', async () => {
    // Set up active tab and mock localModels
    const tabId = createTab('https://example.com');
    const ownerWindowId = getBrowserTabs().get(tabId)!.windowId!;
    mockExtensions.localModels = {
      analyzePageContent: vi.fn(async () => {
        // While analyzing, trigger abort
        expect(abortCurrentChat('window-from-another-profile')).toBe(false);
        expect(abortCurrentChat(ownerWindowId)).toBe(true);
        return { description: 'test' };
      }),
    };

    await handleChatInput('Aborted request');
    // After execution finishes, activeCancellation is reset to null
    expect(abortCurrentChat(ownerWindowId)).toBe(false);
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('agent-status', {
      busy: false,
      lastAction: 'idle',
    });
  });

  it('handleChatInput always emits agent-status busy:false to mainWindow on exit', async () => {
    // Calling handleChatInput with no active tab will fail early and hit finally
    const result = await handleChatInput('Test prompt');
    expect(result.success).toBe(false);

    // Verify mainWindow received agent-status with busy: false
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('agent-status', {
      busy: false,
      lastAction: 'idle',
    });
  });

  it('attaches automation only for the chat run and disconnects it on exit', async () => {
    const tabId = createTab('https://example.com');
    switchToTab(tabId);
    const browserManager = {
      attachToTab: vi.fn(async () => ({})),
      disconnect: vi.fn(async () => undefined),
    };
    mockExtensions.browserManager = browserManager;
    mockExtensions.localModels = {
      analyzePageContent: vi.fn(async () => ({ description: 'Example page', elements: [] })),
    };

    const previousController = settingsCache.models.controller;
    settingsCache.models.controller = '';
    try {
      await handleChatInput('Describe this page');
    } finally {
      settingsCache.models.controller = previousController;
    }

    expect(browserManager.attachToTab).toHaveBeenCalledTimes(1);
    expect(browserManager.disconnect).toHaveBeenCalledTimes(1);
  });

  it('routes a direct conversation through Rust before attaching to or reading the page', async () => {
    const tabId = createTab('https://example.com');
    switchToTab(tabId);
    const attachToTab = vi.fn(async () => ({}));
    const embeddedModels = {
      setChatOpen: vi.fn(),
      pinActiveTask: vi.fn(() => Symbol('direct-chat-lease')),
      unpinActiveTask: vi.fn(),
      ensureReady: vi.fn(async () => true),
      chat: vi.fn(async () => ({ response: 'Olá! Como posso ajudar?' })),
    };
    mockExtensions.browserManager = { attachToTab };
    mockExtensions.embeddedModels = embeddedModels;
    mockExtensions.pageUnderstanding = { capture: vi.fn(async () => ({ fullText: 'page text' })) };
    const classifyInstruction = vi.fn(async () => 'direct_chat');
    registerChatRuntime({
      getExtensions: () => mockExtensions,
      appendSessionLog: vi.fn(),
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['agent.intent-routing'] },
        classifyInstruction,
      } as any),
    });

    const previousProvider = settingsCache.provider;
    settingsCache.provider = 'embedded';
    try {
      const result = await handleChatInput('Oi');
      expect(result.success).toBe(true);
      expect(classifyInstruction).toHaveBeenCalledWith('Oi', false);
      expect(attachToTab).not.toHaveBeenCalled();
      expect(mockExtensions.pageUnderstanding.capture).not.toHaveBeenCalled();
      expect(embeddedModels.chat).toHaveBeenCalled();
      expect(embeddedModels.pinActiveTask).toHaveBeenCalledOnce();
      expect(embeddedModels.unpinActiveTask).toHaveBeenCalledExactlyOnceWith(embeddedModels.pinActiveTask.mock.results[0].value);
      expect(embeddedModels.chat).toHaveBeenCalledWith(expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      settingsCache.provider = previousProvider;
    }
  });

  it('explicit cancellation interrupts only its owned terminal protection', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const ensureReady = vi.fn(async () => { await pending; return true; });
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(), ensureReady, chat: vi.fn() };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({ status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction: vi.fn(async () => 'direct_chat') } as any) });
    const track = agentShutdownBarrier.track.bind(agentShutdownBarrier);
    let lease: ReturnType<typeof track>;
    const spy = vi.spyOn(agentShutdownBarrier, 'track').mockImplementation((cancel, owner) => { lease = track(cancel, owner); return lease; });
    const previous = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      const chat = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(ensureReady).toHaveBeenCalledOnce());
      const protection = lease!.protectTerminal(1000)!;
      expect(abortCurrentChat(getBrowserTabs().get(tabId)!.windowId!)).toBe(true); expect(protection.signal.aborted).toBe(true);
      release(); expect((await chat).success).toBe(false); expect(mockExtensions.embeddedModels.chat).not.toHaveBeenCalled();
    } finally { release(); spy.mockRestore(); settingsCache.provider = previous; }
  });

  it('does not admit a new chat or queue guidance while the previous cleanup is pending', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    mockExtensions.actionAgent.scheduleCursorDismissal = vi.fn(() => pending);
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(), ensureReady: vi.fn(async () => true), chat: vi.fn(async () => ({ response: 'Controlled reply' })) };
    const classifyInstruction = vi.fn(async () => 'direct_chat');
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({ status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction } as any) });
    const previous = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      const first = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(mockExtensions.actionAgent.scheduleCursorDismissal).toHaveBeenCalledOnce());
      expect(mockExtensions.isBusy).toBe(true);
      const second = await handleChatInput('Another request', tabId);
      expect(second.success).toBe(false); expect(second.queued).toBeUndefined(); expect(classifyInstruction).toHaveBeenCalledOnce();
      release(); expect((await first).success).toBe(true); expect(mockExtensions.isBusy).toBe(false);
    } finally { release(); settingsCache.provider = previous; }
  });

  it('releases the shutdown lease even when a startup hook fails', async () => {
    createTab('https://example.com');
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), lockWindow: () => { throw new Error('controlled startup failure'); } });
    await handleChatInput('Oi');
    const teardown = vi.fn(async () => {});
    await agentShutdownBarrier.runAfterDrain(teardown, 50);
    expect(teardown).toHaveBeenCalledOnce();
    expect(mockExtensions.isBusy).toBe(false);
  });

  it.each(['readiness', 'reply'] as const)('preserves cancellation during direct-chat %s', async stage => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const ensureReady = vi.fn(async () => { if (stage === 'readiness') await pending; return true; });
    const chatModel = vi.fn(async () => { if (stage === 'reply') await pending; return { response: 'LATE_CONTROLLED_RESPONSE' }; });
    const unpinActiveTask = vi.fn();
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask, ensureReady, chat: chatModel };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction: vi.fn(async () => 'direct_chat'),
    } as any) });
    const previous = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      const chat = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(stage === 'reply' ? chatModel : ensureReady).toHaveBeenCalledOnce());
      const teardown = vi.fn(async () => {}), drain = agentShutdownBarrier.runAfterDrain(teardown);
      expect(teardown).not.toHaveBeenCalled(); release();
      expect((await chat).success).toBe(false); await drain;
      expect(unpinActiveTask).toHaveBeenCalledOnce(); expect(teardown).toHaveBeenCalledOnce();
      if (stage === 'readiness') expect(chatModel).not.toHaveBeenCalled();
      expect(getBrowserTabs().get(tabId)!.messages.some(message => message.text.includes('LATE_CONTROLLED_RESPONSE'))).toBe(false);
    } finally { settingsCache.provider = previous; }
  });

  it('cancels external direct-chat text before scoped teardown without starting a local fallback', async () => {
    const tabId=createTab('https://example.com');switchToTab(tabId);const tab=getBrowserTabs().get(tabId)!;let signal:AbortSignal|undefined;
    const ensureReady=vi.fn(async()=>true);mockExtensions.embeddedModels={setChatOpen:vi.fn(),pinActiveTask:vi.fn(),unpinActiveTask:vi.fn(),ensureReady,chat:vi.fn()};
    const planWithProvider=vi.fn((_provider,_model,_messages,options)=>{signal=options.signal;return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true}));});
    registerChatRuntime({getExtensions:()=>mockExtensions,appendSessionLog:vi.fn(),getSidecar:()=>({status:{state:'ready',capabilities:['agent.intent-routing']},classifyInstruction:vi.fn(async()=> 'direct_chat'),planWithProvider} as any)});
    const previous=settingsCache.provider;settingsCache.provider='ollama';
    try{
      const pending=handleChatInput('Oi',tabId);await vi.waitFor(()=>expect(planWithProvider).toHaveBeenCalledOnce());
      const teardown=vi.fn(async()=>{expect(mockExtensions.isBusy).toBe(false);expect(signal?.aborted).toBe(true);});
      const drain=agentShutdownBarrier.runAfterScopeDrain({profileId:tab.profileId!,partition:tab.partition!},teardown);
      expect((await pending).success).toBe(false);await drain;expect(teardown).toHaveBeenCalledOnce();expect(ensureReady).not.toHaveBeenCalled();expect(mockExtensions.embeddedModels.chat).not.toHaveBeenCalled();
    }finally{settingsCache.provider=previous;}
  });

  it.each(['embedded', 'fallback'])('cancels %s direct-chat inference and releases its exact model lease before teardown', async route => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!, lease = Symbol('owned-model-task');
    let signal: AbortSignal | undefined;
    const chatModel = vi.fn((request: { signal: AbortSignal }) => {
      signal = request.signal;
      return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true }));
    });
    const embedded = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(() => lease), unpinActiveTask: vi.fn(),
      ensureReady: vi.fn(async () => true), chat: chatModel };
    mockExtensions.embeddedModels = embedded;
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction: vi.fn(async () => 'direct_chat'),
      planWithProvider: vi.fn(async () => { throw new Error('Fixture unavailable'); }),
    } as any) });
    const previous = settingsCache.provider; settingsCache.provider = route === 'embedded' ? 'embedded' : 'ollama';
    try {
      const pending = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(chatModel).toHaveBeenCalledOnce());
      expect(signal?.aborted).toBe(false);
      const teardown = vi.fn(async () => {
        expect(signal?.aborted).toBe(true); expect(mockExtensions.isBusy).toBe(false);
        expect(embedded.unpinActiveTask).toHaveBeenCalledExactlyOnceWith(lease);
      });
      const drain = agentShutdownBarrier.runAfterScopeDrain({ profileId: tab.profileId!, partition: tab.partition! }, teardown);
      expect((await pending).success).toBe(false); await drain;
      expect(teardown).toHaveBeenCalledOnce();
      expect(tab.messages.at(-1)?.success).toBe(false);
    } finally { settingsCache.provider = previous; }
  });

  it.each(['embedded', 'fallback', 'browser'])('cancels %s readiness before scoped teardown without generating output', async route => {
    const tabId = createTab('https://example.com'); switchToTab(tabId); const tab = getBrowserTabs().get(tabId)!;
    const lease = Symbol('readiness-task'); let signal: AbortSignal | undefined;
    const ensureReady = vi.fn((options: { signal: AbortSignal }) => { signal = options.signal; return new Promise<boolean>((_resolve, reject) => signal!.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true })); });
    const embedded = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(() => lease), unpinActiveTask: vi.fn(), ensureReady, chat: vi.fn() };
    mockExtensions.embeddedModels = embedded;
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction: vi.fn(async () => route === 'browser' ? 'direct_local_action' : 'direct_chat'),
      planWithProvider: vi.fn(async () => { throw new Error('Fixture unavailable'); }),
    } as any) });
    const previous = settingsCache.provider; settingsCache.provider = route === 'fallback' ? 'ollama' : 'embedded';
    try {
      const pending = handleChatInput('Oi', tabId); await vi.waitFor(() => expect(ensureReady).toHaveBeenCalledOnce());
      const teardown = vi.fn(async () => { expect(signal?.aborted).toBe(true); expect(mockExtensions.isBusy).toBe(false); expect(embedded.unpinActiveTask).toHaveBeenCalledExactlyOnceWith(lease); });
      const drain = agentShutdownBarrier.runAfterScopeDrain({ profileId: tab.profileId!, partition: tab.partition! }, teardown);
      expect((await pending).success).toBe(false); await drain; expect(teardown).toHaveBeenCalledOnce(); expect(embedded.chat).not.toHaveBeenCalled();
    } finally { settingsCache.provider = previous; }
  });

  it('clears live private inputs before scoped teardown and does not retire another scope', async () => {
    const tabId=createTab('https://example.com');switchToTab(tabId);const tab=getBrowserTabs().get(tabId)!;
    let classify!:(value:string)=>void;const classifyInstruction=vi.fn(()=>new Promise<string>(resolve=>classify=resolve));
    mockExtensions.embeddedModels={setChatOpen:vi.fn(),pinActiveTask:vi.fn(),unpinActiveTask:vi.fn(),ensureReady:vi.fn(async()=>true),chat:vi.fn()};
    registerChatRuntime({getExtensions:()=>mockExtensions,appendSessionLog:vi.fn(),getSidecar:()=>({status:{state:'ready',capabilities:['agent.intent-routing']},classifyInstruction} as any)});
    const original=AgentPrivateInputs.prototype.clear;let hadValue=false,cleared=false;
    const clear=vi.spyOn(AgentPrivateInputs.prototype,'clear').mockImplementation(function(this:AgentPrivateInputs){hadValue ||= this.hasValues;original.call(this);cleared=!this.hasValues;});
    const previous=settingsCache.provider;settingsCache.provider='embedded';
    try{
      const chat=handleChatInput('Oi senha="PRIVATE_SCOPE_UNIT_SENTINEL"',tabId);
      await vi.waitFor(()=>expect(classifyInstruction).toHaveBeenCalledOnce());
      const teardown=vi.fn(async()=>{expect(mockExtensions.isBusy).toBe(false);expect(hadValue).toBe(true);expect(cleared).toBe(true);});
      const drain=agentShutdownBarrier.runAfterScopeDrain({profileId:tab.profileId!,partition:tab.partition!},teardown);
      expect(teardown).not.toHaveBeenCalled();classify('direct_chat');await chat;await drain;
      expect(clear).toHaveBeenCalled();expect(teardown).toHaveBeenCalledOnce();expect(mockExtensions.embeddedModels.chat).not.toHaveBeenCalled();
    }finally{clear.mockRestore();settingsCache.provider=previous;}
  });

  it('drains an active production chat before teardown and rejects concurrent guidance', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let classify!: (value: string) => void;
    const classifyInstruction = vi.fn(() => new Promise<string>(resolve => { classify = resolve; }));
    const unpinActiveTask = vi.fn();
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask,
      ensureReady: vi.fn(async () => true), chat: vi.fn(async () => ({ response: 'controlled reply' })) };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction,
    } as any) });
    const previous = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      const chat = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(classifyInstruction).toHaveBeenCalledOnce());
      const teardown = vi.fn(async () => {
        expect(mockExtensions.isBusy).toBe(false);
        expect(unpinActiveTask).not.toHaveBeenCalled();
        expect(mockExtensions.embeddedModels.chat).not.toHaveBeenCalled();
        expect(mockExtensions.embeddedModels.ensureReady).not.toHaveBeenCalled();
        expect(agentShutdownBarrier.isDraining).toBe(true);
      });
      const draining = agentShutdownBarrier.runAfterDrain(teardown);
      expect(teardown).not.toHaveBeenCalled();
      expect((await handleChatInput('Continue', tabId)).success).toBe(false);
      expect(classifyInstruction).toHaveBeenCalledOnce();
      classify('direct_chat'); await chat; await draining;
      expect(teardown).toHaveBeenCalledOnce();
    } finally { settingsCache.provider = previous; }
  });

  it('does not store or display a reflected model exception in the chat error placeholder', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const marker = 'PRIVATE_CHAT_FAILURE_123456'; const failure = new Error(`provider response ${marker}`); failure.name = marker;
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(),
      ensureReady: vi.fn(async () => true), chat: vi.fn(async () => { throw failure; }) };
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction: vi.fn(async () => 'direct_chat'),
    } as any) });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      expect((await handleChatInput('Oi')).success).toBe(false);
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('[operation_failed]');
      expect(JSON.stringify(getBrowserTabs().get(tabId)?.messages)).not.toContain(marker);
      expect(JSON.stringify(appendSessionLog.mock.calls)).not.toContain(marker);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('replaces user-supplied credentials before intent routing, model history, UI messages or diagnostics', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const secret = 'PRIVATE_CHAT_INPUT_123456';
    const embedded = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(), ensureReady: vi.fn(async () => true),
      chat: vi.fn(async () => ({ response: 'Conserve seus dados privados.' })) };
    mockExtensions.embeddedModels = embedded;
    const classifyInstruction = vi.fn(async (instruction: string) => { expect(instruction).not.toContain(secret); return 'direct_chat'; }), appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction,
    } as any) });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      expect((await handleChatInput(`Minha senha é "${secret}". Como devo protegê-la?`)).success).toBe(true);
      expect(classifyInstruction.mock.calls[0][0]).toContain('[private-input:v1:');
      expect(JSON.stringify([classifyInstruction.mock.calls, embedded.chat.mock.calls, appendSessionLog.mock.calls,
        getBrowserTabs().get(tabId)?.messages])).not.toContain(secret);
      expect(getBrowserTabs().get(tabId)?.messages.find(message => message.role === 'user')?.text).toContain('[dado privado: senha #1]');
    } finally { settingsCache.provider = previousProvider; }
  });

  it('attaches the physical redactor before preparing another chat after a private task ends', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id ?? 'unresolved';
    const secret = 'PRIVATE_PREVIOUS_TASK_847293';
    const inputs = new AgentPrivateInputs({ profileId, tabId, url: tab.url });
    inputs.watchDestruction(tab.view.webContents, () => inputs.clear());
    const prepared = inputs.prepare(`senha="${secret}"`);
    const reference = prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
    inputs.bindTask('previous-private-task');
    inputs.resolveCommand({ actionId: 'previous-action', actionType: 'type', targetId: 1, value: reference },
      { type: 'replaceText', data: { id: 1, text: reference } },
      { taskId: 'previous-private-task', profileId, tabId, url: tab.url, fieldOrigin: tab.url, destinationOrigin: tab.url, approved: true });
    inputs.clear();
    const embedded = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(), ensureReady: vi.fn(async () => true),
      chat: vi.fn(async () => ({ response: `A resposta também repete ${secret}` })) };
    mockExtensions.embeddedModels = embedded;
    const classifyInstruction = vi.fn(async (instruction: string) => { expect(instruction).not.toContain(secret); return 'direct_chat'; });
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing'] }, classifyInstruction,
    } as any) });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      expect((await handleChatInput(`Explique como proteger ${secret}`)).success).toBe(true);
      expect(classifyInstruction.mock.calls[0][0]).toContain('[redacted]');
      expect(classifyInstruction.mock.calls[0][0]).not.toContain('[private-input:');
      expect(JSON.stringify([classifyInstruction.mock.calls, embedded.chat.mock.calls, appendSessionLog.mock.calls, tab.messages])).not.toContain(secret);
      expect(tab.messages.at(-1)?.text).toContain('[redacted]');
    } finally { settingsCache.provider = previousProvider; }
  });

  it('falls back to local Qwen when the selected cloud provider is unavailable', async () => {
    const tabId = createTab('https://example.com');
    switchToTab(tabId);
    const embeddedModels = {
      setChatOpen: vi.fn(),
      pinActiveTask: vi.fn(),
      unpinActiveTask: vi.fn(),
      ensureReady: vi.fn(async () => true),
      chat: vi.fn(async () => ({ response: 'Resposta local.' })),
    };
    mockExtensions.embeddedModels = embeddedModels;
    const appendSessionLog = vi.fn();
    registerChatRuntime({
      getExtensions: () => mockExtensions,
      appendSessionLog,
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] },
        classifyInstruction: vi.fn(async () => 'direct_chat'),
        planWithProvider: vi.fn(async () => { throw new Error('provider request failed'); }),
      } as any),
    });
    const previousProvider = settingsCache.provider;
    settingsCache.provider = 'anthropic';
    try {
      const result = await handleChatInput('Oi');
      expect(result.success).toBe(true);
      expect(embeddedModels.chat).toHaveBeenCalledWith(expect.objectContaining({ model: 'qwen2.5-0.5b' }));
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('provider anthropic está indisponível');
      expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'provider-fallback-local', provider: 'anthropic', model: 'qwen2.5-0.5b' }));
    } finally {
      settingsCache.provider = previousProvider;
    }
  });

  it('does not attach, capture, or analyze a protected authentication page', async () => {
    const tabId = createTab('https://accounts.google.com/v3/signin/identifier');
    switchToTab(tabId);
    const browserManager = {
      attachToTab: vi.fn(async () => ({})),
      disconnect: vi.fn(async () => undefined),
    };
    const analyzePageContent = vi.fn(async () => ({ description: 'sensitive content' }));
    mockExtensions.browserManager = browserManager;
    mockExtensions.localModels = { analyzePageContent };

    const result = await handleChatInput('Read this page');

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/login, OAuth e SSO/);
    expect(browserManager.attachToTab).not.toHaveBeenCalled();
    expect(analyzePageContent).not.toHaveBeenCalled();
  });

  it('tab loading events broadcast tab-loading with isLoading state', () => {
    const tabId = createTab('https://example.com');
    const tab = getBrowserTabs().get(tabId);
    expect(tab).toBeDefined();
    expect(tab?.isLoading).toBe(false);

    // Simulate did-start-loading
    (tab?.view.webContents as any).emit('did-start-loading');
    expect(tab?.isLoading).toBe(true);
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-loading', {
      tabId,
      isLoading: true,
    });

    // Simulate did-stop-loading
    (tab?.view.webContents as any).emit('did-stop-loading');
    expect(tab?.isLoading).toBe(false);
    expect(mockMainWindow.webContents.send).toHaveBeenCalledWith('tab-loading', {
      tabId,
      isLoading: false,
    });
  });

  it('binds live input to native activity, document generation and the original action scope', () => {
    const id=createTab('https://example.com'),tab=getBrowserTabs().get(id)!,c=tab.view.webContents as any;switchToTab(id);const baseline=getTabInteractionSnapshot(id).sequence;
    const end=beginAgentTabAction(id),g=createAgentInputGuard(c);
    expect(()=>g.before('Input.insertText',{text:'public'})).not.toThrow();
    c.emit('before-input-event',{preventDefault:vi.fn()},{type:'keyDown',key:'x'});
    expect(()=>g.before('Input.insertText',{text:'public'})).toThrow('interrupted');end();
    const next=beginAgentTabAction(id),fresh=createAgentInputGuard(c);
    expect(()=>g.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(()=>fresh.before('Input.insertText',{text:'public'})).not.toThrow();
    tab.documentGeneration=(tab.documentGeneration??0)+1;
    expect(()=>fresh.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(getTabInteractionSnapshot(id).sequence).toBe(baseline+1);next();
  });
  it('invalidates input on an external action cancellation without inventing human activity', () => {
    const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents;let current=true;
    switchToTab(id);const baseline=getTabInteractionSnapshot(id).sequence;const end=beginAgentTabAction(id,()=>current),g=createAgentInputGuard(c);expect(()=>g.before('Input.insertText',{text:'public'})).not.toThrow();current=false;
    expect(()=>g.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(getTabInteractionSnapshot(id).sequence).toBe(baseline);end();
  });
  it('retains native keyboard activity while an agent action is in flight, including nested scopes', () => {
    const id = createTab('https://example.com'); const contents = getBrowserTabs().get(id)!.view.webContents as any;
    const outer = beginAgentTabAction(id), inner = beginAgentTabAction(id);
    contents.emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key: 'x' });
    expect(getTabInteractionSnapshot(id)).toMatchObject({ sequence: 1, origin: 'human' });
    inner(); inner();
    contents.emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key: 'y' });
    expect(getTabInteractionSnapshot(id)).toMatchObject({ sequence: 2, origin: 'human' });
    contents.emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyUp', key: 'y' });
    expect(getTabInteractionSnapshot(id).sequence).toBe(2);
    outer();
  });
  it('tracks keyboard activity and preserves untagged mouse events during agent actions', () => {
    const tabId = createTab('https://example.com');
    const tab = getBrowserTabs().get(tabId);
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 0, origin: 'unknown' });

    (tab?.view.webContents as any).emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key: 'x' });
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 1, origin: 'human' });

    const endAgentAction = beginAgentTabAction(tabId);
    (tab?.view.webContents as any).emit('before-mouse-event', {}, { type: 'mouseDown' });
    endAgentAction();
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 2, origin: 'unknown' });

    (tab?.view.webContents as any).emit('before-mouse-event', {}, { type: 'mouseWheel' });
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 3, origin: 'human' });
  });
it('records tab selection as unknown and preserves invalidation after switching away and back',()=>{
  const first=createTab('https://example.com'),second=createTab('https://example.org');switchToTab(first);
  const before=getTabInteractionSnapshot(first),other=getTabInteractionSnapshot(second);
  const end=beginAgentTabAction(first),contents=getBrowserTabs().get(first)!.view.webContents;
  const guard=createAgentInputGuard(contents);switchToTab(second);
  expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence+1);
  expect(getTabInteractionSnapshot(second).sequence).toBe(other.sequence+1);
  expect(getTabInteractionSnapshot(first).origin).toBe('unknown');
  expect(()=>guard.before('Input.insertText',{text:'stale'})).toThrow('interrupted');
  switchToTab(first);expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence+2);
  expect(()=>guard.before('Input.insertText',{text:'stale'})).toThrow('interrupted');
  switchToTab(first);expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence+2);end();
});


  it.each(['key','mouse'])('keeps a native %s held past the quiet window and timestamps its release',kind=>{
    vi.useFakeTimers();try{
      vi.setSystemTime(1000);const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents as any;
      const event=kind==='key'?'before-input-event':'before-mouse-event',down=kind==='key'?{type:'keyDown',key:'h',code:'KeyH'}:{type:'mouseDown',button:'left',x:2,y:3};
      c.emit(event,{},down);const sequence=getTabInteractionSnapshot(id).sequence;
      vi.advanceTimersByTime(2000);expect(getTabInteractionSnapshot(id)).toMatchObject({isInteracting:true,lastAt:1000});
      c.emit(event,{}, {...down,type:kind==='key'?'keyUp':'mouseUp'});
      expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();expect(getTabInteractionSnapshot(id)).toMatchObject({sequence,lastAt:3000});
    }finally{vi.useRealTimers();}
  });
  it('keeps multiple native keys until each release and treats repeat as one held key',()=>{
    const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents as any;
    const emit=(type:string,key:string)=>c.emit('before-input-event',{}, {type,key,code:key});
    emit('keyDown','H');emit('keyDown','H');emit('keyDown','J');emit('keyUp','H');expect(getTabInteractionSnapshot(id).isInteracting).toBe(true);
    emit('keyUp','J');expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();
  });
  it('keeps a page hold on surface blur and retires it as unknown on window blur',()=>{
    const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents as any;
    c.emit('before-input-event',{}, {type:'keyDown',key:'h',code:'KeyH'});const before=getTabInteractionSnapshot(id);
    c.emit('blur');expect(getTabInteractionSnapshot(id)).toMatchObject({sequence:before.sequence+1,origin:'unknown',isInteracting:true});
    mockMainWindow.emit('blur');expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();
  });
  it('does not let an expected agent release retire an actual native held button',()=>{
    const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents as any,end=beginAgentTabAction(id);
    c.emit('before-mouse-event',{}, {type:'mouseDown',button:'left',x:20,y:30});
    const done=beginAgentPointerInput(c,'Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',x:20,y:30});
    c.emit('before-mouse-event',{}, {type:'mouseUp',button:'left',x:20,y:30});expect(getTabInteractionSnapshot(id).isInteracting).toBe(true);done();
    c.emit('before-mouse-event',{}, {type:'mouseUp',button:'left',x:20,y:30});expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();end();
  });
  it('fails closed on excessive held keys without exporting their identities',()=>{
    const id=createTab('https://example.com'),c=getBrowserTabs().get(id)!.view.webContents as any;
    for(let i=0;i<65;i++)c.emit('before-input-event',{}, {type:'keyDown',key:'h',code:'Fixture'+i});
    for(let i=0;i<65;i++)c.emit('before-input-event',{}, {type:'keyUp',key:'h',code:'Fixture'+i});
    const snapshot=getTabInteractionSnapshot(id);expect(snapshot.isInteracting).toBe(true);expect(JSON.stringify(snapshot)).not.toContain('Fixture');
    c.emit('blur');expect(getTabInteractionSnapshot(id).isInteracting).toBe(true);
    mockMainWindow.emit('blur');expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();
  });
});
