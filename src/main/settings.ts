import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { app, nativeTheme, safeStorage } from 'electron';
import type { ModelProvider } from '../ai/model_client';
import type { LayaSettings, SettingsState } from '../ui/SettingsPanel';
import { t } from '../i18n/i18n';
import { getAgentDataPolicies } from '../security/agent_data_policy';
import { safeErrorNameForLog } from '../security/log_redaction';
// Type-only import: resolves the circular reference main.ts <-> settings.ts at
// compile time only; no runtime `require('../main')` is emitted.
import type { AgentExtensions } from '../main';

export const DEFAULT_AGENT_SETTINGS: SettingsState = {
  provider: 'ollama',
  ollamaUrl: 'http://localhost:11434',
  models: {
    controller: 'llama3.2',
    perception: 'llama3.2',
    action: 'llama3.2',
    planning: 'llama3.2',
  },
  laya: {
    mode: 'off',
    checkpoint: 'laya-english',
    thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
  },
  simulateHuman: true,
  aiControlEnabled: false,
  apiKey: undefined,
  anthropicApiKey: undefined,
  geminiApiKey: undefined,
  openaiApiKey: undefined,
  aiControlConsentAt: undefined,
  useEmbeddedModels: false,
  allowRemoteScreenshotAnalysis: false,
  language: 'en',
  theme: 'light',
};

// --- Settings runtime (dependency injection) -------------------------------
// Avoids a circular runtime import with main.ts: main.ts registers accessors
// for the pieces of state it owns (extensions) once bootstrap runs.
export interface SettingsRuntime {
  getExtensions: () => AgentExtensions | null;
  onProviderCredentialsChanged?: () => void;
}

let settingsRuntime: SettingsRuntime = {
  getExtensions: () => null,
};

export function registerSettingsRuntime(runtime: SettingsRuntime): void {
  settingsRuntime = runtime;
}

export function getSettingsRuntime(): SettingsRuntime {
  return settingsRuntime;
}

// --- Core settings + model clients --------------------------------------
export let settingsCache: SettingsState = { ...DEFAULT_AGENT_SETTINGS };
let settingsRevision = 0;
let attachmentSettings = { revision: 0, controller: new AbortController() };
export function attachmentConfiguration() {
  return { revision: String(attachmentSettings.revision), signal: attachmentSettings.controller.signal };
}

export function getSettingsCache(): SettingsState {
  return settingsCache;
}

// --- Persistência criptografada de chaves de API (Electron safeStorage) ---

const API_KEY_FIELDS = ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const;
type ApiKeyField = (typeof API_KEY_FIELDS)[number];

export function isProtectedCredentialStorageBackend(platform: string, backend: string): boolean {
  if (platform !== 'linux') return true;
  return ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(backend);
}

export function canPersistApiKeys(platform: string, encryptionAvailable: boolean, backend: string): boolean {
  return encryptionAvailable && isProtectedCredentialStorageBackend(platform, backend);
}

async function hasProtectedCredentialStorage(): Promise<boolean> {
  const platform = process.platform;
  const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable();
  if (!encryptionAvailable) return false;
  if (platform !== 'linux') return true;
  return canPersistApiKeys(platform, true, safeStorage.getSelectedStorageBackend());
}

function apiKeysFilePath(): string {
  if (typeof app?.getPath !== 'function') return path.join(process.cwd(), 'user_data', 'api-keys.json');
  return path.join(app.getPath('userData'), 'api-keys.json');
}

function secureUserDataDirectory(file: string): void {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(directory, 0o700);
}

function writePrivateUserDataFile(destination: string, contents: string): void {
  secureUserDataDirectory(destination);
  const temporary = `${destination}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, contents, { mode: 0o600 });
  if (process.platform !== 'win32') fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, destination);
  if (process.platform !== 'win32') fs.chmodSync(destination, 0o600);
}

/** Migration must not retire the only old copy before the new file is flushed. */
function writeMigratedCredentials(destination: string, contents: string): void {
  secureUserDataDirectory(destination);
  const temporary = `${destination}.${process.pid}.tmp`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(temporary, 'w', 0o600);
    fs.writeFileSync(fd, contents);
    if (process.platform !== 'win32') fs.fchmodSync(fd, 0o600);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(temporary, destination);
    if (process.platform !== 'win32') {
      const directory = fs.openSync(path.dirname(destination), 'r');
      try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(temporary); } catch { /* No temporary file remains. */ }
  }
}

// Ciphertexts que não conseguimos descriptografar nesta sessão (ex.: keyring
// bloqueado). Preservados no arquivo para não destruir chaves recuperáveis
// numa sessão futura.
const unreadableApiKeys: Partial<Record<ApiKeyField, string>> = {};
const clearedApiKeys = new Set<ApiKeyField>();
function parsedClearedApiKeys(value: unknown): ApiKeyField[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(field => !API_KEY_FIELDS.includes(field)) || new Set(value).size !== value.length) {
    throw new ProtectedCredentialStorageError();
  }
  return value as ApiKeyField[];
}
const verifiedApiKeys: Partial<Record<ApiKeyField, { valueHash: string; ciphertext: string; file: string }>> = {};
const keyHash = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Return only fields whose current in-memory value was successfully loaded
 * or saved and whose ciphertext is still present in the same file. */
export function verifiedPersistedApiKeyFields(): ApiKeyField[] {
  try {
    const file = apiKeysFilePath();
    const payload = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    return API_KEY_FIELDS.filter(field => {
      const proof = verifiedApiKeys[field], value = settingsCache[field];
      return Boolean(proof && value && proof.file === file && proof.valueHash === keyHash(value) && payload[field] === proof.ciphertext);
    });
  } catch { return []; }
}
let apiKeysSaveQueue: Promise<void> = Promise.resolve();
let apiKeysLoadInFlight: Promise<boolean> | null = null;
let apiKeysLoadFailed = false;

export class ProtectedCredentialStorageError extends Error {
  constructor() {
    super('Protected provider credential storage is unavailable');
    this.name = 'ProtectedCredentialStorageError';
  }
}

export function saveApiKeys(explicitClears: readonly ApiKeyField[] = []): Promise<void> {
  if (!app || typeof app.isReady !== 'function' || !app.isReady()) return Promise.resolve();
  const persist = async (): Promise<void> => {
    const loaded = apiKeysLoadInFlight ? await apiKeysLoadInFlight : !apiKeysLoadFailed;
    const hasUnreadableCredentials = API_KEY_FIELDS.some((field) => Boolean(unreadableApiKeys[field]));
    if (!loaded && !hasUnreadableCredentials && !await loadApiKeys()) throw new ProtectedCredentialStorageError();
    const values = Object.fromEntries(API_KEY_FIELDS.map((field) => [field, settingsCache[field]])) as Record<ApiKeyField, string | undefined>;
    const nextCleared = new Set(clearedApiKeys);
    for (const field of API_KEY_FIELDS) {
      if (values[field]) nextCleared.delete(field);
      else if (explicitClears.includes(field)) nextCleared.add(field);
    }
    const hasPlaintextCredentials = API_KEY_FIELDS.some((field) => Boolean(values[field]));
    const hasUnreadableValues = API_KEY_FIELDS.some((field) => Boolean(unreadableApiKeys[field]) && !nextCleared.has(field));
    const file = apiKeysFilePath();
    if (!hasPlaintextCredentials && !hasUnreadableValues) {
      if (fs.existsSync(file) || nextCleared.size) writeMigratedCredentials(file, JSON.stringify(nextCleared.size ? { clearedApiKeys: [...nextCleared] } : {}));
      clearedApiKeys.clear(); for (const field of nextCleared) { clearedApiKeys.add(field); delete unreadableApiKeys[field]; }
      for (const field of API_KEY_FIELDS) delete verifiedApiKeys[field];
      return;
    }
    if (!await hasProtectedCredentialStorage()) {
      console.warn('[Main] Armazenamento protegido de credenciais indisponível; chaves de API permanecerão apenas em memória.');
      throw new ProtectedCredentialStorageError();
    }
    const payload: Record<string, string | string[]> = {};
    for (const field of API_KEY_FIELDS) {
      const value = values[field];
      if (value) {
        try {
          payload[field] = (await safeStorage.encryptStringAsync(value)).toString('base64');
        } catch {
          // Availability can change between the probe above and the actual
          // Keychain/OS-store operation. Do not leak the provider key or the
          // platform error through the settings IPC response.
          throw new ProtectedCredentialStorageError();
        }
      } else if (unreadableApiKeys[field] && !nextCleared.has(field)) {
        payload[field] = unreadableApiKeys[field]!;
      }
    }
    if (nextCleared.size) payload.clearedApiKeys = [...nextCleared];
    writeMigratedCredentials(file, JSON.stringify(payload));
    clearedApiKeys.clear(); for (const field of nextCleared) { clearedApiKeys.add(field); delete unreadableApiKeys[field]; }
    for (const field of API_KEY_FIELDS) {
      const value = values[field];
      if (value && payload[field]) {
        verifiedApiKeys[field] = { valueHash: keyHash(value), ciphertext: payload[field] as string, file };
        delete unreadableApiKeys[field];
      } else delete verifiedApiKeys[field];
    }
  };
  apiKeysSaveQueue = apiKeysSaveQueue.then(persist, persist);
  return apiKeysSaveQueue;
}

/** Import only missing credentials; never replace an existing or unreadable key. */
export async function migrateLegacyApiKeys(candidates: Partial<Record<ApiKeyField, string>>, isCurrent: () => boolean): Promise<ApiKeyField[]> {
  let migrated: ApiKeyField[] = [];
  const persist = async () => {
    if (!app?.isReady?.() || !isCurrent() || !await waitForApiKeysLoaded()) return;
    const revision = settingsRevision;
    const file = apiKeysFilePath();
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    const payload: unknown = before === null ? {} : JSON.parse(before);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    const records = payload as Record<string, unknown>;
    const cleared = parsedClearedApiKeys(records.clearedApiKeys);
    const fields = API_KEY_FIELDS.filter(field => typeof candidates[field] === 'string' && candidates[field]!.length > 0 &&
      !settingsCache[field] && !Object.hasOwn(records, field) && !cleared.includes(field) && !unreadableApiKeys[field]);
    if (!fields.length || !await hasProtectedCredentialStorage()) return;
    const encrypted: Partial<Record<ApiKeyField, string>> = {};
    for (const field of fields) {
      const value = candidates[field]!;
      const ciphertext = await safeStorage.encryptStringAsync(value);
      const checked = await safeStorage.decryptStringAsync(ciphertext);
      if (checked.result !== value) return;
      encrypted[field] = ciphertext.toString('base64');
    }
    if (!isCurrent() || revision !== settingsRevision || fields.some(field => Boolean(settingsCache[field]) || Boolean(unreadableApiKeys[field])) ||
      (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null) !== before) return;
    for (const field of fields) records[field] = encrypted[field];
    writeMigratedCredentials(file, JSON.stringify(records));
    for (const field of fields) {
      const value = candidates[field]!;
      settingsCache[field] = value;
      verifiedApiKeys[field] = { valueHash: keyHash(value), ciphertext: encrypted[field]!, file };
    }
    settingsRevision++;
    migrated = fields;
    getAgentDataPolicies().invalidateModelConfiguration();
    settingsRuntime.onProviderCredentialsChanged?.();
  };
  const operation = apiKeysSaveQueue.then(persist, persist);
  apiKeysSaveQueue = operation;
  await operation;
  return migrated;
}

export function loadApiKeys(): Promise<boolean> {
  if (apiKeysLoadInFlight) return apiKeysLoadInFlight;
  const loading = loadApiKeysFromDisk().then((success) => {
    apiKeysLoadFailed = !success;
    return success;
  });
  apiKeysLoadInFlight = loading;
  void loading.finally(() => {
    if (apiKeysLoadInFlight === loading) apiKeysLoadInFlight = null;
  });
  return loading;
}

export async function waitForApiKeysLoaded(): Promise<boolean> {
  return apiKeysLoadInFlight ? await apiKeysLoadInFlight : !apiKeysLoadFailed;
}

async function loadApiKeysFromDisk(): Promise<boolean> {
  for (const field of API_KEY_FIELDS) delete verifiedApiKeys[field];
  try {
    const file = apiKeysFilePath();
    // Avoid touching the OS credential store for profiles that have never
    // persisted provider credentials. On macOS this can otherwise wake the
    // Keychain and display a native access prompt during ordinary startup.
    if (!fs.existsSync(file)) { clearedApiKeys.clear(); return true; }
    const payload = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, any>;
    const cleared = parsedClearedApiKeys(payload.clearedApiKeys);
    if (cleared.some(field => Object.hasOwn(payload, field))) throw new ProtectedCredentialStorageError();
    if (API_KEY_FIELDS.some(field => Boolean(payload[field])) && !await hasProtectedCredentialStorage()) return false;
    clearedApiKeys.clear(); for (const field of cleared) clearedApiKeys.add(field);
    let reencrypted = false;
    let decryptionFailed = false;
    const loaded: Partial<Record<ApiKeyField, string>> = {};
    for (const field of API_KEY_FIELDS) {
      const encrypted = payload[field];
      if (encrypted && !settingsCache[field]) {
        try {
          const decrypted = await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'));
          (settingsCache as Record<ApiKeyField, string | undefined>)[field] = decrypted.result;
          loaded[field] = decrypted.result;
          if (decrypted.shouldReEncrypt) {
            payload[field] = (await safeStorage.encryptStringAsync(decrypted.result)).toString('base64');
            reencrypted = true;
          }
          delete unreadableApiKeys[field];
        } catch (error) {
          console.warn(`[Main] Não foi possível descriptografar ${field}:`, safeErrorNameForLog(error));
          unreadableApiKeys[field] = encrypted;
          decryptionFailed = true;
        }
      }
    }
    if (reencrypted) writeMigratedCredentials(file, JSON.stringify(payload));
    for (const field of API_KEY_FIELDS) {
      const value = loaded[field];
      if (value && payload[field]) verifiedApiKeys[field] = { valueHash: keyHash(value), ciphertext: payload[field], file };
    }
    return !decryptionFailed;
  } catch (error) {
    console.error('[Main] Falha ao carregar chaves de API:', safeErrorNameForLog(error));
    return false;
  }
}

// Settings não-secretos persistidos no main: sem isso, o boot roda com o
// provider default (ollama) até o renderer conectar e mandar os settings
// via IPC — janela em que autoconfig/chat usam o provider errado.
function settingsFilePath(): string {
  if (typeof app?.getPath !== 'function') return path.join(process.cwd(), 'user_data', 'settings.json');
  return path.join(app.getPath('userData'), 'settings.json');
}

export function saveMainSettings(): void {
  if (!app || typeof app.isReady !== 'function' || !app.isReady()) return;
  try {
    const { apiKey, anthropicApiKey, geminiApiKey, openaiApiKey, ...persistable } = settingsCache;
    void apiKey;
    void anthropicApiKey;
    void geminiApiKey;
    void openaiApiKey;
    writePrivateUserDataFile(settingsFilePath(), JSON.stringify(persistable));
  } catch {
    // Disk errors can contain paths or other user data. Propagate a closed
    // error so the caller cannot report successful persistence.
    throw new Error('Settings persistence unavailable');
  }
}

export function loadMainSettings(): void {
  try {
    const file = settingsFilePath();
    secureUserDataDirectory(file);
    if (!fs.existsSync(file)) return;
    const stored = JSON.parse(fs.readFileSync(file, 'utf-8')) as { laya?: { mode?: string }; ollamaUrl?: string };
    const parsed = coerceSettings(stored);
    if (parsed) {
      settingsCache = parsed;
      try {
        if (nativeTheme && typeof nativeTheme === 'object' && 'themeSource' in nativeTheme) {
          nativeTheme.themeSource = settingsCache.theme ?? 'light';
        }
      } catch {
        // Ignore in unit test environments without Electron nativeTheme.
      }
      if (stored.ollamaUrl !== parsed.ollamaUrl) saveMainSettings();
    }
  } catch (error) {
    console.error('[Main] Falha ao carregar settings:', safeErrorNameForLog(error));
  }
}

export async function applyAgentSettings(next: SettingsState, explicitClears: readonly ApiKeyField[] = []): Promise<void> {
  const credentialsChanged = settingsCache.ollamaUrl !== next.ollamaUrl || settingsCache.apiKey !== next.apiKey ||
    settingsCache.anthropicApiKey !== next.anthropicApiKey || settingsCache.geminiApiKey !== next.geminiApiKey ||
    settingsCache.openaiApiKey !== next.openaiApiKey;
  const invalidatesImageExposure = settingsCache.provider !== next.provider ||
    settingsCache.ollamaUrl !== next.ollamaUrl ||
    settingsCache.useEmbeddedModels !== next.useEmbeddedModels ||
    settingsCache.apiKey !== next.apiKey ||
    settingsCache.anthropicApiKey !== next.anthropicApiKey ||
    settingsCache.geminiApiKey !== next.geminiApiKey ||
    settingsCache.openaiApiKey !== next.openaiApiKey ||
    (Object.keys(next.models) as Array<keyof SettingsState['models']>)
      .some(role => settingsCache.models[role] !== next.models[role]);
  settingsRevision++;
  settingsCache = {
    ...next,
    models: { ...next.models },
    laya: {
      ...(next.laya ?? DEFAULT_AGENT_SETTINGS.laya!),
    },
  };
  // Synchronous publication precedes credential persistence and worker restart.
  // Settings are global, so a change in one window invalidates other profiles too.
  if (invalidatesImageExposure) {
    attachmentSettings.controller.abort();
    attachmentSettings = { revision: attachmentSettings.revision + 1, controller: new AbortController() };
    getAgentDataPolicies().invalidateModelConfiguration();
  }
  // Block/cancel old-credential provider requests before any disk await.
  if (credentialsChanged) settingsRuntime.onProviderCredentialsChanged?.();
  await saveApiKeys(explicitClears);
  saveMainSettings();
  try {
    if (nativeTheme && typeof nativeTheme === 'object' && 'themeSource' in nativeTheme) {
      nativeTheme.themeSource = settingsCache.theme ?? 'light';
    }
  } catch {
    // Ignore in unit test environments without Electron nativeTheme.
  }
  settingsRuntime.onProviderCredentialsChanged?.();

  const decisionGate = settingsRuntime.getExtensions()?.decisionGate;
  if (decisionGate && settingsCache.laya) {
    decisionGate.updateOptions({
      mode: settingsCache.laya.mode,
      thresholds: {
        'pre-execution': settingsCache.laya.thresholds.preExecution,
        'post-observation': settingsCache.laya.thresholds.postObservation,
        'loop-recovery': settingsCache.laya.thresholds.loopRecovery,
      },
    });
  }
}

export function coerceSettings(payload: unknown): SettingsState | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const candidate = payload as Partial<SettingsState> & {
    models?: Partial<SettingsState['models']>;
    laya?: Partial<LayaSettings> & { thresholds?: Partial<LayaSettings['thresholds']> };
  };
  if (typeof candidate.ollamaUrl !== 'string') {
    return null;
  }
  const models = candidate.models;
  if (!models) {
    return null;
  }
  const requiredModelKeys: Array<keyof SettingsState['models']> = [
    'controller',
    'perception',
    'action',
    'planning',
  ];
  for (const key of requiredModelKeys) {
    if (typeof models[key] !== 'string') {
      return null;
    }
  }
  if (typeof candidate.simulateHuman !== 'boolean') {
    return null;
  }
  if (typeof candidate.aiControlEnabled !== 'boolean') {
    return null;
  }
  if (
    candidate.apiKey !== undefined &&
    typeof candidate.apiKey !== 'string'
  ) {
    return null;
  }
  if (
    candidate.anthropicApiKey !== undefined &&
    typeof candidate.anthropicApiKey !== 'string'
  ) {
    return null;
  }
  if (
    candidate.geminiApiKey !== undefined &&
    typeof candidate.geminiApiKey !== 'string'
  ) {
    return null;
  }
  if (candidate.openaiApiKey !== undefined && typeof candidate.openaiApiKey !== 'string') return null;
  const provider = candidate.provider;
  if (
    provider !== undefined &&
    provider !== 'ollama' &&
    provider !== 'anthropic' &&
    provider !== 'gemini' &&
    provider !== 'openai' &&
    provider !== 'embedded'
  ) {
    return null;
  }
  if (
    candidate.aiControlConsentAt !== undefined &&
    typeof candidate.aiControlConsentAt !== 'string'
  ) {
    return null;
  }
  if (
    candidate.useEmbeddedModels !== undefined &&
    typeof candidate.useEmbeddedModels !== 'boolean'
  ) {
    return null;
  }
  if (
    candidate.allowRemoteScreenshotAnalysis !== undefined &&
    typeof candidate.allowRemoteScreenshotAnalysis !== 'boolean'
  ) {
    return null;
  }
  const language = candidate.language;
  if (language !== undefined && language !== 'en' && language !== 'pt-BR') {
    return null;
  }
  const theme = candidate.theme;
  if (theme !== undefined && theme !== 'light' && theme !== 'dark' && theme !== 'system') {
    return null;
  }

  const layaInput = candidate.laya;
  const requestedLayaMode = layaInput?.mode ?? DEFAULT_AGENT_SETTINGS.laya!.mode;
  if (requestedLayaMode !== 'off' && requestedLayaMode !== 'shadow' && requestedLayaMode !== 'active') return null;
  const layaMode = requestedLayaMode;
  const layaThresholds: Partial<LayaSettings['thresholds']> = layaInput?.thresholds ?? {};
  const laya = {
    mode: layaMode,
    checkpoint: typeof layaInput?.checkpoint === 'string' && layaInput.checkpoint.trim() ? layaInput.checkpoint.trim() : DEFAULT_AGENT_SETTINGS.laya!.checkpoint,
    thresholds: {
      preExecution: layaThresholds.preExecution ?? DEFAULT_AGENT_SETTINGS.laya!.thresholds.preExecution,
      postObservation: layaThresholds.postObservation ?? DEFAULT_AGENT_SETTINGS.laya!.thresholds.postObservation,
      loopRecovery: layaThresholds.loopRecovery ?? DEFAULT_AGENT_SETTINGS.laya!.thresholds.loopRecovery,
    },
  } satisfies LayaSettings;
  if (Object.values(laya.thresholds).some((value) => typeof value !== 'number' || value < 0 || value > 1)) return null;

  // Compat: settings antigos sem provider usam o toggle useEmbeddedModels.
  const resolvedProvider: ModelProvider =
    provider ?? (candidate.useEmbeddedModels ? 'embedded' : 'ollama');

  // Payloads da UI podem mascarar chaves já salvas; preservar cache nesses casos.
  const resolveKey = (incoming: string | undefined, cached: string | undefined) => {
    const trimmed = incoming?.trim();
    if (trimmed === undefined) return cached;
    return trimmed || undefined;
  };

  const rawUrl = candidate.ollamaUrl.trim();
  const ollamaCloudModelSelected = Object.values(models).some((model) => /-cloud(?:$|[-:.])/i.test(model!));
  // A cloud-tagged Ollama model must use the Cloud API directly. Older saved
  // settings pointed every Ollama model at localhost, so migrate that default
  // while preserving any explicitly configured non-local endpoint.
  const useDirectOllamaCloud = resolvedProvider === 'ollama' && ollamaCloudModelSelected &&
    (!rawUrl || rawUrl === 'http://localhost:11434');
  const normalizedOllamaUrl = useDirectOllamaCloud
    ? 'https://ollama.com'
    : rawUrl || 'http://localhost:11434';

  return {
    provider: resolvedProvider,
    ollamaUrl: normalizedOllamaUrl,
    models: {
      controller: models.controller!,
      perception: models.perception!,
      action: models.action!,
      planning: models.planning!,
    },
    laya,
    simulateHuman: candidate.simulateHuman,
    aiControlEnabled: candidate.aiControlEnabled,
    apiKey: resolveKey(candidate.apiKey, settingsCache.apiKey),
    anthropicApiKey: resolveKey(candidate.anthropicApiKey, settingsCache.anthropicApiKey),
    geminiApiKey: resolveKey(candidate.geminiApiKey, settingsCache.geminiApiKey),
    openaiApiKey: resolveKey(candidate.openaiApiKey, settingsCache.openaiApiKey),
    aiControlConsentAt: candidate.aiControlConsentAt,
    useEmbeddedModels: resolvedProvider === 'embedded',
    allowRemoteScreenshotAnalysis: candidate.allowRemoteScreenshotAnalysis ?? false,
    language: language ?? 'en',
    theme: theme ?? 'light',
  };
}

// Auto-configure models on startup if defaults are missing
export async function configureModelsOnStartup(listModels: () => Promise<string[]>): Promise<void> {
  console.log('[Main] Tentando conectar ao Ollama...');

  try {
    const availableModels = await listModels();

    // Provider pode ter mudado enquanto a listagem estava em andamento;
    // nunca sobrescrever modelos de outro provider com a lista do Ollama.
    if (settingsCache.provider !== 'ollama') {
      return;
    }

    if (availableModels.length === 0) {
      console.warn('[Main] ' + t('main.ollama_connected_no_models', undefined, settingsCache.language as any));
      return;
    }

    console.log(`[Main] ✅ Ollama conectado! Modelos disponíveis: ${availableModels.join(', ')}`);

    const currentModels = settingsCache.models;
    const newModels = { ...currentModels };
    let changed = false;

    for (const role of ['controller', 'perception', 'action', 'planning'] as const) {
      const configuredModel = currentModels[role]?.trim();
      const isDefaultUnmodified = !configuredModel || configuredModel === DEFAULT_AGENT_SETTINGS.models[role];
      if (!isDefaultUnmodified) continue;

      // Resolve exact/tag matches per role; never copy one role's choice over the others.
      const matchingModel = configuredModel && availableModels.find(
        (model) => model === configuredModel || model.startsWith(`${configuredModel}:`) || model.split(':')[0] === configuredModel,
      );
      const selectedModel = matchingModel ?? availableModels[0];
      if (selectedModel && selectedModel !== currentModels[role]) {
        newModels[role] = selectedModel;
        changed = true;
        console.log(`[Main] Modelo ${role} configurado como ${selectedModel}.`);
      }
    }

    if (changed) {
      await applyAgentSettings({ ...settingsCache, models: newModels });
    } else {
      console.log('[Main] Modelos Ollama configurados mantidos por papel.');
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (errorMessage.toLowerCase().includes('rust sidecar')) {
      console.warn('[Main] Descoberta de modelos adiada:', safeErrorNameForLog(err));
      return;
    }
    console.error('[Main] Falha ao conectar com Ollama:', safeErrorNameForLog(err));
    console.error('[Main] Certifique-se de que o Ollama está rodando: ollama serve');
  }
}

// Reflect default settings onto the clients on module load (matches the
// original `applyAgentSettings(settingsCache)` call in main.ts).
void applyAgentSettings(getSettingsCache()).catch(() => {
  console.error('[Main] Não foi possível persistir as configurações iniciais.');
});
