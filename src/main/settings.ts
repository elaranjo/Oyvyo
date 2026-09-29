import fs from 'fs';
import path from 'path';
import { app, safeStorage } from 'electron';
import { OllamaClient } from '../ai/ollama_client';
import type { AnthropicClient } from '../ai/anthropic_client';
import type { GeminiClient } from '../ai/gemini_client';
import type { ModelClient, ModelProvider } from '../ai/model_client';
import type { LayaSettings, SettingsState } from '../ui/SettingsPanel';
import { t } from '../i18n/i18n';
// Type-only import: resolves the circular reference main.ts <-> settings.ts at
// compile time only; no runtime `require('../main')` is emitted.
import type { AgentExtensions } from '../main';
import type { WebSocketBridge } from '../ai/websocket_bridge';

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
    mode: 'active',
    checkpoint: 'laya-english',
    thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
  },
  simulateHuman: true,
  aiControlEnabled: false,
  apiKey: undefined,
  anthropicApiKey: undefined,
  geminiApiKey: undefined,
  aiControlConsentAt: undefined,
  useEmbeddedModels: false,
  language: 'en',
};

// --- Settings runtime (dependency injection) -------------------------------
// Avoids a circular runtime import with main.ts: main.ts registers accessors
// for the pieces of state it owns (extensions, bridge) once bootstrap runs.
export interface SettingsRuntime {
  getExtensions: () => AgentExtensions | null;
  getBridge: () => WebSocketBridge | null;
}

let settingsRuntime: SettingsRuntime = {
  getExtensions: () => null,
  getBridge: () => null,
};

export function registerSettingsRuntime(runtime: SettingsRuntime): void {
  settingsRuntime = runtime;
}

export function getSettingsRuntime(): SettingsRuntime {
  return settingsRuntime;
}

// --- Core settings + model clients --------------------------------------
export let settingsCache: SettingsState = { ...DEFAULT_AGENT_SETTINGS };

export function getSettingsCache(): SettingsState {
  return settingsCache;
}

export const ollamaClient = new OllamaClient({
  baseUrl: settingsCache.ollamaUrl,
  defaultModel: settingsCache.models.controller,
  apiKey: settingsCache.apiKey,
});

export function getOllamaClient(): OllamaClient {
  return ollamaClient;
}

let anthropicClient: AnthropicClient | null = null;
let geminiClient: GeminiClient | null = null;

export function getAnthropicClient(): AnthropicClient | null {
  return anthropicClient;
}

export function getGeminiClient(): GeminiClient | null {
  return geminiClient;
}

export function refreshApiClients(): void {
  ollamaClient.updateDefaults({
    baseUrl: settingsCache.ollamaUrl,
    defaultModel: settingsCache.models.controller,
    apiKey: settingsCache.apiKey,
  });

  if (settingsCache.anthropicApiKey) {
    if (anthropicClient) {
      anthropicClient.updateDefaults({
        apiKey: settingsCache.anthropicApiKey,
        defaultModel: settingsCache.models.controller,
      });
    } else {
      const { AnthropicClient: LazyAnthropicClient } =
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require('../ai/anthropic_client') as typeof import('../ai/anthropic_client');
      anthropicClient = new LazyAnthropicClient({
        apiKey: settingsCache.anthropicApiKey,
        defaultModel: settingsCache.models.controller,
      });
    }
  } else {
    anthropicClient = null;
  }

  if (settingsCache.geminiApiKey) {
    if (geminiClient) {
      geminiClient.updateDefaults({
        apiKey: settingsCache.geminiApiKey,
        defaultModel: settingsCache.models.controller,
      });
    } else {
      const { GeminiClient: LazyGeminiClient } =
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require('../ai/gemini_client') as typeof import('../ai/gemini_client');
      geminiClient = new LazyGeminiClient({
        apiKey: settingsCache.geminiApiKey,
        defaultModel: settingsCache.models.controller,
      });
    }
  } else {
    geminiClient = null;
  }
}

/**
 * Client ativo segundo settings.provider. Nunca devolve lista de modelos
 * hard-coded — modelos vêm sempre de listModels() do próprio provider.
 */
export function getActiveModelClient(): ModelClient | null {
  switch (settingsCache.provider) {
    case 'anthropic':
      return anthropicClient;
    case 'gemini':
      return geminiClient;
    case 'embedded':
      return settingsRuntime.getExtensions()?.embeddedModels ?? null;
    case 'ollama':
    default:
      return ollamaClient;
  }
}

/**
 * Retorna o client de um provider específico (para IPC provider-list-models).
 */
export function getClientForProvider(provider: ModelProvider): ModelClient | null {
  switch (provider) {
    case 'anthropic':
      return anthropicClient;
    case 'gemini':
      return geminiClient;
    case 'embedded':
      return settingsRuntime.getExtensions()?.embeddedModels ?? null;
    case 'ollama':
    default:
      return ollamaClient;
  }
}

// --- Persistência criptografada de chaves de API (Electron safeStorage) ---

const API_KEY_FIELDS = ['apiKey', 'anthropicApiKey', 'geminiApiKey'] as const;
type ApiKeyField = (typeof API_KEY_FIELDS)[number];

function apiKeysFilePath(): string {
  if (typeof app?.getPath !== 'function') return path.join(process.cwd(), 'user_data', 'api-keys.json');
  return path.join(app.getPath('userData'), 'api-keys.json');
}

// Ciphertexts que não conseguimos descriptografar nesta sessão (ex.: keyring
// bloqueado). Preservados no arquivo para não destruir chaves recuperáveis
// numa sessão futura.
let unreadableApiKeys: Partial<Record<ApiKeyField, string>> = {};

export function saveApiKeys(): void {
  if (!app || typeof app.isReady !== 'function' || !app.isReady()) return;
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[Main] safeStorage indisponível; chaves de API não serão persistidas em disco.');
    return;
  }
  try {
    const payload: Record<string, string> = {};
    for (const field of API_KEY_FIELDS) {
      const value = settingsCache[field];
      if (value) {
        payload[field] = safeStorage.encryptString(value).toString('base64');
        delete unreadableApiKeys[field];
      } else if (unreadableApiKeys[field]) {
        payload[field] = unreadableApiKeys[field]!;
      }
    }
    fs.writeFileSync(apiKeysFilePath(), JSON.stringify(payload), { mode: 0o600 });
  } catch (error) {
    console.error('[Main] Falha ao salvar chaves de API:', error);
  }
}

export function loadApiKeys(): void {
  if (!safeStorage.isEncryptionAvailable()) return;
  try {
    const file = apiKeysFilePath();
    if (!fs.existsSync(file)) return;
    const payload = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, string>;
    for (const field of API_KEY_FIELDS) {
      const encrypted = payload[field];
      if (encrypted && !settingsCache[field]) {
        try {
          (settingsCache as Record<ApiKeyField, string | undefined>)[field] =
            safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
        } catch (error) {
          console.warn(`[Main] Não foi possível descriptografar ${field}:`, error);
          unreadableApiKeys[field] = encrypted;
        }
      }
    }
    refreshApiClients();
    ollamaClient.updateDefaults({ apiKey: settingsCache.apiKey });
  } catch (error) {
    console.error('[Main] Falha ao carregar chaves de API:', error);
  }
}

// Settings não-secretos persistidos no main: sem isso, o boot roda com o
// provider default (ollama) até o renderer conectar e mandar os settings
// via WebSocket — janela em que autoconfig/chat usam o provider errado.
function settingsFilePath(): string {
  if (typeof app?.getPath !== 'function') return path.join(process.cwd(), 'user_data', 'settings.json');
  return path.join(app.getPath('userData'), 'settings.json');
}

export function saveMainSettings(): void {
  if (!app || typeof app.isReady !== 'function' || !app.isReady()) return;
  try {
    const { apiKey, anthropicApiKey, geminiApiKey, ...persistable } = settingsCache;
    void apiKey;
    void anthropicApiKey;
    void geminiApiKey;
    fs.writeFileSync(settingsFilePath(), JSON.stringify(persistable));
  } catch (error) {
    console.error('[Main] Falha ao salvar settings:', error);
  }
}

export function loadMainSettings(): void {
  try {
    const file = settingsFilePath();
    if (!fs.existsSync(file)) return;
    const parsed = coerceSettings(JSON.parse(fs.readFileSync(file, 'utf-8')));
    if (parsed) {
      settingsCache = parsed;
      if (settingsCache.laya && settingsCache.laya.mode === 'off') {
        settingsCache.laya.mode = 'active';
        saveMainSettings();
      }
      refreshApiClients();
    }
  } catch (error) {
    console.error('[Main] Falha ao carregar settings:', error);
  }
}

export function applyAgentSettings(next: SettingsState): void {
  settingsCache = {
    ...next,
    models: { ...next.models },
  };
  ollamaClient.updateDefaults({
    baseUrl: settingsCache.ollamaUrl,
    defaultModel: settingsCache.models.controller,
    apiKey: settingsCache.apiKey,
  });
  refreshApiClients();
  saveApiKeys();
  saveMainSettings();

  const localModels = settingsRuntime.getExtensions()?.localModels;
  if (localModels) {
    localModels.updateModels({
      perception: settingsCache.models.perception,
      planning: settingsCache.models.planning,
    });
    const activeClient = getActiveModelClient();
    if (activeClient) {
      localModels.updateClient(activeClient);
    }
  }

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
  const provider = candidate.provider;
  if (
    provider !== undefined &&
    provider !== 'ollama' &&
    provider !== 'anthropic' &&
    provider !== 'gemini' &&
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
  const language = candidate.language;
  if (language !== undefined && language !== 'en' && language !== 'pt-BR') {
    return null;
  }

  const layaInput = candidate.laya;
  const layaMode = layaInput?.mode === 'off' ? 'active' : (layaInput?.mode ?? DEFAULT_AGENT_SETTINGS.laya!.mode);
  if (layaMode !== 'off' && layaMode !== 'shadow' && layaMode !== 'active') return null;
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
  const normalizedOllamaUrl =
    (!rawUrl || rawUrl === 'https://ollama.com') ? 'http://localhost:11434' : rawUrl;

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
    aiControlConsentAt: candidate.aiControlConsentAt,
    useEmbeddedModels: resolvedProvider === 'embedded',
    language: language ?? 'en',
  };
}

export function broadcastSettings(): void {
  const bridge = settingsRuntime.getBridge();
  if (bridge) {
    // Nunca transmitir chaves de API pelo WebSocket; clientes só precisam
    // saber SE há chave configurada.
    const { apiKey, anthropicApiKey, geminiApiKey, ...rest } = settingsCache;
    const sanitised = {
      ...rest,
      hasOllamaKey: Boolean(apiKey),
      hasAnthropicKey: Boolean(anthropicApiKey),
      hasGeminiKey: Boolean(geminiApiKey),
    };
    bridge.broadcast({ type: 'settings', data: sanitised });
  }
}

// Auto-configure models on startup if defaults are missing
export async function configureModelsOnStartup(client: OllamaClient): Promise<void> {
  console.log(`[Main] Tentando conectar ao Ollama em ${settingsCache.ollamaUrl}...`);

  try {
    const availableModels = await client.listModels();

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
    const configuredModel = currentModels.controller;

    // Resolve matching model (exact match or tag match, e.g. "llama3.2" matching "llama3.2:latest")
    const matchingModel = availableModels.find(
      (m) => m === configuredModel || m.startsWith(configuredModel + ':') || m.split(':')[0] === configuredModel
    );

    const isDefaultUnmodified = configuredModel === DEFAULT_AGENT_SETTINGS.models.controller || !configuredModel;

    if (matchingModel && matchingModel !== configuredModel) {
      console.log(`[Main] Modelo configurado (${configuredModel}) mapeado para o modelo Ollama disponível (${matchingModel}).`);
      const newModels = {
        controller: matchingModel,
        perception: matchingModel,
        action: matchingModel,
        planning: matchingModel,
      };
      applyAgentSettings({
        ...settingsCache,
        models: newModels,
      });
      broadcastSettings();
    } else if (!configuredModel || (isDefaultUnmodified && !matchingModel)) {
      // Auto-selecionar primeiro modelo disponível apenas quando não há modelo configurado ou é o placeholder default
      const bestModel = availableModels[0];
      console.log(`[Main] Auto-selecionando modelo Ollama disponível: ${bestModel}`);

      const newModels = {
        controller: bestModel,
        perception: bestModel,
        action: bestModel,
        planning: bestModel,
      };

      applyAgentSettings({
        ...settingsCache,
        models: newModels,
      });

      broadcastSettings();
    } else {
      console.log(`[Main] Modelo configurado (${configuredModel}) mantido.`);
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[Main] ❌ Falha ao conectar com Ollama: ${errorMessage}`);
    console.error('[Main] Certifique-se de que o Ollama está rodando: ollama serve');
  }
}

// Reflect default settings onto the clients on module load (matches the
// original `applyAgentSettings(settingsCache)` call in main.ts).
applyAgentSettings(getSettingsCache());
