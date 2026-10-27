import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, Menu, ipcMain, session } from 'electron';
import { BrowserManager } from './core/browser_manager';
import { RustSidecarClient } from './core/rust_sidecar_client';
import { AIControl } from './ai/ai_control_mode';
import { HumanInteraction } from './ai/human_interaction';
import { ActionAgent } from './agents/action_agent';
import { sharedPermissionManager } from './agents/agent_permissions';
import { WebSocketBridge } from './ai/websocket_bridge';

import { VisualPerceptionLayer } from './ai/visual_perception';
import { PageUnderstandingService } from './ai/page_understanding_service';
import { EmbeddedModels } from './ai/embedded_models';
import { DEFAULT_DECISION_TIMEOUT_MS, DecisionGate } from './ai/decision_gate';
import { RustLayaDecisionClient } from './ai/rust_laya_client';
import { t } from './i18n/i18n';
import {
  settingsCache,
  loadMainSettings,
  loadApiKeys,
  applyAgentSettings,
  coerceSettings,
  broadcastSettings,
  configureModelsOnStartup,
  registerSettingsRuntime,
} from './main/settings';
import {
  createTab,
  switchToTab,
  closeTab,
  getActiveTab,
  getBrowserTabs,
  getActiveTabIdForWindow,
  getTabWindowIdForWebContents,
  updateAllTabsBounds,
  registerTabsRuntime,
  handleTabKeyboardShortcut,
  suspendInactiveTabs,
  restoreTabGroup,
  tabDomain,
  transferTabToWindow,
  navigateTab,
  notifyTabsList,
} from './main/tabs';
export { suspendInactiveTabs };
import { handleChatInput, registerChatRuntime } from './main/chat';
import { registerIpcHandlers } from './main/ipc';
import { migrateLegacyUserData } from './main/user_data_migration';

import { internalPageRegistry } from './security/internal_page_registry';
import {
  isExplicitInsecureDevModeAllowed,
  createSecureBrowserWindowOptions,
  sanitizeBrowserUserAgent,
} from './security/web_content_config';
import { sanitizeTlsDiagnostics, registerBuiltInPages } from './security/tls_handler';
import {
  assertSecurityPrerequisites,
  ProfileRegistry,
  ProfileStorageFactory,
  DefaultMigrationCoordinator,
  windowContextRegistry,
  storeManifestRegistry,
  initializeBrowserProfilesDefaultSettings,
  startupCoordinator,
  type ProfileContext,
  type ProfileSettingsService,
} from './profiles';
import { SitePermissionStore } from './permissions/permission_store';
import { SitePermissionBroker } from './permissions/permission_broker';
import { registerSitePermissionIpc } from './permissions/permission_ipc';
import { cookiePolicyService } from './privacy/cookie_policy';
import { registerPrivacyIpc } from './privacy/privacy_ipc';
import { privateWindowCoordinator } from './security/private_window/private_window_coordinator';
import { HistoryService } from './history/history_service';
import { registerHistoryStoreManifest } from './history/history_store';
import { registerHistoryIpc } from './history/history_ipc';
import { SessionCoordinator } from './session/session_coordinator';
import { registerSessionStoreManifests } from './session/session_store';
import { registerSessionIpc } from './session/session_ipc';
import { DownloadCoordinator } from './downloads/download_coordinator';
import { registerDownloadsStoreManifest } from './downloads/download_store';
import { registerDownloadIpc } from './downloads/download_ipc';
import { OmniboxSuggestionService } from './navigation/suggestions';
import { NavigationIpcManager } from './navigation/navigation_ipc';
import { registerNavigationErrorPage } from './navigation/error_page';
import { getNavigableUrl, resolveOmniboxInput } from './navigation/input_resolver';
import { BookmarksService } from './bookmarks/bookmarks_service';
import { registerBookmarksStoreManifest } from './bookmarks/bookmarks_store';
import { registerBookmarksIpcHandlers } from './bookmarks/bookmarks_ipc';
import { NewTabService } from './newtab/newtab_service';
import { registerNewTabStoreManifest } from './newtab/newtab_store';
import { registerNewTabIpcHandlers } from './newtab/newtab_ipc';
import { registerPageToolsIpc } from './tools/page_tools_ipc';


// Register privileged custom schemes before app ready
internalPageRegistry.registerPrivilegedSchemes();

// Chromium switches: Only safe switches in production
if (isExplicitInsecureDevModeAllowed()) {
  app.commandLine.appendSwitch('disable-web-security');
  app.commandLine.appendSwitch('ignore-certificate-errors');
}
const WS_PORT = Number(process.env.OYVYO_WS_PORT ?? 9424);
const REMOTE_MODEL_URL = process.env.OYVYO_REMOTE_WS;
const REMOTE_DEBUG_PORT = 9336;

// 2. Delay side-effects like Date API or FS calls
let LOG_DIR = '';
let SESSION_LOG = '';
const CONSENT_FILE_PREFIX = 'consent-';

type SessionLogEntry = Record<string, unknown> & { timestamp: string };

export interface AgentExtensions {
  actionAgent: ActionAgent;
  aiControl: AIControl;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
  pageUnderstanding: PageUnderstandingService;

  embeddedModels: EmbeddedModels;
  layaDecisionClient?: RustLayaDecisionClient;
  decisionGate: DecisionGate;
  isBusy: boolean;
}

// Movido para assistant_response.ts
// Mantido aqui apenas para compatibilidade
import { AssistantProgressEvent } from './ai/assistant_response';

export interface AssistantExecutionDeps {
  actionAgent: ActionAgent | null;
  browserManager?: {
    evaluate: <T>(expression: string) => Promise<T>;
    captureScreenshot?: () => Promise<string | undefined>;
  };
  log?: (payload: Record<string, unknown>) => void;
  progress?: (event: AssistantProgressEvent) => void;
}


let extensions: AgentExtensions | null = null;
let mainWindow: BrowserWindow | null = null;
let rustSidecar: RustSidecarClient | null = null;
let providerCredentialFingerprint = '';
let pendingProviderCredentialEnv: Record<string, string | undefined> | undefined;
let providerCredentialRestartTimer: NodeJS.Timeout | undefined;
let bridge: WebSocketBridge | null = null;

const browserManager = new BrowserManager({
  host: '127.0.0.1',
  port: REMOTE_DEBUG_PORT,
});
browserManager.setActiveTabProvider((tabId?: string) => {
  const tab = tabId ? getBrowserTabs().get(tabId) : getActiveTab();
  if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
    return { webContents: tab.view.webContents, tabId: tab.id };
  }
  return undefined;
});
browserManager.setTargetLifecycleHandler((event) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-operation-error', {
      code: event.type === 'destroyed' ? 'TARGET_DESTROYED' : 'CDP_DISCONNECTED',
      tabId: event.tabId,
      message: event.type === 'destroyed'
        ? 'O destino CDP da aba foi destruído; a seleção precisa ser reconciliada.'
        : 'A conexão CDP foi encerrada; a aba continua disponível para reconexão.',
    });
  }
});
browserManager.setScreenshotProvider(async (tabId, captureOptions) => {
  const tab = tabId ? getBrowserTabs().get(tabId) : getActiveTab();
  if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
    try {
      const image = await tab.view.webContents.capturePage();
      const bounds = tab.view.getBounds();
      const originalSize = image.getSize();
      if (originalSize.width <= 0 || originalSize.height <= 0) return undefined;
      let scale = Math.min(
        Math.round(bounds.width) / originalSize.width,
        Math.round(bounds.height) / originalSize.height,
        (captureOptions?.maxWidth ?? Number.MAX_SAFE_INTEGER) / originalSize.width,
        (captureOptions?.maxHeight ?? Number.MAX_SAFE_INTEGER) / originalSize.height,
        1
      );
      if (!Number.isFinite(scale) || scale <= 0) return undefined;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const targetWidth = Math.max(1, Math.round(originalSize.width * scale));
        const targetHeight = Math.max(1, Math.round(originalSize.height * scale));
        const resized = targetWidth === originalSize.width && targetHeight === originalSize.height
          ? image
          : image.resize({ width: targetWidth, height: targetHeight, quality: 'best' });
        const png = resized.toPNG();
        if (png.length > 0 && (!captureOptions?.maxBytes || png.length <= captureOptions.maxBytes)) {
          return png.toString('base64');
        }
        if (targetWidth <= 1 || targetHeight <= 1) break;
        scale *= 0.8;
      }
      return undefined;
    } catch (err) {
      console.warn('[BrowserManager] Native capturePage failed:', err);
    }
  }
  return undefined;
});

browserManager.setFocusCropProvider(async (center: { x: number; y: number }, size = 320, tabId) => {
  const tab = tabId ? getBrowserTabs().get(tabId) : getActiveTab();
  if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
    try {
      const bounds = tab.view.getBounds();
      const half = Math.round(size / 2);
      const clipX = Math.max(0, Math.min(Math.round(center.x - half), Math.max(0, bounds.width - size)));
      const clipY = Math.max(0, Math.min(Math.round(center.y - half), Math.max(0, bounds.height - size)));
      const cropWidth = Math.min(size, bounds.width);
      const cropHeight = Math.min(size, bounds.height);

      const image = await tab.view.webContents.capturePage({
        x: clipX,
        y: clipY,
        width: cropWidth,
        height: cropHeight,
      });
      const resized = image.resize({ width: cropWidth, height: cropHeight, quality: 'best' });
      const png = resized.toPNG();
      if (png && png.length > 0) {
        return png.toString('base64');
      }
    } catch (err) {
      console.warn('[BrowserManager] Native focusCrop failed:', err);
    }
  }
  return undefined;
});
const aiControl = new AIControl();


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


let agentWindowBounds: Electron.Rectangle | null = null;

export function lockWindowForAgent(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    agentWindowBounds = mainWindow.getBounds();
    try {
      mainWindow.setMaximizable(false);
      mainWindow.setFullScreenable(false);
    } catch {
      // Window may close while agent controls are being changed.
    }
  }
}

export function unlockWindowForAgent(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    agentWindowBounds = null;
    try {
      mainWindow.setMaximizable(true);
      mainWindow.setFullScreenable(true);
    } catch {
      // Keep browser controls usable even when the native window state changed.
    }
  }
}

function registerShellShortcuts(win: BrowserWindow): void {
  win.webContents.on('before-input-event', (event, input) => {
    if (handleTabKeyboardShortcut(input, `window-${win.id}`)) event.preventDefault();
  });
}

async function createMainWindow(): Promise<void> {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow(
    createSecureBrowserWindowOptions('main_window', {
      width: 1200,
      height: 800,
      fullscreenable: false,
      title: 'Oyvyo — AI-Powered Web Browser',
      ...(isMac
        ? {
            titleBarStyle: 'hiddenInset', // Hide native title bar on macOS
            trafficLightPosition: { x: 20, y: 18 }, // Position macOS window controls cleanly inside sidebar header
          }
        : {
            frame: false, // Frameless window on Linux/Windows
            titleBarStyle: 'hidden',
            autoHideMenuBar: true,
          }),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
      },
    })
  );

  // Remove Electron application menu bar on all platforms
  try {
    mainWindow.setMenu(null);
    Menu.setApplicationMenu(null);
  } catch {
    // The menu API is unavailable during some headless/test startup paths.
  }

  // Emit window maximize / unmaximize state to renderer
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window-maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window-maximized-changed', false);
  });

  // Impedir que scripts ou elementos coloquem a janela em fullscreen ou maximizem
  mainWindow.on('enter-html-full-screen', () => {
    try {
      mainWindow?.setFullScreen(false);
    } catch {
      // The window may already be closing.
    }
  });

  // Increase max listeners to prevent warnings
  mainWindow.setMaxListeners(20);

  registerShellShortcuts(mainWindow);

  // DevTools só abre quando explicitamente solicitado; abrir por padrão
  // adiciona um alvo CDP concorrente e facilita marcar o documento errado.

  // Clear cache in development
  if (!app.isPackaged) {
    await mainWindow.webContents.session.clearCache();
  }

  // Layout and tab IPC can fire as soon as the renderer mounts. Bind its
  // profile before loading so the first requests are authorized.
  if (defaultProfileContext) {
    windowContextRegistry.bindWindow(mainWindow, defaultProfileContext);
  }

  const htmlPath = path.join(__dirname, 'ui', 'index.html');
  if (fs.existsSync(htmlPath)) {
    await mainWindow.loadFile(htmlPath);
  } else {
    const titleMissing = t('ui.bundle_missing.title', undefined, settingsCache.language as any);
    const hint = t('ui.bundle_missing.hint', undefined, settingsCache.language as any);
    mainWindow.loadURL(`data:text/html,${encodeURIComponent(`<h1>${titleMissing}</h1><p>${hint}</p>`)}`);
  }

  // Dispatch startup using StartupCoordinator and canonical profile settings
  let initialTabId: string | null = null;
  if (profileSettingsService && defaultProfileContext) {
    try {
      const browserSettings = await profileSettingsService.getSettings(defaultProfileContext);
      await startupCoordinator.dispatchStartup(defaultProfileContext, browserSettings);
      const active = getActiveTab();
      initialTabId = active?.id || null;
    } catch (startupErr) {
      console.warn('[Main] StartupCoordinator dispatch error, falling back to default new tab:', startupErr);
      initialTabId = createTab('oyvyo://newtab', defaultProfileContext);
      switchToTab(initialTabId);
    }
  } else {
    initialTabId = createTab('oyvyo://newtab', defaultProfileContext);
    switchToTab(initialTabId);
  }

  // Send initial tab list after UI loads
  mainWindow.webContents.once('did-finish-load', () => {
    if (mainWindow) {
      notifyTabsList();

      // eslint-disable-next-line no-console
      console.log('[Main] Initial tab list sent:', getBrowserTabs().size, 'tabs');
    }
  });

  // Update BrowserView bounds when window is resized
  mainWindow.on('resize', () => {
    if (extensions?.isBusy && agentWindowBounds && mainWindow && !mainWindow.isDestroyed()) {
      const current = mainWindow.getBounds();
      if (
        Math.abs(current.width - agentWindowBounds.width) > 50 ||
        Math.abs(current.height - agentWindowBounds.height) > 50
      ) {
        console.warn('[Main] ⚠️ Redimensionamento não autorizado durante ação do agente. Restaurando dimensões...');
        mainWindow.setBounds(agentWindowBounds);
        return;
      }
    }
    updateAllTabsBounds();
  });

  mainWindow.on('closed', () => {
    sharedPermissionManager.cancelAll();
    // Close all tabs
    getBrowserTabs().forEach((_, tabId) => closeTab(tabId));
    getBrowserTabs().clear();
    mainWindow = null;
  });
}

async function initialiseAgents(): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) {
    // CDP is intentionally lazy and is attached only for an explicit agent run.
    mainWindow.webContents.send('cdp-status', { connected: false });
  }

  const humanInteraction = new HumanInteraction({
    // Nunca reutilizar o cliente capturado no boot: após navegação/reconexão
    // ele pode apontar para o BrowserWindow ou para um execution context morto.
    getClient: () => browserManager.getCDP(),
  });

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
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('agent-status', { ...payload, ...status });
      }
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

  const visualPerception = new VisualPerceptionLayer(browserManager);
  const pageUnderstanding = new PageUnderstandingService(browserManager);

  // Inicializar modelos embarcados
  const embeddedModels = new EmbeddedModels({ getSidecar: () => rustSidecar });
  // Laya is part of the browser core, not an optional agent-panel model.
  // Construct it with the application services and warm it as soon as the
  // extension graph is available below.
  let onLayaReady: () => void = () => {};
  const layaDecisionClient = new RustLayaDecisionClient(() => rustSidecar, (event) => {
      if (event.state === 'ready') onLayaReady();
      if (event.received === undefined) {
        appendSessionLog({ event: 'laya-lifecycle', ...event });
        console.log(`[Laya] Ciclo de vida: ${event.state}`);
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('laya-progress', event);
      }
  });
  const decisionGate = new DecisionGate(layaDecisionClient, {
    mode: settingsCache.laya?.mode ?? 'active',
    // The pinned ONNX model needs ~0.9 s per warm two-question inference on
    // the reference Apple Silicon host; 100 ms made every active gate time out.
    // This remains bounded, and Laya initialization itself is still detached
    // from browser startup above.
    timeoutMs: DEFAULT_DECISION_TIMEOUT_MS,
    thresholds: settingsCache.laya ? {
      'pre-execution': settingsCache.laya.thresholds.preExecution,
      'post-observation': settingsCache.laya.thresholds.postObservation,
      'loop-recovery': settingsCache.laya.thresholds.loopRecovery,
    } : undefined,
    onEvent: (event) => appendSessionLog({ event: 'laya-decision', ...event }),
  });
  onLayaReady = () => decisionGate.resetCircuit();

  // Re-inicializar ActionAgent com dependências
  actionAgent.visualPerception = visualPerception;
  // Qwen loads on task demand; ShowUI loads only when visual grounding is needed.

  extensions = {
    actionAgent,
    aiControl,
    browserManager,
    humanInteraction,
    pageUnderstanding,

    embeddedModels,
    layaDecisionClient,
    decisionGate,
    isBusy: false,
  };

  // Tentar configurar modelos automaticamente (só faz sentido para Ollama;
  // outros providers têm seus próprios modelos e não podem ser sobrescritos
  // pela lista do Ollama).
  setTimeout(() => {
    if (settingsCache.provider === 'ollama') {
      configureModelsOnStartup(async () => {
        const sidecar = rustSidecar;
        if (!sidecar) throw new Error('Rust sidecar is unavailable');
        return sidecar.listProviderModels('ollama', settingsCache.ollamaUrl);
      });
    }
  }, 1000);

  // Start downloading/loading the permanent browser decision service during
  // startup. Do not tie this to opening the agent panel or to a delayed timer.
  void layaDecisionClient.prepare().then((result) => {
    if (!result.success) {
      console.warn('[LayaStartup] Não foi possível preparar o Laya:', result.error);
    }
  });
}

let profileRegistry: ProfileRegistry;
let defaultProfileContext: ProfileContext;
let storageFactory: ProfileStorageFactory;
let profileSettingsService: ProfileSettingsService;
let sitePermissionStore: SitePermissionStore;
let sitePermissionBroker: SitePermissionBroker;
let historyService: HistoryService | null = null;
let sessionCoordinator: SessionCoordinator | null = null;
let downloadCoordinator: DownloadCoordinator | null = null;
let bookmarksService: BookmarksService | null = null;
let newTabService: NewTabService | null = null;

async function bootstrap(): Promise<void> {
  await app.whenReady();

  const userDataMigration = migrateLegacyUserData(app.getPath('userData'));
  if (userDataMigration.status === 'partial') {
    console.warn('[UserDataMigration] Migração de dados ybytu incompleta; o diretório original foi preservado:', userDataMigration.error);
  } else if (userDataMigration.status === 'migrated') {
    console.info('[UserDataMigration] Dados existentes preservados no diretório Oyvyo.', {
      filesCopied: userDataMigration.filesCopied,
      filesPreserved: userDataMigration.filesPreserved,
    });
  }

  // Load encrypted provider credentials before launching the sidecar. Values
  // are inherited only by that child process; they never enter JSONL requests.
  loadMainSettings();
  await loadApiKeys();
  providerCredentialFingerprint = JSON.stringify([
    settingsCache.apiKey,
    settingsCache.anthropicApiKey,
    settingsCache.geminiApiKey,
  ]);

  // Start the independently packaged Rust process without tying browser startup
  // to model readiness or sidecar availability.
  const sidecarPath = process.env.OYVYO_AGENT_BIN || (app.isPackaged
    ? path.join(process.resourcesPath, 'bin', process.platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent')
    : path.resolve(process.cwd(), 'target/release', process.platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent'));
  console.info('[RustSidecar] Executable selected:', path.resolve(sidecarPath));
  const bundledLlamaServer = app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'llama', process.platform === 'win32' ? 'llama-server.exe' : 'llama-server')
    : path.resolve(process.cwd(), 'build-resources/llama-runtime', process.platform === 'win32' ? 'llama-server.exe' : 'llama-server');
  const layaRevision = '68f27dfe5a27a54fb2b1fefc432f43f972e90868';
  const onnxRuntimeName = process.platform === 'win32' ? 'onnxruntime.dll' : process.platform === 'darwin' ? 'libonnxruntime.1.30.0.dylib' : 'libonnxruntime.so.1';
  const onnxRuntimePath = process.env.OYVYO_ONNXRUNTIME || (app.isPackaged
    ? path.join(process.resourcesPath, 'bin', 'onnxruntime', onnxRuntimeName)
    : path.resolve(process.cwd(), 'build-resources/onnxruntime', onnxRuntimeName));
  rustSidecar = new RustSidecarClient({
    executablePath: sidecarPath,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      TMPDIR: process.env.TMPDIR,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      SystemRoot: process.env.SystemRoot,
      OYVYO_MODELS_DIR: path.join(app.getPath('userData'), 'models'),
      OYVYO_USER_DATA_DIR: app.getPath('userData'),
      OYVYO_LLAMA_SERVER: process.env.OYVYO_LLAMA_SERVER || bundledLlamaServer,
      OYVYO_LAYA_MODEL_DIR: path.join(app.getPath('userData'), 'models', 'laya', 'laya-english', layaRevision),
      OYVYO_ONNXRUNTIME: onnxRuntimePath,
      OYVYO_OLLAMA_API_KEY: settingsCache.apiKey || process.env.OLLAMA_API_KEY,
      OYVYO_ANTHROPIC_API_KEY: settingsCache.anthropicApiKey,
      OYVYO_GEMINI_API_KEY: settingsCache.geminiApiKey,
    },
    onStatus: (status) => {
      if (status.state === 'error') console.warn('[RustSidecar] Agente Rust indisponível:', status.error);
      if (status.state === 'ready' || status.state === 'warming') {
        console.info('[RustSidecar] Handshake:', {
          buildVersion: status.buildVersion ?? 'unknown',
          capabilities: status.capabilities,
        });
        if (!status.capabilities.includes('providers.macro-planning')) {
          console.warn('[RustSidecar] The selected executable does not advertise providers.macro-planning.');
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('rust-sidecar-status', status);
    },
  });
  ipcMain.handle('rust-sidecar-status', () => rustSidecar?.status ?? { state: 'stopped', capabilities: [] });
  void rustSidecar.start();

  // 1. Verify security prerequisites from restore-browser-security-boundaries
  assertSecurityPrerequisites();

  // 2. Register store manifests and initialize Profile Foundation
  registerHistoryStoreManifest();
  registerSessionStoreManifests();
  registerDownloadsStoreManifest();
  registerBookmarksStoreManifest();
  registerNewTabStoreManifest();

  if (!storeManifestRegistry.hasStore('settings')) {
    storeManifestRegistry.registerStore({ kind: 'settings', version: 1, description: 'Application settings' });
    storeManifestRegistry.registerStore({ kind: 'permissions', version: 1, description: 'Site permissions' });
    storeManifestRegistry.registerStore({ kind: 'credentials', version: 1, description: 'Password manager' });
  }

  profileRegistry = new ProfileRegistry();
  await profileRegistry.initialize('Default');
  defaultProfileContext = profileRegistry.getDefaultProfileContext();

  storageFactory = new ProfileStorageFactory();

  // Initialize canonical browser default settings and profile administration IPC
  profileSettingsService = initializeBrowserProfilesDefaultSettings(profileRegistry, storageFactory);
  storeManifestRegistry.lock();

  // Initialize history service and session coordinator
  historyService = new HistoryService({
    storageFactory,
    persistence: {
      read: async (profileId, kind) => {
        if (!rustSidecar) throw new Error('Rust sidecar is unavailable');
        return rustSidecar.readProfileStore(profileId, kind);
      },
      write: async (profileId, kind, schemaVersion, data) => {
        if (!rustSidecar) throw new Error('Rust sidecar is unavailable');
        await rustSidecar.writeProfileStore(profileId, kind, schemaVersion, data);
      },
    },
  });
  const restoredWindowIds = new Map<string, string>();
  let restoredPrimaryClaimed = false;
  const resolveRestoredWindowId = (persistedWindowId: string | undefined, context: ProfileContext): string => {
    const mainWindowId = `window-${mainWindow?.id ?? 'primary'}`;
    const mainContext = mainWindow ? windowContextRegistry.getContextForWindow(mainWindow) : undefined;
    const canClaimPrimary = mainContext?.id === context.id && mainContext.partition === context.partition;
    if (canClaimPrimary && (!persistedWindowId || persistedWindowId === 'window-primary' || persistedWindowId === mainWindowId || !restoredPrimaryClaimed)) {
      if (persistedWindowId) restoredPrimaryClaimed = true;
      return mainWindowId;
    }
    const restoreKey = `${context.id}:${context.partition}:${persistedWindowId ?? 'window-primary'}`;
    const mapped = restoredWindowIds.get(restoreKey);
    if (mapped && BrowserWindow.fromId(Number(mapped.replace(/^window-/, '')))) return mapped;

    const restoredWindow = new BrowserWindow(
      createSecureBrowserWindowOptions('main_window', {
        width: 1200,
        height: 800,
        title: 'Oyvyo — AI-Powered Web Browser',
        webPreferences: { preload: path.join(__dirname, 'preload.js') },
      })
    );
    registerShellShortcuts(restoredWindow);
    const actualWindowId = `window-${restoredWindow.id}`;
    restoredWindowIds.set(restoreKey, actualWindowId);
    windowContextRegistry.bindWindow(restoredWindow, context);
    tabDomain.registerWindow({ id: actualWindowId, profileId: context.id, partition: context.partition });
    restoredWindow.on('closed', () => {
      const collection = tabDomain.getWindow(actualWindowId);
      if (collection?.orderedTabIds.length === 0) tabDomain.removeWindow(actualWindowId);
      windowContextRegistry.unbindWindow(restoredWindow);
      if (restoredWindowIds.get(restoreKey) === actualWindowId) restoredWindowIds.delete(restoreKey);
    });
    const htmlPath = path.join(__dirname, 'ui', 'index.html');
    if (fs.existsSync(htmlPath)) void restoredWindow.loadFile(htmlPath).catch(() => {});
    return actualWindowId;
  };

  sessionCoordinator = new SessionCoordinator({
    tabRestoreHandler: {
      openTab: (url, ctx, activate, options) => {
        const targetWindowId = resolveRestoredWindowId(options?.windowId, ctx);
        if (options?.closingPolicy) tabDomain.setClosingPolicy(targetWindowId, options.closingPolicy);
        const tabId = createTab(url, ctx, {
          id: options?.id,
          openerTabId: undefined,
          activation: activate ? 'foreground' : 'background',
          pinned: options?.pinned,
          groupId: options?.groupId,
          muted: options?.muted,
          targetWindowId,
        });
        const tab = getBrowserTabs().get(tabId);
        if (tab) {
          if (options?.title) tab.title = options.title;
          if (options?.favicon) tab.favicon = options.favicon;
        }
        if (activate) switchToTab(tabId);
        return tabId;
      },
      restoreGroup: (group, context, persistedWindowId) => {
        const targetWindowId = resolveRestoredWindowId(persistedWindowId, context);
        return restoreTabGroup({
          id: group.id,
          windowId: targetWindowId,
          name: group.name,
          color: group.color,
          collapsed: Boolean(group.collapsed),
          orderedMemberIds: [...group.orderedMemberIds],
        }, targetWindowId);
      },
    },
    storageFactory,
    persistence: {
      read: async (profileId, kind) => {
        if (!rustSidecar) throw new Error('Rust sidecar is unavailable');
        return rustSidecar.readProfileStore(profileId, kind);
      },
      write: async (profileId, kind, schemaVersion, data) => {
        if (!rustSidecar) throw new Error('Rust sidecar is unavailable');
        await rustSidecar.writeProfileStore(profileId, kind, schemaVersion, data);
      },
    },
  });

  // Initialize bookmarks service and new tab service
  bookmarksService = new BookmarksService({ storageFactory });
  registerBookmarksIpcHandlers(bookmarksService);

  newTabService = new NewTabService({
    storageFactory,
    historyService: historyService || undefined,
  });
  registerNewTabIpcHandlers({
    newTabService,
    onSearch: async (query, sender) => {
      const tabs = getBrowserTabs();
      const senderWindowId = getTabWindowIdForWebContents(sender) ?? undefined;
      const activeForSender = getActiveTabIdForWindow(senderWindowId);
      const targetTab = Array.from(tabs.values()).find((t) => t.view?.webContents?.id === sender.id) ||
        (activeForSender ? tabs.get(activeForSender) : undefined) ||
        (getActiveTab() ?? undefined);
      if (!targetTab) return;

      const context = windowContextRegistry.getContextForSender(sender) || defaultProfileContext;
      let effectiveSearch;
      try {
        const settings = await profileSettingsService.getSettings(context);
        effectiveSearch = settings.search?.providers?.find((p) => p.id === settings.search?.defaultProviderId) || settings.search?.providers?.[0];
        } catch {
          // Use the configured search provider fallback.
        }

      const resolution = resolveOmniboxInput(query, effectiveSearch);
      const targetUrl = getNavigableUrl(resolution);
      if (!targetUrl) return;
      void navigateTab(targetTab.id, targetUrl);
    },
    onFocusOmnibox: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('navigation:focus-location');
      }
    },
  });

  downloadCoordinator = new DownloadCoordinator({
    getDefaultDownloadDirectory: async (profileId) => {
      if (profileSettingsService) {
        const settings = await profileSettingsService.getSettings({ id: profileId } as any);
        return {
          askEveryTime: Boolean(settings.downloads?.askEveryTime),
          downloadDirectory: settings.downloads?.downloadDirectory,
        };
      }
      return { askEveryTime: false };
    },
    storageFactory,
  });
  downloadCoordinator.attachToSession(session.defaultSession);

  // Register session restore provider with StartupCoordinator
  startupCoordinator.registerSessionRestoreProvider(sessionCoordinator);

  // Initialize site permission store & central broker
  sitePermissionStore = new SitePermissionStore({
    profileContext: defaultProfileContext,
    storageFactory,
  });
  await sitePermissionStore.initialize();


  sitePermissionBroker = new SitePermissionBroker({
    getTabIdForWebContents: (wc) => {
      for (const tab of getBrowserTabs().values()) {
        if (tab.view?.webContents?.id === wc.id) return tab.id;
      }
      return undefined;
    },
    permissionStore: sitePermissionStore,
  });

  sitePermissionBroker.setPromptRequestedListener((event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('site-permission-prompt-requested', event);
    }
  });

  privateWindowCoordinator.setPermissionStore(sitePermissionStore);

  // Register session handlers and cookie policy on default session
  sitePermissionBroker.registerSessionHandlers(session.defaultSession, 'default');
  cookiePolicyService.attachToSession(session.defaultSession);

  // Initialize omnibox suggestion service and navigation IPC
  registerNavigationErrorPage();
  const suggestionService = new OmniboxSuggestionService({
    getBookmarks: async (ctx) => {
      if (bookmarksService) {
        try {
          const items = await bookmarksService.query(ctx, '');
          return items
            .filter((b): b is typeof b & { url: string } => typeof b.url === 'string' && Boolean(b.url))
            .map((b) => ({
              favicon: b.favicon,
              title: b.title,
              url: b.url,
            }));
        } catch {
          return [];
        }
      }
      return [];
    },
    getHistory: async (ctx, query, limit) => {
      if (historyService) {
        const res = await historyService.queryHistory(ctx, { limit, query });
        return (res.items || []).map((e: any) => ({
          favicon: e.favicon,
          lastVisited: e.lastVisitTime,
          title: e.title || e.url,
          url: e.url,
          visitCount: e.visitCount,
        }));
      }
      return [];
    },
    getOpenTabs: async () => {
      return Array.from(getBrowserTabs().values()).map((t) => ({
        favicon: t.favicon,
        id: t.id,
        title: t.title || t.url,
        url: t.url,
      }));
    },
  });

  const navigationIpc = new NavigationIpcManager({
    profileSettingsService,
    suggestionService,
  });
  navigationIpc.registerHandlers();

  // Register new tab provider with StartupCoordinator
  startupCoordinator.registerNewTabProvider({
    openNewTab: async (context, url) => {
      const targetUrl = url || 'oyvyo://newtab';
      const tabId = createTab(targetUrl, context);
      switchToTab(tabId);
    },
  });

  const migrationCoordinator = new DefaultMigrationCoordinator({ storageFactory });
  migrationCoordinator.registerLegacyAdapter({
    domain: 'settings',
    sourceFilePath: path.join(process.cwd(), 'settings.json'),
    targetStoreKind: 'settings',
  });

  try {
    await migrationCoordinator.migrateDefaultProfile(defaultProfileContext);
  } catch (migErr) {
    console.warn('[Main] Legacy migration check for Default profile:', migErr);
  }

  // Sanitizar User-Agent removendo tokens do Electron/app que provocam bloqueio
  // de autenticação OAuth (ex: erro "403 disallowed_useragent" do Google).
  const cleanUa = sanitizeBrowserUserAgent(app.userAgentFallback || '');
  if (cleanUa) {
    app.userAgentFallback = cleanUa;
    try {
      session.defaultSession.setUserAgent(cleanUa);
    } catch {
      // Ignorar se session ainda não estiver pronta
    }
  }

  // Inicializar páginas internas e rotas seguras
  registerBuiltInPages();
  internalPageRegistry.initializeProtocolHandler();

  // Tratamento seguro de falhas TLS/SSL: rejeitar certificados inválidos e redirecionar para a página interna
  app.on('certificate-error', (event, webContents, url, error, _certificate, callback) => {
    event.preventDefault();
    callback(false); // Rejeitar certificado inseguro

    const sanitized = sanitizeTlsDiagnostics(url, error);
    console.warn(`[TLS Security] Certificado rejeitado para ${sanitized.host} (${sanitized.errorCategory})`);

    const errorUrl = `oyvyo://cert-error?host=${encodeURIComponent(sanitized.host)}&error=${encodeURIComponent(sanitized.errorCategory)}`;
    if (webContents && !webContents.isDestroyed()) {
      webContents.loadURL(errorUrl).catch(() => {});
    }
  });

  // Register settings runtime deps (extensions/bridge accessors) so the
  // settings module can reach main.ts-owned state without a circular import.
  registerSettingsRuntime({
    getExtensions: () => extensions,
    getBridge: () => bridge,
    onProviderCredentialsChanged: () => {
      const keys = {
        OYVYO_OLLAMA_API_KEY: settingsCache.apiKey || process.env.OLLAMA_API_KEY,
        OYVYO_ANTHROPIC_API_KEY: settingsCache.anthropicApiKey,
        OYVYO_GEMINI_API_KEY: settingsCache.geminiApiKey,
      };
      const fingerprint = JSON.stringify(Object.values(keys));
      if (fingerprint === providerCredentialFingerprint) return;
      providerCredentialFingerprint = fingerprint;
      pendingProviderCredentialEnv = keys;
      if (providerCredentialRestartTimer) return;
      const restartWhenIdle = () => {
        if (extensions?.isBusy) {
          providerCredentialRestartTimer = setTimeout(restartWhenIdle, 500);
          providerCredentialRestartTimer.unref?.();
          return;
        }
        providerCredentialRestartTimer = undefined;
        const latestCredentials = pendingProviderCredentialEnv;
        pendingProviderCredentialEnv = undefined;
        if (latestCredentials) {
          void rustSidecar?.restartWithEnvironment(latestCredentials).catch((error: unknown) => {
            console.warn('[RustSidecar] Provider credentials refresh failed:', error instanceof Error ? error.name : 'unknown');
          });
        }
      };
      restartWhenIdle();
    },
  });
  registerTabsRuntime({
    getMainWindow: () => mainWindow,
    getWindowById: (windowId) => {
      const rawId = windowId.startsWith('window-') ? Number(windowId.slice('window-'.length)) : Number.NaN;
      if (!Number.isSafeInteger(rawId)) return null;
      return BrowserWindow.fromId(rawId) ?? null;
    },
    isBusy: () => extensions?.isBusy ?? false,
    getBrowserManager: () => browserManager,
    getHistoryService: () => historyService,
    getSessionCoordinator: () => sessionCoordinator,
    openTabInNewWindow: async (tab, context) => {
      if (extensions?.isBusy) return false;
      const win = new BrowserWindow(
        createSecureBrowserWindowOptions('main_window', {
          width: 1200,
          height: 800,
          title: 'Oyvyo — AI-Powered Web Browser',
          webPreferences: { preload: path.join(__dirname, 'preload.js') },
        })
      );
      registerShellShortcuts(win);
      const windowId = `window-${win.id}`;
      try {
        windowContextRegistry.bindWindow(win, context);
        tabDomain.registerWindow({ id: windowId, profileId: context.id, partition: context.partition });
        const loaded = await transferTabToWindow(tab.id, windowId);
        if (!loaded) {
          try { win.close(); } catch { /* best effort */ }
          return false;
        }
        win.on('closed', () => {
          const collection = tabDomain.getWindow(windowId);
          if (collection?.orderedTabIds.length === 0) tabDomain.removeWindow(windowId);
          windowContextRegistry.unbindWindow(win);
        });
        const htmlPath = path.join(__dirname, 'ui', 'index.html');
        if (fs.existsSync(htmlPath)) await win.loadFile(htmlPath);
        return true;
      } catch (error) {
        console.warn('[Main] Failed to open tab in a new window:', error);
        try { win.close(); } catch { /* best effort */ }
        return false;
      }
    },
  });
  registerChatRuntime({
    getExtensions: () => extensions,
    getBridge: () => bridge,
    appendSessionLog,
    getSidecar: () => rustSidecar,
    lockWindow: lockWindowForAgent,
    unlockWindow: unlockWindowForAgent,
  });

  ensureLogDirectory();

  // Register IPC handlers BEFORE creating the window, so the UI can invoke
  // them (e.g. tab-get-list) as soon as it loads.
  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    getExtensions: () => extensions,
    getBrowserManager: () => browserManager,
    getHistoryService: () => historyService,
    getSidecar: () => rustSidecar,
  });


  registerSitePermissionIpc({
    broker: sitePermissionBroker,
    getMainWindowWebContentsId: () => mainWindow?.webContents.id,
  });

  registerPrivacyIpc({
    getSessionForPartition: (partition) => {
      if (partition === 'default') return session.defaultSession;
      if (partition.startsWith('private')) return privateWindowCoordinator.getPrivateSession() ?? undefined;
      return session.fromPartition(partition);
    },
    getMainWindowWebContentsId: () => mainWindow?.webContents.id,
  });

  if (historyService) {
    registerHistoryIpc({
      historyService,
      getSessionStoreForProfile: async (pId) => {
        const pCtx = profileRegistry.getProfileContext(pId) || defaultProfileContext;
        return sessionCoordinator ? await sessionCoordinator.getStoreForProfile(pCtx) : null;
      },
    });
  }

  if (sessionCoordinator) {
    registerSessionIpc({
      sessionCoordinator,
    });
  }

  if (downloadCoordinator) {
    registerDownloadIpc({
      coordinator: downloadCoordinator,
      getMainWindow: () => mainWindow,
    });
  }

  registerPageToolsIpc();



  if (settingsCache.aiControlEnabled) {
    try {
      await aiControl.initVirtualDevices();
      console.info(
        '[Main] initVirtualDevices executado (aiControlEnabled=true) — robotjs ativo',
      );
    } catch (error) {
      console.error('[Main] initVirtualDevices falhou:', error);
    }
  } else {
    console.info(
      '[Main] initVirtualDevices ignorado (aiControlEnabled=false) — apenas a automação física via robotjs está desativada; CDP continua disponível',
    );
  }

  await initialiseAgents();
  if (!extensions) {
    throw new Error(t('error.failed_bootstrap_agents', undefined, settingsCache.language as any));
  }

  await createMainWindow();

  if (process.env.OYVYO_ENABLE_LOCAL_WS === 'true') {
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
      if (!result.success && result.error) {
        bridge?.broadcast({ type: 'chat', text: result.error, success: false });
      }
    });
    bridge.onSettings(async (payload) => {
      const next = coerceSettings(payload);
      if (!next) {
        return;
      }
      await applyAgentSettings(next);
      broadcastSettings();
    });
  }

  // Share initial configuration with connected clients
  broadcastSettings();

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
  await rustSidecar?.stop().catch((error) => {
    console.warn('[RustSidecar] Falha ao encerrar sidecar:', error);
  });
  await extensions?.embeddedModels?.unload(true);
  appendSessionLog({ event: 'session-end' });

  if (sessionCoordinator && mainWindow && !mainWindow.isDestroyed()) {
    const context = windowContextRegistry.getContextForWindow(mainWindow) || defaultProfileContext;
    const tabList = Array.from(getBrowserTabs().values());
    const activeTab = getActiveTab();
    const activeIndex = activeTab ? tabList.findIndex((t) => t.id === activeTab.id) : 0;
    try {
      await sessionCoordinator.handleCleanShutdown(context, [
        {
          id: `win-${mainWindow.id}`,
          tabs: tabList.map((t) => ({ id: t.id, url: t.url, title: t.title, favicon: t.favicon })),
          activeTabIndex: Math.max(0, activeIndex),
          bounds: mainWindow.getBounds(),
          isMaximized: mainWindow.isMaximized(),
          partition: context.partition,
        },
      ]);
    } catch (err) {
      console.warn('[Main] Error handling clean session shutdown:', err);
    }
  }

  if (historyService) {
    historyService.closeAll();
  }
  if (sessionCoordinator) {
    sessionCoordinator.closeAll();
  }
  if (bookmarksService) {
    bookmarksService.closeAll();
  }
  if (newTabService) {
    newTabService.closeAll();
  }

  if (extensions?.embeddedModels) {
    await extensions.embeddedModels.unload(true).catch((error) => {
      console.warn('[Main] Error unloading embedded models:', error);
    });
  }

  if (extensions?.layaDecisionClient) {
    await extensions.layaDecisionClient.unload(true).catch((error) => {
      console.warn('[Main] Error unloading Laya decision model:', error);
    });
  }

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
