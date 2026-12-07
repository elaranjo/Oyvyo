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

import { coerceSettings, applyAgentSettings, registerSettingsRuntime, getSettingsCache, configureModelsOnStartup, canPersistApiKeys, isProtectedCredentialStorageBackend, loadApiKeys, saveApiKeys, saveMainSettings, loadMainSettings, verifiedPersistedApiKeyFields, migrateLegacyApiKeys, DEFAULT_AGENT_SETTINGS } from '../main/settings';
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
  resetBrowserTabsForTests,} from '../main/tabs';

function resetMocks() {
  vi.clearAllMocks();
  mockIsDestroyed.mockReturnValue(false); // fresh WebContentsViews are alive
  mockIsDestroyedWin.mockReturnValue(false);
  resetBrowserTabsForTests();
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

  it('distinguishes an omitted credential from an explicit empty credential', () => {
    const before = getSettingsCache().openaiApiKey;
    getSettingsCache().openaiApiKey = 'synthetic-current';
    try {
      expect(coerceSettings({ ...DEFAULT_AGENT_SETTINGS, openaiApiKey: undefined })?.openaiApiKey).toBe('synthetic-current');
      expect(coerceSettings({ ...DEFAULT_AGENT_SETTINGS, openaiApiKey: '' })?.openaiApiKey).toBeUndefined();
    } finally { getSettingsCache().openaiApiKey = before; }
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
    expect(result!.laya).toMatchObject({ mode: 'off', checkpoint: 'laya-english' });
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

  it('preserves legacy off/shadow Laya modes and rejects invalid thresholds', () => {
    const base = {
      ollamaUrl: 'http://localhost:11434',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: true,
      aiControlEnabled: false,
      provider: 'ollama',
    };
    expect(coerceSettings({ ...base, laya: { mode: 'shadow', checkpoint: 'laya-english', thresholds: { preExecution: 0.7 } } })!.laya?.mode).toBe('shadow');
    expect(coerceSettings({ ...base, laya: { mode: 'off' } })!.laya?.mode).toBe('off');
    expect(coerceSettings({ ...base, laya: { mode: 'active', thresholds: { postObservation: 2 } } })).toBeNull();
  });

  it('defaults provider to embedded when useEmbeddedModels is set', () => {
    const result = coerceSettings({
      ollamaUrl: 'http://x',
      models: { controller: 'a', perception: 'b', action: 'c', planning: 'd' },
      simulateHuman: false,
      aiControlEnabled: false,
      useEmbeddedModels: true,
      laya: { mode: 'off' },
    });
    expect(result!.provider).toBe('embedded');
    expect(result!.useEmbeddedModels).toBe(true);
    expect(result!.laya?.mode).toBe('off');
  });
});

describe('provider credential storage', () => {
  it('persists explicit deletion and prevents legacy migration from restoring the removed key', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-key-clear-'));
    const file = path.join(directory, 'api-keys.json');
    const prior = getSettingsCache().openaiApiKey;
    mockApp.getPath.mockReturnValue(directory); mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('synthetic-ciphertext'));
    try {
      expect(await loadApiKeys()).toBe(true);
      getSettingsCache().openaiApiKey = 'synthetic-old'; await saveApiKeys();
      getSettingsCache().openaiApiKey = undefined; await saveApiKeys(['openaiApiKey']);
      const deleted = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(deleted).not.toHaveProperty('openaiApiKey'); expect(deleted.clearedApiKeys).toEqual(['openaiApiKey']);
      expect(await loadApiKeys()).toBe(true);
      expect(await migrateLegacyApiKeys({ openaiApiKey: 'synthetic-old' }, () => true)).toEqual([]);
      const staleClear = saveApiKeys(['openaiApiKey']);
      getSettingsCache().openaiApiKey = 'synthetic-new'; await staleClear;
      const replaced = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(replaced).toHaveProperty('openaiApiKey'); expect(replaced).not.toHaveProperty('clearedApiKeys');
    } finally {
      getSettingsCache().openaiApiKey = prior; mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data'); fs.rmSync(directory, { recursive: true, force: true });
    }
  });
  it('preserves an unreadable key if explicit deletion fails and removes it after a successful retry', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-unreadable-clear-'));
    const file = path.join(directory, 'api-keys.json'), oldCiphertext = Buffer.from('unreadable-ciphertext').toString('base64');
    const prior = getSettingsCache().openaiApiKey;
    mockApp.getPath.mockReturnValue(directory); getSettingsCache().openaiApiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ openaiApiKey: oldCiphertext }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    const secret = 'synthetic-cipher-error-secret';
    mockSafeStorage.decryptStringAsync.mockRejectedValue(new Error(`decrypt failed: ${secret}`));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(await loadApiKeys()).toBe(false);
      expect(warning).toHaveBeenCalledWith('[Main] Não foi possível descriptografar openaiApiKey:', 'Error');
      expect(JSON.stringify(warning.mock.calls)).not.toContain(secret);
      const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('disk failure'); });
      try { await expect(saveApiKeys(['openaiApiKey'])).rejects.toThrow(); } finally { rename.mockRestore(); }
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).openaiApiKey).toBe(oldCiphertext);
      await saveApiKeys(['openaiApiKey']);
      const deleted = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(deleted).not.toHaveProperty('openaiApiKey'); expect(deleted.clearedApiKeys).toEqual(['openaiApiKey']);
      expect(await loadApiKeys()).toBe(true);
      expect(await migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true)).toEqual([]);
      getSettingsCache().openaiApiKey = 'synthetic-cleanup';
      mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('synthetic-ciphertext'));
      await saveApiKeys();
    } finally {
      warning.mockRestore();
      getSettingsCache().openaiApiKey = prior; mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data'); fs.rmSync(directory, { recursive: true, force: true });
    }
  });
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
      expect(verifiedPersistedApiKeyFields()).toContain('openaiApiKey');
      getSettingsCache().openaiApiKey = 'unsaved-other-key';
      expect(verifiedPersistedApiKeyFields()).not.toContain('openaiApiKey');
      getSettingsCache().openaiApiKey = 'openai-plaintext-sentinel';
      fs.writeFileSync(file, '{}');
      expect(verifiedPersistedApiKeyFields()).not.toContain('openaiApiKey');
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

  it('keeps unreadable ciphertext recoverable if replacement encryption succeeds but the disk write fails', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-credentials-write-failure-'));
    const file = path.join(directory, 'api-keys.json');
    const oldCiphertext = Buffer.from('old-protected').toString('base64');
    const priorKey = getSettingsCache().openaiApiKey;
    mockApp.getPath.mockReturnValue(directory);
    getSettingsCache().openaiApiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ openaiApiKey: oldCiphertext }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.decryptStringAsync.mockRejectedValue(new Error('locked'));
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('replacement-protected'));
    try {
      expect(await loadApiKeys()).toBe(false);
      getSettingsCache().openaiApiKey = 'synthetic-replacement';
      const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('disk failure'); });
      try { await expect(saveApiKeys()).rejects.toThrow(); } finally { rename.mockRestore(); }
      expect(verifiedPersistedApiKeyFields()).not.toContain('openaiApiKey');
      getSettingsCache().openaiApiKey = undefined;
      await saveApiKeys();
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).openaiApiKey).toBe(oldCiphertext);
      getSettingsCache().openaiApiKey = 'synthetic-cleanup';
      await saveApiKeys();
    } finally {
      getSettingsCache().openaiApiKey = priorKey;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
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
      expect(verifiedPersistedApiKeyFields()).toContain('apiKey');
      fs.writeFileSync(file, '{broken');
      expect(verifiedPersistedApiKeyFields()).toEqual([]);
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

  it('migrates only a missing legacy key after an encrypted round trip and preserves existing ciphertext', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-legacy-key-'));
    const file = path.join(directory, 'api-keys.json');
    const priorOpenai = getSettingsCache().openaiApiKey, priorGemini = getSettingsCache().geminiApiKey;
    mockApp.getPath.mockReturnValue(directory);
    getSettingsCache().openaiApiKey = undefined; getSettingsCache().geminiApiKey = undefined;
    fs.writeFileSync(file, JSON.stringify({ geminiApiKey: 'existing-unreadable-ciphertext' }));
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('synthetic-ciphertext'));
    mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'synthetic-old', shouldReEncrypt: false });
    try {
      expect(await migrateLegacyApiKeys({ openaiApiKey: 'synthetic-old', geminiApiKey: 'synthetic-conflict' }, () => true)).toEqual(['openaiApiKey']);
      expect(getSettingsCache().openaiApiKey).toBe('synthetic-old');
      expect(verifiedPersistedApiKeyFields()).toContain('openaiApiKey');
      const disk = fs.readFileSync(file, 'utf8');
      expect(disk).not.toContain('synthetic-old');
      expect(JSON.parse(disk).geminiApiKey).toBe('existing-unreadable-ciphertext');
    } finally {
      getSettingsCache().openaiApiKey = priorOpenai; getSettingsCache().geminiApiKey = priorGemini;
      mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('cipher'));
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data'); fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('does not import on failed verification, revoked caller, or concurrent settings change', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-legacy-race-'));
    const file = path.join(directory, 'api-keys.json');
    const prior = getSettingsCache().openaiApiKey;
    mockApp.getPath.mockReturnValue(directory); getSettingsCache().openaiApiKey = undefined;
    fs.writeFileSync(file, '{}'); mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('synthetic-ciphertext'));
    mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'wrong-value', shouldReEncrypt: false });
    try {
      expect(await migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true)).toEqual([]);
      expect(fs.readFileSync(file, 'utf8')).toBe('{}');
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'old', shouldReEncrypt: false });
      let authorized = true, release: (() => void) | undefined;
      mockSafeStorage.encryptStringAsync.mockClear();
      mockSafeStorage.encryptStringAsync.mockReturnValueOnce(new Promise(resolve => { release = () => resolve(Buffer.from('synthetic-ciphertext')); }));
      const pending = migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => authorized);
      await vi.waitFor(() => expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalled());
      authorized = false; release!();
      expect(await pending).toEqual([]); expect(fs.readFileSync(file, 'utf8')).toBe('{}');
      release = undefined;
      mockSafeStorage.encryptStringAsync.mockClear();
      mockSafeStorage.encryptStringAsync.mockReturnValueOnce(new Promise(resolve => { release = () => resolve(Buffer.from('synthetic-ciphertext')); }));
      const racing = migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true);
      await vi.waitFor(() => expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalled());
      getSettingsCache().openaiApiKey = 'new-user-key'; release!();
      expect(await racing).toEqual([]); expect(fs.readFileSync(file, 'utf8')).toBe('{}');
      expect(getSettingsCache().openaiApiKey).toBe('new-user-key');
      getSettingsCache().openaiApiKey = undefined;
      const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('disk failure'); });
      try { await expect(migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true)).rejects.toThrow(); } finally { rename.mockRestore(); }
      expect(fs.readFileSync(file, 'utf8')).toBe('{}'); expect(getSettingsCache().openaiApiKey).toBeUndefined();
      const failedSync = vi.spyOn(fs, 'fsyncSync').mockImplementationOnce(() => { throw new Error('file sync failed'); });
      try { await expect(migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true)).rejects.toThrow(); } finally { failedSync.mockRestore(); }
      expect(fs.readFileSync(file, 'utf8')).toBe('{}'); expect(getSettingsCache().openaiApiKey).toBeUndefined();
      if (process.platform !== 'win32') {
        const actualSync = fs.fsyncSync;
        const directorySync = vi.spyOn(fs, 'fsyncSync').mockImplementationOnce(fd => actualSync(fd)).mockImplementationOnce(() => { throw new Error('directory sync failed'); });
        try { await expect(migrateLegacyApiKeys({ openaiApiKey: 'old' }, () => true)).rejects.toThrow(); } finally { directorySync.mockRestore(); }
        expect(JSON.parse(fs.readFileSync(file, 'utf8')).openaiApiKey).toBeTruthy();
        expect(getSettingsCache().openaiApiKey).toBeUndefined();
        expect(verifiedPersistedApiKeyFields()).not.toContain('openaiApiKey');
      }
    } finally {
      getSettingsCache().openaiApiKey = prior; mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('cipher'));
      mockSafeStorage.decryptStringAsync.mockResolvedValue({ result: 'cipher', shouldReEncrypt: false });
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data'); fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('loads an off-mode legacy profile without rewriting its settings', () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-settings-off-'));
    const file = path.join(directory, 'settings.json');
    const original = JSON.stringify({
      ...getSettingsCache(),
      provider: 'embedded',
      useEmbeddedModels: true,
      ollamaUrl: 'http://localhost:11434',
      laya: { mode: 'off' },
      legacySentinel: 'preserve',
    });
    fs.writeFileSync(file, original);
    mockApp.getPath.mockReturnValue(directory);
    try {
      loadMainSettings();
      expect(getSettingsCache().provider).toBe('embedded');
      expect(getSettingsCache().laya?.mode).toBe('off');
      expect(fs.readFileSync(file, 'utf8')).toBe(original);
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

  it('schedules worker credential reconciliation when an explicit removal cannot be persisted', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-clear-worker-'));
    const prior = { ...getSettingsCache(), models: { ...getSettingsCache().models } };
    const changed = vi.fn(); mockApp.getPath.mockReturnValue(directory); mockApp.isReady.mockReturnValue(true);
    registerSettingsRuntime({ getExtensions: () => null, onProviderCredentialsChanged: changed });
    getSettingsCache().openaiApiKey = 'synthetic-old';
    const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('disk failure'); });
    try {
      await expect(applyAgentSettings({ ...getSettingsCache(), openaiApiKey: undefined }, ['openaiApiKey'])).rejects.toThrow();
      expect(getSettingsCache().openaiApiKey).toBeUndefined(); expect(changed).toHaveBeenCalledOnce();
    } finally {
      rename.mockRestore(); Object.assign(getSettingsCache(), prior); mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('notifies the worker before waiting for credential persistence after removal', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-clear-before-write-'));
    const prior = { ...getSettingsCache(), models: { ...getSettingsCache().models } };
    const changed = vi.fn(); mockApp.getPath.mockReturnValue(directory); mockApp.isReady.mockReturnValue(true);
    mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(true);
    getSettingsCache().openaiApiKey = 'synthetic-old'; getSettingsCache().anthropicApiKey = 'synthetic-other';
    let release!: () => void;
    mockSafeStorage.encryptStringAsync.mockReturnValueOnce(new Promise(resolve => { release = () => resolve(Buffer.from('synthetic-ciphertext')); }));
    registerSettingsRuntime({ getExtensions: () => null, onProviderCredentialsChanged: changed });
    try {
      const pending = applyAgentSettings({ ...getSettingsCache(), openaiApiKey: undefined }, ['openaiApiKey']);
      expect(changed).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(mockSafeStorage.encryptStringAsync).toHaveBeenCalled());
      release(); await pending;
    } finally {
      Object.assign(getSettingsCache(), prior); mockSafeStorage.isAsyncEncryptionAvailable.mockResolvedValue(false);
      mockSafeStorage.encryptStringAsync.mockResolvedValue(Buffer.from('cipher'));
      fs.rmSync(directory, { recursive: true, force: true }); await loadApiKeys(); mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
    }
  });

  it('reports a settings write failure without overwriting the previous file or exposing the filesystem error', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-settings-write-failure-'));
    const file = path.join(directory, 'settings.json'), original = '{"synthetic":"original"}';
    fs.writeFileSync(file, original); mockApp.getPath.mockReturnValue(directory); mockApp.isReady.mockReturnValue(true);
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('SYNTHETIC_PRIVATE_PATH'); });
    try {
      const next = { ...DEFAULT_AGENT_SETTINGS, models: { ...DEFAULT_AGENT_SETTINGS.models } };
      await expect(applyAgentSettings(next)).rejects.toThrow('Settings persistence unavailable');
      expect(fs.readFileSync(file, 'utf8')).toBe(original);
    } finally {
      rename.mockRestore(); mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(['off', 'shadow', 'active'] as const)('preserves Laya mode %s when applying settings', async mode => {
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
        mode,
        checkpoint: 'laya-english',
        thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
      },
    });

    const cached = getSettingsCache();
    expect(cached.ollamaUrl).toBe('http://localhost:1234');
    expect(cached.laya?.mode).toBe(mode);
    expect(decisionGate.updateOptions).toHaveBeenCalledWith(expect.objectContaining({ mode }));
  });

  it('persists off through settings save and reload', async () => {
    const directory = fs.mkdtempSync(path.join('/tmp', 'oyvyo-settings-apply-off-'));
    mockApp.getPath.mockReturnValue(directory);
    try {
      await applyAgentSettings({ ...DEFAULT_AGENT_SETTINGS, models: { ...DEFAULT_AGENT_SETTINGS.models },
        laya: { ...DEFAULT_AGENT_SETTINGS.laya!, mode: 'off' } });
      const saved = JSON.parse(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'));
      expect(saved.laya.mode).toBe('off');
      loadMainSettings();
      expect(getSettingsCache().laya?.mode).toBe('off');
    } finally {
      mockApp.getPath.mockReturnValue('/tmp/fake-user-data');
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('defaults an omitted Laya configuration to off', async () => {
    const decisionGate = { updateOptions: vi.fn() };
    registerSettingsRuntime({ getExtensions: () => ({ decisionGate }) as any });
    await applyAgentSettings({ ...DEFAULT_AGENT_SETTINGS, models: { ...DEFAULT_AGENT_SETTINGS.models }, laya: undefined });
    expect(getSettingsCache().laya?.mode).toBe('off');
    expect(decisionGate.updateOptions).toHaveBeenCalledWith(expect.objectContaining({ mode: 'off' }));
  });
});

describe('settings.configureModelsOnStartup', () => {
  beforeEach(() => {
    resetMocks();
    registerSettingsRuntime({ getExtensions: () => null });
  });

  it('does not write a configured endpoint with embedded credentials to startup logs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await applyAgentSettings({ ...getSettingsCache(), ollamaUrl: 'http://user:synthetic-secret@localhost:11434/?token=synthetic-query' });
      await configureModelsOnStartup(async () => []);
      const output = JSON.stringify(log.mock.calls);
      expect(output).not.toContain('synthetic-secret'); expect(output).not.toContain('synthetic-query');
    } finally { log.mockRestore(); }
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
    const privateDetails = 'SYNTHETIC_PRIVATE_SIDECAR_ERROR_9174';
    try {
      await configureModelsOnStartup(async () => {
        throw new Error(`Rust sidecar unavailable: ${privateDetails}`);
      });

      expect(warn).toHaveBeenCalledWith('[Main] Descoberta de modelos adiada:', 'Error');
      expect(JSON.stringify(warn.mock.calls)).not.toContain(privateDetails);
      expect(error).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it('does not write provider error details or endpoint secrets to startup logs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = 'synthetic-startup-token';
    try {
      await applyAgentSettings({ ...getSettingsCache(), ollamaUrl: `http://user:${secret}@localhost:11434/?token=${secret}` });
      await configureModelsOnStartup(async () => { throw new Error(`request failed for http://user:${secret}@localhost:11434/?token=${secret}`); });
      const output = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
      expect(output).not.toContain(secret);
      expect(output).not.toContain('localhost:11434');
      expect(output).toContain('Error');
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
