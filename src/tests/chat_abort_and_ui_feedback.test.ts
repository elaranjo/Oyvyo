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
  createTab, createTabGroup, moveTabToGroup, closeTab, setTabPinned, tabDomain,
  getBrowserTab,
  getBrowserTabs,
  getTabInteractionSnapshot,
  pinTabDebugger,
  releaseTabDebugger,
  registerTabsRuntime,
  switchToTab,
  waitForTabCdpIdle,
} from '../main/tabs';
import { settingsCache } from '../main/settings';
import { AgentPrivateInputs } from '../security/agent_private_input';
import { agentShutdownBarrier } from '../main/agent_shutdown_barrier';
import { windowContextRegistry } from '../profiles/window_context_registry';

function conversationProvider(classify: (objective: string) => Promise<unknown>, reply: () => Promise<string>) {
  return async (_provider: string, _model: string, messages: { content: string }[], options: { schema?: any }) => {
    if (!options.schema || options.schema.properties?.reply) return reply();
    const objective = messages.at(-1)!.content;
    await classify(objective);
    if (options.schema?.properties?.kind) return JSON.stringify({ kind: 'conversation' });
    return JSON.stringify({ schema_version: 1, objective, deliveries: ['conversation'], required_context: [], clarification: null });
  };
}

describe('UI Feedback and Agent Controls', () => {
  let mockExtensions: any;
  let mockCdpCurrentTabId: string | undefined;
  let mockCdpAdapter: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCdpCurrentTabId = undefined;
    mockCdpAdapter = {
      getCurrentTabId: vi.fn(() => mockCdpCurrentTabId),
      attachToTab: vi.fn(async (tabId: string) => {
        mockCdpCurrentTabId = tabId;
        return true;
      }),
      detachFromTab: vi.fn(async (tabId: string) => {
        if (mockCdpCurrentTabId === tabId) mockCdpCurrentTabId = undefined;
      }),
    };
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
      getBrowserManager: () => mockCdpAdapter,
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

  it('fails explicitly before page observation when intent routing is unavailable', async () => {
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

    const result = await handleChatInput('Describe this page');
    expect(result.success).toBe(false);
    expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('classificação de intenção está indisponível');
    expect(browserManager.attachToTab).not.toHaveBeenCalled();
    expect(browserManager.disconnect).not.toHaveBeenCalled();
  });

  it('routes a direct conversation through the configured external provider without loading embedded models', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const embedded = { setChatOpen: vi.fn(), ensureReady: vi.fn(), chat: vi.fn() };
    const attachToTab = vi.fn(); const planWithProvider = vi.fn(async (_provider: string, _model: string, _messages: unknown[], options?: { schema?: any }) => options?.schema?.properties?.kind ? '{"kind":"conversation"}' : 'Olá!');
    mockExtensions.browserManager = { attachToTab }; mockExtensions.embeddedModels = embedded;
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider,
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      const result = await handleChatInput('Oi');
      expect(result).toEqual({ success: true });
      expect(planWithProvider).toHaveBeenCalledTimes(2); expect(attachToTab).not.toHaveBeenCalled();
      expect(embedded.ensureReady).not.toHaveBeenCalled(); expect(embedded.chat).not.toHaveBeenCalled();
    } finally { settingsCache.provider = previousProvider; }
  });

  it('answers ordinary conversational messages with history and no page observation', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const attachToTab = vi.fn();
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: unknown }) => {
      if (options?.schema && !(options.schema as any)?.properties?.reply) {
        if ((options.schema as any)?.properties?.kind) return '{"kind":"conversation"}';
        const objective = messages.at(-1)?.content ?? '';
        return JSON.stringify({ schema_version: 1, objective, deliveries: ['conversation'], required_context: [], clarification: null });
      }
      return messages.at(-1)?.content.includes('Explique em termos simples')
        ? 'É uma explicação simples.'
        : 'O exemplo anterior se aplica porque estamos falando do mesmo conceito.';
    });
    mockExtensions.browserManager = { attachToTab: attachToTab };
    const appendSessionLog = vi.fn();
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] },
      classifyInstruction: vi.fn(async () => 'direct_local_action'), planWithProvider,
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      expect((await handleChatInput('Explique em termos simples o que é uma API.', tabId)).success).toBe(true);
      const secret = 'synthetic.history.secret@example.test';
      getBrowserTabs().get(tabId)!.messages.push({ id: 'synthetic-private-history', role: 'assistant', text: `Email citado: ${secret}` });
      expect((await handleChatInput('E por que isso ajuda no exemplo anterior?', tabId)).success).toBe(true);
      const tab = getBrowserTabs().get(tabId)!;
      expect(tab.messages.filter(message => message.role === 'assistant').map(message => message.text)).toEqual(expect.arrayContaining([
        'É uma explicação simples.',
        'O exemplo anterior se aplica porque estamos falando do mesmo conceito.',
      ]));
      const answerCalls = planWithProvider.mock.calls.filter((call: any[]) => call[3]?.schema?.properties?.reply);
      expect(answerCalls[1][2].some((message: any) => message.content === 'É uma explicação simples.')).toBe(true);
      expect(JSON.stringify(planWithProvider.mock.calls)).not.toContain(secret);
      expect(attachToTab).not.toHaveBeenCalled();
      expect(planWithProvider).toHaveBeenCalledTimes(4);
      expect(appendSessionLog.mock.calls.filter(([entry]) => entry.event === 'chat-intent-assessment')).toHaveLength(2);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('delivers an agent-designed ordinary reply and accepts its scoped reply once', async () => {
    const tabId = createTab('https://example.test'); switchToTab(tabId);
    const turns:string[] = [];
    const provider = {status:{state:'ready',capabilities:['providers.macro-planning']},
      planWithProvider:vi.fn(async (_provider,_model,messages,options) => {
        if (options.schema.properties.kind) return '{"kind":"conversation"}';
        turns.push(messages.at(-1).content);
        if (turns.length > 1) return JSON.stringify({reply:'Registrado.',presentation:{components:[{id:'root',component:'Unknown'}]}});
        return JSON.stringify({reply:'Escolha uma técnica. Aquarela',presentation:{fields:null,components:[
          {id:'root',component:'Card',child:'choice'},{id:'choice',component:'Button',child:'label'},
          {id:'label',component:'Text',text:'Aquarela'}]}});
      })};
    registerChatRuntime({getExtensions:()=>mockExtensions,getSidecar:()=>provider as any,appendSessionLog:vi.fn()});
    const saved = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      expect((await handleChatInput('Me ajude a escolher uma técnica de pintura',tabId)).success).toBe(true);
      const messages = getBrowserTabs().get(tabId)!.messages;
      const surface = messages.at(-1)!.surface!;
      expect(surface.followup).toBe(true);
      const action = {name:'answer',surfaceId:surface.id,sourceComponentId:'choice',timestamp:new Date().toISOString(),context:{}};
      const input = {text:'texto do cliente',interactionId:surface.id,surfaceEvent:{version:'1.0' as const,action}};
      expect((await handleChatInput(input,tabId)).success).toBe(true);
      expect(turns.at(-1)).toBe('Aquarela');
      expect(messages.at(-1)?.text).toBe('Registrado.');
      expect(messages.at(-1)?.surface).toBeUndefined();
      expect((await handleChatInput(input,tabId)).success).toBe(false);
    } finally {settingsCache.provider = saved;}
  });

  it('keeps individual and group conversations for their live owners across switches, regrouping and close', async () => {
    const a = createTab('https://catalog.example/'), b = createTab('https://notes.example/');
    const standalone = createTab('https://unrelated.example/');
    const tabs = getBrowserTabs();
    const send = async (id: string, text: string) => { switchToTab(id); expect((await handleChatInput(text, id)).success).toBe(true); };
    const histories: string[] = [];
    const provider = { status: { state: 'ready', capabilities: ['providers.macro-planning'] },
      planWithProvider: vi.fn(async (_provider, _model, messages, options) => {
        if (options?.schema?.properties?.kind) return JSON.stringify({kind:'conversation'});
        if (options?.schema && !options.schema.properties?.reply) return JSON.stringify({ schema_version: 1, objective: messages.at(-1).content,
          deliveries: ['conversation'], required_context: ['conversation_history'], clarification: null });
        histories.push(messages.map((m: { content: string }) => m.content).join('\n'));
        return 'Registrado.';
      }) };
    registerChatRuntime({ getExtensions: () => mockExtensions, getSidecar: () => provider as any, appendSessionLog: vi.fn() });
    const oldProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      await send(a, 'Minha cor pessoal é jade.');
      const group = createTabGroup('Pesquisa', 'blue', tabs.get(a)!.windowId)!;
      expect(moveTabToGroup(a, group)).toBe(true);
      await send(a, 'O instrumento do grupo é o fagote.');
      expect(histories.at(-1)).not.toContain('jade');
      expect(moveTabToGroup(b, group)).toBe(true);
      await send(b, 'Qual instrumento combinamos?');
      expect(histories.at(-1)).toContain('fagote');
      await send(standalone, 'Qual é o assunto?');
      expect(histories.at(-1)).not.toMatch(/fagote|jade/);
      expect(moveTabToGroup(a, null)).toBe(true);
      await send(a, 'Qual era a minha cor?');
      expect(histories.at(-1)).toContain('jade'); expect(histories.at(-1)).not.toContain('fagote');
      expect(moveTabToGroup(a, group)).toBe(true);
      expect(closeTab(b)).toBe(true);
      tabs.get(b)?.view.webContents.emit('destroyed');
      expect(getBrowserTab(b)).toBeUndefined();
      await send(a, 'Quais assuntos discutimos aqui?');
      expect(histories.at(-1)).toContain('fagote');
      expect(setTabPinned(a, true)).toBe(true);
      expect(tabDomain.getGroup(group)).toBeUndefined();
      expect(tabs.get(a)!.messages.map(m => m.text).join(' ')).not.toContain('fagote');
      expect(JSON.stringify(tabDomain.serialize(tabs.get(a)!.profileId!))).not.toMatch(/fagote|jade/);
      const replacement = createTab('https://catalog.example/');
      await send(replacement, 'Quais assuntos discutimos?');
      expect(histories.at(-1)).not.toMatch(/fagote|jade/);
    } finally { settingsCache.provider = oldProvider; }
  });

  it('asks for clarification before attaching to the page or running an action', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const attachToTab = vi.fn();
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>) => {
      const objective = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective, deliveries: ['browser_action'],
        required_context: ['current_page'], clarification: 'Qual página você quer que eu abra?' });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    mockExtensions.browserManager = { attachToTab };
    const action = vi.fn(); mockExtensions.actionAgent.execute = action;
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Abra a página correta.', tabId);
      expect(result).toEqual({ success: true });
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toBe('Qual página você quer que eu abra?');
      expect(attachToTab).not.toHaveBeenCalled();
      expect(action).not.toHaveBeenCalled();
      expect(planWithProvider).toHaveBeenCalledTimes(1);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('skips provider triage for an explicit browser request and still grounds the decision in the active page', async () => {
    const tabId = createTab('https://example.com/flights'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    const pageText = 'Formulário de voos: origem São Paulo, destino Maceió.';
    const evaluateAgent = vi.fn(async () => ({ url: tab.url, title: 'Passagens', text: pageText, fields: [],
      width: 1200, height: 800, scrollY: 0, scrollHeight: 800,
      documentStats: { sourceTextUnits: pageText.length, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false } }));
    const manager = { attachToTab: vi.fn(async () => ({})), evaluateAgent, disconnect: vi.fn(async () => undefined),
      getCurrentTabId: vi.fn(() => tabId), getCurrentProfileId: vi.fn(() => profileId) };
    mockExtensions.browserManager = manager;
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: any }) => {
      if (options?.schema?.properties?.kind) return '{"kind":"conversation"}';
      if (options?.schema?.properties?.status) return JSON.stringify({ status: 'answered', answer: 'A página exibe um formulário de voos.' });
      expect(messages.slice(0, -1).map(message => message.content).join('\n')).toContain(pageText);
      const objective = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective, deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Pesquise a passagem exibida nesta página.', tabId);
      expect(result.success, tab.messages.at(-1)?.text).toBe(true);
      expect(manager.attachToTab).toHaveBeenCalledOnce();
      expect(evaluateAgent).toHaveBeenCalledTimes(2);
      expect(tab.messages.at(-1)?.text).toContain('A página exibe um formulário de voos.');
      expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'chat-intent-triage', kind: 'browser_task', reason: 'explicit_browser_request', providerCallSkipped: true }));
    } finally { settingsCache.provider = previousProvider; }
  });

  it('composes an observed recording on a single page using only its conversation handle',async()=>{
    const tabId = createTab('https://sound.example/interview'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents,{id:'default01',name:'Default',partition:'persist:default',isDefault:true,status:'active'});
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    const url = 'https://sound.example/recording.webm';
    const pageText = 'Arquivo sonoro. Entrevista com uma ceramista.';
    mockExtensions.browserManager = {attachToTab:vi.fn(async()=>true),disconnect:vi.fn(async()=>{}),getCurrentTabId:()=>tabId,getCurrentProfileId:()=>profileId,
      evaluateAgent:vi.fn(async()=>({url:tab.url,title:'Arquivo sonoro',text:pageText,fields:[],width:800,height:600,scrollY:0,scrollHeight:600,
        media:[{kind:'audio',description:'Entrevista com uma ceramista',url}],
        documentStats:{documentId:'09cfaadbcf8344e2ac2009086a05cc90',sourceTextUnits:pageText.length,inaccessibleFrames:0,shadowRoots:0,possibleVirtualization:false}}))};
    const provider = {status:{state:'ready',capabilities:['providers.macro-planning']},
      planWithProvider:vi.fn(async(_provider,_model,messages,options)=>{
        expect(JSON.stringify(messages)).not.toContain(url);
        if (options.schema.properties.kind) return '{"kind":"browser_task"}';
        if (options.schema.properties.status) {
          const match = messages.at(-1).content.match(/Mídia observada: (.*)/);
          const [ref] = JSON.parse(match[1]);
          return JSON.stringify({status:'answered',answer:ref.description,presentation:{fields:null,
            components:[{id:'root',component:'MediaReference',text:ref.id}]}});
        }
        return JSON.stringify({schema_version:1,objective:messages.at(-1).content,deliveries:['read_current_page'],required_context:['current_page'],clarification:null});
      })};
    registerChatRuntime({getExtensions:()=>mockExtensions,getSidecar:()=>provider as any,appendSessionLog:vi.fn()});
    const saved=settingsCache.provider; settingsCache.provider='openai';
    try {
      const result=await handleChatInput('Mostre a entrevista desta página.',tabId);
      expect(result.success,tab.messages.at(-1)?.text).toBe(true);
      const surface=tab.messages.at(-1)?.surface;
      expect(surface?.sources?.[0].media?.[0].kind).toBe('audio');
      expect(surface?.messages[1]).toMatchObject({updateComponents:{components:[{id:'root',component:'MediaReference',text:surface?.sources?.[0].media?.[0].id}]}});
      expect(JSON.stringify(surface)).not.toContain(url);
    } finally {settingsCache.provider=saved;}
  });

  it('rejects an unknown delivery before attaching to the page', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const attachToTab = vi.fn();
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>) => {
      const objective = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective,
        deliveries: ['browser_action', 'unrecognized'], required_context: ['current_page'], clarification: null });
    });
    const appendSessionLog = vi.fn();
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    mockExtensions.browserManager = { attachToTab };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Abra a página correta.', tabId);
      expect(result.success).toBe(false);
      expect(attachToTab).not.toHaveBeenCalled();
      expect(getBrowserTabs().get(tabId)?.url).toBe('https://example.com/');
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('No browser action was executed');
      expect(planWithProvider).toHaveBeenCalledTimes(2);
      expect(appendSessionLog.mock.calls.some(([event]) =>
        event.event === 'chat-intent-assessment-failed' && event.reasonCode === 'invalid_intent_assessment')).toBe(true);
      expect(appendSessionLog.mock.calls.filter(([event]) => event.event === 'chat-intent-assessment-retry')).toHaveLength(1);
    } finally { settingsCache.provider = previousProvider; }
  });

  it.each([
    { hasReadingControls: false, repairFails: false },
    { hasReadingControls: true, repairFails: false },
    { hasReadingControls: false, repairFails: true },
  ])('grounds or rejects a one-shot temporal repair (controls: $hasReadingControls, repeat: $repairFails)', async ({ hasReadingControls, repairFails }) => {
    const tabId = createTab('https://example.com/article'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    let foregroundTabId = tabId;
    const pageText = 'O observatório abre às nove horas.';
    const evaluateAgent = vi.fn(async () => ({
      url: 'https://example.com/article', title: 'Observatório', text: pageText, fields: [], hasReadingControls,
      width: 1200, height: 800, scrollY: 0, scrollHeight: 800,
      documentStats: { sourceTextUnits: pageText.length, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false },
    }));
    const manager = {
      attachToTab: vi.fn(async () => ({})), evaluateAgent, disconnect: vi.fn(async () => undefined),
      getCurrentTabId: vi.fn(() => foregroundTabId), getCurrentProfileId: vi.fn(() => profileId),
    };
    mockExtensions.browserManager = manager;
    let intentAttempts = 0, answerAttempts = 0;
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: unknown }) => {
      if ((options?.schema as any)?.properties?.kind) return '{"kind":"browser_task"}';
      if ((options?.schema as any)?.properties?.status) {
        expect(messages.at(-1)?.content).toContain(pageText);
        answerAttempts += 1;
        if (answerAttempts === 1) {
          expect(messages[0]?.content).toContain('Never resolve an ambiguity from convention or outside knowledge');
          expect(messages[0]?.content).toContain('Review every factual claim in the final answer');
          return JSON.stringify({ status: 'answered', answer: 'O observatório abre às nove horas. Normalmente, isso quer dizer nove da manhã.' });
        }
        expect(messages[0]?.content).toContain('never infer morning, afternoon, evening, night, AM, or PM from convention');
        expect(messages.at(-1)?.content).toContain('Resposta anterior rejeitada por precisão temporal sem suporte');
        expect(tab.messages.at(-1)?.text).toMatch(/same evidence|mesma evidência/i);
        if (repairFails) return JSON.stringify({ status: 'answered', answer: 'O observatório abre às nove horas. Normalmente, isso quer dizer nove da manhã.' });
        // Simulate the user selecting another browser tab while the remote
        // answer is in flight. The answer remains bound to this tab's snapshot.
        foregroundTabId = 'another-foreground-tab';
        return JSON.stringify({ status: 'answered', answer: 'O observatório abre às nove horas.' });
      }
      if (options?.schema && !(options.schema as any)?.properties?.status) {
        expect(messages.map(message => message.content).join('\n')).toContain(pageText);
        const objective = messages.filter(message => message.role === 'user').at(-1)?.content ?? '';
        intentAttempts += 1;
        if (intentAttempts === 1) return JSON.stringify({ schema_version: 1, objective,
          deliveries: ['invalid_delivery'], required_context: ['current_page'], clarification: null });
        if (intentAttempts === 2) expect(messages.at(-1)?.content).toContain('did not satisfy the required schema');
        return JSON.stringify({ schema_version: 1, objective, deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
      }
      expect(messages.at(-1)?.content).toContain(pageText);
      return 'O observatório abre às nove horas.';
    });
    const actionRun = vi.fn(); mockExtensions.actionAgent.execute = actionRun;
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('A que horas o observatório abre nesta página?', tabId);
      expect(planWithProvider).toHaveBeenCalledTimes(4);
      expect(planWithProvider.mock.calls.some((call: any[]) => call[3]?.schema?.properties?.kind)).toBe(false);
      const intentMessages = planWithProvider.mock.calls[0][2].map((message: any) => message.content).join('\n');
      expect(intentMessages).toContain(pageText);
      const repairMessages = planWithProvider.mock.calls[1][2].map((message: any) => message.content).join('\n');
      expect(repairMessages).toContain(pageText);
      const answerRepairMessages = planWithProvider.mock.calls[3][2].map((message: any) => message.content).join('\n');
      expect(answerRepairMessages).toContain('Resposta anterior rejeitada por precisão temporal sem suporte');
      expect(manager.attachToTab).toHaveBeenCalledOnce();
      expect(evaluateAgent).toHaveBeenCalledTimes(2);
      expect(actionRun).not.toHaveBeenCalled();
      if (repairFails) {
        expect(result.success, tab.messages.at(-1)?.text).toBe(false);
        expect(tab.messages.at(-1)?.text).toContain('não informa');
        expect(tab.messages.at(-1)?.taskOutcome).not.toBe('completed');
        expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'chat-page-read-phase', phase: 'answer', outcome: 'failed', reason: 'answer_repair_rejected' }));
      } else {
        expect(result.success, tab.messages.at(-1)?.text).toBe(true);
        expect(tab.messages.at(-1)?.text).toContain('O observatório abre às nove horas.');
        expect(tab.messages.at(-1)?.text).not.toContain('Normalmente');
        expect(tab.messages.at(-1)?.text).toContain('Fonte lida: Observatório — https://example.com/article');
        expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'chat-page-answer-repair', reason: 'unsupported_time_of_day', attempt: 1, outcome: 'corrected' }));
      }
      expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'chat-intent-triage', kind: 'browser_task', reason: 'explicit_browser_request', providerCallSkipped: true }));
      expect(appendSessionLog.mock.calls.some(([event]) => event.event === 'chat-intent-assessment-retry' && event.outcome === 'corrected')).toBe(true);
      const phases = appendSessionLog.mock.calls.map(([event]) => event).filter((event: any) => event.event === 'chat-page-read-phase');
      expect(phases.map((event: any) => `${event.phase}:${event.outcome}`)).toEqual([
        'attach:started', 'attach:completed', 'observation:started', 'observation:completed', 'observation:started', 'observation:completed', 'answer:started', repairFails ? 'answer:failed' : 'answer:completed',
      ]);
      expect(phases.filter((event: any) => event.phase === 'observation' && event.outcome === 'started')).toHaveLength(2);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('discards an active-page observation when the document changes during classification', async () => {
    const tabId = createTab('https://example.com/article'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    let reads = 0;
    const manager = {
      attachToTab: vi.fn(async () => ({})), disconnect: vi.fn(async () => undefined),
      getCurrentTabId: vi.fn(() => tabId), getCurrentProfileId: vi.fn(() => profileId),
      evaluateAgent: vi.fn(async () => ({ url: tab.url, title: 'Artigo', text: `Conteúdo ${++reads}`, fields: [],
        width: 1200, height: 800, scrollY: 0, scrollHeight: 800,
        documentStats: { documentId: reads === 1 ? 'document-original' : 'document-replaced', mutationEpoch: 1,
          sourceTextUnits: 10, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false } })),
    };
    mockExtensions.browserManager = manager;
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: any }) => {
      if (options?.schema?.properties?.kind) return '{"kind":"browser_task"}';
      if (options?.schema) return JSON.stringify({ schema_version: 1, objective: messages.at(-1)?.content ?? '',
        deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
      return 'Resposta baseada em documento obsoleto.';
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Resuma esta página.', tabId);
      expect(result.success).toBe(false);
      expect(tab.messages.at(-1)?.text).toContain('documento ativo mudou');
      expect(manager.evaluateAgent).toHaveBeenCalledTimes(2);
      expect(planWithProvider.mock.calls.some(call => !call[3]?.schema)).toBe(false);
    } finally { settingsCache.provider = previousProvider; }
  });

  it.each([
    ['insufficient', JSON.stringify({ status: 'insufficient', answer: 'A evidência não permite responder.' })],
    ['clarification request', JSON.stringify({ status: 'clarification_required', answer: 'Você quer saber o horário local ou o horário de Brasília?' })],
    ['malformed', JSON.stringify({ status: 'answered', answer: '' })],
    ['interaction without visible controls', JSON.stringify({ status: 'interaction_required', answer: '' })],
    ['visual evidence without consent', JSON.stringify({ status: 'visual_required', answer: '' })],
  ])('does not mark a page read completed for %s', async (_case, response) => {
    const tabId = createTab('https://example.com/article'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    let answerAttempts = 0;
    const manager = { attachToTab: vi.fn(async () => ({})), disconnect: vi.fn(async () => undefined),
      evaluateAgent: vi.fn(async () => ({ url: tab.url, title: 'Artigo', text: 'Texto observado.', fields: [], width: 1200, height: 800,
        scrollY: 0, scrollHeight: 800, documentStats: { sourceTextUnits: 16, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false } })),
      getCurrentTabId: () => tabId, getCurrentProfileId: () => profileId };
    mockExtensions.browserManager = manager;
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: any }) => {
      if (options?.schema?.properties?.kind) return JSON.stringify({ kind: 'browser_task' });
      if (options?.schema?.properties?.status) {
        answerAttempts += 1;
        return _case === 'clarification request' && answerAttempts > 1
          ? JSON.stringify({ status: 'answered', answer: 'A página informa o horário local: 9h.' }) : response;
      }
      return JSON.stringify({ schema_version: 1, objective: messages.at(-1)?.content ?? '',
        deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null,
        ...(options?.schema?.properties?.continues_pending_request ? { continues_pending_request: true } : {}) });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Resuma esta página.', tabId);
      expect(planWithProvider, tab.messages.at(-1)?.text).toHaveBeenCalledTimes(2);
      if (_case === 'clarification request') {
        expect(result.success).toBe(true);
        expect(tab.messages.at(-1)?.taskOutcome).toBe('awaiting_clarification');
        expect(tab.messages.at(-1)?.text).toContain('horário local');
        const continuation = await handleChatInput('Horário de Brasília, por favor.', tabId);
        expect(continuation.success).toBe(true);
        expect(tab.messages.at(-1)?.taskOutcome).toBe('completed');
        expect(tab.messages.at(-1)?.text).toContain('A página informa o horário local: 9h.');
        expect(answerAttempts).toBe(2);
        expect(manager.attachToTab).toHaveBeenCalledTimes(2);
      } else {
        expect(result.success).toBe(false);
        expect(tab.messages.at(-1)?.taskOutcome).not.toBe('completed');
      }
      if (_case === 'interaction without visible controls') {
        expect(appendSessionLog).toHaveBeenCalledWith(expect.objectContaining({ event: 'chat-page-read-phase', outcome: 'completed', reason: 'interaction_needed' }));
      }
      if (_case === 'visual evidence without consent') expect(tab.messages.at(-1)?.text).toContain('não está autorizada');
    } finally { settingsCache.provider = previousProvider; }
  });

  it('reports inaccessible page text instead of inventing a page answer', async () => {
    const tabId = createTab('https://example.com/embedded'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    const evaluateAgent = vi.fn(async () => ({
      url: 'https://example.com/embedded', title: 'Conteúdo incorporado', text: '', fields: [],
      width: 1200, height: 800, scrollY: 0, scrollHeight: 800,
      documentStats: { sourceTextUnits: 0, inaccessibleFrames: 1, shadowRoots: 0, possibleVirtualization: false },
    }));
    mockExtensions.browserManager = { attachToTab: vi.fn(async () => ({})), evaluateAgent, disconnect: vi.fn(async () => undefined),
      getCurrentTabId: () => tabId, getCurrentProfileId: () => profileId };
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>) => {
      const objective = messages.at(-1)?.content ?? '';
      return JSON.stringify({ schema_version: 1, objective, deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
    });
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const result = await handleChatInput('Resuma o conteúdo incorporado.', tabId);
      expect(result.success).toBe(false);
      expect(tab.messages.at(-1)?.text).toContain('frames inacessíveis');
      expect(planWithProvider).toHaveBeenCalledOnce();
      expect(evaluateAgent).toHaveBeenCalledTimes(2);
    } finally { settingsCache.provider = previousProvider; }
  });

  it.each(['abort', 'late'] as const)('interrupts a pending page answer on user cancellation without repeating the observation: %s', async behavior => {
    const tabId = createTab('https://example.com/article'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    const evaluateAgent = vi.fn(async () => ({ url: tab.url, title: 'Artigo', text: 'Texto observado.', fields: [], width: 1200, height: 800,
      scrollY: 0, scrollHeight: 800, documentStats: { sourceTextUnits: 16, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false } }));
    mockExtensions.browserManager = { attachToTab: vi.fn(async () => ({})), evaluateAgent, disconnect: vi.fn(async () => undefined),
      getCurrentTabId: () => tabId, getCurrentProfileId: () => profileId };
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: unknown; signal?: AbortSignal }) => {
      if (options?.schema && !(options.schema as any)?.properties?.status) {
        const objective = messages.at(-1)?.content ?? '';
        return JSON.stringify({ schema_version: 1, objective, deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
      }
      return await new Promise<string>((resolve, reject) => {
        options?.signal?.addEventListener('abort', () => behavior === 'late'
          ? resolve(JSON.stringify({ status: 'answered', answer: 'LATE_CANCELLED_ANSWER' }))
          : reject(new Error('provider interrupted')), { once: true });
      });
    });
    const appendSessionLog = vi.fn();
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const pending = handleChatInput('Resuma esta página.', tabId);
      await vi.waitFor(() => expect(planWithProvider).toHaveBeenCalledTimes(2));
      expect(abortCurrentChat(tab.windowId!)).toBe(true);
      expect((await pending).success).toBe(false);
      expect(evaluateAgent).toHaveBeenCalledTimes(2);
      expect(appendSessionLog.mock.calls.map(([event]) => event).some((event: any) => event.event === 'chat-page-read-phase' && event.outcome === 'cancelled')).toBe(true);
      expect(tab.messages.at(-1)?.text).toContain('cancelada');
      expect(tab.messages.some(message => message.text.includes('LATE_CANCELLED_ANSWER'))).toBe(false);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('discards a page answer when its tab changes while the provider is responding', async () => {
    const tabId = createTab('https://example.com/article'); switchToTab(tabId);
    const tab = getBrowserTabs().get(tabId)!;
    if (!windowContextRegistry.getContextForSender(tab.view.webContents)) {
      windowContextRegistry.bindWebContents(tab.view.webContents, { id: 'default01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' });
    }
    const profileId = windowContextRegistry.getContextForSender(tab.view.webContents)?.id;
    const evaluateAgent = vi.fn(async () => ({ url: tab.url, title: 'Artigo', text: 'Texto observado.', fields: [], width: 1200, height: 800,
      scrollY: 0, scrollHeight: 800, documentStats: { sourceTextUnits: 16, inaccessibleFrames: 0, shadowRoots: 0, possibleVirtualization: false } }));
    mockExtensions.browserManager = { attachToTab: vi.fn(async () => ({})), evaluateAgent, disconnect: vi.fn(async () => undefined),
      getCurrentTabId: () => tabId, getCurrentProfileId: () => profileId };
    let releaseAnswer!: (answer: string) => void;
    const planWithProvider = vi.fn(async (_provider: string, _model: string, messages: Array<{ role: string; content: string }>, options?: { schema?: unknown }) => {
      if (options?.schema && !(options.schema as any)?.properties?.status) {
        const objective = messages.at(-1)?.content ?? '';
        return JSON.stringify({ schema_version: 1, objective, deliveries: ['read_current_page'], required_context: ['current_page'], clarification: null });
      }
      return await new Promise<string>(resolve => { releaseAnswer = resolve; });
    });
    const appendSessionLog = vi.fn();
    const sidecar = { status: { state: 'ready', capabilities: ['providers.macro-planning'] }, planWithProvider };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      const pending = handleChatInput('Resuma esta página.', tabId);
      await vi.waitFor(() => expect(planWithProvider).toHaveBeenCalledTimes(2));
      tab.url = 'https://example.com/other';
      releaseAnswer('Resposta velha');
      expect((await pending).success).toBe(false);
      expect(evaluateAgent).toHaveBeenCalledTimes(2);
      expect(tab.messages.at(-1)?.text).toContain('mudou durante a resposta');
      expect(appendSessionLog.mock.calls.map(([event]) => event).some((event: any) => event.event === 'chat-page-read-phase' && event.outcome === 'invalidated')).toBe(true);
    } finally { settingsCache.provider = previousProvider; }
  });

  it('surfaces intent-provider failure without observing or manipulating the page', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const attachToTab = vi.fn(); const analyzePageContent = vi.fn();
    mockExtensions.browserManager = { attachToTab };
    mockExtensions.localModels = { analyzePageContent };
    const planWithProvider = vi.fn(async () => { throw new Error('provider request failed'); });
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] },
      classifyInstruction: vi.fn(async () => 'direct_local_action'), planWithProvider,
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'openai';
    try {
      expect((await handleChatInput('Como posso organizar melhor minhas ideias?', tabId)).success).toBe(false);
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('[operation_failed]');
      expect(planWithProvider).toHaveBeenCalledOnce();
      expect(attachToTab).not.toHaveBeenCalled();
      expect(analyzePageContent).not.toHaveBeenCalled();
    } finally { settingsCache.provider = previousProvider; }
  });

  it('rejects a previously configured embedded provider without loading it', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    const embedded = { setChatOpen: vi.fn(), ensureReady: vi.fn(), chat: vi.fn() };
    mockExtensions.embeddedModels = embedded;
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn() });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'embedded';
    try {
      expect((await handleChatInput('Oi')).success).toBe(false);
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('modelos embarcados estão desativados');
      expect(embedded.ensureReady).not.toHaveBeenCalled(); expect(embedded.chat).not.toHaveBeenCalled();
    } finally { settingsCache.provider = previousProvider; }
  });

  it('explicit cancellation interrupts only its owned terminal protection', async () => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const planWithProvider = vi.fn(async () => { await pending; return 'controlled'; });
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(), ensureReady: vi.fn(), chat: vi.fn() };
    const sidecar = { status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, classifyInstruction: vi.fn(async () => 'direct_chat'), planWithProvider };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const track = agentShutdownBarrier.track.bind(agentShutdownBarrier);
    let lease: ReturnType<typeof track>;
    const spy = vi.spyOn(agentShutdownBarrier, 'track').mockImplementation((cancel, owner) => { lease = track(cancel, owner); return lease; });
    const previous = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      const chat = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(planWithProvider).toHaveBeenCalledOnce());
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
    const planWithProvider = vi.fn(async () => 'Controlled reply');
    const sidecar = { status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider: conversationProvider(classifyInstruction, planWithProvider) };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previous = settingsCache.provider; settingsCache.provider = 'ollama';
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

  it.each(['routing', 'reply'] as const)('discards late direct-chat %s after shutdown cancellation', async stage => {
    const tabId = createTab('https://example.com'); switchToTab(tabId);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const classifyInstruction = vi.fn(async () => { if (stage === 'routing') await pending; return 'direct_chat'; });
    const planWithProvider = vi.fn(async () => { if (stage === 'reply') await pending; return 'LATE_CONTROLLED_RESPONSE'; });
    const embedded = { setChatOpen: vi.fn(), ensureReady: vi.fn(), chat: vi.fn() };
    mockExtensions.embeddedModels = embedded;
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider: conversationProvider(classifyInstruction, planWithProvider),
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog: vi.fn(), getSidecar: () => sidecar as any });
    const previous = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      const chat = handleChatInput('Oi', tabId);
      await vi.waitFor(() => expect(stage === 'reply' ? planWithProvider : classifyInstruction).toHaveBeenCalledOnce());
      const teardown = vi.fn(async () => {}), drain = agentShutdownBarrier.runAfterDrain(teardown);
      expect(teardown).not.toHaveBeenCalled(); release();
      expect((await chat).success).toBe(false); await drain;
      expect(teardown).toHaveBeenCalledOnce();
      if (stage === 'routing') expect(planWithProvider).not.toHaveBeenCalled();
      expect(embedded.ensureReady).not.toHaveBeenCalled(); expect(embedded.chat).not.toHaveBeenCalled();
      expect(getBrowserTabs().get(tabId)!.messages.some(message => message.text.includes('LATE_CONTROLLED_RESPONSE'))).toBe(false);
    } finally { release(); settingsCache.provider = previous; }
  });

  it('cancels external direct-chat text before scoped teardown without starting a local fallback', async () => {
    const tabId=createTab('https://example.com');switchToTab(tabId);const tab=getBrowserTabs().get(tabId)!;let signal:AbortSignal|undefined;
    const ensureReady=vi.fn(async()=>true);mockExtensions.embeddedModels={setChatOpen:vi.fn(),pinActiveTask:vi.fn(),unpinActiveTask:vi.fn(),ensureReady,chat:vi.fn()};
    const planWithProvider=vi.fn((_provider,_model,_messages,options)=>{signal=options.signal;return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true}));});
    const sidecar={status:{state:'ready',capabilities:['agent.intent-routing','providers.macro-planning']},classifyInstruction:vi.fn(async()=> 'direct_chat'),planWithProvider};
    registerChatRuntime({getExtensions:()=>mockExtensions,appendSessionLog:vi.fn(),getSidecar:()=>sidecar as any});
    const previous=settingsCache.provider;settingsCache.provider='ollama';
    try{
      const pending=handleChatInput('Oi',tabId);await vi.waitFor(()=>expect(planWithProvider).toHaveBeenCalledOnce());
      const teardown=vi.fn(async()=>{expect(mockExtensions.isBusy).toBe(false);expect(signal?.aborted).toBe(true);});
      const drain=agentShutdownBarrier.runAfterScopeDrain({profileId:tab.profileId!,partition:tab.partition!},teardown);
      expect((await pending).success).toBe(false);await drain;expect(teardown).toHaveBeenCalledOnce();expect(ensureReady).not.toHaveBeenCalled();expect(mockExtensions.embeddedModels.chat).not.toHaveBeenCalled();
    }finally{settingsCache.provider=previous;}
  });

  it('clears live private inputs before scoped teardown and does not retire another scope', async () => {
    const tabId=createTab('https://example.com');switchToTab(tabId);const tab=getBrowserTabs().get(tabId)!;
    let classify!:(value:string)=>void;const classifyInstruction=vi.fn(()=>new Promise<string>(resolve=>classify=resolve));
    mockExtensions.embeddedModels={setChatOpen:vi.fn(),pinActiveTask:vi.fn(),unpinActiveTask:vi.fn(),ensureReady:vi.fn(async()=>true),chat:vi.fn()};
    const sidecar={status:{state:'ready',capabilities:['agent.intent-routing','providers.macro-planning']},planWithProvider:conversationProvider(classifyInstruction, async () => 'controlled')};
    registerChatRuntime({getExtensions:()=>mockExtensions,appendSessionLog:vi.fn(),getSidecar:()=>sidecar as any});
    const original=AgentPrivateInputs.prototype.clear;let hadValue=false,cleared=false;
    const clear=vi.spyOn(AgentPrivateInputs.prototype,'clear').mockImplementation(function(this:AgentPrivateInputs){hadValue ||= this.hasValues;original.call(this);cleared=!this.hasValues;});
    const previous=settingsCache.provider;settingsCache.provider='ollama';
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
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider: conversationProvider(classifyInstruction, async () => 'controlled'),
    } as any) });
    const previous = settingsCache.provider; settingsCache.provider = 'ollama';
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
    const marker = 'PRIVATE_CHAT_FAILURE_123456'; const failure = new Error(`provider returned HTTP 429 code=rate_limit_exceeded type=rate_limit_error param=messages ${marker}`); failure.name = marker;
    mockExtensions.embeddedModels = { setChatOpen: vi.fn(), pinActiveTask: vi.fn(), unpinActiveTask: vi.fn(),
      ensureReady: vi.fn(async () => true), chat: vi.fn(async () => { throw failure; }) };
    const appendSessionLog = vi.fn();
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => ({
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, classifyInstruction: vi.fn(async () => 'direct_chat'),
      planWithProvider: vi.fn(async () => { throw failure; }),
    } as any) });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      expect((await handleChatInput('Oi')).success).toBe(false);
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('etapa triagem');
      expect(getBrowserTabs().get(tabId)?.messages.at(-1)?.text).toContain('HTTP 429, rate_limit_exceeded');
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
    const planWithProvider = vi.fn(async () => 'Conserve seus dados privados.');
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider: conversationProvider(classifyInstruction, planWithProvider),
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      expect((await handleChatInput(`Minha senha é "${secret}". Como devo protegê-la?`)).success).toBe(true);
      expect(classifyInstruction.mock.calls[0][0]).toContain('[private-input:v1:');
      expect(JSON.stringify([classifyInstruction.mock.calls, planWithProvider.mock.calls, appendSessionLog.mock.calls,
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
    const planWithProvider = vi.fn(async () => `A resposta também repete ${secret}`);
    const sidecar = {
      status: { state: 'ready', capabilities: ['agent.intent-routing', 'providers.macro-planning'] }, planWithProvider: conversationProvider(classifyInstruction, planWithProvider),
    };
    registerChatRuntime({ getExtensions: () => mockExtensions, appendSessionLog, getSidecar: () => sidecar as any });
    const previousProvider = settingsCache.provider; settingsCache.provider = 'ollama';
    try {
      expect((await handleChatInput(`Explique como proteger ${secret}`)).success).toBe(true);
      expect(classifyInstruction.mock.calls[0][0]).toContain('[redacted]');
      expect(classifyInstruction.mock.calls[0][0]).not.toContain('[private-input:');
      expect(JSON.stringify([classifyInstruction.mock.calls, planWithProvider.mock.calls, appendSessionLog.mock.calls, tab.messages])).not.toContain(secret);
      expect(tab.messages.at(-1)?.text).toContain('[redacted]');
    } finally { settingsCache.provider = previousProvider; }
  });

  it('reports provider failure without falling back to an embedded model', async () => {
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
      expect(result.success).toBe(false);
      expect(embeddedModels.ensureReady).not.toHaveBeenCalled();
      expect(embeddedModels.chat).not.toHaveBeenCalled();
      expect(appendSessionLog).not.toHaveBeenCalledWith(expect.objectContaining({ event: 'provider-fallback-local' }));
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
  it('keeps the task renderer available until the last input scope ends', () => {
    const id = createTab('https://example.com');
    const contents = getBrowserTabs().get(id)!.view.webContents;
    contents.getBackgroundThrottling = vi.fn().mockReturnValue(true);
    contents.setBackgroundThrottling = vi.fn();
    const first = beginAgentTabAction(id);
    const second = beginAgentTabAction(id);
    first();
    first();
    expect(contents.setBackgroundThrottling).toHaveBeenCalledTimes(1);
    expect(contents.setBackgroundThrottling).toHaveBeenCalledWith(false);
    second();
    expect(contents.setBackgroundThrottling).toHaveBeenLastCalledWith(true);
    contents.getBackgroundThrottling = vi.fn().mockReturnValue(false);
    beginAgentTabAction(id)();
    expect(contents.setBackgroundThrottling).toHaveBeenCalledTimes(2);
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
  it('does not treat a held browser-chrome key as page input, but retains a held page key', () => {
    const id=createTab('https://example.com');
    const page=getBrowserTabs().get(id)!.view.webContents as any;
    const chrome=mockMainWindow.webContents as any;
    chrome.emit('before-input-event',{preventDefault:vi.fn()},{type:'keyDown',code:'Enter',key:'Enter'});
    expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();
    page.emit('before-input-event',{preventDefault:vi.fn()},{type:'keyDown',code:'KeyA',key:'a'});
    expect(getTabInteractionSnapshot(id).isInteracting).toBe(true);
    page.emit('before-input-event',{preventDefault:vi.fn()},{type:'keyUp',code:'KeyA',key:'a'});
    expect(getTabInteractionSnapshot(id).isInteracting).toBeUndefined();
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
it('keeps the task target and its input guard current while the user browses another tab',async()=>{
  const first=createTab('https://example.com'),second=createTab('https://example.org');switchToTab(first);
  await waitForTabCdpIdle();
  expect(mockCdpCurrentTabId).toBe(first);
  expect(pinTabDebugger(first)).toBe(true);
  const before=getTabInteractionSnapshot(first),end=beginAgentTabAction(first),contents=getBrowserTabs().get(first)!.view.webContents as any;
  const guard=createAgentInputGuard(contents);switchToTab(second);await waitForTabCdpIdle();
  expect(mockCdpCurrentTabId).toBe(first);
  expect(mockCdpAdapter.attachToTab).not.toHaveBeenCalledWith(second,expect.anything());
  expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence);
  expect(()=>guard.before('Input.insertText',{text:'background task input'})).not.toThrow();
  const otherContents=getBrowserTabs().get(second)!.view.webContents as any;
  otherContents.emit('before-input-event',{preventDefault:vi.fn()},{type:'keyDown',key:'x',code:'KeyX'});
  expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence);
  (mockMainWindow.webContents as any).emit('before-mouse-event',{}, {type:'mouseDown',button:'left'});
  expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence);
  switchToTab(first);await waitForTabCdpIdle();expect(getTabInteractionSnapshot(first).sequence).toBe(before.sequence);
  expect(()=>guard.before('Input.insertText',{text:'still current'})).not.toThrow();
  end();await releaseTabDebugger(first);await waitForTabCdpIdle();
  expect(mockCdpCurrentTabId).toBe(first);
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
  it('handles native blur after the view has retired its webContents getter', () => {
    const id = createTab('https://example.com'), view = getBrowserTabs().get(id)!.view as any, contents = view.webContents;
    contents.emit('before-input-event', {}, { type: 'keyDown', code: 'KeyH', key: 'h' });
    const before = getTabInteractionSnapshot(id);
    view.webContents = undefined;
    try {
      expect(() => contents.emit('blur')).not.toThrow();
      expect(getTabInteractionSnapshot(id)).toMatchObject({ sequence: before.sequence + 1, origin: 'unknown', isInteracting: true });
    } finally {
      view.webContents = contents;
      contents.emit('before-input-event', {}, { type: 'keyUp', code: 'KeyH', key: 'h' });
    }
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
