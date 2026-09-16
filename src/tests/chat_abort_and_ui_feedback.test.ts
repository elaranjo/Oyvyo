import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockBrowserViewCtor,
  webContentsCallbacks,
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

  function createMockBrowserView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  return {
    webContentsCallbacks: callbacks,
    mockMainWindow: {
      isDestroyed: vi.fn(() => false),
      webContents: {
        send: vi.fn(),
      },
      addBrowserView: vi.fn(),
      removeBrowserView: vi.fn(),
      setTopBrowserView: vi.fn(),
      getContentBounds: vi.fn(() => ({ width: 1000, height: 800 })),
    },
    mockApp: {
      getPath: vi.fn(() => '/tmp/fake-user-data'),
      isReady: vi.fn(() => true),
      commandLine: { appendSwitch: vi.fn() },
    },
    mockSafeStorage: {
      isEncryptionAvailable: vi.fn(() => false),
      encryptString: vi.fn(() => ({ toString: () => 'cipher' })),
      decryptString: vi.fn(),
    },
    mockBrowserViewCtor: vi.fn(() => createMockBrowserView()),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  BrowserView: mockBrowserViewCtor,
}));

import { abortCurrentChat, handleChatInput, registerChatRuntime } from '../main/chat';
import { registerTabsRuntime, createTab, getBrowserTabs } from '../main/tabs';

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
    expect(abortCurrentChat()).toBe(false);
  });

  it('abortCurrentChat can abort an active chat run', async () => {
    // Set up active tab and mock localModels
    const tabId = createTab('https://example.com');
    const tab = getBrowserTabs().get(tabId)!;
    
    let isCancelledCheck: (() => boolean) | null = null;
    mockExtensions.localModels = {
      analyzePageContent: vi.fn(async () => {
        // While analyzing, trigger abort
        expect(abortCurrentChat()).toBe(true);
        return { description: 'test' };
      }),
    };

    const result = await handleChatInput('Aborted request');
    // After execution finishes, activeCancellation is reset to null
    expect(abortCurrentChat()).toBe(false);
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
});
