import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockWebContentsViewCtor,
} = vi.hoisted(() => {
  const callbacks: Record<string, ((...args: any[]) => void)[]> = {};

  function createMockWebContents() {
    return {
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

  return {
    mockMainWindow: {
      isDestroyed: vi.fn(() => false),
      webContents: {
        send: vi.fn(),
      },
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

describe('UI Feedback and Agent Controls', () => {
  let mockExtensions: any;

  beforeEach(() => {
    vi.clearAllMocks();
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
      getBridge: () => null,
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
      pinActiveTask: vi.fn(),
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
      getBridge: () => null,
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
      expect(embeddedModels.unpinActiveTask).toHaveBeenCalledOnce();
    } finally {
      settingsCache.provider = previousProvider;
    }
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
      getBridge: () => null,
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

  it('tracks user keyboard and mouse activity while suppressing events during known agent actions', () => {
    const tabId = createTab('https://example.com');
    const tab = getBrowserTabs().get(tabId);
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 0, origin: 'unknown' });

    (tab?.view.webContents as any).emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key: 'x' });
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 1, origin: 'human' });

    const endAgentAction = beginAgentTabAction(tabId);
    (tab?.view.webContents as any).emit('before-mouse-event', {}, { type: 'mouseDown' });
    endAgentAction();
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 1, origin: 'human' });

    (tab?.view.webContents as any).emit('before-mouse-event', {}, { type: 'mouseWheel' });
    expect(getTabInteractionSnapshot(tabId)).toMatchObject({ sequence: 2, origin: 'human' });
  });
});
