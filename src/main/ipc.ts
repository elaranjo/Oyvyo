import { ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import { t } from '../i18n/i18n';
import type { ModelProvider } from '../ai/model_client';
import { detectBrowsers, importAndPersistBrowserData, BrowserProfile } from '../browserImporter';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { settingsCache, getSettingsCache, applyAgentSettings, coerceSettings } from './settings';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
import { handleChatInput, abortCurrentChat } from './chat';
import {
  createTab,
  switchToTab,
  closeTab,
  getActiveTab,
  getBrowserTabs,
  reorderTabs,
  reopenClosedTab,
  switchNextTab,
  switchPreviousTab,
  switchToTabIndex,
  setPanelWidth,
  updateAllTabsBounds,
  setToolbarHeight,
  setCanvasBounds,
  getTabNavigationState,
  goToTabHistoryIndex,
  notifyNavigationState,
  setOverlayState,
  getTabDomainSnapshot,
  searchOpenTabs,
  duplicateTab,
  setTabPinned,
  setTabMuted,
  closeOtherTabs,
  closeTabsToRight,
  createTabGroup,
  updateTabGroup,
  moveTabToGroup,
  getTabMediaState,
  closeTabs,
  getTabDomainWindowId,
  getActiveTabIdForWindow,
  getTabWindowIdForWebContents,
  getTabsForContext,
  getTabPreferences,
  setTabPreferences,
  transferTabToWindow,
  openTabInNewWindow,
  waitForTabCdpIdle,
  navigateTab,
  notifyTabsList,
} from './tabs';
import type { AgentExtensions } from '../main';
import { sharedPermissionManager } from '../agents/agent_permissions';
import { validateChatPayload, validateIpcSender, streamLifecycleManager } from '../security/ipc_contracts';
import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';
import { normalizeTabOpenIntent, TabIntentDeduper } from './tab_intent';

export interface IpcDeps {
  getMainWindow: () => BrowserWindow | null;
  getExtensions: () => AgentExtensions | null;
  getBrowserManager?: () => any;
  getHistoryService?: () => any;
  getSidecar?: () => RustSidecarClient | null;
}


// Ciclo de vida dos modelos vinculado à abertura/fechamento do chat
let activeChatCooldownTimer: NodeJS.Timeout | null = null;
let isCurrentChatOpen = false;
let currentGetExtensions: (() => AgentExtensions | null) | null = null;
const CHAT_COOLDOWN_MS = 60_000;
const tabCreateIntents = new TabIntentDeduper<{ success: boolean; tabId: string }>();

export function syncAgentChatOpenState(isOpen: boolean, extensions?: AgentExtensions | null): void {
  isCurrentChatOpen = isOpen;
  const ext = extensions ?? currentGetExtensions?.() ?? null;
  if (ext) {
    ext.embeddedModels?.setChatOpen(isOpen);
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
  const getAuthorizedTabContext = (event: any, tabId?: string) => {
    const context = windowContextRegistry.getContextForSender(event?.sender);
    if (!context) return null;
    if (!tabId) return context;
    const tab = getBrowserTabs().get(tabId);
    if (!tab) return null;
    const tabContext = tab.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
    return tabContext?.id === context.id && tabContext.partition === context.partition ? context : null;
  };
  const getAuthorizedDomainWindow = (event: any, windowId: unknown) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return null;
    if (windowId === undefined) {
      return { context, windowId: getTabWindowIdForWebContents(event?.sender) ?? getTabDomainWindowId() };
    }
    if (typeof windowId !== 'string' || !windowId.trim()) return null;
    const window = getTabDomainSnapshot(context.id, context.partition).windows.find((candidate) => candidate.id === windowId);
    return window && window.partition === context.partition ? { context, windowId } : null;
  };
  const rejectIfAgentBusy = (event: any, tabId?: string) => {
    const busy = Boolean(getExtensions()?.isBusy);
    if (!busy) return null;
    event?.sender && getMainWindow()?.webContents.send('tab-operation-error', {
      code: 'AGENT_BUSY',
      tabId,
      message: 'A operação foi bloqueada enquanto o agente está executando uma tarefa.',
    });
    return { success: false, error: 'AGENT_BUSY' };
  };
  const isRecord = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const validateRevision = (value: unknown): boolean => value === undefined || (Number.isSafeInteger(value) && (value as number) >= 0);
  const parseMutationOptions = (value: unknown) => {
    if (value === undefined) return { valid: true, value: {} as Record<string, any> };
    if (!isRecord(value)) return { valid: false, value: {} as Record<string, any> };
    const booleanKeys = ['includePinned', 'applyLastTabPolicy', 'confirmSensitive', 'confirmBeforeUnload'];
    if (booleanKeys.some((key) => value[key] !== undefined && typeof value[key] !== 'boolean') || !validateRevision(value.expectedRevision)) {
      return { valid: false, value: {} as Record<string, any> };
    }
    return { valid: true, value };
  };
  sharedPermissionManager.setSettledHandler((id, approved, reason) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('agent-permission-settled', { requestId: id, approved, reason });
    }
  });
  sharedPermissionManager.setRequestHandler(request => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      sharedPermissionManager.resolve(request.id, false);
      return;
    }
    win.webContents.send('agent-permission-request', request);
  });

  // IPC handlers for tab management
  ipcMain.handle('tab-create', async (event, url?: string, options?: any) => {
    const senderContext = getAuthorizedTabContext(event);
    if (!senderContext) return { success: false, tabId: '', error: 'UNAUTHORIZED_CONTEXT' };
    if (options !== undefined && !isRecord(options)) {
      return { success: false, tabId: '', error: 'INVALID_ARGUMENT' };
    }
    if (options && (
      (options.id !== undefined && (typeof options.id !== 'string' || !options.id.trim())) ||
      (options.openerTabId !== undefined && (typeof options.openerTabId !== 'string' || !options.openerTabId.trim())) ||
      (options.activation !== undefined && options.activation !== 'foreground' && options.activation !== 'background') ||
      (options.pinned !== undefined && typeof options.pinned !== 'boolean') ||
      (options.muted !== undefined && typeof options.muted !== 'boolean') ||
      (options.groupId !== undefined && typeof options.groupId !== 'string') ||
      (options.targetWindowId !== undefined && typeof options.targetWindowId !== 'string') ||
      (options.requestId !== undefined && typeof options.requestId !== 'string')
    )) return { success: false, tabId: '', error: 'INVALID_ARGUMENT' };
    const intent = normalizeTabOpenIntent({
      url: url ?? 'oyvyo://newtab',
      requestId: options?.requestId,
      openerTabId: options?.openerTabId,
      activation: options?.activation,
      targetWindowId: options?.targetWindowId,
    });
    if (!intent.success || !intent.intent) return { success: false, tabId: '', error: intent.error };
    const intentKey = intent.intent.requestId
      ? `${senderContext.id}:${senderContext.partition}:${intent.intent.requestId}`
      : undefined;
    const existingIntent = tabCreateIntents.get(intentKey);
    if (existingIntent) return existingIntent;
    const senderWindow = getAuthorizedDomainWindow(event, undefined);
    if (!senderWindow) return { success: false, tabId: '', error: 'UNAUTHORIZED_CONTEXT' };
    const previousActiveTabId = getActiveTabIdForWindow(senderWindow.windowId);
    if (intent.intent.targetWindowId && !getAuthorizedDomainWindow(event, intent.intent.targetWindowId)) {
      return { success: false, tabId: '', error: 'UNAUTHORIZED_CONTEXT' };
    }
    const tabId = createTab(intent.intent.url, senderContext, {
      openerTabId: intent.intent.openerTabId,
      activation: intent.intent.activation,
      targetWindowId: intent.intent.targetWindowId ?? senderWindow.windowId,
      pinned: Boolean(options?.pinned),
      groupId: typeof options?.groupId === 'string' ? options.groupId : undefined,
      muted: Boolean(options?.muted),
    });
    if (!tabId || (intent.intent.activation === 'foreground' && !switchToTab(tabId))) {
      return { success: false, tabId: '' };
    }
    if (options?.activation === 'background') {
      // Creation is intentionally performed in the current window, but a
      // background intent must leave the previous selection and CDP target.
      if (previousActiveTabId && previousActiveTabId !== tabId) switchToTab(previousActiveTabId);
    }
    await waitForTabCdpIdle();
    const tab = getBrowserTabs().get(tabId);
    if (tab) notifyTabsList();

    const result = { success: true, tabId };
    tabCreateIntents.set(intentKey, result);
    return result;
  });

  ipcMain.handle('tab-close', async (_event, tabId: string, options?: any) => {
    if (typeof tabId !== 'string' || !tabId.trim()) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(_event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(_event, tabId);
    if (busy) return busy;
    streamLifecycleManager.cleanupForTab(tabId);
    if (!closeTab(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, applyLastTabPolicy: Boolean(parsedOptions.value.applyLastTabPolicy), confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) })) {
      return { success: false };
    }
    await waitForTabCdpIdle();
    if (getBrowserTabs().size === 0) {
      return { success: true };
    }
    notifyTabsList();

    return { success: true };
  });

  ipcMain.handle('tab-switch', async (_event, tabId: string) => {
    if (typeof tabId !== 'string' || !tabId.trim() || !getAuthorizedTabContext(_event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!switchToTab(tabId)) {
      return { success: false };
    }
    await waitForTabCdpIdle();
    // Send updated tab list with new active tab
    notifyTabsList();

    return { success: true };
  });

  ipcMain.handle('tab-reorder', async (_event, tabIds: string[]) => {
    if (!Array.isArray(tabIds) || tabIds.some((id) => typeof id !== 'string' || !id.trim()) || tabIds.some((id) => !getAuthorizedTabContext(_event, id))) {
      return { success: false };
    }
    const success = reorderTabs(tabIds);
    return { success };
  });

  ipcMain.handle('tab-reopen-closed', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, tabId: '' };
    const tabId = reopenClosedTab();
    return { success: !!tabId, tabId: tabId ?? '' };
  });

  ipcMain.handle('tab-switch-next', async (_event, options?: any) => {
    if (!getAuthorizedTabContext(_event) || (options !== undefined && (!isRecord(options) || (options.cycleByRecentlyUsed !== undefined && typeof options.cycleByRecentlyUsed !== 'boolean')))) return { success: false, error: 'INVALID_ARGUMENT' };
    const success = switchNextTab(options?.cycleByRecentlyUsed === undefined ? getTabPreferences().cycleByRecentlyUsed : Boolean(options.cycleByRecentlyUsed), getTabWindowIdForWebContents(_event.sender) ?? undefined);
    return { success };
  });

  ipcMain.handle('tab-switch-prev', async (_event, options?: any) => {
    if (!getAuthorizedTabContext(_event) || (options !== undefined && (!isRecord(options) || (options.cycleByRecentlyUsed !== undefined && typeof options.cycleByRecentlyUsed !== 'boolean')))) return { success: false, error: 'INVALID_ARGUMENT' };
    const success = switchPreviousTab(options?.cycleByRecentlyUsed === undefined ? getTabPreferences().cycleByRecentlyUsed : Boolean(options.cycleByRecentlyUsed), getTabWindowIdForWebContents(_event.sender) ?? undefined);
    return { success };
  });

  ipcMain.handle('tab-switch-index', async (_event, index: number) => {
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || !getAuthorizedTabContext(_event)) return { success: false };
    const success = switchToTabIndex(index, getTabWindowIdForWebContents(_event.sender) ?? undefined);
    return { success };
  });

  ipcMain.handle('tab-get-list', async (event) => {
    if (!getAuthorizedTabContext(event)) return { success: false, tabs: [], activeTabId: null, error: 'UNAUTHORIZED_CONTEXT' };
    const context = getAuthorizedTabContext(event)!;
    const windowId = getTabWindowIdForWebContents(event.sender) ?? undefined;
    const tabs = getTabsForContext(context.id, context.partition, windowId).map(t => ({
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isLoading: t.isLoading,
    }));
    return { tabs, activeTabId: getActiveTabIdForWindow(windowId) };
  });

  ipcMain.handle('tab-domain-snapshot', async (event) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, snapshot: getTabDomainSnapshot(context.id, context.partition) };
  });

  ipcMain.handle('tab-search', async (event, payload?: unknown) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT', results: [] };
    const query = typeof payload === 'string' ? payload : (payload && typeof payload === 'object' && typeof (payload as any).query === 'string' ? (payload as any).query : null);
    if (query === null) return { success: false, error: 'INVALID_ARGUMENT', results: [] };
    const limit = payload && typeof payload === 'object' && Number.isSafeInteger((payload as any).limit)
      ? Math.max(1, Math.min(100, (payload as any).limit))
      : 50;
    return { success: true, revision: getTabDomainSnapshot(context.id, context.partition).revision, results: searchOpenTabs(query, context.id, limit, context.partition) };
  });

  ipcMain.handle('tab-duplicate', async (event, tabId: unknown, options?: any) => {
    if (typeof tabId !== 'string' || !tabId.trim()) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (options !== undefined && (!isRecord(options) || (options.activation !== undefined && options.activation !== 'foreground' && options.activation !== 'background') || (options.confirmSensitive !== undefined && typeof options.confirmSensitive !== 'boolean'))) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const newTabId = duplicateTab(tabId, options?.activation === 'background' ? 'background' : 'foreground', Boolean(options?.confirmSensitive));
    if (newTabId) await waitForTabCdpIdle();
    return newTabId ? { success: true, tabId: newTabId } : { success: false, error: 'NOT_FOUND' };
  });

  ipcMain.handle('tab-pin', async (event, tabId: unknown, pinned: unknown, expectedRevision?: unknown) => {
    if (typeof tabId !== 'string' || typeof pinned !== 'boolean' || (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0))) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const ok = setTabPinned(tabId, pinned, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    return ok ? { success: true } : { success: false, error: 'STALE_OR_NOT_FOUND' };
  });

  ipcMain.handle('tab-mute', async (event, tabId: unknown, muted: unknown, expectedRevision?: unknown) => {
    if (typeof tabId !== 'string' || typeof muted !== 'boolean' || (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0))) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const ok = setTabMuted(tabId, muted, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    return ok ? { success: true, mediaState: getTabMediaState(tabId) } : { success: false, error: 'STALE_OR_NOT_FOUND' };
  });

  ipcMain.handle('tab-close-others', async (event, tabId: unknown, options?: any) => {
    if (typeof tabId !== 'string') return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const result = closeOtherTabs(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    return result;
  });

  ipcMain.handle('tab-close-right', async (event, tabId: unknown, options?: any) => {
    if (typeof tabId !== 'string') return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const result = closeTabsToRight(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    return result;
  });

  ipcMain.handle('tab-close-many', async (event, payload?: any) => {
    if (!isRecord(payload) || !Array.isArray(payload.tabIds) || payload.tabIds.some((id: unknown) => typeof id !== 'string' || !(id as string).trim())) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }
    const parsedOptions = parseMutationOptions(payload);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    if (payload.tabIds.some((id: string) => !getAuthorizedTabContext(event, id))) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, payload.tabIds[0]);
    if (busy) return busy;
    const result = closeTabs(payload.tabIds, { includePinned: Boolean(payload.includePinned), expectedRevision: payload.expectedRevision, confirmSensitive: Boolean(payload.confirmSensitive), confirmBeforeUnload: Boolean(payload.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    return result;
  });

  ipcMain.handle('tab-group-create', async (event, payload?: any) => {
    if (!getAuthorizedTabContext(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!payload || typeof payload.name !== 'string' || typeof payload.color !== 'string') return { success: false, error: 'INVALID_ARGUMENT' };
    const domainWindow = getAuthorizedDomainWindow(event, payload.windowId);
    if (!domainWindow) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const groupId = createTabGroup(payload.name, payload.color, domainWindow.windowId);
    return groupId ? { success: true, groupId } : { success: false, error: 'INVALID_ARGUMENT' };
  });

  ipcMain.handle('tab-group-update', async (event, groupId: unknown, updates?: any) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof groupId !== 'string' || !updates || typeof updates !== 'object' || Array.isArray(updates) ||
      (updates.name !== undefined && typeof updates.name !== 'string') ||
      (updates.color !== undefined && typeof updates.color !== 'string') ||
      (updates.collapsed !== undefined && typeof updates.collapsed !== 'boolean')) return { success: false, error: 'INVALID_ARGUMENT' };
    const groupOwner = getTabDomainSnapshot(context.id, context.partition).windows.some((window) =>
      window.partition === context.partition && window.groups.some((group) => group.id === groupId)
    );
    if (!groupOwner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return updateTabGroup(groupId, updates) ? { success: true } : { success: false, error: 'INVALID_ARGUMENT' };
  });

  ipcMain.handle('tab-group-move', async (event, tabId: unknown, groupId: unknown) => {
    if (typeof tabId !== 'string' || (groupId !== null && typeof groupId !== 'string')) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return moveTabToGroup(tabId, groupId as string | null) ? { success: true } : { success: false, error: 'INVALID_ARGUMENT' };
  });

  ipcMain.handle('tab-transfer-window', async (event, tabId: unknown, targetWindowId: unknown, expectedRevision?: unknown) => {
    if (typeof tabId !== 'string' || typeof targetWindowId !== 'string' || !targetWindowId.trim()) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!validateRevision(expectedRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    if (!getAuthorizedDomainWindow(event, targetWindowId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const success = transferTabToWindow(tabId, targetWindowId, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    if (success) await waitForTabCdpIdle();
    return success ? { success: true } : { success: false, error: 'WINDOW_UNAVAILABLE' };
  });

  ipcMain.handle('tab-open-window', async (event, tabId: unknown) => {
    if (typeof tabId !== 'string' || !tabId.trim() || !getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const success = await openTabInNewWindow(tabId);
    if (success) await waitForTabCdpIdle();
    return success ? { success: true } : { success: false, error: 'WINDOW_UNAVAILABLE' };
  });

  ipcMain.handle('tab-media-state', async (event, tabId: unknown) => {
    if (typeof tabId !== 'string') return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, mediaState: getTabMediaState(tabId) };
  });

  ipcMain.handle('tab-preferences-get', async (event) => {
    if (!getAuthorizedTabContext(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, preferences: getTabPreferences() };
  });
  ipcMain.handle('tab-preferences-update', async (event, updates?: any) => {
    if (!getAuthorizedTabContext(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!isRecord(updates)) return { success: false, error: 'INVALID_ARGUMENT' };
    if ((updates.lastTabPolicy !== undefined && updates.lastTabPolicy !== 'new-tab' && updates.lastTabPolicy !== 'close-window') ||
      (updates.openLinksInBackground !== undefined && typeof updates.openLinksInBackground !== 'boolean') ||
      (updates.cycleByRecentlyUsed !== undefined && typeof updates.cycleByRecentlyUsed !== 'boolean') ||
      (updates.maxRecentlyClosed !== undefined && (!Number.isSafeInteger(updates.maxRecentlyClosed) || updates.maxRecentlyClosed < 0 || updates.maxRecentlyClosed > 500))) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }
    return { success: true, preferences: setTabPreferences(updates) };
  });

  // IPC handlers for tab-specific chat
  ipcMain.handle('ollama-list-models', async () => {
    try {
      const sidecar = deps.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      const models = await sidecar.listProviderModels('ollama', settingsCache.ollamaUrl);
      return { success: true, models };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Provider model listing failed' };
    }
  });

  // Modelos do provider ativo — sempre dinâmico via listModels() do provider.
  ipcMain.handle('provider-list-models', async (_event, provider?: ModelProvider) => {
    const target = provider ?? settingsCache.provider;
    try {
      if (target === 'embedded') {
        const embedded = getExtensions()?.embeddedModels;
        if (!embedded) throw new Error(t('error.provider_not_configured', { provider: target }, settingsCache.language as any));
        return { success: true, provider: target, models: await embedded.listModels() };
      }
      const sidecar = deps.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      const models = await sidecar.listProviderModels(target, target === 'ollama' ? settingsCache.ollamaUrl : undefined);
      return { success: true, provider: target, models };
    } catch (error) {
      return { success: false, provider: target, error: error instanceof Error ? error.message : 'Provider model listing failed' };
    }
  });

  // Status e download dos modelos embarcados de reasoning e visão.
  ipcMain.handle('embedded-model-status', async (_event, modelId: string = 'showui-2b') => {
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { status: 'missing', available: false };
    }
    const status = await embedded.getVerifiedModelStatus(modelId);
    const lastProgress = embedded.getLastProgress?.(modelId);
    return { status, available: true, progress: lastProgress };
  });

  ipcMain.handle('embedded-model-download', async (_event, modelId: string = 'showui-2b') => {
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { success: false, error: 'Embedded models not initialized' };
    }
    const { DEFAULT_EMBEDDED_MODELS } = await import('../ai/embedded_models.js');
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
    return { success, status: await embedded.getVerifiedModelStatus(modelId) };
  });

  ipcMain.handle('embedded-model-cancel', async (_event, modelId: string = 'showui-2b') => {
    const embedded = getExtensions()?.embeddedModels;
    if (!embedded) return { success: false, error: 'Embedded models not initialized' };
    try {
      await embedded.cancelDownload(modelId);
      return { success: true, status: await embedded.getVerifiedModelStatus(modelId, true) };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('laya-status', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    return laya ? { success: true, state: laya.lifecycle, model: laya.model, version: laya.version, progress: laya.progress } : { success: true, state: 'unavailable' };
  });

  ipcMain.handle('laya-prepare', async (event) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || !validateIpcSender(event.sender, mainWindow.webContents.id)) return { success: false, state: 'unavailable', error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    if (!laya) return { success: false, state: 'unavailable', error: 'Laya is disabled' };
    return laya.prepare();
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
      return { success: true, state: 'warming' };
    } else {
      if (activeChatCooldownTimer) {
        clearTimeout(activeChatCooldownTimer);
      }
      console.log('[Main/IPC] 💬 Chat fechado: iniciando cooldown de 60s para descarregar modelos do painel. O Laya permanece ativo como serviço do navegador.');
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
    await applyAgentSettings(coerced);
    return { success: true, settings: getSettingsCache() };
  });

  // IPC handlers for browser control (active tab)
  ipcMain.handle('browser-navigate', async (_event, url: unknown) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof url !== 'string' || !url.trim()) {
      return { success: false, error: 'O destino da navegação está vazio.' };
    }

    const targetUrl = getNavigableUrl(resolveOmniboxInput(url));
    if (!targetUrl) return { success: false, error: 'O destino da navegação é inválido ou bloqueado.' };

    const tab = getActiveTab();
    if (tab) {
      try {
        return await navigateTab(tab.id, targetUrl);
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    return { success: false };
  });

  ipcMain.handle('browser-go-back', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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

  ipcMain.handle('browser-go-forward', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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

  ipcMain.handle('browser-get-navigation-state', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, state: getTabNavigationState() };
  });

  ipcMain.handle('browser-go-to-history-index', async (_event, index: number) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof index !== 'number') return { success: false };
    const success = goToTabHistoryIndex(index);
    return { success };
  });

  ipcMain.handle('browser-reload', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const tab = getActiveTab();
    if (tab) {
      tab.view.webContents.reload();
      return { success: true };
    }
    return { success: false };
  });

  ipcMain.handle('browser-get-url', async (_event) => {
    if (!getAuthorizedTabContext(_event)) return { url: '', error: 'UNAUTHORIZED_CONTEXT' };
    const tab = getActiveTab();
    if (tab) {
      return { url: tab.view.webContents.getURL() };
    }
    return { url: '' };
  });

  // Handler to update WebContentsView bounds when panel changes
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
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner || !bounds || typeof bounds !== 'object') return { success: false };
    return { success: setCanvasBounds(bounds, owner.windowId) };
  });

  // Handler to update WebContentsView bounds when toolbar height changes dynamically
  ipcMain.handle('browser-set-toolbar-height', async (_event, height: number) => {
    if (typeof height === 'number' && height > 0) {
      setToolbarHeight(height);
      updateAllTabsBounds();
      return { success: true };
    }
    return { success: false };
  });

  // Handler to show/hide WebContentsViews when modals or dropdown overlays are opened
  ipcMain.handle('browser-set-overlay-state', async (_event, id: string, active: boolean) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner || typeof id !== 'string' || !id.trim()) return { success: false };
    setOverlayState(id, Boolean(active), owner.windowId);
    return { success: true };
  });

  ipcMain.handle('browser-focus-active-tab', async (event) => {
    const owner = getAuthorizedDomainWindow(event, undefined);
    if (!owner) return { success: false };
    const tabId = getActiveTabIdForWindow(owner.windowId);
    const contents = tabId ? getBrowserTabs().get(tabId)?.view?.webContents : undefined;
    if (!contents || contents.isDestroyed()) return { success: false };
    contents.focus();
    return { success: true };
  });

  ipcMain.handle('browser-is-primary-window', async (event) => ({
    primary: event.sender.id === getMainWindow()?.webContents.id,
  }));

  ipcMain.handle('browser-set-modal-open', async (_event, open: boolean) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false };
    setOverlayState('generic-modal', Boolean(open), owner.windowId);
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
      if (!profile || typeof profile !== 'object' || typeof profile.browser !== 'string' ||
          typeof profile.profileName !== 'string' || typeof profile.profilePath !== 'string') {
        return { success: false, error: 'INVALID_PROFILE' };
      }
      const detectedProfile = detectBrowsers().find((candidate) =>
        candidate.browser === profile.browser &&
        candidate.profileName === profile.profileName &&
        candidate.profilePath === profile.profilePath,
      );
      if (!detectedProfile) return { success: false, error: 'PROFILE_NOT_AVAILABLE' };
      let historyStore;
      const hs = deps.getHistoryService?.();
      const context = windowContextRegistry.getContextForSender(event.sender);
      if (hs && context) {
        historyStore = await hs.getStoreForProfile(context);
      }
      const data = await importAndPersistBrowserData(detectedProfile, historyStore, deps.getSidecar?.());
      return { success: true, data };
    } catch (error) {
      console.error('[BrowserImport] Error importing data:', error);
      return { success: false, error: String(error) };
    }
  });


  // Agent Chat and Status via IPC
  ipcMain.handle('agent-send-chat', async (event, payload: unknown) => {
    const owner = getAuthorizedDomainWindow(event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_SENDER' };

    const validation = validateChatPayload(payload);
    if (!validation.valid || !validation.text) {
      return { success: false, error: validation.error || 'INVALID_PAYLOAD' };
    }

    const activeId = getActiveTabIdForWindow(owner.windowId);
    const activeTab = activeId ? getBrowserTabs().get(activeId) : undefined;
    if (!activeTab) return { success: false, error: 'NO_ACTIVE_TAB' };
    const tabId = activeTab.id;
    const requestId = validation.requestId!;

    streamLifecycleManager.startStream(requestId, tabId, event.sender.id);
    try {
      const result = await handleChatInput(validation.text, activeTab.id);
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

  ipcMain.handle('agent-permission-resolve', async (event, payload: { requestId?: string; approved?: boolean; reason?: string }) => {
    const win = getMainWindow();
    if (!win || !validateIpcSender(event.sender, win.webContents.id)) return { success: false };
    if (!payload?.requestId || typeof payload.approved !== 'boolean') return { success: false };
    const reason = typeof payload.reason === 'string' ? payload.reason.slice(0, 256) : undefined;
    return { success: sharedPermissionManager.resolve(payload.requestId, payload.approved, reason) };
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
