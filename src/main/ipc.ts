import { ipcMain, dialog } from 'electron';
import type { BrowserWindow } from 'electron';
import { t } from '../i18n/i18n';
import type { ModelProvider } from '../ai/model_client';
import { detectBrowsers, importBrowserData, importAndPersistBrowserData, BrowserProfile } from '../browserImporter';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { settingsCache, getClientForProvider, getSettingsCache, applyAgentSettings, coerceSettings } from './settings';
import { handleChatInput, abortCurrentChat } from './chat';
import {
  createTab,
  switchToTab,
  closeTab,
  getActiveTab,
  getActiveTabId,
  getBrowserTabs,
  reorderTabs,
  reopenClosedTab,
  switchNextTab,
  switchPreviousTab,
  switchToTabIndex,
  setPanelWidth,
  getPanelWidth,
  updateAllTabsBounds,
  getToolbarHeight,
  setToolbarHeight,
  TOOLBAR_HEIGHT,
  setCanvasBounds,
  getTabNavigationState,
  goToTabHistoryIndex,
  notifyNavigationState,
  setOverlayState,
} from './tabs';
import type { AgentExtensions } from '../main';
import { sharedPermissionManager } from '../agents/agent_permissions';
import { validateChatPayload, validateIpcSender, streamLifecycleManager } from '../security/ipc_contracts';

export interface IpcDeps {
  getMainWindow: () => BrowserWindow | null;
  getExtensions: () => AgentExtensions | null;
  getBrowserManager?: () => any;
  getHistoryService?: () => any;
}


// Ciclo de vida dos modelos vinculado à abertura/fechamento do chat
let activeChatCooldownTimer: NodeJS.Timeout | null = null;
let isCurrentChatOpen = false;
let currentGetExtensions: (() => AgentExtensions | null) | null = null;
const CHAT_COOLDOWN_MS = 60_000;

export function syncAgentChatOpenState(isOpen: boolean, extensions?: AgentExtensions | null): void {
  isCurrentChatOpen = isOpen;
  const ext = extensions ?? currentGetExtensions?.() ?? null;
  if (ext) {
    ext.embeddedModels?.setChatOpen(isOpen);
    ext.localModels?.setChatOpen?.(isOpen);
    ext.layaDecisionClient?.setChatOpen?.(isOpen);
  }
  if (isOpen && activeChatCooldownTimer) {
    clearTimeout(activeChatCooldownTimer);
    activeChatCooldownTimer = null;
    console.log('[Main/IPC] 💬 Chat do agente reaberto. Cooldown de descarregamento cancelado.');
  }
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { getMainWindow, getExtensions, getBrowserManager } = deps;
  currentGetExtensions = getExtensions;
  const permissionDialogs = new Map<string, AbortController>();
  sharedPermissionManager.setSettledHandler(id => {
    permissionDialogs.get(id)?.abort();
    permissionDialogs.delete(id);
  });
  sharedPermissionManager.setRequestHandler(request => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      sharedPermissionManager.resolve(request.id, false);
      return;
    }
    const controller = new AbortController();
    permissionDialogs.set(request.id, controller);
    void dialog.showMessageBox(win, {
      type: 'question', title: 'Autorizar ação do agente',
      message: 'O agente precisa da sua confirmação para continuar.',
      detail: request.description,
      buttons: ['Recusar', 'Permitir esta ação'], defaultId: 0, cancelId: 0,
      noLink: true, signal: controller.signal,
    }).then(result => sharedPermissionManager.resolve(request.id, result.response === 1))
      .catch(() => sharedPermissionManager.resolve(request.id, false));
  });

  // IPC handlers for tab management
  ipcMain.handle('tab-create', async (_event, url?: string) => {
    const tabId = createTab(url);
    if (!tabId || !switchToTab(tabId)) {
      return { success: false, tabId: '' };
    }
    const mainWindow = getMainWindow();

    const tab = getBrowserTabs().get(tabId);
    if (tab && mainWindow) {
      const tabs = Array.from(getBrowserTabs().values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
        isLoading: t.isLoading,
      }));
      mainWindow.webContents.send('tabs-list', { tabs, activeTabId: tabId });
    }

    return { success: true, tabId };
  });

  ipcMain.handle('tab-close', async (_event, tabId: string) => {
    streamLifecycleManager.cleanupForTab(tabId);
    if (!closeTab(tabId)) {
      return { success: false };
    }
    const mainWindow = getMainWindow();

    if (getBrowserTabs().size === 0) {
      return { success: true };
    }

    if (mainWindow) {
      const tabs = Array.from(getBrowserTabs().values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        isLoading: t.isLoading,
      }));
      mainWindow.webContents.send('tabs-list', { tabs, activeTabId: getActiveTabId() });
    }

    return { success: true };
  });

  ipcMain.handle('tab-switch', async (_event, tabId: string) => {
    if (!switchToTab(tabId)) {
      return { success: false };
    }
    const mainWindow = getMainWindow();

    // Send updated tab list with new active tab
    if (mainWindow) {
      const tabs = Array.from(getBrowserTabs().values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        isLoading: t.isLoading,
      }));
      mainWindow.webContents.send('tabs-list', { tabs, activeTabId: tabId });
    }

    return { success: true };
  });

  ipcMain.handle('tab-reorder', async (_event, tabIds: string[]) => {
    if (!Array.isArray(tabIds)) {
      return { success: false };
    }
    const success = reorderTabs(tabIds);
    return { success };
  });

  ipcMain.handle('tab-reopen-closed', async () => {
    const tabId = reopenClosedTab();
    return { success: !!tabId, tabId: tabId ?? '' };
  });

  ipcMain.handle('tab-switch-next', async () => {
    const success = switchNextTab();
    return { success };
  });

  ipcMain.handle('tab-switch-prev', async () => {
    const success = switchPreviousTab();
    return { success };
  });

  ipcMain.handle('tab-switch-index', async (_event, index: number) => {
    if (typeof index !== 'number') return { success: false };
    const success = switchToTabIndex(index);
    return { success };
  });

  ipcMain.handle('tab-get-list', async () => {
    const tabs = Array.from(getBrowserTabs().values()).map(t => ({
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isLoading: t.isLoading,
    }));
    return { tabs, activeTabId: getActiveTabId() };
  });

  // IPC handlers for tab-specific chat
  ipcMain.handle('ollama-list-models', async () => {
    const extensions = getExtensions();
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
    const client = getClientForProvider(target);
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

  // Status e download do modelo de visão embarcado (ShowUI-2B / Qwen3-VL)
  ipcMain.handle('embedded-model-status', async (_event, modelId: string = 'showui-2b') => {
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { status: 'missing', available: false };
    }
    const status = embedded.getModelStatus(modelId);
    const lastProgress = embedded.getLastProgress?.(modelId);
    return { status, available: true, progress: lastProgress };
  });

  ipcMain.handle('embedded-model-download', async (_event, modelId: string = 'showui-2b') => {
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { success: false, error: 'Embedded models not initialized' };
    }
    const { DEFAULT_EMBEDDED_MODELS } = await import('../ai/embedded_models');
    const config = DEFAULT_EMBEDDED_MODELS[modelId];
    if (!config) {
      return { success: false, error: `Model ${modelId} not found in catalog` };
    }
    const win = getMainWindow();
    embedded.setOnDownloadProgress?.((progress: any) => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('embedded-model-progress', {
          modelId: config.id,
          ...progress,
          percent: progress.percentage ?? progress.percent,
        });
      }
    });
    const success = await embedded.downloadModel(config);
    return { success };
  });

  ipcMain.handle('laya-status', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    return laya ? { success: true, state: laya.lifecycle, model: laya.model, version: laya.version } : { success: true, state: 'unavailable' };
  });

  ipcMain.handle('laya-prepare', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, state: 'unavailable', error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    if (!laya) return { success: false, state: 'unavailable', error: 'Laya is disabled' };
    return laya.prepare();
  });

  ipcMain.handle('laya-cancel', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    getExtensions()?.layaDecisionClient?.cancelPrepare();
    return { success: true };
  });

  ipcMain.handle('laya-unload', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, state: 'unavailable', error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    if (!laya) return { success: true, state: 'unavailable' };
    await laya.unload();
    return { success: true, state: laya.lifecycle };
  });

  ipcMain.handle('agent-chat-open-state', async (event, isOpen: boolean) => {
    const mainWindow = getMainWindow();
    if (mainWindow && !validateIpcSender(event.sender, mainWindow.webContents.id)) {
      console.warn('[Main/IPC] Sender não autorizado para agent-chat-open-state:', event.sender?.id);
      return { success: false, error: 'UNAUTHORIZED_SENDER' };
    }

    const extensions = getExtensions();
    syncAgentChatOpenState(isOpen, extensions);

    if (isOpen) {
      if (extensions?.layaDecisionClient && extensions.layaDecisionClient.lifecycle !== 'ready') {
        extensions.layaDecisionClient.prepare().catch((err) => {
          console.warn('[Main/IPC] Aviso ao preparar Laya:', err?.message || err);
        });
      }

      return { success: true, state: 'warming' };
    } else {
      if (activeChatCooldownTimer) {
        clearTimeout(activeChatCooldownTimer);
      }
      console.log('[Main/IPC] 💬 Chat fechado: iniciando cooldown de 60s para descarregar modelos.');
      activeChatCooldownTimer = setTimeout(async () => {
        activeChatCooldownTimer = null;
        if (isCurrentChatOpen) {
          console.log('[Main/IPC] 🛑 Descarregamento abortado: chat reaberto durante o cooldown.');
          return;
        }
        console.log('[Main/IPC] ⏱️ 60s de chat fechado atingidos. Descarregando modelos da memória...');
        try {
          if (extensions?.embeddedModels) {
            await extensions.embeddedModels.unload();
          }
        } catch (err) {
          console.warn('[Main/IPC] Erro ao descarregar modelos embarcados após cooldown:', err);
        }

        try {
          if (extensions?.layaDecisionClient) {
            await extensions.layaDecisionClient.unload();
          }
        } catch (err) {
          console.warn('[Main/IPC] Erro ao descarregar Laya após cooldown:', err);
        }
      }, CHAT_COOLDOWN_MS);

      return { success: true, state: 'cooldown_scheduled' };
    }
  });

  // Configurações do agente sincronizadas entre UI e Main Process
  ipcMain.handle('settings-get', async () => {
    return { success: true, settings: getSettingsCache() };
  });

  ipcMain.handle('settings-update', async (_event, nextSettings: any) => {
    const coerced = coerceSettings(nextSettings);
    if (!coerced) {
      return { success: false, error: 'Invalid settings payload' };
    }
    applyAgentSettings(coerced);
    return { success: true, settings: getSettingsCache() };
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
    if (tab) {
      const wc = tab.view.webContents as any;
      const canBack = wc.navigationHistory?.canGoBack ? wc.navigationHistory.canGoBack() : (wc.canGoBack ? wc.canGoBack() : false);
      if (canBack) {
        if (wc.navigationHistory?.goBack) {
          wc.navigationHistory.goBack();
        } else if (wc.goBack) {
          wc.goBack();
        }
        notifyNavigationState();
        return { success: true };
      }
    }
    return { success: false };
  });

  ipcMain.handle('browser-go-forward', async () => {
    const tab = getActiveTab();
    if (tab) {
      const wc = tab.view.webContents as any;
      const canForward = wc.navigationHistory?.canGoForward ? wc.navigationHistory.canGoForward() : (wc.canGoForward ? wc.canGoForward() : false);
      if (canForward) {
        if (wc.navigationHistory?.goForward) {
          wc.navigationHistory.goForward();
        } else if (wc.goForward) {
          wc.goForward();
        }
        notifyNavigationState();
        return { success: true };
      }
    }
    return { success: false };
  });

  ipcMain.handle('browser-get-navigation-state', async () => {
    return { success: true, state: getTabNavigationState() };
  });

  ipcMain.handle('browser-go-to-history-index', async (_event, index: number) => {
    if (typeof index !== 'number') return { success: false };
    const success = goToTabHistoryIndex(index);
    return { success };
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

  // Handler to update BrowserView bounds when panel changes
  ipcMain.handle('browser-update-layout', async (_event, panelWidth: number, toolbarHeight?: number) => {
    // Save current panel width
    setPanelWidth(panelWidth);
    if (typeof toolbarHeight === 'number' && toolbarHeight > 0) {
      setToolbarHeight(toolbarHeight);
    }

    updateAllTabsBounds();
    return { success: true };
  });

  // Handler to update explicit canvas container bounds (Arc 3-column layout)
  ipcMain.handle('browser-update-canvas-bounds', async (_event, bounds: { x: number; y: number; width: number; height: number }) => {
    if (bounds && typeof bounds.width === 'number' && typeof bounds.height === 'number') {
      setCanvasBounds(bounds);
      return { success: true };
    }
    return { success: false };
  });

  // Handler to update BrowserView bounds when toolbar height changes dynamically
  ipcMain.handle('browser-set-toolbar-height', async (_event, height: number) => {
    if (typeof height === 'number' && height > 0) {
      setToolbarHeight(height);
      updateAllTabsBounds();
      return { success: true };
    }
    return { success: false };
  });

  // Handler to show/hide BrowserViews when modals or dropdown overlays are opened
  ipcMain.handle('browser-set-overlay-state', async (_event, id: string, active: boolean) => {
    if (typeof id === 'string' && id.trim()) {
      setOverlayState(id, Boolean(active));
    }
    return { success: true };
  });

  ipcMain.handle('browser-set-modal-open', async (_event, open: boolean) => {
    setOverlayState('generic-modal', Boolean(open));
    return { success: true };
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

  ipcMain.handle('browser-import-data', async (event, profile: BrowserProfile) => {
    try {
      let historyStore;
      const hs = deps.getHistoryService?.();
      const context = windowContextRegistry.getContextForSender(event.sender);
      if (hs && context) {
        historyStore = await hs.getStoreForProfile(context);
      }
      const data = await importAndPersistBrowserData(profile, historyStore);
      return { success: true, data };
    } catch (error) {
      console.error('[BrowserImport] Error importing data:', error);
      return { success: false, error: String(error) };
    }
  });


  // Agent Chat and Status via IPC
  ipcMain.handle('agent-send-chat', async (event, payload: unknown) => {
    const mainWindow = getMainWindow();
    if (mainWindow && !validateIpcSender(event.sender, mainWindow.webContents.id)) {
      return { success: false, error: 'UNAUTHORIZED_SENDER' };
    }

    const validation = validateChatPayload(payload);
    if (!validation.valid || !validation.text) {
      return { success: false, error: validation.error || 'INVALID_PAYLOAD' };
    }

    const activeTab = getActiveTab();
    const tabId = activeTab ? activeTab.id : 'unknown';
    const requestId = validation.requestId!;

    streamLifecycleManager.startStream(requestId, tabId, event.sender.id);
    try {
      const result = await handleChatInput(validation.text);
      streamLifecycleManager.terminateStream(requestId, result.success ? 'completed' : 'error');
      return { ...result, requestId };
    } catch (error) {
      streamLifecycleManager.terminateStream(requestId, 'error');
      return { success: false, error: String(error), requestId };
    }
  });

  ipcMain.handle('agent-abort', async () => {
    const aborted = abortCurrentChat();
    return { success: aborted };
  });

  ipcMain.handle('agent-check-cdp', async () => {
    const bm = getBrowserManager?.() ?? getExtensions()?.browserManager;
    // Status checks must remain passive; polling the UI must not instrument a page.
    const connected = bm ? !!bm.getCDP?.() : false;
    return { connected };
  });

  ipcMain.handle('agent-get-status', async () => {
    const ext = getExtensions();
    return {
      busy: ext?.isBusy ?? false,
      mode: ext?.aiControl.getMode() ?? 'USER',
    };
  });

  ipcMain.handle('agent-permission-resolve', async (event, payload: { requestId?: string; approved?: boolean }) => {
    const win = getMainWindow();
    if (!win || !validateIpcSender(event.sender, win.webContents.id)) return { success: false };
    if (!payload?.requestId || typeof payload.approved !== 'boolean') return { success: false };
    return { success: sharedPermissionManager.resolve(payload.requestId, payload.approved) };
  });

  // Window Control Handlers (Windows & Linux embedded titlebar buttons)
  ipcMain.handle('window-minimize', async () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.minimize();
      return { success: true };
    }
    return { success: false };
  });

  ipcMain.handle('window-maximize', async () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      if (win.isMaximized()) {
        win.unmaximize();
      } else {
        win.maximize();
      }
      return { success: true, isMaximized: win.isMaximized() };
    }
    return { success: false };
  });

  ipcMain.handle('window-close', async () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.close();
      return { success: true };
    }
    return { success: false };
  });

  ipcMain.handle('window-is-maximized', async () => {
    const win = getMainWindow();
    return { isMaximized: win && !win.isDestroyed() ? win.isMaximized() : false };
  });
}
