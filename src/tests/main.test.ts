import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Unit tests for the modularised main-process modules.
 *
 * main.ts itself depends heavily on Electron/CDP/WebSocket, so we test the
 * modules under src/main/* that are testable in isolation:
 *   - settings.ts: coerceSettings + applyAgentSettings (with mocked Electron).
 *   - tabs.ts:     createTab / switchToTab / closeTab lifecycle (mocked
 *                  Electron BrowserWindow + WebContentsView).
 */

const {
  mockIsDestroyed,
  mockIsDestroyedWin,
  mockMainWindow,
  mockApp,
  mockSafeStorage,
  mockWebContentsViewCtor,
  mockDefaultSession,
  mockProfileSession,
} = vi.hoisted(() => {
  function createMockWebContents() {
    const listeners = new Map<string, (...args: any[]) => void>();
    return {
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(async () => undefined),
      setBounds: vi.fn(),
      isDestroyed: vi.fn(() => false),
      close: vi.fn(() => listeners.get('destroyed')?.()),
      on: vi.fn((event: string, listener: (...args: any[]) => void) => { listeners.set(event, listener); }),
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

  function createMockWebContentsView() {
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
      contentView: {
        addChildView: vi.fn(),
        removeChildView: vi.fn(),
      },
      getContentBounds: vi.fn(() => ({ x: 0, y: 0, width: 1200, height: 800 })),
      isDestroyed: isDestroyedWin,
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
      setUsePlainTextEncryption: vi.fn(),
    },
    mockWebContentsViewCtor: vi.fn(function MockWebContentsView() { return createMockWebContentsView(); }),
    mockDefaultSession: { protocol: { handle: vi.fn() }, setUserAgent: vi.fn() },
    mockProfileSession: { protocol: { handle: vi.fn() }, setUserAgent: vi.fn() },
  };
});

vi.mock('electron', () => ({
  app: mockApp,
  safeStorage: mockSafeStorage,
  WebContentsView: mockWebContentsViewCtor,
  session: {
    defaultSession: mockDefaultSession,
    fromPartition: vi.fn(() => mockProfileSession),
  },
}));

import { coerceSettings, applyAgentSettings, registerSettingsRuntime, getSettingsCache, configureModelsOnStartup, canPersistApiKeys, isProtectedCredentialStorageBackend, loadApiKeys, saveApiKeys, saveMainSettings } from '../main/settings';
import {
  createTab,
  switchToTab,
  closeTab,
  getBrowserTabs,
  getActiveTabId,
  registerTabsRuntime,
  setPanelWidth,
  isAuthUrl,
  isGoogleAuthUrl,
  parseWindowFeatures,
  isPopupRequest,
} from '../main/tabs';

function resetMocks() {
  vi.clearAllMocks();
  mockIsDestroyed.mockReturnValue(false); // fresh WebContentsViews are alive
  mockIsDestroyedWin.mockReturnValue(false);
  getBrowserTabs().clear();
  registerTabsRuntime({
    getMainWindow: () => mockMainWindow as any,
    isBusy: () => false,
  });
  registerSettingsRuntime({
    getExtensions: () => null,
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
    expect(coerceSettings({ ...base, provider: 'ollama', theme: 'neon' })).toBeNull();
  });

  it('accepts a valid payload and preserves key fields', () => {
    const result = coerceSettings({
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'm1', perception: 'm2', action: 'm3', planning: 'm4' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
      language: 'pt-BR',
      theme: 'dark',
    });
    expect(result).not.toBeNull();
    expect(result!.provider).toBe('ollama');
    expect(result!.language).toBe('pt-BR');
    expect(result!.theme).toBe('dark');
    expect(result!.models.controller).toBe('m1');
    expect(result!.laya).toMatchObject({ mode: 'active', checkpoint: 'laya-english' });
    expect(result!.allowRemoteScreenshotAnalysis).toBe(false);
    expect(coerceSettings({
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'm1', perception: 'm2', action: 'm3', planning: 'm4' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'gemini',
      allowRemoteScreenshotAnalysis: true,
    })?.allowRemoteScreenshotAnalysis).toBe(true);
    expect(coerceSettings({
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'm1', perception: 'm2', action: 'm3', planning: 'm4' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'gemini',
      allowRemoteScreenshotAnalysis: 'yes',
    })).toBeNull();
  });

  it('preserves the explicit Ollama Cloud endpoint instead of rewriting it to localhost', () => {
    const result = coerceSettings({
      ollamaUrl: 'https://ollama.com',
      models: { controller: 'm1', perception: 'm2', action: 'gemma4:31b-cloud', planning: 'm4' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
      apiKey: 'ollama-cloud-key',
    });

    expect(result).toMatchObject({
      ollamaUrl: 'https://ollama.com',
      apiKey: 'ollama-cloud-key',
      models: { action: 'gemma4:31b-cloud' },
    });
  });

  it('routes saved cloud-tagged Ollama models directly to Ollama Cloud when the old localhost default is stored', () => {
    const result = coerceSettings({
      ollamaUrl: 'http://localhost:11434',
      models: {
        controller: 'gemma4:31b-cloud',
        perception: 'gemma4:31b-cloud',
        action: 'gemma4:31b-cloud',
        planning: 'gemma4:31b-cloud',
      },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
    });

    expect(result?.ollamaUrl).toBe('https://ollama.com');
  });

  it('forces Laya active for legacy off/shadow settings and rejects invalid thresholds', () => {
    const base = {
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
    };
    expect(coerceSettings({ ...base, laya: { mode: 'shadow', checkpoint: 'laya-english', thresholds: { preExecution: 0.7 } } })!.laya?.mode).toBe('active');
    expect(coerceSettings({ ...base, laya: { mode: 'off' } })!.laya?.mode).toBe('active');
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

describe('provider credential storage', () => {
  it('rejects plaintext Linux storage and accepts OS keyring backends', () => {
    expect(isProtectedCredentialStorageBackend('linux', 'basic_text')).toBe(false);
    expect(isProtectedCredentialStorageBackend('linux', 'unknown')).toBe(false);
    expect(isProtectedCredentialStorageBackend('linux', 'gnome_libsecret')).toBe(true);
    expect(isProtectedCredentialStorageBackend('linux', 'kwallet6')).toBe(true);
    expect(isProtectedCredentialStorageBackend('darwin', 'basic_text')).toBe(true);
    expect(isProtectedCredentialStorageBackend('win32', 'unknown')).toBe(true);
    expect(canPersistApiKeys('linux', true, 'basic_text')).toBe(false);
    expect(canPersistApiKeys('linux', false, 'gnome_libsecret')).toBe(false);
    expect(canPersistApiKeys('linux', true, 'gnome_libsecret')).toBe(true);
  });

  it('writes only encrypted credentials atomically with restrictive permissions', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-'));
    mockApp.getPath.mockReturnValue(directory);
    const file = path.join(directory, 'api-keys.json');
    const temp = `${file}.${process.pid}.tmp`;
    fs.mkdirSync(directory, { recursive: true });
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret');
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('encrypted-sentinel'));
    const priorKey = getSettingsCache().apiKey;
    const priorOpenaiKey = getSettingsCache().openaiApiKey;
    getSettingsCache().apiKey = 'plaintext-sentinel';
    getSettingsCache().openaiApiKey = 'openai-plaintext-sentinel';
    try {
      await saveApiKeys();
      const serialized = fs.readFileSync(file, 'utf8');
      expect(serialized).toContain(Buffer.from('encrypted-sentinel').toString('base64'));
      expect(serialized).not.toContain('plaintext-sentinel');
      expect(JSON.parse(serialized).openaiApiKey).toBe(Buffer.from('encrypted-sentinel').toString('base64'));
      saveMainSettings();
      expect(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8')).not.toContain('openai-plaintext-sentinel');
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      expect(fs.existsSync(temp)).toBe(false);
    } finally {
      getSettingsCache().apiKey = priorKey;
      getSettingsCache().openaiApiKey = priorOpenaiKey;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('waits for an in-flight credential restore before writing, so startup cannot erase the saved key', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-race-'));
    mockApp.getPath.mockReturnValue(directory);
    const file = path.join(directory, 'api-keys.json');
    const priorKey = getSettingsCache().openaiApiKey;
    getSettingsCache().openaiApiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ openaiApiKey: Buffer.from('existing-ciphertext').toString('base64') }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret');
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('saved-ciphertext'));
    let finishDecrypt!: (value: { result: string; shouldReEncrypt: boolean }) => void;
    mockSafeStorage.decryptStringAsync.mockReturnValue(new Promise((resolve) => { finishDecrypt = resolve; }));

    try {
      const loading = loadApiKeys();
      const saving = saveApiKeys();
      await Promise.resolve();
      expect(fs.readFileSync(file, 'utf8')).toContain(Buffer.from('existing-ciphertext').toString('base64'));
      finishDecrypt({ result: 'restored-openai-key', shouldReEncrypt: false });
      expect(await loading).toBe(true);
      await saving;
      const stored = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
      expect(stored.openaiApiKey).toBe(Buffer.from('saved-ciphertext').toString('base64'));
      expect(fs.readFileSync(file, 'utf8')).not.toContain('restored-openai-key');
    } finally {
      getSettingsCache().openaiApiKey = priorKey;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('preserves ciphertext after Keychain denial and can replace it with a newly entered key', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-denied-'));
    mockApp.getPath.mockReturnValue(directory);
    const file = path.join(directory, 'api-keys.json');
    const oldCiphertext = Buffer.from('keychain-protected-ciphertext').toString('base64');
    const priorKey = getSettingsCache().openaiApiKey;
    getSettingsCache().openaiApiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ openaiApiKey: oldCiphertext }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret');
    mockSafeStorage.decryptStringAsync.mockRejectedValue(new Error('temporarily unavailable'));
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('new-protected-ciphertext'));

    try {
      expect(await loadApiKeys()).toBe(false);
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).openaiApiKey).toBe(oldCiphertext);
      getSettingsCache().openaiApiKey = 'new-synthetic-key';
      await saveApiKeys();
      const stored = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
      expect(stored.openaiApiKey).toBe(Buffer.from('new-protected-ciphertext').toString('base64'));
      expect(fs.readFileSync(file, 'utf8')).not.toContain('new-synthetic-key');
    } finally {
      getSettingsCache().openaiApiKey = priorKey;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('loads legacy safeStorage ciphertext asynchronously and rotates it when requested', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-'));
    mockApp.getPath.mockReturnValue(directory);
    const file = path.join(directory, 'api-keys.json');
    const priorKey = getSettingsCache().apiKey;
    getSettingsCache().apiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ apiKey: Buffer.from('legacy-ciphertext').toString('base64') }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret');
    mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'restored-secret', shouldReEncrypt: true });
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('rotated-ciphertext'));

    try {
      await loadApiKeys();
      expect(getSettingsCache().apiKey).toBe('restored-secret');
      expect(mockSafeStorage.decryptStringAsync).toHaveBeenCalledWith(Buffer.from('legacy-ciphertext'));
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).apiKey).toBe(Buffer.from('rotated-ciphertext').toString('base64'));
    } finally {
      getSettingsCache().apiKey = priorKey;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.getSelectedStorageBackend.mockReturnValue('basic_text');
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('does not query the OS credential store when no provider credential file exists', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-empty-'));
    mockApp.getPath.mockReturnValue(directory);
    mockSafeStorage.isAsyncEncryptionAvailable.mockClear();
    mockSafeStorage.getSelectedStorageBackend.mockClear();

    try {
      await loadApiKeys();
      expect(mockSafeStorage.isAsyncEncryptionAvailable).not.toHaveBeenCalled();
      expect(mockSafeStorage.getSelectedStorageBackend).not.toHaveBeenCalled();
    } finally {
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('stores non-secret settings in a private user-data directory and file', () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-settings-'));
    fs.chmodSync(directory, 0o777);
    mockApp.getPath.mockReturnValue(directory);
    mockApp.isReady.mockReturnValue(true);
    const file = path.join(directory, 'settings.json');
    try {
      saveMainSettings();
      expect(fs.statSync(directory).mode & 0o777).toBe(0o700);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      expect(fs.existsSync(`${file}.${process.pid}.tmp`)).toBe(false);
    } finally {
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('settings.applyAgentSettings', () => {
  beforeEach(() => {
    resetMocks();
  });

  it('replaces provider settings without initializing or updating Node model clients', async () => {
    const decisionGate = { updateOptions: vi.fn() };
    registerSettingsRuntime({
      getExtensions: () => ({ decisionGate }) as any,
    });

    await applyAgentSettings({
      provider: 'ollama',
      ollamaUrl: 'http://localhost:1234',
      models: { controller: 'x', perception: 'y', action: 'z', planning: 'w' },
      simulateHuman: true,
      aiControlEnabled: false,
      language: 'en',
      laya: {
        mode: 'shadow',
        checkpoint: 'laya-english',
        thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
      },
    });

    const cached = getSettingsCache();
    expect(cached.ollamaUrl).toBe('http://localhost:1234');
    expect(cached.laya?.mode).toBe('active');
    expect(decisionGate.updateOptions).toHaveBeenCalledWith(expect.objectContaining({ mode: 'active' }));
  });
});

describe('settings.configureModelsOnStartup', () => {
  beforeEach(() => {
    resetMocks();
    registerSettingsRuntime({ getExtensions: () => null });
  });

  it('resolves Ollama defaults per role and preserves custom or cloud selections', async () => {
    await applyAgentSettings({
      provider: 'ollama',
      ollamaUrl: 'http://localhost:11434',
      models: {
        controller: 'llama3.2',
        perception: 'gemma4:31b-cloud',
        action: 'mistral:7b-custom',
        planning: 'deepseek-r1:remote',
      },
      simulateHuman: true,
      aiControlEnabled: false,
      language: 'en',
    });

    await configureModelsOnStartup(async () => ['llama3.2:latest', 'mistral:7b']);

    expect(getSettingsCache().models).toEqual({
      controller: 'llama3.2:latest',
      perception: 'gemma4:31b-cloud',
      action: 'mistral:7b-custom',
      planning: 'deepseek-r1:remote',
    });
  });

  it('reports sidecar unavailability as deferred model discovery, not an Ollama connection failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await configureModelsOnStartup(async () => {
        throw new Error('Rust sidecar does not provide provider adapters');
      });

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Descoberta de modelos adiada'));
      expect(error).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });
});

describe('tabs module', () => {
  beforeEach(() => {
    resetMocks();
  });

  it('keeps the native browser identity when opening a Google sign-in tab', () => {
    createTab('https://accounts.google.com/');
    expect(mockDefaultSession.setUserAgent).not.toHaveBeenCalled();
    expect(mockProfileSession.setUserAgent).not.toHaveBeenCalled();
  });

  it('createTab adds a tab to the map and returns its id', () => {
    const id = createTab('https://example.com');
    expect(id).not.toBe('');
    expect(getBrowserTabs().has(id)).toBe(true);
    expect(getBrowserTabs().get(id)!.url).toBe('https://example.com/');
  });

  it('switchToTab activates a tab and raises its WebContentsView', () => {
    const id = createTab('https://example.com');
    switchToTab(id);
    expect(getActiveTabId()).toBe(id);
    expect(mockMainWindow.contentView.addChildView).toHaveBeenCalledTimes(2);
    expect(mockMainWindow.contentView.addChildView).toHaveBeenLastCalledWith(mockWebContentsViewCtor.mock.results[0].value);
  });

  it('closeTab removes the tab and closes its webContents', () => {
    const id = createTab('https://example.com');
    closeTab(id);
    expect(getBrowserTabs().has(id)).toBe(false);
    const view = mockWebContentsViewCtor.mock.results[0].value;
    expect(mockMainWindow.contentView.removeChildView).toHaveBeenCalledWith(view);
    expect(view.webContents.close).toHaveBeenCalled();
  });

  it('keeps existing tabs selectable after creating a second tab', () => {
    const firstId = createTab('https://one.example');
    const secondId = createTab('https://two.example');
    switchToTab(secondId);
    switchToTab(firstId);

    expect(getBrowserTabs().size).toBe(2);
    expect(getActiveTabId()).toBe(firstId);
    expect(mockWebContentsViewCtor.mock.results[1].value.webContents.close).not.toHaveBeenCalled();
  });

  it('opens target blank links as active tabs without losing the source tab', () => {
    const sourceId = createTab('https://source.example');
    switchToTab(sourceId);
    const sourceView = mockWebContentsViewCtor.mock.results[0].value;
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
    expect(mockMainWindow.contentView.addChildView).toHaveBeenLastCalledWith(mockWebContentsViewCtor.mock.results[1].value);
  });

  it('applies the configured last-tab policy only after the close commits', () => {
    const onlyTab = createTab('https://last.example');
    switchToTab(onlyTab);
    expect(closeTab(onlyTab, { applyLastTabPolicy: true })).toBe(true);
    expect(getBrowserTabs().size).toBe(1);
    expect(getActiveTabId()).not.toBe(onlyTab);
    expect(getBrowserTabs().get(getActiveTabId()!)?.url).toBe('oyvyo://newtab');
  });

  it('keeps native views detached until the owning renderer reports canvas bounds', () => {
    const firstId = createTab('https://one.example');
    const secondId = createTab('https://two.example');
    switchToTab(secondId);

    const firstView = getBrowserTabs().get(firstId)!.view;
    const secondView = getBrowserTabs().get(secondId)!.view;

    // A window-sized fallback could cover shell UI because native child views paint above it.
    expect(secondView.setBounds).toHaveBeenCalledWith({
      x: 0,
      y: 124,
      width: 0,
      height: 0,
    });

    // Changing panel width cannot restore a guessed full-window rectangle.
    setPanelWidth(400);

    // Both active and inactive views stay detached until renderer canvas geometry arrives.
    expect(firstView.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 124,
      width: 0,
      height: 0,
    });
    expect(secondView.setBounds).toHaveBeenLastCalledWith({
      x: 0,
      y: 124,
      width: 0,
      height: 0,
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

    it('identifies Google authentication endpoints that must use a full tab', () => {
      expect(isGoogleAuthUrl('https://accounts.google.com/v3/signin/identifier')).toBe(true);
      expect(isGoogleAuthUrl('https://sub.accounts.google.com/o/oauth2/v2/auth')).toBe(true);
      expect(isGoogleAuthUrl('https://workspace.google.com/intl/en-US/gmail/')).toBe(false);
      expect(isGoogleAuthUrl('https://accounts.example.com/login')).toBe(false);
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

    it('allows non-Google popup windows with custom options and does not create extra tabs', () => {
      createTab('https://source.example');
      const sourceView = mockWebContentsViewCtor.mock.results[0].value;
      const handler = sourceView.webContents.setWindowOpenHandler.mock.calls[0][0];

      const popupResult = handler({
        url: 'https://login.example.com/oauth/authorize?client_id=123',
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

    it('opens Google authentication in a full browser tab instead of an embedded popup', () => {
      const sourceId = createTab('https://workspace.google.com/intl/en-US/gmail/');
      const sourceView = mockWebContentsViewCtor.mock.results[0].value;
      const handler = sourceView.webContents.setWindowOpenHandler.mock.calls[0][0];

      const result = handler({
        url: 'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fmail.google.com',
        features: 'width=500,height=600',
        frameName: 'google_oauth',
        disposition: 'new-window',
      });

      expect(result).toEqual({ action: 'deny' });
      expect(getBrowserTabs().size).toBe(2);
      expect(getActiveTabId()).not.toBe(sourceId);
      expect(getBrowserTabs().get(getActiveTabId()!)?.url).toContain('accounts.google.com');
    });

    it('cleans up tracked popup windows when the tab is closed', () => {
      const sourceId = createTab('https://source.example');
      const sourceView = mockWebContentsViewCtor.mock.results[0].value;
      const tab = getBrowserTabs().get(sourceId)!;

      // Simulate did-create-window
      const mockChildWindow = {
        close: vi.fn(),
        isDestroyed: vi.fn(() => false),
        once: vi.fn(),
        webContents: { setWindowOpenHandler: vi.fn(), on: vi.fn() },
      };

      const didCreateWindowHandler = sourceView.webContents.on.mock.calls.find(
        (call: any[]) => call[0] === 'did-create-window'
      )?.[1];

      expect(didCreateWindowHandler).toBeDefined();
      didCreateWindowHandler(mockChildWindow, { url: 'https://accounts.google.com' });

      expect(tab.popups?.has(mockChildWindow as any)).toBe(true);

      const willNavigateHandler = mockChildWindow.webContents.on.mock.calls.find(
        (call: any[]) => call[0] === 'will-navigate',
      )?.[1];
      expect(willNavigateHandler).toBeDefined();
      const navigationEvent = { preventDefault: vi.fn() };
      willNavigateHandler(navigationEvent, 'https://accounts.google.com/v3/signin/identifier');
      expect(navigationEvent.preventDefault).toHaveBeenCalled();
      expect(mockChildWindow.close).toHaveBeenCalled();
      expect(getBrowserTabs().size).toBe(2);

      closeTab(sourceId);
      expect(mockChildWindow.close).toHaveBeenCalled();
    });
  });
});
