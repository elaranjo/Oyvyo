import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, BrowserView, ipcMain, safeStorage } from 'electron';
import type { Client } from 'chrome-remote-interface';
import { BrowserManager } from './core/browser_manager';
import { AIControl } from './ai/ai_control_mode';
import { HumanInteraction } from './ai/human_interaction';
import { ActionAgent } from './agents/action_agent';
import type { ActionCommand } from './agents/action_agent';
import { BrowserAgent, BrowserAction } from './agents/browser_agent';
import { WebSocketBridge } from './ai/websocket_bridge';
import { OllamaClient } from './ai/ollama_client';
// SDK clients are required lazily inside refreshApiClients(): loading
// @anthropic-ai/sdk at boot intermittently SIGSEGVs the Electron main
// process (V8/JIT crash observed on Electron 39 + Linux). Type-only
// imports are erased at compile time and keep the boot path SDK-free.
import type { AnthropicClient } from './ai/anthropic_client';
import type { GeminiClient } from './ai/gemini_client';
import type { ModelClient, ModelProvider } from './ai/model_client';
import { LocalModels } from './ai/local_models';

import { VisualPerceptionLayer } from './ai/visual_perception';
import { EmbeddedModels } from './ai/embedded_models';
import type { SettingsState } from './ui/SettingsPanel';
import { t } from './i18n/i18n';
import { detectBrowsers, importBrowserData, BrowserProfile } from './browserImporter';
import {
  buildSystemPrompt,
  runAssistantInteraction,
  type CommandExecutionSummary,
  type PlanStep,
} from './ai/assistant_response';

// 1. Switches MUST be before anything else
app.commandLine.appendSwitch('remote-debugging-port', '9336');
app.commandLine.appendSwitch('disable-web-security');
// Linux: o backend gnome_libsecret do safeStorage devolve uma chave diferente
// a cada sessão neste ambiente (decryptString falha em toda reinicialização),
// o que inviabiliza persistir as API keys. "basic" usa uma chave fixa do
// Chromium — ofuscação local protegida por permissão de arquivo (0600), não
// criptografia forte, mas estável entre sessões. As chaves seguem fora do
// renderer e nunca são difundidas via WebSocket.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('password-store', 'basic');
}

const WS_PORT = Number(process.env.YBYTU_WS_PORT ?? 9424);
const REMOTE_MODEL_URL = process.env.YBYTU_REMOTE_WS;
const REMOTE_DEBUG_PORT = 9336;

// 2. Delay side-effects like Date API or FS calls
let LOG_DIR = '';
let SESSION_LOG = '';
const CONSENT_FILE_PREFIX = 'consent-';

const DEFAULT_AGENT_SETTINGS: SettingsState = {
  provider: 'ollama',
  ollamaUrl: 'http://localhost:11434',
  models: {
    controller: 'llama3.2',
    perception: 'llama3.2',
    action: 'llama3.2',
    planning: 'llama3.2',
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

// ... (existing code)

// Auto-configure models on startup if defaults are missing
async function configureModelsOnStartup(client: OllamaClient) {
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

    // Check if configured model exists
    if (configuredModel && !availableModels.includes(configuredModel)) {
      console.warn('[Main] ' + t('main.model_not_found', { model: configuredModel, available: availableModels.join(', ') }, settingsCache.language as any));

      // Auto-select first available model
      const bestModel = availableModels[0];
      console.log(`[Main] Auto-selecionando: ${bestModel}`);

      const newModels = {
        controller: bestModel,
        perception: bestModel,
        action: bestModel,
        planning: bestModel,
      };

      applyAgentSettings({
        ...settingsCache,
        models: newModels
      });

      broadcastSettings();
    } else if (!configuredModel) {
      // No model configured, use first available
      const bestModel = availableModels[0];
      console.log(`[Main] Nenhum modelo configurado, usando: ${bestModel}`);

      const newModels = {
        controller: bestModel,
        perception: bestModel,
        action: bestModel,
        planning: bestModel,
      };

      applyAgentSettings({
        ...settingsCache,
        models: newModels
      });

      broadcastSettings();
    } else {
      console.log(`[Main] Modelo configurado (${configuredModel}) já está disponível.`);
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[Main] ❌ Falha ao conectar com Ollama: ${errorMessage}`);
    console.error('[Main] Certifique-se de que o Ollama está rodando: ollama serve');
  }
}

// Switch moved to top

// UI Layout Constants
const TOOLBAR_HEIGHT = 170; // Tab bar + Bookmark bar + Toolbar + borders

type SessionLogEntry = Record<string, unknown> & { timestamp: string };

interface AgentExtensions {
  actionAgent: ActionAgent;
  aiControl: AIControl;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
  browserAgent: BrowserAgent;
  ollamaClient: OllamaClient;
  localModels: LocalModels;

  embeddedModels: EmbeddedModels;
  isBusy: boolean;
}

// Movido para assistant_response.ts
// Mantido aqui apenas para compatibilidade
import { AssistantProgressEvent } from './ai/assistant_response';

export interface AssistantExecutionDeps {
  actionAgent: ActionAgent | null;
  browserManager?: {
    evaluate: <T>(expression: string) => Promise<T>;
  };
  log?: (payload: Record<string, unknown>) => void;
  progress?: (event: AssistantProgressEvent) => void;
}

function createMessageId(role: ChatMessage['role']): string {
  const counter = messageCounter++;
  return `${role}-${Date.now()}-${counter}`;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  plan?: PlanStep[];
  currentStep?: number;
  mode?: string;
  execution?: CommandExecutionSummary[];
  success?: boolean;
}

interface BrowserTab {
  id: string;
  view: BrowserView;
  url: string;
  title: string;
  messages: ChatMessage[];
}

let extensions: AgentExtensions | null = null;
let mainWindow: BrowserWindow | null = null;
const browserTabs: Map<string, BrowserTab> = new Map();
let activeTabId: string | null = null;
let bridge: WebSocketBridge | null = null;
let messageCounter = 0;
let overlayView: BrowserView | null = null;
const overlayHtml = (busyText: string) => `
<!DOCTYPE html>
<html>
<head>
  <style>
    body {
      margin: 0;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      background: rgba(255, 255, 255, 0.8);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      -webkit-app-region: no-drag;
    }
    .container {
      text-align: center;
      background: white;
      padding: 24px 48px;
      border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.1);
      border: 1px solid rgba(0, 0, 0, 0.05);
      animation: popIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: #3b82f6;
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin: 0 auto 16px;
    }
    .text {
      color: #1e293b;
      font-weight: 500;
      font-size: 14px;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @keyframes popIn {
      from { transform: scale(0.95); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="spinner"></div>
    <div class="text">${busyText}</div>
  </div>
</body>
</html>
`;

function ensureOverlayView(): BrowserView {
  if (overlayView && !overlayView.webContents.isDestroyed()) {
    return overlayView;
  }

  overlayView = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  overlayView.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(overlayHtml(t('overlay.busy', undefined, settingsCache.language as any)))}`);
  return overlayView;
}

function updateOverlayState(isBusy: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (isBusy) {
    const overlay = ensureOverlayView();
    const bounds = mainWindow.getContentBounds();

    // Ensure overlay covers the content area but respects toolbar
    overlay.setBounds({
      x: 0,
      y: TOOLBAR_HEIGHT,
      width: bounds.width - currentPanelWidth,
      height: bounds.height - TOOLBAR_HEIGHT
    });

    // Add overlay on top of existing views
    mainWindow.addBrowserView(overlay);
  } else {
    if (overlayView) {
      mainWindow.removeBrowserView(overlayView);
      // Optional: destroy to save resources, or keep for performance
      // overlayView.webContents.destroy(); 
      // overlayView = null;
    }
  }
}


const browserManager = new BrowserManager({
  host: '127.0.0.1',
  port: REMOTE_DEBUG_PORT,
});
const aiControl = new AIControl();
let settingsCache: SettingsState = { ...DEFAULT_AGENT_SETTINGS };
const ollamaClient = new OllamaClient({
  baseUrl: settingsCache.ollamaUrl,
  defaultModel: settingsCache.models.controller,
  apiKey: settingsCache.apiKey,
});
let anthropicClient: AnthropicClient | null = null;
let geminiClient: GeminiClient | null = null;

function refreshApiClients(): void {
  if (settingsCache.anthropicApiKey) {
    if (anthropicClient) {
      anthropicClient.updateDefaults({
        apiKey: settingsCache.anthropicApiKey,
        defaultModel: settingsCache.models.controller,
      });
    } else {
      const { AnthropicClient: LazyAnthropicClient } =
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require('./ai/anthropic_client') as typeof import('./ai/anthropic_client');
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
        require('./ai/gemini_client') as typeof import('./ai/gemini_client');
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
function getActiveModelClient(): ModelClient | null {
  switch (settingsCache.provider) {
    case 'anthropic':
      return anthropicClient;
    case 'gemini':
      return geminiClient;
    case 'embedded':
      return (extensions?.embeddedModels as unknown as ModelClient) ?? null;
    case 'ollama':
    default:
      return ollamaClient;
  }
}

// --- Persistência criptografada de chaves de API (Electron safeStorage) ---

const API_KEY_FIELDS = ['apiKey', 'anthropicApiKey', 'geminiApiKey'] as const;
type ApiKeyField = (typeof API_KEY_FIELDS)[number];

function apiKeysFilePath(): string {
  return path.join(app.getPath('userData'), 'api-keys.json');
}

// Ciphertexts que não conseguimos descriptografar nesta sessão (ex.: keyring
// bloqueado). Preservados no arquivo para não destruir chaves recuperáveis
// numa sessão futura.
let unreadableApiKeys: Partial<Record<ApiKeyField, string>> = {};

function saveApiKeys(): void {
  if (!app.isReady()) return;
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

function loadApiKeys(): void {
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
  return path.join(app.getPath('userData'), 'settings.json');
}

function saveMainSettings(): void {
  if (!app.isReady()) return;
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

function loadMainSettings(): void {
  try {
    const file = settingsFilePath();
    if (!fs.existsSync(file)) return;
    const parsed = coerceSettings(JSON.parse(fs.readFileSync(file, 'utf-8')));
    if (parsed) {
      settingsCache = parsed;
      ollamaClient.updateDefaults({
        baseUrl: settingsCache.ollamaUrl,
        defaultModel: settingsCache.models.controller,
        apiKey: settingsCache.apiKey,
      });
    }
  } catch (error) {
    console.error('[Main] Falha ao carregar settings:', error);
  }
}

function applyAgentSettings(next: SettingsState): void {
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

  if (extensions?.localModels) {
    extensions.localModels.updateModels({
      perception: settingsCache.models.perception,
      planning: settingsCache.models.planning,
    });
    const activeClient = getActiveModelClient();
    if (activeClient) {
      extensions.localModels.updateClient(activeClient);
    }
  }
}

function coerceSettings(payload: unknown): SettingsState | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const candidate = payload as Partial<SettingsState> & {
    models?: Partial<SettingsState['models']>;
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

  // Compat: settings antigos sem provider usam o toggle useEmbeddedModels.
  const resolvedProvider: ModelProvider =
    provider ?? (candidate.useEmbeddedModels ? 'embedded' : 'ollama');

  // Payloads da UI podem mascarar chaves já salvas; preservar cache nesses casos.
  const resolveKey = (incoming: string | undefined, cached: string | undefined) => {
    const trimmed = incoming?.trim();
    if (trimmed === undefined) return cached;
    return trimmed || undefined;
  };

  return {
    provider: resolvedProvider,
    ollamaUrl: candidate.ollamaUrl,
    models: {
      controller: models.controller!,
      perception: models.perception!,
      action: models.action!,
      planning: models.planning!,
    },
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

function broadcastSettings(): void {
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

// Função removida pois não é mais utilizada

function pushTabMessage(tabId: string, message: ChatMessage): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) {
    return false;
  }
  tab.messages.push(message);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-messages-updated', {
      tabId,
      messages: tab.messages,
    });
  }
  return true;
}

async function handleChatInput(text: string): Promise<{ success: boolean; error?: string }> {
  if (!extensions) {
    return { success: false, error: t('error.agents_not_initialised', undefined, settingsCache.language as any) };
  }

  if (extensions.isBusy) {
    return { success: false, error: t('error.agent_busy', undefined, settingsCache.language as any) };
  }

  extensions.isBusy = true;
  updateOverlayState(true);
  try {
    const tab = getActiveTab();
    if (!tab) {
      return { success: false, error: t('error.no_active_tab', undefined, settingsCache.language as any) };
    }

    const url = tab.url;
    const messageId = createMessageId('user');
    const userMessage: ChatMessage = {
      id: messageId,
      role: 'user',
      text,
    };

    tab.messages.push(userMessage);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });
    }

    // Creating assistant message immediately for feedback
    const assistantMessage: ChatMessage = {
      id: createMessageId('assistant'),
      role: 'assistant',
      text: t('analyzing.page', undefined, settingsCache.language as any),
      thinking: undefined,
      plan: [],
      execution: [],
      success: undefined,
    };

    // Push the "Thinking..." message immediately
    pushTabMessage(tab.id, assistantMessage);

    // Falha depois do placeholder: substitui o "Analisando..." pelo erro e
    // avisa o painel de chat — sem isso a UI fica presa no loading.
    const failChat = (errorText: string): { success: boolean } => {
      assistantMessage.text = errorText;
      assistantMessage.success = false;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tab-messages-updated', {
          tabId: tab.id,
          messages: tab.messages,
        });
      }
      bridge?.broadcast({ type: 'chat', id: assistantMessage.id, text: errorText, success: false });
      appendSessionLog({ event: 'chat-error', detail: errorText, tabId: tab.id });
      return { success: false };
    };

    // Analisar a página atual usando modelos locais
    let pageAnalysis = null;
    let searchResults = null;

    try {
      // Usar LocalModels para analisar a página
      pageAnalysis = await extensions.localModels.analyzePageContent();

      // Update text to show progress
      if (mainWindow) {
        assistantMessage.text = t('analyzing.visual', undefined, settingsCache.language as any);
        mainWindow.webContents.send('tab-messages-updated', {
          tabId: tab.id,
          messages: tab.messages,
        });
      }
    } catch (error) {
      console.error('[Chat] Error analyzing page:', error);
    }

    // Build chat history for context
    const history = tab.messages
      .slice(-6) // Last 6 messages for context
      // Filter out the current "Thinking" message to avoid confusion in prompt
      .filter(msg => msg.id !== assistantMessage.id)
      .map((msg) => ({
        role: msg.role,
        content: msg.text,
      }));

    // Adicionar contexto da página ao prompt
    let pageContext = `URL atual: ${url}\n`;
    if (pageAnalysis) {
      pageContext += `Descrição visual: ${pageAnalysis.description || pageAnalysis.mainContent || ''}\n`;

      // CRITICAL: Include visual IDs (Set-of-Marks) so the LLM knows what to click
      if (pageAnalysis.elements && pageAnalysis.elements.length > 0) {
        pageContext += `\nElementos interativos marcados (use "clickId" com estes números):\n`;
        pageAnalysis.elements.slice(0, 20).forEach((el) => {
          const idInfo = el.text ? `ID ${el.text}: ${el.type}` : `ID desconhecido: ${el.type}`;
          pageContext += `- ${idInfo}\n`;
        });
      } else {
        pageContext += `\n(Aguardando marcação visual dos elementos. Use "scroll" se precisar explorar a página.)\n`;
      }
    }


    // Prepare prompt with system instructions and chat history
    const systemPrompt = buildSystemPrompt();
    const prompt = `${systemPrompt}\n\n${history
      .map((msg) => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`)
      .join('\n')}\n\n${pageContext}\n\nAssistant:`;

    const manager = extensions?.browserManager ?? null;

    // Client do provider selecionado nas settings (ollama/anthropic/gemini/embedded)
    const modelClient = getActiveModelClient();
    if (!modelClient) {
      return failChat(
        t('error.provider_not_configured', { provider: settingsCache.provider }, settingsCache.language as any),
      );
    }
    if (!settingsCache.models.controller) {
      return failChat(
        t('error.model_not_selected', { provider: settingsCache.provider }, settingsCache.language as any),
      );
    }
    console.log(`[Chat] Usando provider "${settingsCache.provider}" para processamento`);

    // Update status to "Planning"
    if (mainWindow) {
      assistantMessage.text = t('generating.plan', undefined, settingsCache.language as any);
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });
    }

    // Executar interação com o assistente
    const interaction = await runAssistantInteraction({
      ollamaClient: modelClient,
      providerName: settingsCache.provider,
      prompt,
      model: settingsCache.models.controller,
      localModels: extensions.localModels,
      deps: {
        actionAgent: extensions?.actionAgent ?? null,
        log: (entry) => appendSessionLog(entry),
        browserManager: manager
          ? {
            evaluate: (expression: string) => manager.evaluate(expression),
          }
          : undefined,
      },
    });

    // Exibir plano de ação no console para debug
    if (interaction.parsed?.plan && interaction.parsed.plan.length > 0) {
      console.log('[Chat] Plano de ação:', JSON.stringify(interaction.parsed.plan, null, 2));
      console.log('[Chat] Modo de execução:', interaction.parsed.mode);
      console.log('[Chat] Passo atual:', interaction.parsed.currentStep);

      // Atualizar o header com o plano de ação
      if (mainWindow) {
        mainWindow.webContents.send('update-plan', {
          plan: interaction.parsed.plan,
          currentStep: interaction.parsed.currentStep,
          mode: interaction.parsed.mode
        });
      }
    }

    const displayText = interaction.reply;
    const commands = interaction.parsed?.commands ?? [];
    const plan = interaction.parsed?.plan ?? [];
    const currentStep = interaction.parsed?.currentStep ?? 0;
    const planMode = interaction.parsed?.mode || 'analyze';
    const execution = interaction.execution;
    const thinkingDetails = JSON.stringify(
      {
        plan,
        commands,
        execution,
        success: interaction.success,
        mode: interaction.mode,
      },
      null,
      2,
    );

    // UPDATE the existing message object IN PLACE
    assistantMessage.text = displayText;
    assistantMessage.thinking = thinkingDetails;
    assistantMessage.plan = plan;
    assistantMessage.currentStep = currentStep;
    assistantMessage.mode = planMode;
    assistantMessage.execution = execution;
    assistantMessage.success = interaction.success;

    // Notify UI of the final update
    if (mainWindow) {
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });

      // Also send chat-response as legacy/fallback if needed, but using the same ID
      mainWindow.webContents.send('chat-response', {
        id: assistantMessage.id,
        text: displayText,
        thinking: thinkingDetails,
        plan,
        currentStep,
        mode: planMode,
      });
    }

    // pushTabMessage was already called at start, so no need to call it again.
    // The object reference in 'tab.messages' is already updated.

    appendSessionLog({
      event: 'chat',
      role: 'assistant',
      text: assistantMessage.text,
      tabId: tab.id,
    });
    bridge?.broadcast({
      type: 'chat',
      id: assistantMessage.id,
      text: assistantMessage.text,
      thinking: assistantMessage.thinking,
      plan,
      currentStep,
      mode: planMode,
      execution,
      success: interaction.success,
    });
    if (interaction.mode === 'aborted') {
      appendSessionLog({ event: 'chat-aborted', raw: interaction.raw, tabId: tab.id });
    }
  } catch (error) {
    const messageText =
      error instanceof Error
        ? `[Assistant Error] ${error.message}`
        : `[Assistant Error] ${String(error)}`;
    const assistantMessage: ChatMessage = {
      id: createMessageId('assistant'),
      role: 'assistant',
      text: messageText,
    };

    // Obter a tab novamente para garantir que ainda é válida
    const currentTab = getActiveTab();
    if (currentTab) {
      pushTabMessage(currentTab.id, assistantMessage);
      appendSessionLog({
        event: 'chat-error',
        detail: messageText,
        tabId: currentTab.id,
      });
    } else {
      appendSessionLog({
        event: 'chat-error',
        detail: messageText,
        tabId: 'unknown',
      });
    }

    bridge?.broadcast({ type: 'chat', text: messageText });
  } finally {
    if (extensions) {
      extensions.isBusy = false;
      updateOverlayState(false);
      bridge?.sendStatus({
        mode: extensions.aiControl.getMode() as 'AI' | 'USER',
        lastAction: 'idle',
        busy: false,
      });
      // Marcadores de Set-of-Marks devem sumir sempre — sucesso, erro ou
      // interrupção — senão ficam presos na página até a próxima interação.
      try {
        await extensions.actionAgent?.visualPerception?.unmarkElements();
      } catch (error) {
        console.error('[Chat] Failed to clear visual marks:', error);
      }
    }
  }

  return { success: true };
}

applyAgentSettings(settingsCache);

function ensureLogDirectory(): void {
  if (!LOG_DIR) {
    LOG_DIR = path.resolve(process.cwd(), 'logs');
  }
  if (!SESSION_LOG) {
    SESSION_LOG = path.join(
      LOG_DIR,
      `session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
  }
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function appendSessionLog(entry: Record<string, unknown>): void {
  ensureLogDirectory();
  const payload: SessionLogEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  fs.appendFileSync(SESSION_LOG, `${JSON.stringify(payload)}\n`, 'utf-8');
}

function recordConsent(status: 'granted' | 'revoked'): void {
  ensureLogDirectory();
  const file = path.join(
    LOG_DIR,
    `${CONSENT_FILE_PREFIX}${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  const payload = {
    timestamp: new Date().toISOString(),
    status,
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf-8');
}

function createClientStub(): Client {
  const noop = async () => { };
  return {
    Input: {
      dispatchMouseEvent: noop,
      dispatchKeyEvent: noop,
      insertText: noop,
    },
    Runtime: {
      evaluate: noop,
    },
    close: noop,
  } as unknown as Client;
}

function createTab(url: string = 'https://www.google.com'): string {
  if (!mainWindow) {
    // eslint-disable-next-line no-console
    console.log('[Tab] No main window available');
    return '';
  }

  const tabId = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  const view = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Intercept window.open and links with target="_blank"
  view.webContents.setWindowOpenHandler((details) => {
    // eslint-disable-next-line no-console
    console.log('[Tab] Intercepted new window request:', details.url);
    const newTabId = createTab(details.url);
    if (newTabId) {
      switchToTab(newTabId);
    }
    return { action: 'deny' };
  });

  const tab: BrowserTab = {
    id: tabId,
    view,
    url,
    title: t('tab.new', undefined, settingsCache.language as any),
    messages: [],
  };

  browserTabs.set(tabId, tab);

  // Listen for navigation events
  view.webContents.on('did-navigate', (_event, url) => {
    tab.url = url;
    if (mainWindow && activeTabId === tabId) {
      mainWindow.webContents.send('tab-updated', { id: tabId, url, title: tab.title });
    }
  });

  view.webContents.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    if (mainWindow && activeTabId === tabId) {
      mainWindow.webContents.send('tab-updated', { id: tabId, url, title: tab.title });
    }
  });

  // Listen for title updates
  view.webContents.on('page-title-updated', (_event, title) => {
    tab.title = title;
    if (mainWindow) {
      mainWindow.webContents.send('tab-updated', { id: tabId, url: tab.url, title });

      // Also update the tabs list
      const tabs = Array.from(browserTabs.values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
      }));
      mainWindow.webContents.send('tabs-list', { tabs, activeTabId });
    }
  });

  // Load URL
  view.webContents.loadURL(url).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[Tab] Failed to load URL:', err);
  });

  // eslint-disable-next-line no-console
  console.log('[Tab] Created:', tabId);

  return tabId;
}

// Track current panel width
let currentPanelWidth = 0;

function switchToTab(tabId: string): void {
  if (!mainWindow) return;

  const tab = browserTabs.get(tabId);
  if (!tab) {
    // eslint-disable-next-line no-console
    console.log('[Tab] Tab not found:', tabId);
    return;
  }

  // Hide current tab
  if (activeTabId && activeTabId !== tabId) {
    mainWindow.setBrowserView(null);
  }

  // Show new tab
  mainWindow.setBrowserView(tab.view);
  activeTabId = tabId;

  // Position the BrowserView correctly, accounting for panel width
  const bounds = mainWindow.getContentBounds();
  tab.view.setBounds({
    x: 0,
    y: TOOLBAR_HEIGHT,
    width: bounds.width - currentPanelWidth,
    height: bounds.height - TOOLBAR_HEIGHT
  });

  // Re-apply overlay if busy, as setBrowserView clears others
  if (extensions?.isBusy) {
    updateOverlayState(true);
  }

  // eslint-disable-next-line no-console
  console.log('[Tab] Switched to:', tabId, 'bounds:', {
    x: 0,
    y: TOOLBAR_HEIGHT,
    width: bounds.width - currentPanelWidth,
    height: bounds.height - TOOLBAR_HEIGHT
  }, 'panelWidth:', currentPanelWidth);
}

function closeTab(tabId: string): void {
  const tab = browserTabs.get(tabId);
  if (!tab) return;

  // If this is the active tab, hide it
  if (activeTabId === tabId && mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setBrowserView(null);
    } catch (error) {
      // Window might be closing, ignore error
    }
    activeTabId = null;
  }

  // Destroy the view
  try {
    if (!tab.view.webContents.isDestroyed()) {
      // Close the webContents to free resources
      tab.view.webContents.close();
    }
  } catch (error) {
    // View might already be destroyed, ignore error
  }

  browserTabs.delete(tabId);

  // eslint-disable-next-line no-console
  console.log('[Tab] Closed:', tabId);

  if (browserTabs.size === 0) {
    activeTabId = null;

    // Ensure renderer is aware of the empty state
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('tabs-list', { tabs: [], activeTabId: null });
      } catch (error) {
        // Ignore errors when window is shutting down
      }
    }

    // TODO: Temporarily disabled auto-quit to debug icons
    // setImmediate(() => {
    //   if (mainWindow && !mainWindow.isDestroyed()) {
    //     try {
    //       mainWindow.close();
    //     } catch (error) {
    //       // Ignore errors when window is shutting down
    //     }
    //   }
    //   app.quit();
    // });
  }
}

function getActiveTab(): BrowserTab | null {
  if (!activeTabId) return null;
  return browserTabs.get(activeTabId) || null;
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Ybytu — AI-Powered Web Browser',
    titleBarStyle: 'hiddenInset', // Hide native title bar on macOS
    trafficLightPosition: { x: 10, y: 10 }, // Position macOS window controls
    webPreferences: {
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: true,
    },
  });

  // Increase max listeners to prevent warnings
  mainWindow.setMaxListeners(20);

  // Open DevTools in development
  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools();
  }

  // Clear cache in development
  if (!app.isPackaged) {
    await mainWindow.webContents.session.clearCache();
  }

  const htmlPath = path.join(__dirname, 'ui', 'index.html');
  if (fs.existsSync(htmlPath)) {
    await mainWindow.loadFile(htmlPath);
  } else {
    const titleMissing = t('ui.bundle_missing.title', undefined, settingsCache.language as any);
    const hint = t('ui.bundle_missing.hint', undefined, settingsCache.language as any);
    mainWindow.loadURL(`data:text/html,${encodeURIComponent(`<h1>${titleMissing}</h1><p>${hint}</p>`)}`);
  }

  // Create initial tab immediately
  const initialTabId = createTab('https://www.google.com');
  switchToTab(initialTabId);

  // Send initial tab list after UI loads
  mainWindow.webContents.once('did-finish-load', () => {
    if (mainWindow) {
      const tabs = Array.from(browserTabs.values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
      }));
      mainWindow.webContents.send('tabs-list', { tabs, activeTabId: initialTabId });

      // eslint-disable-next-line no-console
      console.log('[Main] Initial tab list sent:', tabs.length, 'tabs');
    }
  });

  // Update BrowserView bounds when window is resized
  mainWindow.on('resize', () => {
    const tab = getActiveTab();
    if (tab && mainWindow) {
      const windowBounds = mainWindow.getContentBounds();

      tab.view.setBounds({
        x: 0,
        y: TOOLBAR_HEIGHT,
        width: windowBounds.width - currentPanelWidth,
        height: windowBounds.height - TOOLBAR_HEIGHT,
      });
    }
  });

  mainWindow.on('closed', () => {
    // Close all tabs
    browserTabs.forEach((_, tabId) => closeTab(tabId));
    browserTabs.clear();
    mainWindow = null;
    activeTabId = null;
  });
}

// IPC handlers for tab management
ipcMain.handle('tab-create', async (_event, url?: string) => {
  const tabId = createTab(url);
  switchToTab(tabId);

  const tab = browserTabs.get(tabId);
  if (tab && mainWindow) {
    const tabs = Array.from(browserTabs.values()).map(t => ({
      id: t.id,
      url: t.url,
      title: t.title,
    }));
    mainWindow.webContents.send('tabs-list', { tabs, activeTabId: tabId });
  }

  return { success: true, tabId };
});

ipcMain.handle('tab-close', async (_event, tabId: string) => {
  closeTab(tabId);

  if (browserTabs.size === 0) {
    return { success: true };
  }

  // If we closed the active tab, switch to another one
  if (activeTabId === null && browserTabs.size > 0) {
    const firstTab = Array.from(browserTabs.keys())[0];
    switchToTab(firstTab);
  }

  if (mainWindow) {
    const tabs = Array.from(browserTabs.values()).map(t => ({
      id: t.id,
      url: t.url,
      title: t.title,
    }));
    mainWindow.webContents.send('tabs-list', { tabs, activeTabId });
  }

  return { success: true };
});

ipcMain.handle('tab-switch', async (_event, tabId: string) => {
  switchToTab(tabId);

  // Send updated tab list with new active tab
  if (mainWindow) {
    const tabs = Array.from(browserTabs.values()).map(t => ({
      id: t.id,
      url: t.url,
      title: t.title,
    }));
    mainWindow.webContents.send('tabs-list', { tabs, activeTabId: tabId });
  }

  return { success: true };
});

ipcMain.handle('tab-get-list', async () => {
  const tabs = Array.from(browserTabs.values()).map(t => ({
    id: t.id,
    url: t.url,
    title: t.title,
  }));
  return { tabs, activeTabId };
});

// IPC handlers for tab-specific chat
ipcMain.handle('ollama-list-models', async () => {
  if (!extensions?.ollamaClient) {
    return { success: false, error: t('error.ollama_client_not_initialized', undefined, settingsCache.language as any) };
  }
  try {
    const models = await extensions.ollamaClient.listModels();
    return { success: true, models };
  } catch (error) {
    return { success: false, error: String(error) };
  }
});

// Modelos do provider ativo — sempre dinâmico via listModels() do provider.
ipcMain.handle('provider-list-models', async (_event, provider?: ModelProvider) => {
  const target = provider ?? settingsCache.provider;
  let client: ModelClient | null;
  switch (target) {
    case 'anthropic':
      client = anthropicClient;
      break;
    case 'gemini':
      client = geminiClient;
      break;
    case 'embedded':
      client = (extensions?.embeddedModels as unknown as ModelClient) ?? null;
      break;
    case 'ollama':
    default:
      client = ollamaClient;
  }
  if (!client) {
    return {
      success: false,
      provider: target,
      error: t('error.provider_not_configured', { provider: target }, settingsCache.language as any),
    };
  }
  try {
    const models = typeof client.listModels === 'function' ? await client.listModels() : [];
    return { success: true, provider: target, models };
  } catch (error) {
    return { success: false, provider: target, error: String(error) };
  }
});

// function removed

ipcMain.handle('tab-get-messages', async (_event, tabId: string) => {
  const tab = browserTabs.get(tabId);
  if (tab) {
    return { messages: tab.messages };
  }
  return { messages: [] };
});

ipcMain.handle('tab-add-message', async (_event, tabId: string, message: ChatMessage) => {
  const tab = browserTabs.get(tabId);
  if (tab) {
    tab.messages.push(message);
    if (mainWindow) {
      mainWindow.webContents.send('tab-messages-updated', { tabId, messages: tab.messages });
    }
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('tab-clear-messages', async (_event, tabId: string) => {
  const tab = browserTabs.get(tabId);
  if (tab) {
    tab.messages = [];
    if (mainWindow) {
      mainWindow.webContents.send('tab-messages-updated', { tabId, messages: [] });
    }
    return { success: true };
  }
  return { success: false };
});

// IPC handlers for browser control (active tab)
ipcMain.handle('browser-navigate', async (_event, url: string) => {
  const tab = getActiveTab();
  if (tab) {
    await tab.view.webContents.loadURL(url);
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-go-back', async () => {
  const tab = getActiveTab();
  if (tab && tab.view.webContents.canGoBack()) {
    tab.view.webContents.goBack();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-go-forward', async () => {
  const tab = getActiveTab();
  if (tab && tab.view.webContents.canGoForward()) {
    tab.view.webContents.goForward();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-reload', async () => {
  const tab = getActiveTab();
  if (tab) {
    tab.view.webContents.reload();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-get-url', async () => {
  const tab = getActiveTab();
  if (tab) {
    return { url: tab.view.webContents.getURL() };
  }
  return { url: '' };
});

ipcMain.handle('browser-set-bounds', async (_event, bounds: { x: number; y: number; width: number; height: number }) => {
  const tab = getActiveTab();
  if (tab) {
    tab.view.setBounds(bounds);
    // eslint-disable-next-line no-console
    return { success: true };
  }
  return { success: false };
});

// Handler to update BrowserView bounds when panel changes
ipcMain.handle('browser-update-layout', async (_event, panelWidth: number) => {
  // Save current panel width
  currentPanelWidth = panelWidth;

  const tab = getActiveTab();
  if (tab && mainWindow) {
    const windowBounds = mainWindow.getContentBounds();

    const newBounds = {
      x: 0,
      y: TOOLBAR_HEIGHT,
      width: windowBounds.width - panelWidth,
      height: windowBounds.height - TOOLBAR_HEIGHT,
    };

    tab.view.setBounds(newBounds);
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-open-devtools', async () => {
  const tab = getActiveTab();
  if (tab) {
    tab.view.webContents.openDevTools({ mode: 'detach' });
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-close-devtools', async () => {
  const tab = getActiveTab();
  if (tab) {
    tab.view.webContents.closeDevTools();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('browser-toggle-devtools', async () => {
  const tab = getActiveTab();
  if (tab) {
    if (tab.view.webContents.isDevToolsOpened()) {
      tab.view.webContents.closeDevTools();
    } else {
      tab.view.webContents.openDevTools({ mode: 'detach' });
    }
    return { success: true, isOpen: tab.view.webContents.isDevToolsOpened() };
  }
  return { success: false };
});

ipcMain.handle('browser-show', async () => {
  if (activeTabId && mainWindow) {
    const tab = browserTabs.get(activeTabId);
    if (tab) {
      // Evitar chamadas redundantes se já estiver visível
      if (mainWindow.getBrowserView() !== tab.view) {
        mainWindow.setBrowserView(tab.view);
      }
      return { success: true };
    }
  }
  return { success: false };
});

ipcMain.handle('browser-hide', async () => {
  if (mainWindow) {
    if (mainWindow.getBrowserView() !== null) {
      mainWindow.setBrowserView(null);
    }
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('agent-status', async () => {
  if (!extensions) {
    return { success: false };
  }
  return {
    success: true,
    mode: extensions.aiControl.getMode(),
  };
});

ipcMain.handle('agent-browser-run', async (_event, actions: BrowserAction[]) => {
  if (!extensions) {
    return { success: false, error: t('error.agents_not_initialised', undefined, settingsCache.language as any) };
  }
  try {
    await extensions.browserAgent.run(actions);
    return { success: true };
  } catch (error) {
    console.error('[BrowserAgent] run failed', error);
    return { success: false, error: String(error) };
  }
});

async function initialiseAgents(): Promise<void> {
  const client = (await browserManager.connect()) ?? createClientStub();
  const humanInteraction = new HumanInteraction({ client });

  let lastStatus: { mode: 'AI' | 'USER'; lastAction?: string; busy?: boolean } | undefined;
  appendSessionLog({ event: 'session-start' });

  const actionAgent = new ActionAgent({
    aiControl,
    humanInteraction,
    browserManager,
    statusPublisher: (payload) => {
      const mode =
        (payload.mode as 'AI' | 'USER') ?? (aiControl.getMode() as 'AI' | 'USER');
      const status = {
        mode,
        lastAction: typeof payload.lastAction === 'string' ? payload.lastAction : undefined,
        busy: typeof payload.busy === 'boolean' ? payload.busy : undefined,
        queue: payload.queue,
      };
      bridge?.sendStatus({ ...payload, ...status });
      if (
        !lastStatus ||
        lastStatus.mode !== status.mode ||
        lastStatus.lastAction !== status.lastAction ||
        lastStatus.busy !== status.busy
      ) {
        appendSessionLog({ event: 'status', ...status });
        lastStatus = status;
      }
    },
  });

  const browserAgent = new BrowserAgent({
    actionAgent,
    browserManager,
    humanInteraction,
    aiControl,
  });

  // Inicializar modelos locais
  // Inicializar seletor de resultados


  // Inicializar camada de percepção visual
  const visualPerception = new VisualPerceptionLayer(browserManager);

  const localModels = new LocalModels({
    ollamaClient,
    browserManager,

    // @ts-ignore
    visualPerception,
    models: {
      perception: settingsCache.models.perception,
      planning: settingsCache.models.planning,
    },
  });

  // Re-inicializar ActionAgent com o resultSelector se necessário (ou via setter/opção)
  // Como as opções são passadas na criação e o resultSelector precisa do actionAgent,
  // e o actionAgent opcionalmente precisa do resultSelector, o padrão de inicialização
  // precisa de atenção. O ActionAgent já recebe resultSelector nas opções.

  // Vamos atualizar o bootstrapping para garantir que o actionAgent tenha o resultSelector
  // Re-inicializar ActionAgent com dependências
  // @ts-ignore - Acesso privado para injeção de dependência circular controlada

  // @ts-ignore
  actionAgent.visualPerception = visualPerception;

  // Inicializar modelos embarcados
  const embeddedModels = new EmbeddedModels({
    browserManager,
  });

  // Inicializar modelos
  try {
    await localModels.initialize();
  } catch (error) {
    console.error('[Main] Erro ao inicializar modelos locais:', error);
  }

  try {
    await embeddedModels.initialize();
  } catch (error) {
    console.error('[Main] Erro ao inicializar modelos embarcados:', error);
  }

  extensions = {
    actionAgent,
    aiControl,
    browserManager,
    humanInteraction,
    browserAgent,
    ollamaClient,
    localModels,

    embeddedModels,
    isBusy: false,
  };

  // Tentar configurar modelos automaticamente (só faz sentido para Ollama;
  // outros providers têm seus próprios modelos e não podem ser sobrescritos
  // pela lista do Ollama).
  setTimeout(() => {
    if (settingsCache.provider === 'ollama') {
      configureModelsOnStartup(ollamaClient);
    }
  }, 1000);
}

async function bootstrap(): Promise<void> {
  await app.whenReady();

  // Com password-store=basic (Linux), o Electron exige opt-in explícito para
  // habilitar encryptString/decryptString com a chave fixa do backend basic;
  // sem isso isEncryptionAvailable() fica false e nada persiste.
  if (process.platform === 'linux' && typeof safeStorage.setUsePlainTextEncryption === 'function') {
    safeStorage.setUsePlainTextEncryption(true);
  }

  ensureLogDirectory();
  loadMainSettings();
  loadApiKeys();

  await createMainWindow();

  await initialiseAgents();
  if (!extensions) {
    throw new Error(t('error.failed_bootstrap_agents', undefined, settingsCache.language as any));
  }

  bridge = new WebSocketBridge({ agent: extensions.actionAgent });
  bridge.startServer({ port: WS_PORT, host: '127.0.0.1' });
  bridge.onStatus((message) => {
    if (
      message.lastAction === 'consent:ai-control:on' ||
      message.lastAction === 'consent:ai-control:off'
    ) {
      recordConsent(
        message.lastAction === 'consent:ai-control:on' ? 'granted' : 'revoked',
      );
      appendSessionLog({ event: 'consent', state: message.lastAction });
    }
  });
  if (REMOTE_MODEL_URL) {
    await bridge.connectRemote(REMOTE_MODEL_URL);
  }
  bridge.onChat(async (text) => {
    const result = await handleChatInput(text);
    // Erros que acontecem antes do placeholder de chat existir (agente
    // ocupado, sem tab ativa) ainda precisam chegar ao painel.
    if (!result.success && result.error) {
      bridge?.broadcast({ type: 'chat', text: result.error, success: false });
    }
  });
  bridge.onSettings(async (payload) => {
    const next = coerceSettings(payload);
    if (!next) {
      return;
    }
    applyAgentSettings(next);
    broadcastSettings();
  });

  // Share initial configuration with connected clients
  broadcastSettings();

  // Browser import handlers
  ipcMain.handle('browser-import-detect', async () => {
    try {
      const browsers = detectBrowsers();
      return { success: true, browsers };
    } catch (error) {
      console.error('[BrowserImport] Error detecting browsers:', error);
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('browser-import-data', async (_event, profile: BrowserProfile) => {
    try {
      const data = await importBrowserData(profile);
      return { success: true, data };
    } catch (error) {
      console.error('[BrowserImport] Error importing data:', error);
      return { success: false, error: String(error) };
    }
  });

  app.on('ready', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });

  app.on('window-all-closed', async () => {
    await shutdown();
    app.quit();
  });
}

export async function shutdown(): Promise<void> {
  appendSessionLog({ event: 'session-end' });
  await aiControl.shutdown();
  await browserManager.disconnect();
  bridge?.stop();
  bridge = null;
}

export function getAgentExtensions(): AgentExtensions {
  if (!extensions) {
    throw new Error(t('error.agents_not_initialised', undefined, settingsCache.language as any));
  }
  return extensions;
}

void bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('[main] bootstrap failed', error);
  appendSessionLog({ event: 'error', message: String(error) });
});
