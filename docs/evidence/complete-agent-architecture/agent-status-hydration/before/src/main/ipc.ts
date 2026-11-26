import { AgentPanelResidency } from './agent_panel_residency';
import { getAgentDataPolicies } from '../security/agent_data_policy';
import { ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import { t } from '../i18n/i18n';
import type { ModelProvider } from '../ai/model_client';
import { detectBrowsers, importAndPersistBrowserData, BrowserProfile } from '../browserImporter';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { settingsCache, getSettingsCache, applyAgentSettings, coerceSettings } from './settings';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
import { handleChatInput, abortCurrentChat, getChatInteractionWait } from './chat';
import {
  createTab,
  switchToTab,
  closeTabAndWait,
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
  getActiveTabIdForWindow,
  getTabWindowIdForWebContents,
  getWindowRefForTab,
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
import type { ProfileContext } from '../profiles/schemas';
import { sharedPermissionManager } from '../agents/agent_permissions';
import { validateChatPayload, streamLifecycleManager } from '../security/ipc_contracts';
import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';
import { normalizeTabOpenIntent, TabIntentDeduper } from './tab_intent';
import { registerWindowIpcHandlers } from './window_ipc';
import { registerPrivateWindowIpcHandler } from '../security/private_window/private_window_ipc';
import { AgentPermissionRouter } from './agent_permission_router';
import {
  parseTabSearchRequest,
  validateAgentPermissionResolution,
  validateBrowserImportProfile,
  validateTabGroupCreate,
  validateTabGroupUpdate,
  validateTabMutationOptions,
  validateTabPreferencesUpdate,
  validateTabCreateOptions,
  validateTabIdList,
  validateTabCycleOptions,
  validateTabDuplicateOptions,
  validateBrowserBounds,
  validateBrowserLayout,
  validateOverlayState,
  validateAgentSettingsPayload,
  validateModelProvider,
  validateEmbeddedModelId,
} from '../security/ipc_payload_schemas';

export interface IpcDeps {
  getMainWindow: () => BrowserWindow | null;
  getExtensions: () => AgentExtensions | null;
  getBrowserManager?: () => any;
  getHistoryService?: () => any;
  getSidecar?: () => RustSidecarClient | null;
  openPrivateWindow?: (context: ProfileContext) => Promise<boolean>;
}


// Panel owners are physical windows; task pins remain independent.
let currentGetExtensions: (() => AgentExtensions | null) | null = null;
let panelExtensions: AgentExtensions | null = null;
let publishedPanelExtensions: AgentExtensions | null = null;
let publishedPanelState: boolean | undefined;
let activeEmbeddedModelDownloadOwner: { modelId: string; window: BrowserWindow } | null = null;
const tabCreateIntents = new TabIntentDeduper<{ success: boolean; tabId: string }>();
function publishPanelState(anyOpen: boolean): void {
  const ext = currentGetExtensions?.() ?? panelExtensions;
  if (!ext || ext === publishedPanelExtensions && anyOpen === publishedPanelState) return;
  publishedPanelExtensions = ext; publishedPanelState = anyOpen;
  ext.embeddedModels?.setChatOpen(anyOpen);
  ext.layaDecisionClient?.setChatOpen?.(anyOpen);
}
const agentPanels = new AgentPanelResidency(publishPanelState);

export function syncAgentChatOpenState(isOpen: boolean, extensions: AgentExtensions | null | undefined, owner: BrowserWindow): boolean {
  panelExtensions = extensions ?? currentGetExtensions?.() ?? null;
  const anyOpen = agentPanels.set(owner, isOpen);
  publishPanelState(anyOpen);
  return anyOpen;
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const { getMainWindow, getExtensions, getBrowserManager } = deps;
  const agentPermissionRouter = new AgentPermissionRouter();
  if (deps.openPrivateWindow) registerPrivateWindowIpcHandler(deps.openPrivateWindow);
  currentGetExtensions = getExtensions;
  const getAuthorizedTabContext = (event: any, tabId?: string) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return null;
    const { window: ownerWindow, context } = caller;
    const senderWindowId = getTabWindowIdForWebContents(event?.sender);
    if (!senderWindowId || senderWindowId !== `window-${ownerWindow.id}`) return null;
    if (!tabId) return context;
    const tab = getBrowserTabs().get(tabId);
    if (!tab) return null;
    if (tab.windowId !== senderWindowId) return null;
    const tabContext = tab.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
    return tabContext?.id === context.id && tabContext.partition === context.partition ? context : null;
  };
  const getAuthorizedDomainWindow = (event: any, windowId: unknown) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return null;
    if (windowId === undefined) {
      const senderWindowId = getTabWindowIdForWebContents(event?.sender);
      return senderWindowId ? { context, windowId: senderWindowId } : null;
    }
    if (typeof windowId !== 'string' || !windowId.trim()) return null;
    const window = getTabDomainSnapshot(context.id, context.partition).windows.find((candidate) => candidate.id === windowId);
    return window && window.partition === context.partition ? { context, windowId } : null;
  };
  const getActiveTabForRequest = (event: any) => {
    if (!getAuthorizedTabContext(event)) return null;
    const windowId = getTabWindowIdForWebContents(event.sender);
    if (!windowId) return null;
    const tabId = getActiveTabIdForWindow(windowId);
    const tab = tabId ? getBrowserTabs().get(tabId) : undefined;
    return tab?.windowId === windowId ? tab : null;
  };
  const rejectIfAgentBusy = (event: any, tabId?: string) => {
    const busy = Boolean(getExtensions()?.isBusy);
    if (!busy) return null;
    const caller = resolveTrustedBrowserCaller(event);
    const ownerWindow = caller?.window;
    ownerWindow && !ownerWindow.isDestroyed() && ownerWindow.webContents.send('tab-operation-error', {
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
    if (!isRecord(value) || !validateTabMutationOptions(value)) return { valid: false, value: {} as Record<string, any> };
    return { valid: true, value };
  };
  agentPermissionRouter.attach(sharedPermissionManager, getWindowRefForTab, getMainWindow);

  ipcMain.handle('rust-sidecar-status', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { state: 'stopped', capabilities: [], error: 'UNAUTHORIZED_CONTEXT' };
    return deps.getSidecar?.()?.status ?? { state: 'stopped', capabilities: [] };
  });

  // IPC handlers for tab management
  ipcMain.handle('tab-create', async (event, url?: string, options?: any) => {
    const initialCaller = resolveTrustedBrowserCaller(event);
    const senderContext = getAuthorizedTabContext(event);
    if (!initialCaller || !senderContext) return { success: false, tabId: '', error: 'UNAUTHORIZED_CONTEXT' };
    if ((url !== undefined && (typeof url !== 'string' || url.length > 8192)) || !validateTabCreateOptions(options)) {
      return { success: false, tabId: '', error: 'INVALID_ARGUMENT' };
    }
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
    if (!isTrustedBrowserCallerCurrent(event, initialCaller)) {
      return { success: false, tabId: '', error: 'UNAUTHORIZED_CONTEXT' };
    }
    const tab = getBrowserTabs().get(tabId);
    if (!tab || tab.windowId !== senderWindow.windowId) {
      // The caller may have closed its window while waiting for Chromium to settle.
      return { success: false, tabId: '', error: 'WINDOW_UNAVAILABLE' };
    }
    notifyTabsList();

    const result = { success: true, tabId };
    tabCreateIntents.set(intentKey, result);
    return result;
  });

  ipcMain.handle('tab-close', async (_event, tabId: string, options?: any) => {
    if (typeof tabId !== 'string' || !tabId.trim()) return { success: false, error: 'INVALID_ARGUMENT' };
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller || !getAuthorizedTabContext(_event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(_event, tabId);
    if (busy) return busy;
    streamLifecycleManager.cleanupForTab(tabId);
    if (!(await closeTabAndWait(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, applyLastTabPolicy: Boolean(parsedOptions.value.applyLastTabPolicy), confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) }))) {
      return { success: false };
    }
    await waitForTabCdpIdle();
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner || !validateTabIdList(tabIds) || tabIds.some((id) => !getAuthorizedTabContext(_event, id))) {
      return { success: false };
    }
    const success = reorderTabs(tabIds, owner.windowId);
    return { success };
  });

  ipcMain.handle('tab-reopen-closed', async (_event) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false, tabId: '' };
    const tabId = reopenClosedTab(owner.windowId);
    return { success: !!tabId, tabId: tabId ?? '' };
  });

  ipcMain.handle('tab-switch-next', async (_event, options?: any) => {
    const context = getAuthorizedTabContext(_event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabCycleOptions(options)) return { success: false, error: 'INVALID_ARGUMENT' };
    const success = switchNextTab(options?.cycleByRecentlyUsed === undefined ? getTabPreferences(context.id).cycleByRecentlyUsed : Boolean(options.cycleByRecentlyUsed), getTabWindowIdForWebContents(_event.sender) ?? undefined);
    return { success };
  });

  ipcMain.handle('tab-switch-prev', async (_event, options?: any) => {
    const context = getAuthorizedTabContext(_event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabCycleOptions(options)) return { success: false, error: 'INVALID_ARGUMENT' };
    const success = switchPreviousTab(options?.cycleByRecentlyUsed === undefined ? getTabPreferences(context.id).cycleByRecentlyUsed : Boolean(options.cycleByRecentlyUsed), getTabWindowIdForWebContents(_event.sender) ?? undefined);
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
      rendererState: t.rendererState,
    }));
    return { tabs, activeTabId: getActiveTabIdForWindow(windowId) };
  });

  ipcMain.handle('tab-domain-snapshot', async (event) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, snapshot: getTabDomainSnapshot(context.id, context.partition) };
  });

  ipcMain.handle('smoke:crash-tab', async (event, tabId: unknown) => {
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS !== '1' || typeof tabId !== 'string' || !tabId.trim()) {
      return { success: false, error: 'UNAVAILABLE' };
    }
    const context = getAuthorizedTabContext(event, tabId);
    const tab = context ? getBrowserTabs().get(tabId) : undefined;
    if (!context || !tab || tab.profileId !== context.id || tab.partition !== context.partition || tab.view.webContents.isDestroyed()) {
      return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    }
    const contents = tab.view.webContents as Electron.WebContents & { forcefullyCrashRenderer?: () => void };
    if (typeof contents.forcefullyCrashRenderer !== 'function') return { success: false, error: 'UNSUPPORTED' };
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Smoke] forcefully crashing tab renderer', { tabId, webContentsId: contents.id });
    }
    contents.forcefullyCrashRenderer();
    return { success: true };
  });

  ipcMain.handle('tab-search', async (event, payload?: unknown) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT', results: [] };
    const parsed = parseTabSearchRequest(payload);
    if (!parsed.valid) return { success: false, error: 'INVALID_ARGUMENT', results: [] };
    return { success: true, revision: getTabDomainSnapshot(context.id, context.partition).revision, results: searchOpenTabs(parsed.query, context.id, parsed.limit, context.partition) };
  });

  ipcMain.handle('tab-duplicate', async (event, tabId: unknown, options?: any) => {
    if (typeof tabId !== 'string' || !tabId.trim()) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabDuplicateOptions(options)) return { success: false, error: 'INVALID_ARGUMENT' };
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
    const result = await closeOtherTabs(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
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
    const result = await closeTabsToRight(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    return result;
  });

  ipcMain.handle('tab-close-many', async (event, payload?: any) => {
    if (!isRecord(payload) || !validateTabMutationOptions(payload, true)) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }
    if (payload.tabIds.some((id: string) => !getAuthorizedTabContext(event, id))) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, payload.tabIds[0]);
    if (busy) return busy;
    const result = await closeTabs(payload.tabIds, { includePinned: Boolean(payload.includePinned), expectedRevision: payload.expectedRevision, confirmSensitive: Boolean(payload.confirmSensitive), confirmBeforeUnload: Boolean(payload.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    return result;
  });

  ipcMain.handle('tab-group-create', async (event, payload?: any) => {
    if (!getAuthorizedTabContext(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabGroupCreate(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
    const domainWindow = getAuthorizedDomainWindow(event, payload.windowId);
    if (!domainWindow) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const groupId = createTabGroup(payload.name, payload.color, domainWindow.windowId);
    return groupId ? { success: true, groupId } : { success: false, error: 'INVALID_ARGUMENT' };
  });

  ipcMain.handle('tab-group-update', async (event, groupId: unknown, updates?: any) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof groupId !== 'string' || !validateTabGroupUpdate(updates)) return { success: false, error: 'INVALID_ARGUMENT' };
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
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, preferences: getTabPreferences(context.id) };
  });
  ipcMain.handle('tab-preferences-update', async (event, updates?: any) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabPreferencesUpdate(updates)) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }
    return { success: true, preferences: setTabPreferences(updates, context.id) };
  });

  // IPC handlers for tab-specific chat
  ipcMain.handle('ollama-list-models', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    try {
      const sidecar = deps.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      const models = await sidecar.listProviderModels('ollama', settingsCache.ollamaUrl);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, models };
    } catch (error) {
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, error: error instanceof Error ? error.message : 'Provider model listing failed' };
    }
  });

  // Modelos do provider ativo — sempre dinâmico via listModels() do provider.
  ipcMain.handle('provider-list-models', async (_event, provider?: ModelProvider) => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateModelProvider(provider)) return { success: false, error: 'INVALID_ARGUMENT' };
    const target = provider ?? settingsCache.provider;
    try {
      if (target === 'embedded') {
        const embedded = getExtensions()?.embeddedModels;
        if (!embedded) throw new Error(t('error.provider_not_configured', { provider: target }, settingsCache.language as any));
        const models = await embedded.listModels();
        if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return { success: true, provider: target, models };
      }
      const sidecar = deps.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      const models = await sidecar.listProviderModels(target, target === 'ollama' ? settingsCache.ollamaUrl : undefined);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, provider: target, models };
    } catch (error) {
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, provider: target, error: error instanceof Error ? error.message : 'Provider model listing failed' };
    }
  });

  // Status e download dos modelos embarcados de reasoning e visão.
  ipcMain.handle('embedded-model-status', async (_event, modelId: string = 'showui-2b') => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { status: 'unavailable', available: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateEmbeddedModelId(modelId)) return { status: 'unavailable', available: false, error: 'INVALID_ARGUMENT' };
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { status: 'missing', available: false };
    }
    const status = await embedded.getVerifiedModelStatus(modelId);
    if (!isTrustedBrowserCallerCurrent(_event, caller)) {
      return { status: 'unavailable', available: false, error: 'UNAUTHORIZED_CONTEXT' };
    }
    const lastProgress = embedded.getLastProgress?.(modelId);
    return { status, available: true, progress: lastProgress };
  });

  ipcMain.handle('embedded-model-download', async (_event, modelId: string = 'showui-2b') => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateEmbeddedModelId(modelId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const ext = getExtensions();
    const embedded = ext?.embeddedModels;
    if (!embedded) {
      return { success: false, error: 'Embedded models not initialized' };
    }
    const { DEFAULT_EMBEDDED_MODELS } = await import('../ai/embedded_models.js');
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const config = DEFAULT_EMBEDDED_MODELS[modelId];
    if (!config) {
      return { success: false, error: `Model ${modelId} not found in catalog` };
    }
    if (activeEmbeddedModelDownloadOwner) return { success: false, error: 'DOWNLOAD_IN_PROGRESS' };
    activeEmbeddedModelDownloadOwner = { modelId: config.id, window: caller.window };
    embedded.setOnDownloadProgress?.((progress: any) => {
      const owner = activeEmbeddedModelDownloadOwner;
      if (owner && !owner.window.isDestroyed()) {
        owner.window.webContents.send('embedded-model-progress', {
          modelId: owner.modelId,
          ...progress,
          percent: progress.percentage ?? progress.percent,
        });
      }
    });
    try {
      const success = await embedded.downloadModel(config);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const status = await embedded.getVerifiedModelStatus(modelId);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success, status };
    } finally {
      activeEmbeddedModelDownloadOwner = null;
      embedded.setOnDownloadProgress?.(undefined);
    }
  });

  ipcMain.handle('embedded-model-cancel', async (_event, modelId: string = 'showui-2b') => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateEmbeddedModelId(modelId)) return { success: false, error: 'INVALID_ARGUMENT' };
    if (activeEmbeddedModelDownloadOwner?.modelId === modelId && activeEmbeddedModelDownloadOwner.window !== caller.window) {
      return { success: false, error: 'DOWNLOAD_OWNED_BY_ANOTHER_WINDOW' };
    }
    const embedded = getExtensions()?.embeddedModels;
    if (!embedded) return { success: false, error: 'Embedded models not initialized' };
    try {
      await embedded.cancelDownload(modelId);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const status = await embedded.getVerifiedModelStatus(modelId, true);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, status };
    } catch (error) {
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('laya-status', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    return laya ? { success: true, state: laya.lifecycle, model: laya.model, version: laya.version, progress: laya.progress } : { success: true, state: 'unavailable' };
  });

  ipcMain.handle('laya-prepare', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, state: 'unavailable', error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    if (!laya) return { success: false, state: 'unavailable', error: 'Laya is disabled' };
    const result = await laya.prepare();
    return isTrustedBrowserCallerCurrent(event, caller)
      ? result
      : { success: false, state: 'unavailable', error: 'UNAUTHORIZED_CONTEXT' };
  });

  ipcMain.handle('agent-chat-open-state', async (event, isOpen: boolean) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    if (typeof isOpen !== 'boolean') return { success: false, error: 'INVALID_ARGUMENT' };
    if (caller.context.status !== 'active' || windowContextRegistry.getWindowLifecycle(caller.window)?.state !== 'active') return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const anyOpen = syncAgentChatOpenState(isOpen, getExtensions(), caller.window);
    // EmbeddedModels owns the single cooldown and also checks active task pins.
    return { success: true, state: isOpen ? 'warming' : anyOpen ? 'active_elsewhere' : 'cooldown_scheduled' };
  });

  // Configurações do agente sincronizadas entre UI e Main Process
  ipcMain.handle('settings-get', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const policy = await getAgentDataPolicies().get(caller.context);
    if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, settings: { ...getSettingsCache(), allowRemoteScreenshotAnalysis: policy.allowRemoteScreenshots } };
  });

  ipcMain.handle('settings-update', async (_event, nextSettings: any) => {
    if (!resolveTrustedBrowserCaller(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateAgentSettingsPayload(nextSettings)) return { success: false, error: 'INVALID_ARGUMENT' };
    const coerced = coerceSettings(nextSettings);
    if (!coerced) {
      return { success: false, error: 'Invalid settings payload' };
    }
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    await getAgentDataPolicies().get(caller.context);
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    await getAgentDataPolicies().set(caller.context, coerced.allowRemoteScreenshotAnalysis === true, () => isTrustedBrowserCallerCurrent(_event, caller));
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    await applyAgentSettings({ ...coerced, allowRemoteScreenshotAnalysis: false });
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, settings: { ...getSettingsCache(), allowRemoteScreenshotAnalysis: getAgentDataPolicies().current(caller.context).allowRemoteScreenshots } };
  });

  // IPC handlers for browser control (active tab)
  ipcMain.handle('browser-navigate', async (_event, url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) {
      return { success: false, error: 'O destino da navegação está vazio.' };
    }

    const targetUrl = getNavigableUrl(resolveOmniboxInput(url));
    if (!targetUrl) return { success: false, error: 'O destino da navegação é inválido ou bloqueado.' };

    const tab = getActiveTabForRequest(_event);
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
    const tab = getActiveTabForRequest(_event);
    if (tab) {
      const wc = tab.view.webContents as any;
      const canBack = wc.navigationHistory?.canGoBack ? wc.navigationHistory.canGoBack() : (wc.canGoBack ? wc.canGoBack() : false);
      if (canBack) {
        if (wc.navigationHistory?.goBack) {
          wc.navigationHistory.goBack();
        } else if (wc.goBack) {
          wc.goBack();
        }
        notifyNavigationState(tab.id);
        return { success: true };
      }
    }
    return { success: false };
  });

  ipcMain.handle('browser-go-forward', async (_event) => {
    const tab = getActiveTabForRequest(_event);
    if (tab) {
      const wc = tab.view.webContents as any;
      const canForward = wc.navigationHistory?.canGoForward ? wc.navigationHistory.canGoForward() : (wc.canGoForward ? wc.canGoForward() : false);
      if (canForward) {
        if (wc.navigationHistory?.goForward) {
          wc.navigationHistory.goForward();
        } else if (wc.goForward) {
          wc.goForward();
        }
        notifyNavigationState(tab.id);
        return { success: true };
      }
    }
    return { success: false };
  });

  ipcMain.handle('browser-get-navigation-state', async (_event) => {
    const tab = getActiveTabForRequest(_event);
    if (!tab) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, state: getTabNavigationState(tab.id) };
  });

  ipcMain.handle('browser-go-to-history-index', async (_event, index: number) => {
    const tab = getActiveTabForRequest(_event);
    if (!tab) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof index !== 'number' || !Number.isSafeInteger(index)) return { success: false };
    const success = goToTabHistoryIndex(index, tab.id);
    return { success };
  });

  ipcMain.handle('browser-reload', async (_event) => {
    const tab = getActiveTabForRequest(_event);
    if (tab) {
      tab.view.webContents.reload();
      return { success: true };
    }
    return { success: false };
  });

  ipcMain.handle('browser-get-url', async (_event) => {
    const tab = getActiveTabForRequest(_event);
    if (tab) {
      return { url: tab.view.webContents.getURL() };
    }
    return { url: '' };
  });

  // Handler to update WebContentsView bounds when panel changes
  ipcMain.handle('browser-update-layout', async (_event, panelWidth: number, toolbarHeight?: number) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateBrowserLayout(panelWidth, toolbarHeight)) return { success: false, error: 'INVALID_ARGUMENT' };
    setPanelWidth(panelWidth, owner.windowId);
    if (typeof toolbarHeight === 'number' && toolbarHeight > 0) {
      setToolbarHeight(toolbarHeight, owner.windowId);
    }

    updateAllTabsBounds(owner.windowId);
    return { success: true };
  });

  // Handler to update explicit canvas container bounds (Arc 3-column layout)
  ipcMain.handle('browser-update-canvas-bounds', async (_event, bounds: { x: number; y: number; width: number; height: number }) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateBrowserBounds(bounds)) return { success: false, error: 'INVALID_ARGUMENT' };
    return { success: setCanvasBounds(bounds, owner.windowId) };
  });

  // Handler to update WebContentsView bounds when toolbar height changes dynamically
  ipcMain.handle('browser-set-toolbar-height', async (_event, height: number) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (typeof height === 'number' && Number.isFinite(height) && height > 0 && height <= 10000) {
      setToolbarHeight(height, owner.windowId);
      updateAllTabsBounds(owner.windowId);
      return { success: true };
    }
    return { success: false, error: 'INVALID_ARGUMENT' };
  });

  // Handler to show/hide WebContentsViews when modals or dropdown overlays are opened
  ipcMain.handle('browser-set-overlay-state', async (_event, id: string, active: boolean) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateOverlayState(id, active)) return { success: false, error: 'INVALID_ARGUMENT' };
    setOverlayState(id, active, owner.windowId);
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

  ipcMain.handle('browser-is-primary-window', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    return { primary: Boolean(caller && caller.window === getMainWindow()) };
  });

  ipcMain.handle('browser-set-modal-open', async (_event, open: boolean) => {
    const owner = getAuthorizedDomainWindow(_event, undefined);
    if (!owner) return { success: false };
    if (typeof open !== 'boolean') return { success: false, error: 'INVALID_ARGUMENT' };
    setOverlayState('generic-modal', open, owner.windowId);
    return { success: true };
  });

  ipcMain.handle('browser-toggle-devtools', async (_event) => {
    const tab = getActiveTabForRequest(_event);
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
  ipcMain.handle('browser-import-detect', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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
      const caller = resolveTrustedBrowserCaller(event);
      if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      if (!validateBrowserImportProfile(profile)) {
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
      if (hs) {
        historyStore = await hs.getStoreForProfile(caller.context);
      }
      const currentCaller = resolveTrustedBrowserCaller(event);
      if (!currentCaller || currentCaller.sender !== caller.sender || currentCaller.window !== caller.window ||
          currentCaller.context.id !== caller.context.id || currentCaller.context.partition !== caller.context.partition) {
        return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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
      const initialCaller = resolveTrustedBrowserCaller(event);
      const initialTab = activeTab;
      const result = await handleChatInput(validation.text, initialTab.id);
      streamLifecycleManager.terminateStream(requestId, result.success ? 'completed' : 'error');
      if (!initialCaller || !isTrustedBrowserCallerCurrent(event, initialCaller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT', requestId };
      const currentTab = getBrowserTabs().get(tabId);
      if (currentTab !== initialTab || currentTab.windowId !== owner.windowId) return { success: false, error: 'TAB_UNAVAILABLE', requestId };
      return { ...result, requestId };
    } catch (error) {
      streamLifecycleManager.terminateStream(requestId, 'error');
      return { success: false, error: String(error), requestId };
    }
  });

  ipcMain.handle('agent-abort', async (event) => {
    const owner = getAuthorizedDomainWindow(event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const aborted = abortCurrentChat(owner.windowId);
    return { success: aborted };
  });

  ipcMain.handle('agent-check-cdp', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { connected: false, error: 'UNAUTHORIZED_CONTEXT' };
    const bm = getBrowserManager?.() ?? getExtensions()?.browserManager;
    // Status checks must remain passive; polling the UI must not instrument a page.
    const connected = bm ? !!bm.getCDP?.() : false;
    return { connected };
  });

  ipcMain.handle('agent-get-status', async (event) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { busy: false, mode: 'USER', error: 'UNAUTHORIZED_CONTEXT' };
    const ext = getExtensions();
    const progress = ext?.isBusy ? getChatInteractionWait(caller.window) : undefined;
    return {
      busy: ext?.isBusy ?? false,
      mode: ext?.aiControl.getMode() ?? 'USER',
      ...(progress ? { progress } : {}),
    };
  });

  ipcMain.handle('agent-permission-resolve', async (event, payload: { requestId?: string; approved?: boolean; reason?: string }) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false };
    if (!validateAgentPermissionResolution(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
    return { success: agentPermissionRouter.resolve(sharedPermissionManager, event.sender.id, payload.requestId, payload.approved, payload.reason) };
  });

  registerWindowIpcHandlers();
}
