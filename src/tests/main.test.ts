import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * Unit tests for the modularised main-process modules.
 *
 * main.ts itself depends heavily on Electron/CDP/WebSocket, so we test the
 * modules under src/main/* that are testable in isolation:
 *   - settings.ts: coerceSettings + applyAgentSettings (with mocked Electron).
 *   - tabs.ts:     createTab / switchToTab / closeTab lifecycle (mocked
 *                  Electron BrowserWindow + BrowserView).
 */

const {
  mockIsDestroyed,
  mockIsDestroyedWin,
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockBrowserViewCtor,
} = vi.hoisted(() => {
  function createMockWebContents() {
    return {
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(async () => undefined),
      setBounds: vi.fn(),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(),
      on: vi.fn(),
      canGoBack: vi.fn(() => false),
      canGoForward: vi.fn(() => false),
      goBack: vi.fn(),
      goForward: vi.fn(),
      getURL: vi.fn(() => ''),
      reload: vi.fn(),
      openDevTools: vi.fn(),
      closeDevTools: vi.fn(),
      isDevToolsOpened: vi.fn(() => false),
    };
  }

  function createMockBrowserView() {
    return {
      webContents: createMockWebContents(),
      setBounds: vi.fn(),
    };
  }

  const isDestroyed = vi.fn(() => false);
  const isDestroyedWin = vi.fn(() => false);

  return {
    mockIsDestroyed: isDestroyed,
    mockIsDestroyedWin: isDestroyedWin,
    mockMainWindow: {
      webContents: { send: vi.fn() },
      addBrowserView: vi.fn(),
      removeBrowserView: vi.fn(),
      setTopBrowserView: vi.fn(),
      setBrowserView: vi.fn(),
      getBrowserView: vi.fn(() => null),
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: isDestroyedWin,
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
      setUsePlainTextEncryption: vi.fn(),
    },
    mockBrowserViewCtor: vi.fn(() => createMockBrowserView()),
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  BrowserView: mockBrowserViewCtor,
}));

import { coerceSettings, applyAgentSettings, registerSettingsRuntime, getSettingsCache } from '../main/settings';
import {
  createTab,
  switchToTab,
  closeTab,
  getBrowserTabs,
  getActiveTabId,
  registerTabsRuntime,
  setPanelWidth,
  isAuthUrl,
  parseWindowFeatures,
  isPopupRequest,
} from '../main/tabs';

function resetMocks() {
  vi.clearAllMocks();
  mockIsDestroyed.mockReturnValue(false); // fresh BrowserViews are alive
  mockIsDestroyedWin.mockReturnValue(false);
  getBrowserTabs().clear();
  registerTabsRuntime({
    getMainWindow: () => mockMainWindow as any,
    isBusy: () => false,
  });
  registerSettingsRuntime({
    getExtensions: () => null,
    getBridge: () => null,
  });
}

describe('settings.coerceSettings', () => {
  beforeEach(() => {
    resetMocks();
  });

  it('rejects non-object payloads', () => {
    expect(coerceSettings(null)).toBeNull();
    expect(coerceSettings('ollama')).toBeNull();
    expect(coerceSettings(42)).toBeNull();
  });

  it('rejects payloads missing required fields', () => {
    expect(coerceSettings({})).toBeNull();
    expect(coerceSettings({ ollamaUrl: 'http://x', models: {} })).toBeNull();
  });

  it('rejects invalid providers and language', () => {
    const base = {
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'unknown',
    };
    expect(coerceSettings(base)).toBeNull();
    expect(coerceSettings({ ...base, provider: 'ollama', language: 'fr' })).toBeNull();
  });

  it('accepts a valid payload and preserves key fields', () => {
    const result = coerceSettings({
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'm1', perception: 'm2', action: 'm3', planning: 'm4' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
      language: 'pt-BR',
    });
    expect(result).not.toBeNull();
    expect(result!.provider).toBe('ollama');
    expect(result!.language).toBe('pt-BR');
    expect(result!.models.controller).toBe('m1');
    expect(result!.laya).toMatchObject({ mode: 'active', checkpoint: 'laya-english' });
  });

  it('accepts Laya shadow settings and rejects invalid thresholds', () => {
    const base = {
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
    };
    expect(coerceSettings({ ...base, laya: { mode: 'shadow', checkpoint: 'laya-english', thresholds: { preExecution: 0.7 } } })!.laya?.mode).toBe('shadow');
    expect(coerceSettings({ ...base, laya: { mode: 'active', thresholds: { postObservation: 2 } } })).toBeNull();
  });

  it('defaults provider to embedded when useEmbeddedModels is set', () => {
    const result = coerceSettings({
      ollamaUrl: 'http://x',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: false,
      aiControlEnabled: false,
      useEmbeddedModels: true,
    });
    expect(result!.provider).toBe('embedded');
    expect(result!.useEmbeddedModels).toBe(true);
  });
});

describe('settings.applyAgentSettings', () => {
  beforeEach(() => {
    resetMocks();
  });

  it('replaces the cached settings and propagates to local models', () => {
    const localModels = {
      updateModels: vi.fn(),
      updateClient: vi.fn(),
    };
    registerSettingsRuntime({
      getExtensions: () => ({ localModels }) as any,
      getBridge: () => null,
    });

    applyAgentSettings({
      provider: 'ollama',
      ollamaUrl: 'http://localhost:1234',
      models: { controller: 'x', perception: 'y', action: 'z', planning: 'w' },
      simulateHuman: true,
      aiControlEnabled: false,
      language: 'en',
    });

    const cached = getSettingsCache();
    expect(cached.ollamaUrl).toBe('http://localhost:1234');
    expect(localModels.updateModels).toHaveBeenCalledWith({ perception: 'y', planning: 'w' });
  });
});

describe('tabs module', () => {
  beforeEach(() => {
    resetMocks();
  });

  it('createTab adds a tab to the map and returns its id', () => {
    const id = createTab('https://example.com');
    expect(id).not.toBe('');
    expect(getBrowserTabs().has(id)).toBe(true);
    expect(getBrowserTabs().get(id)!.url).toBe('https://example.com');
  });

  it('switchToTab activates a tab and sets the BrowserView', () => {
    const id = createTab('https://example.com');
    switchToTab(id);
    expect(getActiveTabId()).toBe(id);
    expect(mockMainWindow.addBrowserView).toHaveBeenCalledTimes(1);
    expect(mockMainWindow.setTopBrowserView).toHaveBeenCalled();
  });

  it('closeTab removes the tab and closes its webContents', () => {
    const id = createTab('https://example.com');
    closeTab(id);
    expect(getBrowserTabs().has(id)).toBe(false);
    const view = mockBrowserViewCtor.mock.results[0].value;
    expect(mockMainWindow.removeBrowserView).toHaveBeenCalledWith(view);
    expect(view.webContents.close).toHaveBeenCalled();
  });

  it('keeps existing tabs selectable after creating a second tab', () => {
    const firstId = createTab('https://one.example');
    const secondId = createTab('https://two.example');
    switchToTab(secondId);
    switchToTab(firstId);

    expect(getBrowserTabs().size).toBe(2);
    expect(getActiveTabId()).toBe(firstId);
    expect(mockBrowserViewCtor.mock.results[1].value.webContents.close).not.toHaveBeenCalled();
  });

  it('opens target blank links as active tabs without losing the source tab', () => {
    const sourceId = createTab('https://source.example');
    switchToTab(sourceId);
    const sourceView = mockBrowserViewCtor.mock.results[0].value;
    const handler = sourceView.webContents.setWindowOpenHandler.mock.calls[0][0];

    const result = handler({ url: 'https://destination.example' });

    expect(result).toEqual({ action: 'deny' });
    expect(getBrowserTabs().size).toBe(2);
    expect(getActiveTabId()).not.toBe(sourceId);
    switchToTab(sourceId);
    expect(getActiveTabId()).toBe(sourceId);
  });

  it('selects a surviving tab when closing the active tab', () => {
    const firstId = createTab('https://one.example');
    const secondId = createTab('https://two.example');
    switchToTab(firstId);
    closeTab(firstId);

    expect(getActiveTabId()).toBe(secondId);
    expect(mockMainWindow.setTopBrowserView).toHaveBeenLastCalledWith(mockBrowserViewCtor.mock.results[1].value);
  });

  it('updates bounds for all tabs (both active and inactive) when panel width changes', () => {
    const firstId = createTab('https://one.example');
    const secondId = createTab('https://two.example');
    switchToTab(secondId);

    const firstView = getBrowserTabs().get(firstId)!.view;
    const secondView = getBrowserTabs().get(secondId)!.view;

    // Initially window width is 1200, toolbar 124, panel 0
    expect(secondView.setBounds).toHaveBeenCalledWith({
      x: 0,
      y: 124,
      width: 1200,
      height: 676,
    });

    // Open agent panel with width 400
    setPanelWidth(400);

    // Both views (active and inactive) must have bounds adjusted to width = 1200 - 400 = 800
    expect(firstView.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 124,
      width: 800,
      height: 676,
    });
    expect(secondView.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 124,
      width: 800,
      height: 676,
    });
  });

  describe('popup and external authentication window handling', () => {
    it('isAuthUrl identifies major authentication and OAuth providers', () => {
      expect(isAuthUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=123')).toBe(true);
      expect(isAuthUrl('https://login.microsoftonline.com/common/oauth2/v2.0/authorize')).toBe(true);
      expect(isAuthUrl('https://github.com/login/oauth/authorize?client_id=abc')).toBe(true);
      expect(isAuthUrl('https://example.com/oauth/authorize?client_id=xyz&response_type=code')).toBe(true);
      expect(isAuthUrl('https://subdomain.auth0.com/authorize')).toBe(true);

      expect(isAuthUrl('https://example.com')).toBe(false);
      expect(isAuthUrl('https://github.com/facebook/react')).toBe(false);
      expect(isAuthUrl('https://news.ycombinator.com')).toBe(false);
    });

    it('parseWindowFeatures extracts requested width and height', () => {
      expect(parseWindowFeatures('width=500,height=600')).toEqual({ width: 500, height: 600 });
      expect(parseWindowFeatures('innerWidth=450, innerHeight=650, scrollbars=yes')).toEqual({ width: 450, height: 650 });
      expect(parseWindowFeatures('toolbar=no,menubar=no')).toEqual({});
      expect(parseWindowFeatures('')).toEqual({});
      expect(parseWindowFeatures(undefined)).toEqual({});
    });

    it('isPopupRequest detects popups by features, custom frame name, or auth URLs', () => {
      // Features specified -> popup
      expect(isPopupRequest({ url: 'https://example.com', features: 'width=500,height=600' })).toBe(true);
      // Named window -> popup
      expect(isPopupRequest({ url: 'https://example.com', frameName: 'google_login' })).toBe(true);
      // Auth URL -> popup
      expect(isPopupRequest({ url: 'https://accounts.google.com/o/oauth2/auth' })).toBe(true);
      // Standard target="_blank" without features -> not a popup (opens as tab)
      expect(isPopupRequest({ url: 'https://destination.example', frameName: '_blank' })).toBe(false);
      expect(isPopupRequest({ url: 'https://destination.example' })).toBe(false);
    });

    it('allows popup windows with custom options and does not create extra tabs', () => {
      const sourceId = createTab('https://source.example');
      const sourceView = mockBrowserViewCtor.mock.results[0].value;
      const handler = sourceView.webContents.setWindowOpenHandler.mock.calls[0][0];

      const popupResult = handler({
        url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=123',
        features: 'width=500,height=600',
        frameName: 'google_oauth',
        disposition: 'new-window',
      });

      expect(popupResult.action).toBe('allow');
      expect(popupResult.overrideBrowserWindowOptions).toMatchObject({
        width: 500,
        height: 600,
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      });
      // Should not have created a second tab
      expect(getBrowserTabs().size).toBe(1);
    });

    it('cleans up tracked popup windows when the tab is closed', () => {
      const sourceId = createTab('https://source.example');
      const sourceView = mockBrowserViewCtor.mock.results[0].value;
      const tab = getBrowserTabs().get(sourceId)!;

      // Simulate did-create-window
      const mockChildWindow = {
        close: vi.fn(),
        isDestroyed: vi.fn(() => false),
        once: vi.fn(),
        webContents: { setWindowOpenHandler: vi.fn() },
      };

      const didCreateWindowHandler = sourceView.webContents.on.mock.calls.find(
        (call: any[]) => call[0] === 'did-create-window'
      )?.[1];

      expect(didCreateWindowHandler).toBeDefined();
      didCreateWindowHandler(mockChildWindow, { url: 'https://accounts.google.com' });

      expect(tab.popups?.has(mockChildWindow as any)).toBe(true);

      closeTab(sourceId);
      expect(mockChildWindow.close).toHaveBeenCalled();
    });
  });
});
