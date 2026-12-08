import { agentRuntimePaths } from './main/agent_runtime_paths';
import { startSidecarAndDeferCredentialSync } from './main/sidecar_startup';
import { RecoveredTaskDeliveryStore, registerRecoveredTaskDeliveryIpc } from './main/recovered_task_delivery';
import { registerOperationalRecoveryIpc } from './main/operational_recovery_ipc';
import { claimRecoveryDestination } from './main/operational_recovery_destination';
import { TerminalContinuationStore } from './main/terminal_continuation_store';
import { TerminalResultInbox } from './main/terminal_result_inbox';
import { registerTerminalResultIpc } from './main/terminal_result_ipc';
import { AsyncTerminalTaskJournal } from './main/async_terminal_task_journal';
import { attachNormalWindowCloseCoordinator } from './main/window_close_coordinator';
import { agentShutdownBarrier } from './main/agent_shutdown_barrier';
import { appendSanitizedDiagnostic, opaqueDiagnosticReference } from './security/agent_diagnostics';
import { safeErrorNameForLog } from './security/log_redaction';
import { configureAgentDataPolicies, getAgentDataPolicies, registerAgentDataPolicyManifest } from './security/agent_data_policy';
import { providerCredentialEnvironment } from './security/provider_credentials';
import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, Menu, session, desktopCapturer, dialog, webContents } from 'electron';
import { BrowserManager } from './core/browser_manager';
import { RustSidecarClient, type PlanningMetricPhase, type ProviderTransportOutcome, type QueueMetricStage } from './core/rust_sidecar_client';
import { ShutdownCoordinator } from './main/shutdown_coordinator';
import { AIControl } from './ai/ai_control_mode';
import { HumanInteraction } from './ai/human_interaction';
import { ActionAgent } from './agents/action_agent';
import { sharedPermissionManager } from './agents/agent_permissions';
import { pageToolsDispatcher } from './tools/page_tools_dispatcher';

import { VisualPerceptionLayer } from './ai/visual_perception';
import { PageUnderstandingService } from './ai/page_understanding_service';
import type { EmbeddedModels } from './ai/embedded_models';
import type { DecisionGate } from './ai/decision_gate';
import type { RustLayaDecisionClient } from './ai/rust_laya_client';
import { t } from './i18n/i18n';
import {
  settingsCache,
  loadMainSettings,
  loadApiKeys,
  registerSettingsRuntime,
} from './main/settings';
import {
  createTab,
  switchToTab,
  closeTab,
  closeTabAndWait,
  claimTaskWindowCloseCoordinator,
  getActiveTab,
  getBrowserTabs,
  getTabsForContext,
  captureClosingWindow,
  cancelClosingWindow,
  captureSessionByProfile,
  notifySessionChanged,
  getWindowRefForTab,
  getActiveTabIdForWindow,
  getTabInteractionSnapshot,
  getTabWindowIdForWebContents,
  getTabPreferences,
  updateAllTabsBounds,
  registerTabsRuntime,
  handleTabKeyboardShortcut,
  suspendInactiveTabs,
  restoreTabGroup,
  tabDomain,
  transferTabToWindow,
  navigateTab,
  notifyTabsList,
  detachTabDebugger,
} from './main/tabs';
export { suspendInactiveTabs };
import { attachmentVault } from './main/attachment_continuity';
import { chatAttachments } from './attachments/store';
import { retireAttachmentTasks, restoreAttachmentChat, handleTerminalChatContinuation, handleOperationalChatRecovery, registerChatRuntime } from './main/chat';
import { registerIpcHandlers } from './main/ipc';
import { migrateLegacyUserData } from './main/user_data_migration';
import { resolveSessionLogDirectory } from './main/session_log_directory';

import { internalPageRegistry } from './security/internal_page_registry';
import {
  isExplicitInsecureDevModeAllowed,
  createSecureBrowserWindowOptions,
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
import { BrowserSessionRegistry } from './security/browser_session_registry';
import { HistoryService } from './history/history_service';
import { registerHistoryStoreManifest } from './history/history_store';
import { registerHistoryIpc } from './history/history_ipc';
import { sessionWindowId, bindSessionWindow } from './session/window_identity';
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
import { ProfileSwitchSequence } from './profiles/profile_switch_sequence';


// Register privileged custom schemes before app ready
internalPageRegistry.registerPrivilegedSchemes();

// Chromium switches: Only safe switches in production
if (isExplicitInsecureDevModeAllowed()) {
  app.commandLine.appendSwitch('disable-web-security');
  app.commandLine.appendSwitch('ignore-certificate-errors');
}
const REMOTE_DEBUG_PORT = 9336;

// 2. Delay side-effects like Date API or FS calls
let LOG_DIR = '';
let SESSION_LOG = '';


export interface AgentExtensions {
  actionAgent: ActionAgent;
  aiControl: AIControl;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
  pageUnderstanding: PageUnderstandingService;

  embeddedModels?: EmbeddedModels;
  layaDecisionClient?: RustLayaDecisionClient;
  decisionGate?: DecisionGate;
  isBusy: boolean;
}

let extensions: AgentExtensions | null = null;
let mainWindow: BrowserWindow | null = null;
let rustSidecar: RustSidecarClient | null = null;
let benchmarkResourceMetricsTimer: NodeJS.Timeout | undefined;
let providerCredentialFingerprint = '';
let pendingProviderCredentialEnv: Record<string, string | undefined> | undefined;
let providerCredentialRestartTimer: NodeJS.Timeout | undefined;
let providerCredentialSyncQueue: Promise<void> = Promise.resolve();
let providerCredentialSyncCount = 0;
let providerCredentialRefreshNeeded = false;

const browserManager = new BrowserManager({
  host: '127.0.0.1',
  port: REMOTE_DEBUG_PORT,
  ...(process.env.OYVYO_BENCHMARK_IPC_METRICS === '1' ? {
    onScreenshotMetrics: (metric: { outcome: 'captured' | 'unavailable' | 'failed'; bytes: number; durationMs: number }) => {
      console.info('[OyvyoScreenshotMetric]', JSON.stringify(metric));
    },
  } : {}),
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
  if (captureOptions?.signal?.aborted) return undefined;
  const tab = tabId ? getBrowserTabs().get(tabId) : getActiveTab();
  if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
    try {
      const image = await tab.view.webContents.capturePage();
      if (captureOptions?.signal?.aborted) return undefined;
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
      console.warn('[BrowserManager] Native capturePage failed:', safeErrorNameForLog(err));
    }
  }
  return undefined;
});


const aiControl = new AIControl();


function ensureLogDirectory(): void {
  if (!LOG_DIR) {
    LOG_DIR = resolveSessionLogDirectory({
      isPackaged: app.isPackaged,
      cwd: process.cwd(),
      userDataPath: app.getPath('userData'),
    });
  }
  if (!SESSION_LOG) {
    SESSION_LOG = path.join(
      LOG_DIR,
      `session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
  }
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
  }
}

function appendSessionLog(entry: Record<string, unknown>): void {
  ensureLogDirectory();
  appendSanitizedDiagnostic(SESSION_LOG, entry);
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

const windowCloseState = new WeakMap<BrowserWindow, { handling: boolean; allowClose: boolean }>();

// Electron closes windows asynchronously. All saves for one quit must see
// the same tabs, even after another window has already drained its views.
let quitSession: ReturnType<typeof captureSessionByProfile> | undefined;

function cancelQuitSession(): void {
  quitSession = undefined;
  quitWasRequested = false;
}

function attachWindowCloseCoordinator(ownerWindow: BrowserWindow, context: ProfileContext): void {
  // The private coordinator owns tab draining, active-download decisions and
  // ephemeral-session cleanup for private windows. A second close listener
  // would issue the same tab close requests concurrently.
  if (context.partition.startsWith('private:')) return;
  const state = attachNormalWindowCloseCoordinator(ownerWindow, {
    capture: () => {
      const originalSnapshot = captureClosingWindow(ownerWindow, context);
      return { tabIds: originalSnapshot.tabs.map(tab => tab.id), persist: async () => {
        if (shutdownCoordinator.completed || !sessionCoordinator) return;
        const quitting = quitSession?.get(context.id);
        if (quitting) {
          await sessionCoordinator.saveSnapshotNow(context, quitting.windows);
          return;
        }
        const windows = captureSessionByProfile().get(context.id)?.windows ?? [];
        const profileWindows = windows.filter(window => window.id !== originalSnapshot.id);
        profileWindows.push(originalSnapshot);
        await sessionCoordinator.saveSnapshotNow(context, profileWindows);
      } };
    },
    onRefused: async () => {
      cancelQuitSession();
      cancelClosingWindow(ownerWindow);
      await sessionCoordinator?.flushPendingSaves();
    },
    onError: error => {
      cancelQuitSession();
      cancelClosingWindow(ownerWindow);
      if (!ownerWindow.isDestroyed()) ownerWindow.webContents.send('tab-operation-error', {
        code: 'WINDOW_CLOSE_PERSISTENCE_FAILED', message: 'Não foi possível salvar a sessão; a janela permanece aberta.',
      });
      console.warn('[Main] Could not complete window close:', safeErrorNameForLog(error));
    },
  });
  windowCloseState.set(ownerWindow, state);
}

async function dispatchWindowStartup(
  win: BrowserWindow, context: ProfileContext, settings: import('./profiles/settings_schemas').BrowserDefaultSettings,
  isCurrent: () => boolean = () => !win.isDestroyed(),
): Promise<void> {
  const coordinator = sessionCoordinator;
  if (!coordinator) throw new Error('Session coordinator unavailable at startup');
  await coordinator.withProtectedSnapshot(context.id, async () => {
    const store = await coordinator.getStoreForProfile(context);
    let startupSettings = settings;
    if (store.wasUncleanShutdown() && store.getRecoverableSnapshot()?.windows.length && isCurrent()) {
      const choice = await dialog.showMessageBox(win, {
        type: 'question', message: 'Restaurar as janelas e abas da sessão interrompida?',
        buttons: ['Restaurar sessão', 'Iniciar nova sessão'], defaultId: 0, cancelId: 0,
      });
      if (!isCurrent()) return;
      if (choice.response === 0) {
        startupSettings = { ...settings, startup: { ...settings.startup, mode: 'restore' } };
      } else {
        await store.discardCrashSnapshot();
      }
    }
    if (!isCurrent()) return;
    await startupCoordinator.dispatchStartup(context, startupSettings, `window-${win.id}`, isCurrent);
    if (isCurrent()) store.clearCrashState();
  });
  if (isCurrent()) notifySessionChanged();
}

async function createMainWindow(): Promise<void> {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow(
    createSecureBrowserWindowOptions('main_window', {
      width: 1200,
      height: 800,
      fullscreenable: isMac,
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
    attachWindowCloseCoordinator(mainWindow, defaultProfileContext);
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
      await dispatchWindowStartup(mainWindow, defaultProfileContext, browserSettings);
      const active = getActiveTab();
      initialTabId = active?.id || null;
    } catch (startupErr) {
      console.warn('[Main] StartupCoordinator dispatch failed; falling back to default new tab:', safeErrorNameForLog(startupErr));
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

  const closedWindow = mainWindow;
  const closedWindowId = `window-${closedWindow.id}`;
  closedWindow.on('closed', () => {
    const ownedTabIds = [...getBrowserTabs().values()]
      .filter((tab) => (tab.windowId ?? closedWindowId) === closedWindowId)
      .map((tab) => tab.id);
    sharedPermissionManager.cancelForTabs(ownedTabIds);
    for (const tabId of ownedTabIds) {
      closeTab(tabId, { forceCloseForClosedOwner: true, includePinned: true });
    }
    if (tabDomain.getWindow(closedWindowId)?.orderedTabIds.length === 0) tabDomain.removeWindow(closedWindowId);
    windowContextRegistry.unbindWindow(closedWindow);
    if (mainWindow === closedWindow) mainWindow = null;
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
    evaluateAgent: expression => browserManager.evaluateAgent(expression),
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

  // Re-inicializar ActionAgent com dependências
  actionAgent.visualPerception = visualPerception;
  // Qwen loads on task demand; ShowUI loads only when visual grounding is needed.

  extensions = {
    actionAgent,
    aiControl,
    browserManager,
    humanInteraction,
    pageUnderstanding,

    isBusy: false,
  };



}

let terminalJournal: AsyncTerminalTaskJournal | undefined;
let terminalResultInbox:TerminalResultInbox|undefined;
let terminalContinuations:TerminalContinuationStore|undefined;
const recoveredTaskDeliveries = new RecoveredTaskDeliveryStore();
let profileRegistry: ProfileRegistry;
let defaultProfileContext: ProfileContext;
let storageFactory: ProfileStorageFactory;
let profileSettingsService: ProfileSettingsService;
let sitePermissionStore: SitePermissionStore;
let sitePermissionBroker: SitePermissionBroker;
let historyService: HistoryService | null = null;
let sessionCoordinator: SessionCoordinator | null = null;
let downloadCoordinator: DownloadCoordinator | null = null;
let browserSessionRegistry: BrowserSessionRegistry | null = null;
let bookmarksService: BookmarksService | null = null;
let newTabService: NewTabService | null = null;

async function bootstrap(): Promise<void> {
  await app.whenReady();

  // Set the product identity before creating any profile or private session.
  const engineUserAgent = app.userAgentFallback.replace(/\s+(?:oyvyo|electron)\/\S+/gi, '');
  app.userAgentFallback = `${engineUserAgent} Oyvyo/${app.getVersion()}`;

  Menu.setApplicationMenu(process.platform === 'darwin'
    ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
    : null);

  const userDataMigration = migrateLegacyUserData(app.getPath('userData'));
  if (userDataMigration.status === 'partial') {
      console.warn('[UserDataMigration] Migração de dados ybytu incompleta; o diretório original foi preservado:', safeErrorNameForLog(userDataMigration.error));
  } else if (userDataMigration.status === 'migrated') {
    console.info('[UserDataMigration] Dados existentes preservados no diretório Oyvyo.', {
      filesCopied: userDataMigration.filesCopied,
      filesPreserved: userDataMigration.filesPreserved,
    });
  }

  // Credential storage can block on the macOS Keychain while the session is
  // locked. Start the read in the background so vault availability cannot
  // prevent the browser window from opening. Values stay out of JSONL requests.
  loadMainSettings();
  providerCredentialFingerprint = JSON.stringify(Object.values(providerCredentialEnvironment(settingsCache)));
  const storedApiKeysLoaded = loadApiKeys();

  // Start the independently packaged Rust process without tying browser startup
  // to model readiness or sidecar availability.
  const runtimePaths = agentRuntimePaths({ packaged: app.isPackaged, platform: process.platform,
    resourcesPath: process.resourcesPath, cwd: process.cwd(), environment: process.env });
  const sidecarPath = runtimePaths.sidecar;
  console.info('[RustSidecar] Executable selected:', sidecarPath);
  rustSidecar = new RustSidecarClient({
    executablePath: sidecarPath,
    ...(process.env.OYVYO_BENCHMARK_IPC_METRICS === '1' ? {
      onRequestMetrics: (metric: { category: string; requestBytes: number; responseBytes: number; durationMs: number; cancelAckMs?: number; outcome: string }) => {
        console.info('[OyvyoIpcMetric]', JSON.stringify(metric));
      },
      onProviderTransportMetrics: (metric: { durationMs: number; outcome: ProviderTransportOutcome; requestSequence?: number; requestBodyBytes?: number; responseBodyBytes?: number; imageCount?: number; imageBase64Bytes?: number; visualCaptureId?: string; visualCapturePresent?: boolean; visualPayloadMatchesFrame?: boolean; visualRequestStage?: 'primary_assessment' | 'independent_visual_reading' | 'independent_completion_review'; providerHttpTimeoutMs?: number; temperatureMilli?: number; maxOutputTokens?: number; planningPhase?: PlanningMetricPhase }) => {
        console.info('[OyvyoProviderTransportMetric]', JSON.stringify({ ...metric,
          ...(metric.visualCaptureId ? { visualCaptureId: opaqueDiagnosticReference(metric.visualCaptureId) } : {}) }));
      },
      onVisualProbeMetrics: (metric: { index: number; outcome: string }) => {
        console.info('[OyvyoVisualProbeMetric]', JSON.stringify(metric));
      },
      onVisualAssessmentPhaseMetrics: (metric: { requestSequence?: number; phase: string; outcome: string }) => {
        console.info('[OyvyoVisualAssessmentPhaseMetric]', JSON.stringify(metric));
      },
      onQueueMetrics: (metric: { durationMs: number; requestSequence: number; stage: QueueMetricStage }) => {
        console.info('[OyvyoQueueMetric]', JSON.stringify(metric));
      },
    } : {}),
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      TMPDIR: process.env.TMPDIR,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      SystemRoot: process.env.SystemRoot,
      OYVYO_USER_DATA_DIR: app.getPath('userData'),
      ...(process.env.OYVYO_BENCHMARK_IPC_METRICS === '1' ? { OYVYO_BENCHMARK_NETWORK_METRICS: '1' } : {}),
      ...providerCredentialEnvironment(settingsCache),
    },
    onStatus: (status) => {
      if (['starting','stopping','stopped','error'].includes(status.state)) { terminalContinuations?.clear(); recoveredTaskDeliveries.clear(); }
      if (status.state === 'error') console.warn('[RustSidecar] Agente Rust indisponível:', safeErrorNameForLog(status.error));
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
  if (process.env.OYVYO_BENCHMARK_RESOURCE_METRICS === '1') {
    const emitResourceSample = () => {
      try {
        const memory = process.memoryUsage();
        const sidecar = rustSidecar?.getResourceDiagnostics();
        if (!sidecar) return;
        const mebibytes = (bytes: number) => bytes / (1024 * 1024);
        console.info('[OyvyoResourceSample]', JSON.stringify({
          sampledAtEpochMs: Date.now(),
          processRssMiB: mebibytes(memory.rss),
          heapUsedMiB: mebibytes(memory.heapUsed),
          externalMiB: mebibytes(memory.external),
          arrayBuffersMiB: mebibytes(memory.arrayBuffers),
          sidecarState: sidecar.state,
          pendingRequestCount: sidecar.pendingRequestCount,
          pendingTaskRequestCount: sidecar.pendingTaskRequestCount,
          activeProviderRequestCount: sidecar.activeProviderRequestCount,
        }));
      } catch { /* Optional resource telemetry must not affect browser or sidecar operation. */ }
    };
    emitResourceSample();
    benchmarkResourceMetricsTimer = setInterval(emitResourceSample, 1000);
    benchmarkResourceMetricsTimer.unref();
  }

  // 1. Verify security prerequisites from restore-browser-security-boundaries
  assertSecurityPrerequisites();

  // 2. Register store manifests and initialize Profile Foundation
  registerHistoryStoreManifest();
  registerSessionStoreManifests();
  registerDownloadsStoreManifest();
  registerBookmarksStoreManifest();
  registerNewTabStoreManifest();

  registerAgentDataPolicyManifest();

  if (!storeManifestRegistry.hasStore('settings')) {
    storeManifestRegistry.registerStore({ kind: 'settings', version: 1, description: 'Application settings' });
    storeManifestRegistry.registerStore({ kind: 'permissions', version: 1, description: 'Site permissions' });
    storeManifestRegistry.registerStore({ kind: 'credentials', version: 1, description: 'Password manager' });
  }

  profileRegistry = new ProfileRegistry();
  await profileRegistry.initialize('Default');
  defaultProfileContext = profileRegistry.getDefaultProfileContext();

  storageFactory = new ProfileStorageFactory();
  configureAgentDataPolicies(storageFactory);
  const terminalJournalRoot=path.dirname(storageFactory.getProfileDirectory(defaultProfileContext.id));
  await fs.promises.mkdir(terminalJournalRoot,{recursive:true,mode:0o700});
  terminalJournal=new AsyncTerminalTaskJournal(terminalJournalRoot);
  const isTerminalContextCurrent=(context:ProfileContext)=>{
    if(profileRegistry.getProfile(context.id)?.status!=='active')return false;
    return context.partition.startsWith('private:')?privateWindowCoordinator.getProfileIdForPartition(context.partition)===context.id:profileRegistry.getProfileContext(context.id)?.partition===context.partition;
  };
  const notifyTerminalResults=(context:ProfileContext)=>{
    for(const owner of windowContextRegistry.getAllBrowserWindows()){
      if(owner.isDestroyed())continue;
      const target=windowContextRegistry.getContextForWindow(owner);
      if(target?.id===context.id&&target.partition===context.partition&&windowContextRegistry.getWindowLifecycle(owner)?.state==='active'){
        try{owner.webContents.send('agent-terminal-results-changed');}catch{/* A closed renderer fetches on its next eligible mount. */}
      }
    }
  };
  terminalResultInbox=new TerminalResultInbox(terminalJournal,isTerminalContextCurrent,notifyTerminalResults);
  terminalContinuations=new TerminalContinuationStore(isTerminalContextCurrent,notifyTerminalResults);
  registerTerminalResultIpc(terminalResultInbox,{continuations:terminalContinuations,continueTask:handleTerminalChatContinuation});
  registerRecoveredTaskDeliveryIpc(recoveredTaskDeliveries);
  registerOperationalRecoveryIpc(()=>rustSidecar,(context,owner,current)=>{
    const lease=claimRecoveryDestination(context,owner,current,{tabs:getBrowserTabs,activeTab:id=>getActiveTabIdForWindow(id)??undefined,owner:id=>getWindowRefForTab(id)??null,registry:windowContextRegistry,
      partitionOwned:(contents,partition)=>contents.session===session.fromPartition(partition),interactionSequence:id=>getTabInteractionSnapshot(id).sequence});
    try{return {...lease.target,origin:lease.origin};}finally{lease.release();}
  },async(context,entry,owner,current,reentry)=>{
    const lease=claimRecoveryDestination(context,owner,current,{tabs:getBrowserTabs,activeTab:id=>getActiveTabIdForWindow(id)??undefined,owner:id=>getWindowRefForTab(id)??null,registry:windowContextRegistry,
      partitionOwned:(contents,partition)=>contents.session===session.fromPartition(partition),interactionSequence:id=>getTabInteractionSnapshot(id).sequence});
    try{return await handleOperationalChatRecovery(context,entry,lease,reentry);}finally{lease.release();}
  },async(context,taskId)=>{
    retireAttachmentTasks(context.id,taskId);
    await attachmentVault.discardTask({profileId:context.id,partition:context.partition},taskId);
    for (const tab of getBrowserTabs().values()) if(tab.profileId===context.id && tab.partition===context.partition && tab.windowId)
      chatAttachments.discardTask({profileId:context.id,partition:context.partition,windowId:tab.windowId,conversation:tab.messages},taskId);
  });
  privateWindowCoordinator.setBeforeSessionReleaseHandler(async(profileId,partition)=>{
    await agentShutdownBarrier.runAfterScopeDrain({profileId,partition},async()=>{
      if(!terminalJournal)throw new Error('Terminal journal is unavailable');
      const context=profileRegistry.getProfileContext(profileId)??{id:profileId,name:'',partition,isDefault:false,status:'deleted' as const};
      await terminalJournal.releasePrivatePartition({...context,partition},30000);
      if(!rustSidecar)throw new Error('Operational storage service is unavailable');
      await rustSidecar.releaseOperationalStorage({kind:'private',profile_id:profileId,partition});
      retireAttachmentTasks(profileId,undefined,partition);
      getAgentDataPolicies().releasePrivate({...context,partition});
      terminalResultInbox?.discardPrivate({...context,partition});
      terminalContinuations?.discardPrivate({...context,partition});
    });
  });

  // Initialize canonical browser default settings and profile administration IPC
  profileSettingsService = initializeBrowserProfilesDefaultSettings(profileRegistry, storageFactory, {
    beforeProfileStorageRemoval: async(context)=>{
      await agentShutdownBarrier.runAfterScopeDrain({profileId:context.id},async()=>{
        if(!terminalJournal)throw new Error('Terminal journal is unavailable');
        retireAttachmentTasks(context.id);
        await getAgentDataPolicies().retireProfile(context.id);
        terminalResultInbox?.discardProfile(context.id);
        terminalContinuations?.discardProfile(context.id);
        recoveredTaskDeliveries.clear(context.id);
        await terminalJournal.retireProfile(context);
        if(!rustSidecar)throw new Error('Operational storage service is unavailable');
        await rustSidecar.releaseOperationalStorage({kind:'normal',profile_id:context.id});
      });
    },
    onPrivacySettingsChanged: (context, privacySettings) => {
      cookiePolicyService.setBlockThirdParty(privacySettings.blockThirdPartyCookies, context.partition);
    },
  });
  // Hydrate every active profile's cookie policy before any BrowserWindow or
  // page session is created. If a profile settings store cannot be read, keep
  // third-party cookies blocked for that partition until the user repairs it.
  for (const metadata of profileRegistry.listProfiles()) {
    if (metadata.status !== 'active') continue;
    const context = profileRegistry.getProfileContext(metadata.id);
    if (!context) continue;
    try {
      await profileSettingsService.getSettings(context);
    } catch {
      cookiePolicyService.setBlockThirdParty(true, context.partition);
      console.error('[Main] Profile settings unavailable; third-party cookies remain blocked for this profile.');
    }
  }
  // Loading settings for other profiles must not leave their tab preferences
  // active in the shared shell before the default profile window is created.
  await profileSettingsService.getSettings(defaultProfileContext);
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
    const restoreKey = `${context.id}:${context.partition}:${persistedWindowId ?? 'window-primary'}`;
    const liveWindow = windowContextRegistry.getBrowserWindowsForProfile(context.id).find(win =>
      windowContextRegistry.getContextForWindow(win)?.partition === context.partition && sessionWindowId(win) === persistedWindowId);
    if (liveWindow) return `window-${liveWindow.id}`;
    const mapped = restoredWindowIds.get(restoreKey);
    if (mapped && BrowserWindow.fromId(Number(mapped.replace(/^window-/, '')))) return mapped;
    if (canClaimPrimary && (!persistedWindowId || persistedWindowId === 'window-primary' || persistedWindowId === mainWindowId || !restoredPrimaryClaimed)) {
      if (persistedWindowId) {
        if (mainWindow) bindSessionWindow(mainWindow, persistedWindowId);
        restoredPrimaryClaimed = true;
        restoredWindowIds.set(restoreKey, mainWindowId);
      }
      return mainWindowId;
    }

    const restoredWindow = new BrowserWindow(
      createSecureBrowserWindowOptions('main_window', {
        width: 1200,
        height: 800,
        title: 'Oyvyo — AI-Powered Web Browser',
        webPreferences: { preload: path.join(__dirname, 'preload.js') },
      })
    );
    if (persistedWindowId) bindSessionWindow(restoredWindow, persistedWindowId);
    registerShellShortcuts(restoredWindow);
    const actualWindowId = `window-${restoredWindow.id}`;
    restoredWindowIds.set(restoreKey, actualWindowId);
    windowContextRegistry.bindWindow(restoredWindow, context);
    attachWindowCloseCoordinator(restoredWindow, context);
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
      bindPrimaryWindow: (context, savedId, targetId) => {
        const target = BrowserWindow.fromId(Number(targetId.replace(/^window-/, '')));
        if (target) bindSessionWindow(target, savedId);
        restoredWindowIds.set(`${context.id}:${context.partition}:${savedId}`, targetId);
        if (targetId === `window-${mainWindow?.id}`) restoredPrimaryClaimed = true;
      },
      openTab: async (url, ctx, activate, options) => {
        const targetWindowId = resolveRestoredWindowId(options?.windowId, ctx);
        const existing = options?.reopening && options.id ? getBrowserTabs().get(options.id) : undefined;
        if (existing?.windowId === targetWindowId && existing.profileId === ctx.id && existing.partition === ctx.partition) {
          return switchToTab(existing.id) ? existing.id : null;
        }
        if (options?.closingPolicy) tabDomain.setClosingPolicy(targetWindowId, options.closingPolicy);
        const tabId = createTab(url, ctx, {
          id: options?.id,
          openerTabId: undefined,
          activation: activate ? 'foreground' : 'background',
          pinned: options?.pinned,
          groupId: options?.groupId && tabDomain.getGroup(options.groupId)?.windowId === targetWindowId ? options.groupId : undefined,
          muted: options?.muted,
          targetWindowId,
        });
        const tab = getBrowserTabs().get(tabId);
        if (tab) {
          if (options?.attachmentConversationId) await restoreAttachmentChat(tabId, ctx, options.attachmentConversationId);
          else if (options?.reattachFiles && !tab.messages.some(message => message.id === 'attachment-restore')) {
            tab.messages.push({id:'attachment-restore', role:'assistant', text:
              settingsCache.language === 'pt-BR' ? 'Para voltar a usar os arquivos desta conversa, anexe-os novamente.' : 'Attach the files again to use them in this conversation.'});
          }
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
    getSearchEngineInfo: async context => {
      const { search } = await profileSettingsService.getSettings(context);
      const provider = search.providers.find(item => item.id === search.defaultProviderId) ?? search.providers[0];
      return { name: provider.name, searchUrl: provider.searchUrlTemplate };
    },
  });
  registerNewTabIpcHandlers({
    newTabService,
    resolveTabContext: (sender) => {
      const ownsTab = Array.from(getBrowserTabs().values()).some((tab) => tab.view?.webContents === sender);
      return ownsTab ? windowContextRegistry.getContextForSender(sender) ?? null : null;
    },
    onSearch: async (query, sender, isCurrent) => {
      const tabs = getBrowserTabs();
      const senderWindowId = getTabWindowIdForWebContents(sender) ?? undefined;
      const activeForSender = getActiveTabIdForWindow(senderWindowId);
      const targetTab = Array.from(tabs.values()).find((t) => t.view?.webContents?.id === sender.id) ||
        (activeForSender ? tabs.get(activeForSender) : undefined) ||
        (getActiveTab() ?? undefined);
      if (!targetTab) throw new Error('NO_ACTIVE_SEARCH_TAB');

      const context = windowContextRegistry.getContextForSender(sender) || defaultProfileContext;
      let effectiveSearch;
      try {
        const settings = await profileSettingsService.getSettings(context);
        if (!isCurrent()) throw new Error('UNAUTHORIZED_CONTEXT');
        effectiveSearch = settings.search?.providers?.find((p) => p.id === settings.search?.defaultProviderId) || settings.search?.providers?.[0];
        } catch {
          // Use the configured search provider fallback.
        }

      if (!isCurrent()) throw new Error('UNAUTHORIZED_CONTEXT');

      const resolution = resolveOmniboxInput(query, effectiveSearch);
      const targetUrl = getNavigableUrl(resolution);
      if (!targetUrl) throw new Error('INVALID_SEARCH_DESTINATION');
      const navigation = await navigateTab(targetTab.id, targetUrl);
      if (!navigation.success) throw new Error(navigation.error || 'SEARCH_NAVIGATION_FAILED');
    },
    onFocusOmnibox: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('navigation:focus-location');
      }
    },
  });

  downloadCoordinator = new DownloadCoordinator({
    getDefaultDownloadDirectory: (profileId) => {
      return profileSettingsService?.getDownloadSettingsSync(profileId) ?? { askEveryTime: true };
    },
    storageFactory,
    promptPrivateWindowCloseChoice: async (activeCount, partition) => {
      const privateOwner = windowContextRegistry.getAllBrowserWindows().find((candidate) => {
        const context = windowContextRegistry.getContextForWindow(candidate);
        return context?.partition === partition && !candidate.isDestroyed();
      });
      const options = {
        type: 'warning' as const,
        title: 'Downloads em andamento',
        message: `${activeCount} download(s) privado(s) ainda estão em andamento.`,
        detail: 'Você pode cancelar os downloads e fechar a janela, ou continuar os downloads em segundo plano. Os dados de navegação privada serão descartados ao final.',
        buttons: ['Cancelar downloads e fechar', 'Continuar em segundo plano'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      const result = privateOwner && !privateOwner.isDestroyed()
        ? await dialog.showMessageBox(privateOwner, options)
        : await dialog.showMessageBox(options);
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] download close choice', { choice: result.response === 1 ? 'continue' : 'cancel' });
      }
      return result.response === 1 ? 'continue' : 'cancel';
    },
  });
  privateWindowCoordinator.setActivePrivateDownloadsCountProvider((partition) =>
    downloadCoordinator?.getActivePrivateDownloadsCount(partition) ?? 0
  );
  privateWindowCoordinator.setDownloadClosureHandler(async (_activeCount, profileId) => {
    const partition = privateWindowCoordinator.getCurrentPartition(profileId);
    if (!partition || !downloadCoordinator) return 'cancel';
    const result = await downloadCoordinator.handleLastPrivateWindowClosing(partition);
    return result === 'continued' ? 'continue' : 'cancel';
  });
  downloadCoordinator.setPrivateDownloadsFinishedCallback((partition) => {
    const profileId = privateWindowCoordinator.getProfileIdForPartition(partition);
    if (profileId) privateWindowCoordinator.finishTransientHost(profileId);
  });

  // Register session restore provider with StartupCoordinator
  startupCoordinator.registerSessionRestoreProvider(sessionCoordinator);

  // Initialize site permission store & central broker
  sitePermissionStore = new SitePermissionStore({
    profileContext: defaultProfileContext,
    storageFactory,
  });
  await sitePermissionStore.initialize();


  sitePermissionBroker = new SitePermissionBroker({
    getWebContentsForFrame: (frame) => webContents.fromFrame(frame),
    getTabIdForWebContents: (wc) => {
      for (const tab of getBrowserTabs().values()) {
        if (tab.view?.webContents?.id === wc.id) return tab.id;
      }
      return undefined;
    },
    permissionStore: sitePermissionStore,
    selectDisplaySource: async (request) => {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      });
      if (sources.length === 0) return null;
      const requester = request.frame ? webContents.fromFrame(request.frame) : undefined;
      const parent = requester
        ? BrowserWindow.fromWebContents(requester) ?? undefined
        : undefined;
      const cancelLabel = 'Cancelar';
      const result = parent
        ? await dialog.showMessageBox(parent, {
            type: 'question',
            title: 'Compartilhar tela',
            message: 'Escolha uma tela ou janela para compartilhar',
            detail: 'O aplicativo e o sistema operacional podem solicitar consentimento antes de iniciar a captura.',
            buttons: [...sources.map((source) => source.name), cancelLabel],
            cancelId: sources.length,
            defaultId: sources.length,
            noLink: true,
          })
        : await dialog.showMessageBox({
            type: 'question',
            title: 'Compartilhar tela',
            message: 'Escolha uma tela ou janela para compartilhar',
            detail: 'O aplicativo e o sistema operacional podem solicitar consentimento antes de iniciar a captura.',
            buttons: [...sources.map((source) => source.name), cancelLabel],
            cancelId: sources.length,
            defaultId: sources.length,
            noLink: true,
          });
      return result.response >= 0 && result.response < sources.length ? sources[result.response] : null;
    },
  });

  sitePermissionBroker.setPromptRequestedListener((event) => {
    const promptWindow = event.tabId ? getWindowRefForTab(event.tabId) : mainWindow;
    if (promptWindow && !promptWindow.isDestroyed()) promptWindow.webContents.send('site-permission-prompt-requested', event);
  });
  sitePermissionBroker.setPromptDismissedListener((event) => {
    const promptWindow = event.tabId ? getWindowRefForTab(event.tabId) : mainWindow;
    if (promptWindow && !promptWindow.isDestroyed()) {
      promptWindow.webContents.send('site-permission-prompt-dismissed', { requestId: event.requestId });
    }
  });

  privateWindowCoordinator.setPermissionStore(sitePermissionStore);

  // Every browser partition receives mandatory policies before its first
  // WebContents is constructed. The registry refuses unknown partitions and
  // installs each handler set at most once per Electron Session.
  browserSessionRegistry = new BrowserSessionRegistry({
    permissions: (browserSession, partition) => sitePermissionBroker.registerSessionHandlers(browserSession, partition),
    cookies: (browserSession, partition) => cookiePolicyService.attachToSession(browserSession, partition),
    downloads: (browserSession) => downloadCoordinator?.attachToSession(browserSession),
    teardown: (browserSession) => {
      sitePermissionBroker.unregisterSessionHandlers(browserSession);
      cookiePolicyService.detachFromSession(browserSession);
      downloadCoordinator?.detachSession(browserSession);
    },
  });
  browserSessionRegistry.register('default', session.defaultSession);
  privateWindowCoordinator.setSessionRegistry(
    (partition) => {
      if (!partition.startsWith('private:') || !browserSessionRegistry) return undefined;
      return browserSessionRegistry.register(partition, session.fromPartition(partition, { cache: false }));
    },
    (partition, browserSession) => browserSessionRegistry?.unregister(partition, browserSession),
  );
  privateWindowCoordinator.setTaskWindowCloseHandler(claimTaskWindowCloseCoordinator);
  privateWindowCoordinator.setPrivateTabsCleanupHandler(async (profileId, partition, windowId, taskClose) => {
    const closeOwnedTabs = async () => {
    const privateTabs = getTabsForContext(profileId, partition, windowId);
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[PrivateWindow] cleanup stage', { stage: 'close-tabs-listed', count: privateTabs.length });
    }
    for (const tab of privateTabs) {
      await detachTabDebugger(tab.id);
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] cleanup stage', { stage: 'close-tab-start', tabId: tab.id });
      }
      const closed = taskClose ? await taskClose.closeTab(tab.id) : await closeTabAndWait(tab.id, {
        includePinned: true,
        applyLastTabPolicy: false,
        confirmSensitive: true,
        confirmBeforeUnload: true,
        forceCloseForClosedOwner: true,
        skipCdpDetach: true,
      });
      if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
        console.info('[PrivateWindow] cleanup stage', { stage: 'close-tab-finished', tabId: tab.id, closed });
      }
      if (!closed) return false;
    }
    return true;
    };
    // A manual close retires only this window's chat before tab guards run.
    // An admitted terminal close must retain its existing lease until physical
    // closure/reconciliation; session release drains that lease afterward.
    return taskClose ? closeOwnedTabs() : agentShutdownBarrier.runAfterScopeDrain({profileId,partition,...(windowId ? {windowId} : {})},closeOwnedTabs);
  });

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
    getOpenTabs: async (context) => {
      return Array.from(getBrowserTabs().values())
        .filter((tab) => tab.profileId === context.id && tab.partition === context.partition)
        .map((t) => ({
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
    openNewTab: async (context, url, targetWindowId, activate = true) => {
      const targetUrl = url || 'oyvyo://newtab';
      const tabId = createTab(targetUrl, context, { targetWindowId, activation: activate ? 'foreground' : 'background' });
      if (activate) switchToTab(tabId);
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
    console.warn('[Main] Legacy migration check for Default profile:', safeErrorNameForLog(migErr));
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

  // Register settings runtime deps (extensions accessor) so the
  // settings module can reach main.ts-owned state without a circular import.
  const onProviderCredentialsChanged = (): Promise<void> => {
    const keys = providerCredentialEnvironment(settingsCache);
    const fingerprint = JSON.stringify(Object.values(keys));
    if (fingerprint === providerCredentialFingerprint && (!providerCredentialRefreshNeeded || providerCredentialSyncCount > 0)) return providerCredentialSyncQueue;
    providerCredentialFingerprint = fingerprint;
    providerCredentialRefreshNeeded = true;
    pendingProviderCredentialEnv = keys;
    rustSidecar?.suspendProviderRequests();
    providerCredentialSyncCount++;
    providerCredentialSyncQueue = providerCredentialSyncQueue.catch(() => {}).then(async () => {
      while (pendingProviderCredentialEnv) {
        if (extensions?.isBusy) {
          await new Promise<void>((resolve) => {
            providerCredentialRestartTimer = setTimeout(() => {
              providerCredentialRestartTimer = undefined;
              resolve();
            }, 500);
            providerCredentialRestartTimer.unref?.();
          });
          continue;
        }
        const latestCredentials = pendingProviderCredentialEnv;
        pendingProviderCredentialEnv = undefined;
        try {
          const status = await rustSidecar?.restartWithEnvironment(latestCredentials);
          if (status?.state === 'ready' && !pendingProviderCredentialEnv) {
            providerCredentialRefreshNeeded = false;
            rustSidecar?.resumeProviderRequests();
          }
        } catch (error: unknown) {
          console.warn('[RustSidecar] Provider credentials refresh failed:', safeErrorNameForLog(error));
        }
      }
    }).finally(() => { providerCredentialSyncCount--; });
    return providerCredentialSyncQueue;
  };

  registerSettingsRuntime({
    getExtensions: () => extensions,
    onProviderCredentialsChanged,
  });
  startSidecarAndDeferCredentialSync(
    () => rustSidecar?.start(),
    storedApiKeysLoaded,
    () => onProviderCredentialsChanged(),
    (error) => console.warn('[Main] Could not load stored provider credentials:', safeErrorNameForLog(error)),
  );
  registerTabsRuntime({
    eraseAttachmentConversation:(scope,id)=>attachmentVault.eraseConversation(scope,id),
    getMainWindow: () => mainWindow,
    getWindowById: (windowId) => {
      const rawId = windowId.startsWith('window-') ? Number(windowId.slice('window-'.length)) : Number.NaN;
      if (!Number.isSafeInteger(rawId)) return null;
      return BrowserWindow.fromId(rawId) ?? null;
    },
    isBusy: () => extensions?.isBusy ?? false,
    getBrowserManager: () => browserManager ?? undefined,
    getHistoryService: () => historyService ?? undefined,
    getSessionCoordinator: () => sessionCoordinator ?? undefined,
    getPageToolsDispatcher: () => pageToolsDispatcher,
    getBrowserSession: (partition) => {
      const effectivePartition = partition || 'default';
      if (!browserSessionRegistry) throw new Error('Browser session policies have not been initialized.');
      if (effectivePartition === 'default') return browserSessionRegistry.register(effectivePartition, session.defaultSession);
      const profileContext = profileRegistry.listProfiles()
        .map((profile) => profileRegistry.getProfileContext(profile.id))
        .find((context) => context?.partition === effectivePartition);
      if (!profileContext && !privateWindowCoordinator.isPrivatePartition(effectivePartition)) {
        throw new Error('Unknown or unauthorized browser session partition.');
      }
      const effectiveSession = session.fromPartition(effectivePartition, { cache: !effectivePartition.startsWith('private:') });
      return browserSessionRegistry.register(effectivePartition, effectiveSession);
    },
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
        attachWindowCloseCoordinator(win, context);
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
        console.warn('[Main] Failed to open tab in a new window:', safeErrorNameForLog(error));
        try { win.close(); } catch { /* best effort */ }
        return false;
      }
    },
  });
  const profileSwitchSequence = new ProfileSwitchSequence();
  profileSettingsService.registerSwitchHook(async (targetProfileId) => {
    const switchGeneration = profileSwitchSequence.begin();
    if (extensions?.isBusy) return { success: false, message: 'O agente está usando o navegador; tente novamente quando a tarefa terminar.' };
    const context = profileRegistry.getProfileContext(targetProfileId);
    if (!context || context.status !== 'active' || privateWindowCoordinator.isPrivatePartition(context.partition)) {
      return { success: false, message: 'Perfil indisponível.' };
    }

    const existingWindow = BrowserWindow.getAllWindows().find((win) => {
      const existingContext = windowContextRegistry.getContextForWindow(win);
      const windowId = `window-${win.id}`;
      const domainWindow = tabDomain.getWindow(windowId);
      return existingContext?.id === context.id && existingContext.partition === context.partition &&
        domainWindow?.profileId === context.id && domainWindow.partition === context.partition;
    });
    if (existingWindow && !existingWindow.isDestroyed()) {
      if (!profileSwitchSequence.commitIfCurrent(switchGeneration, () => profileRegistry.setActiveProfile(targetProfileId))) {
        return { success: false, message: 'A troca de perfil foi substituída por uma solicitação mais recente.' };
      }
      existingWindow.show();
      existingWindow.focus();
      return { success: true, windowId: existingWindow.id };
    }

    let win: BrowserWindow | null = null;
    let registeredWindowId: string | null = null;
    try {
      const settings = await profileSettingsService.getSettings(context);
      if (!profileSwitchSequence.isCurrent(switchGeneration)) {
        return { success: false, message: 'A troca de perfil foi substituída por uma solicitação mais recente.' };
      }
      win = new BrowserWindow(
        createSecureBrowserWindowOptions('main_window', {
          width: 1200,
          height: 800,
          title: `Oyvyo — ${context.name}`,
          webPreferences: { preload: path.join(__dirname, 'preload.js') },
        })
      );
      try { win.setMenu(null); } catch { /* menu may be unavailable in test startup */ }
      registerShellShortcuts(win);

      registeredWindowId = `window-${win.id}`;
      windowContextRegistry.bindWindow(win, context);
      attachWindowCloseCoordinator(win, context);
      tabDomain.registerWindow({
        id: registeredWindowId,
        profileId: context.id,
        partition: context.partition,
        closingPolicy: getTabPreferences(context.id).lastTabPolicy,
      });
      const ownedWindowId = registeredWindowId;
      const ownedWindow = win;
      win.on('closed', () => {
        if (tabDomain.getWindow(ownedWindowId)?.orderedTabIds.length === 0) tabDomain.removeWindow(ownedWindowId);
        windowContextRegistry.unbindWindow(ownedWindow);
        for (const [key, value] of restoredWindowIds) {
          if (value === ownedWindowId) restoredWindowIds.delete(key);
        }
      });

      const htmlPath = path.join(__dirname, 'ui', 'index.html');
      if (!fs.existsSync(htmlPath)) throw new Error('A interface do navegador não foi empacotada.');
      await win.loadFile(htmlPath);
      if (!profileSwitchSequence.isCurrent(switchGeneration)) {
        windowCloseState.get(win) && (windowCloseState.get(win)!.allowClose = true);
        win.destroy();
        return { success: false, message: 'A troca de perfil foi substituída por uma solicitação mais recente.' };
      }

      await dispatchWindowStartup(ownedWindow, context, settings, () => !ownedWindow.isDestroyed() && profileSwitchSequence.isCurrent(switchGeneration));
      if (profileSwitchSequence.isCurrent(switchGeneration) && !tabDomain.getWindow(ownedWindowId)?.orderedTabIds.length) {
        throw new Error('Não foi possível criar a aba inicial do perfil.');
      }
      if (!profileSwitchSequence.commitIfCurrent(switchGeneration, () => profileRegistry.setActiveProfile(targetProfileId))) {
        const lifecycle = windowCloseState.get(win);
        if (lifecycle) lifecycle.allowClose = true;
        win.destroy();
        return { success: false, message: 'A troca de perfil foi substituída por uma solicitação mais recente.' };
      }
      notifyTabsList();
      win.show();
      win.focus();
      return { success: true, windowId: win.id };
    } catch (error) {
        console.warn('[Main] Failed to open profile window:', safeErrorNameForLog(error));
      try { win?.close(); } catch { /* best effort */ }
      if (registeredWindowId && !win?.isDestroyed()) {
        windowContextRegistry.unbindWindow(win!);
        tabDomain.removeWindow(registeredWindowId);
      }
      return { success: false, message: 'Não foi possível abrir a janela do perfil.' };
    }
  });
  registerChatRuntime({
    claimAttachmentRecovery:(context,owner,current)=>claimRecoveryDestination(context,owner,current,{
      tabs:getBrowserTabs,activeTab:id=>getActiveTabIdForWindow(id)??undefined,owner:id=>getWindowRefForTab(id)??null,registry:windowContextRegistry,
      partitionOwned:(contents,partition)=>contents.session===session.fromPartition(partition),interactionSequence:id=>getTabInteractionSnapshot(id).sequence}),
    getSearchSettings: async context => (await profileSettingsService.getSettings(context)).search,
    operationalCheckpointsEnabled: true,
    recoveredTaskDeliveries,
    terminalJournal,
    terminalContinuations,
    // Physical-close discovery stays gated until operational restoration and full lifecycle acceptance.
    terminalWindowCloseEnabled: false,
    deliverTerminalResult: async(context,receipt,signal) => {
      if (!terminalResultInbox) throw new Error('Terminal result inbox unavailable');
      await terminalResultInbox.publish(context,receipt,signal);
    },
    assertTerminalResultCapacity: context => {
      if (!terminalResultInbox) throw new Error('Terminal result inbox unavailable');
      terminalResultInbox.assertCapacity(context);
    },
    getExtensions: () => extensions,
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
    waitForProviderCredentials: () => providerCredentialSyncQueue,
    openPrivateWindow: async (sourceContext) => {
      if (extensions?.isBusy) return false;
      let win: BrowserWindow | null = null;
      try {
        win = privateWindowCoordinator.createPrivateWindow(path.join(__dirname, 'preload.js'), sourceContext.id, cancelQuitSession);
        registerShellShortcuts(win);
        const partition = privateWindowCoordinator.getCurrentPartition(sourceContext.id);
        if (!partition) throw new Error('Private partition initialization failed.');
        const privateContext = Object.freeze({
          ...sourceContext,
          name: `${sourceContext.name} (Private)`,
          partition,
        });
        const windowId = `window-${win.id}`;
        windowContextRegistry.bindWindow(win, privateContext);
        // PrivateWindowCoordinator owns private close sequencing: it closes
        // private tabs, resolves active downloads and tears down the ephemeral
        // session. Attaching the generic coordinator as well races the same
        // tab closes and can leave both close flows waiting on each other.
        tabDomain.registerWindow({ id: windowId, profileId: sourceContext.id, partition });
        win.on('closed', () => {
          if (tabDomain.getWindow(windowId)?.orderedTabIds.length === 0) tabDomain.removeWindow(windowId);
          windowContextRegistry.unbindWindow(win!);
        });
        const htmlPath = path.join(__dirname, 'ui', 'index.html');
        if (fs.existsSync(htmlPath)) await win.loadFile(htmlPath);
        const tabId = createTab('oyvyo://newtab', privateContext, { targetWindowId: windowId, activation: 'foreground' });
        if (!tabId) throw new Error('Private start tab could not be created.');
        switchToTab(tabId);
        notifyTabsList();
        return true;
      } catch (error) {
        console.warn('[Main] Failed to open a private window:', safeErrorNameForLog(error));
        try { win?.close(); } catch { /* best effort */ }
        return false;
      }
    },
  });


  registerSitePermissionIpc({
    broker: sitePermissionBroker,
    getMainWindowWebContentsId: () => mainWindow?.webContents.id,
    onActiveStreamRevoked: (origin, capability, partition) => {
      for (const tab of getBrowserTabs().values()) {
        if (tab.partition !== partition || !tab.view || tab.view.webContents.isDestroyed()) continue;
        let tabOrigin: string;
        try { tabOrigin = new URL(tab.view.webContents.getURL()).origin; } catch { continue; }
        if (tabOrigin !== origin) continue;
        const ownerWindow = getWindowRefForTab(tab.id);
        if (ownerWindow && !ownerWindow.isDestroyed()) {
          ownerWindow.webContents.send('site-permission-stream-revoked', { tabId: tab.id, origin, capability });
        }
        tab.view.webContents.reload();
      }
    },
  });

  registerPrivacyIpc({
    getCookiePolicyForProfile: async (context) => {
      const settings = await profileSettingsService.getSettings(context);
      return settings.privacy.blockThirdPartyCookies;
    },
    setCookiePolicyForProfile: async (context, blockThirdPartyCookies) => {
      await profileSettingsService.updateSettings(context, { privacy: { blockThirdPartyCookies } });
    },
    getSessionForPartition: (partition) => {
      if (!browserSessionRegistry) return undefined;
      if (partition === defaultProfileContext.partition) return browserSessionRegistry.register(partition, session.defaultSession);
      const profileContext = profileRegistry.listProfiles()
        .map((profile) => profileRegistry.getProfileContext(profile.id))
        .find((context) => context?.partition === partition);
      if (profileContext) return browserSessionRegistry.register(partition, session.fromPartition(partition, { cache: true }));
      if (privateWindowCoordinator.isPrivatePartition(partition)) {
        const privateSession = privateWindowCoordinator.getPrivateSessionForPartition(partition);
        return privateSession ? browserSessionRegistry.register(partition, privateSession) : undefined;
      }
      return undefined;
    },
    getMainWindowWebContentsId: () => mainWindow?.webContents.id,
  });

  if (historyService) {
    registerHistoryIpc({
      historyService,
      getSessionStoreForProfile: async (pId) => {
        const context = profileRegistry.getProfileContext(pId);
        const coordinator = sessionCoordinator;
        return context && coordinator ? { clearRecentlyClosed: () => coordinator.clearRecentlyClosed(context) } : null;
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
      console.error('[Main] initVirtualDevices falhou:', safeErrorNameForLog(error));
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

  app.on('ready', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });

  app.on('window-all-closed', async () => {
    try {
      await shutdown();
      finalQuitAllowed = true;
      app.quit();
    } catch (error) {
      cancelQuitSession();
      console.error('[Main] Shutdown persistence failed; application remains open:', safeErrorNameForLog(error));
      if (BrowserWindow.getAllWindows().length === 0) {
        await createMainWindow().catch((restoreError) => {
          console.error('[Main] Could not restore a window after shutdown failure:', safeErrorNameForLog(restoreError));
        });
      }
    }
  });

  app.on('before-quit', () => {
    quitWasRequested = true;
    if (!finalQuitAllowed && !quitSession) {
      quitSession = captureSessionByProfile();
    }
  });
  app.on('will-quit', (event) => {
    if (benchmarkResourceMetricsTimer) clearInterval(benchmarkResourceMetricsTimer);
    if (finalQuitAllowed || shutdownCoordinator.completed) return;
    event.preventDefault();
    if (finalQuitInProgress) return;
    finalQuitInProgress = true;
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Main] durable shutdown started', { quitRequestedBeforeWindowsClosed: quitWasRequested });
    }
    void shutdown().then(() => {
      finalQuitAllowed = true;
      app.quit();
    }).catch(async (error) => {
      finalQuitInProgress = false;
      cancelQuitSession();
      console.error('[Main] Shutdown persistence failed; application remains open:', safeErrorNameForLog(error));
      if (BrowserWindow.getAllWindows().length === 0) {
        await createMainWindow().catch((restoreError) => {
          console.error('[Main] Could not restore a window after shutdown failure:', safeErrorNameForLog(restoreError));
        });
      }
    });
  });
}

const shutdownCoordinator = new ShutdownCoordinator();
let finalQuitAllowed = false;
let finalQuitInProgress = false;
let quitWasRequested = false;

export async function shutdown(): Promise<void> {
  return shutdownCoordinator.run(() => agentShutdownBarrier.runAfterDrain(() =>
    terminalJournal ? terminalJournal.runAfterDrain(shutdownResources) : shutdownResources()
  ));
}

async function shutdownResources(): Promise<void> {
  await extensions?.embeddedModels?.unload(true);
  appendSessionLog({ event: 'session-end' });

  if (sessionCoordinator) {
    await sessionCoordinator.flushPendingSaves();
    const profiles = quitSession ?? captureSessionByProfile();
    for (const { context, windows } of profiles.values()) {
      if (windows.some(window => window.tabs.length)) {
        await sessionCoordinator.handleCleanShutdown(context, windows);
      }
    }
    await sessionCoordinator.markAllProfilesClean();
  }

  if (historyService) {
    await historyService.closeAll();
  }
  if (sessionCoordinator) {
    await sessionCoordinator.closeAll();
  }
  if (bookmarksService) {
    bookmarksService.closeAll();
  }
  if (newTabService) {
    newTabService.closeAll();
  }

  if (extensions?.embeddedModels) {
    await extensions.embeddedModels.unload(true).catch((error) => {
      console.warn('[Main] Error unloading embedded models:', safeErrorNameForLog(error));
    });
  }

  if (extensions?.layaDecisionClient) {
    await extensions.layaDecisionClient.unload(true).catch((error) => {
      console.warn('[Main] Error unloading Laya decision model:', safeErrorNameForLog(error));
    });
  }

  await aiControl.shutdown();
  await browserManager.disconnect();
  await rustSidecar?.stop().catch((error) => {
    console.warn('[RustSidecar] Falha ao encerrar sidecar:', safeErrorNameForLog(error));
  });
  await terminalJournal?.close();
  terminalResultInbox?.close();
  terminalContinuations?.close();
  recoveredTaskDeliveries.clear();
}


export function getAgentExtensions(): AgentExtensions {
  if (!extensions) {
    throw new Error(t('error.agents_not_initialised', undefined, settingsCache.language as any));
  }
  return extensions;
}

void bootstrap().catch((error) => {
  const errorCategory = safeErrorNameForLog(error);
  // eslint-disable-next-line no-console
  console.error('[main] bootstrap failed', errorCategory);
  appendSessionLog({ event: 'error', message: errorCategory });
});
