import {chatMedia} from './chat_media';
import { selectBoundSources } from '../attachments/relevance';
import { AgentPrivateInputs } from '../security/agent_private_input';
import { isProtectedAuthUrl } from '../security/protected_auth';
import { AgentPanelResidency } from './agent_panel_residency';
import { getAgentDataPolicies } from '../security/agent_data_policy';
import { dialog, ipcMain } from 'electron';
import { attachmentDestinationLabel, authorizeAttachmentUse, type AttachmentAccess } from '../attachments/access';
import { capabilityFailure, effectiveAttachmentCapability } from '../attachments/runtime';
import type { AttachmentDestination, AttachmentReview } from '../attachments/contracts';
import { AttachmentError } from '../attachments/limits';
import { chatAttachments } from '../attachments/store';
import type { BrowserWindow } from 'electron';
import type { ModelProvider } from '../ai/model_client';
import { detectBrowsers, importAndPersistBrowserData, BrowserProfile } from '../browserImporter';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { attachmentConfiguration, settingsCache, getSettingsCache, applyAgentSettings, coerceSettings, waitForApiKeysLoaded, verifiedPersistedApiKeyFields, migrateLegacyApiKeys, ProtectedCredentialStorageError } from './settings';
import { isValidOllamaEndpoint } from '../security/ollama_endpoint';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
import { AttachmentChatQueue, deliverAttachmentOnce, finishedBeforeUpdate } from '../attachments/task_updates';
import { attachmentVault } from './attachment_continuity';
import { revokeAttachmentCheckpoint, captureAttachmentTask, suspendedSourceIds, handleChatInput, abortCurrentChat, getChatStatusProgress } from './chat';
import {
  createTab,
  switchToTab,
  closeTabAndWait,
  getBrowserTab,
  getBrowserTabCount,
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
  projectTabList,
  tabDomain,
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
import { agentFailureMessage } from '../security/agent_failure';
import { safeErrorNameForLog } from '../security/log_redaction';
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
  validateTabId,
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
  waitForProviderCredentials?: () => Promise<void>;
  openPrivateWindow?: (context: ProfileContext) => Promise<boolean>;
}


// Panel owners are physical windows; task pins remain independent.
let currentGetExtensions: (() => AgentExtensions | null) | null = null;
let panelExtensions: AgentExtensions | null = null;
let publishedPanelExtensions: AgentExtensions | null = null;
let publishedPanelState: boolean | undefined;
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
    const tab = getBrowserTab(tabId);
    if (!tab) return null;
    if (tab.windowId !== senderWindowId) return null;
    const tabContext = tab.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
    return tabContext?.id === context.id && tabContext.partition === context.partition ? context : null;
  };
  const captureAuthorizedTab = (event: any, tabId: string) => {
    const caller = resolveTrustedBrowserCaller(event);
    const context = caller && getAuthorizedTabContext(event, tabId);
    const windowId = caller ? getTabWindowIdForWebContents(caller.sender) : undefined;
    const tab = context ? getBrowserTab(tabId) : undefined;
    if (!caller || !context || !windowId || !tab || tab.windowId !== windowId || !tab.view?.webContents || tab.view.webContents.isDestroyed()) {
      return null;
    }
    return { caller, context, tabId, tab, webContents: tab.view.webContents, windowId };
  };
  const isAuthorizedTabCurrent = (event: any, snapshot: NonNullable<ReturnType<typeof captureAuthorizedTab>>) => {
    const currentContext = getAuthorizedTabContext(event, snapshot.tabId);
    const currentTab = getBrowserTab(snapshot.tabId);
    return isTrustedBrowserCallerCurrent(event, snapshot.caller) && currentContext?.id === snapshot.context.id &&
      currentContext.partition === snapshot.context.partition && currentTab === snapshot.tab &&
      currentTab.windowId === snapshot.windowId && currentTab.view?.webContents === snapshot.webContents &&
      !snapshot.webContents.isDestroyed();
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
    const tab = tabId ? getBrowserTab(tabId) : undefined;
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
    const tab = getBrowserTab(tabId);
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
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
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
    if (getBrowserTabCount() === 0) {
      return { success: true };
    }
    notifyTabsList();

    return { success: true };
  });

  ipcMain.handle('tab-switch', async (_event, tabId: string) => {
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(_event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!switchToTab(tabId)) {
      return { success: false };
    }
    await waitForTabCdpIdle();
    if (!isAuthorizedTabCurrent(_event, snapshot)) {
      return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    }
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
    const tabId = await reopenClosedTab(owner.windowId);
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
    const ownedTabs = getTabsForContext(context.id, context.partition, windowId);
    const tabs = projectTabList(ownedTabs, windowId ? tabDomain.getWindow(windowId)?.orderedTabIds : undefined);
    const activeTabId = getActiveTabIdForWindow(windowId);
    return { tabs, activeTabId, activeMessages: ownedTabs.find(tab => tab.id === activeTabId)?.messages ?? [] };
  });

  ipcMain.handle('tab-domain-snapshot', async (event) => {
    const context = getAuthorizedTabContext(event);
    if (!context) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: true, snapshot: getTabDomainSnapshot(context.id, context.partition) };
  });

  ipcMain.handle('smoke:crash-tab', async (event, tabId: unknown) => {
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS !== '1' || !validateTabId(tabId)) {
      return { success: false, error: 'UNAVAILABLE' };
    }
    const context = getAuthorizedTabContext(event, tabId);
    const tab = context ? getBrowserTab(tabId) : undefined;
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
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateTabDuplicateOptions(options)) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const newTabId = duplicateTab(tabId, options?.activation === 'background' ? 'background' : 'foreground', Boolean(options?.confirmSensitive));
    if (newTabId) {
      await waitForTabCdpIdle();
      const newTab = getBrowserTab(newTabId);
      if (!isTrustedBrowserCallerCurrent(event, snapshot.caller) || !getAuthorizedTabContext(event, newTabId) ||
          !newTab || newTab.windowId !== snapshot.windowId || newTab.view?.webContents?.isDestroyed()) {
        return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      }
    }
    return newTabId ? { success: true, tabId: newTabId } : { success: false, error: 'NOT_FOUND' };
  });

  ipcMain.handle('tab-pin', async (event, tabId: unknown, pinned: unknown, expectedRevision?: unknown) => {
    if (!validateTabId(tabId) || typeof pinned !== 'boolean' || (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0))) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const ok = setTabPinned(tabId, pinned, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    return ok ? { success: true } : { success: false, error: 'STALE_OR_NOT_FOUND' };
  });

  ipcMain.handle('tab-mute', async (event, tabId: unknown, muted: unknown, expectedRevision?: unknown) => {
    if (!validateTabId(tabId) || typeof muted !== 'boolean' || (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || (expectedRevision as number) < 0))) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const ok = setTabMuted(tabId, muted, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    return ok ? { success: true, mediaState: getTabMediaState(tabId) } : { success: false, error: 'STALE_OR_NOT_FOUND' };
  });

  ipcMain.handle('tab-close-others', async (event, tabId: unknown, options?: any) => {
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const result = await closeOtherTabs(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    if (!isAuthorizedTabCurrent(event, snapshot)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return result;
  });

  ipcMain.handle('tab-close-right', async (event, tabId: unknown, options?: any) => {
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const parsedOptions = parseMutationOptions(options);
    if (!parsedOptions.valid) return { success: false, error: 'INVALID_ARGUMENT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const result = await closeTabsToRight(tabId, { includePinned: Boolean(parsedOptions.value.includePinned), expectedRevision: parsedOptions.value.expectedRevision, confirmSensitive: Boolean(parsedOptions.value.confirmSensitive), confirmBeforeUnload: Boolean(parsedOptions.value.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    if (!isAuthorizedTabCurrent(event, snapshot)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return result;
  });

  ipcMain.handle('tab-close-many', async (event, payload?: any) => {
    if (!isRecord(payload) || !validateTabMutationOptions(payload, true)) {
      return { success: false, error: 'INVALID_ARGUMENT' };
    }
    const caller = resolveTrustedBrowserCaller(event);
    const owner = caller && getAuthorizedDomainWindow(event, undefined);
    if (!caller || !owner || payload.tabIds.some((id: string) => !getAuthorizedTabContext(event, id))) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, payload.tabIds[0]);
    if (busy) return busy;
    const result = await closeTabs(payload.tabIds, { includePinned: Boolean(payload.includePinned), expectedRevision: payload.expectedRevision, confirmSensitive: Boolean(payload.confirmSensitive), confirmBeforeUnload: Boolean(payload.confirmBeforeUnload) });
    await waitForTabCdpIdle();
    const currentOwner = getAuthorizedDomainWindow(event, owner.windowId);
    if (!isTrustedBrowserCallerCurrent(event, caller) || currentOwner?.context.id !== owner.context.id ||
        currentOwner.context.partition !== owner.context.partition) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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
    if (!validateTabId(tabId) || (groupId !== null && typeof groupId !== 'string')) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!getAuthorizedTabContext(event, tabId)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return moveTabToGroup(tabId, groupId as string | null) ? { success: true } : { success: false, error: 'INVALID_ARGUMENT' };
  });

  ipcMain.handle('tab-transfer-window', async (event, tabId: unknown, targetWindowId: unknown, expectedRevision?: unknown) => {
    if (!validateTabId(tabId) || !validateTabId(targetWindowId)) return { success: false, error: 'INVALID_ARGUMENT' };
    if (!validateRevision(expectedRevision)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const targetOwner = getAuthorizedDomainWindow(event, targetWindowId);
    if (!targetOwner || targetOwner.context.id !== snapshot.context.id || targetOwner.context.partition !== snapshot.context.partition) {
      return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    }
    const success = transferTabToWindow(tabId, targetWindowId, typeof expectedRevision === 'number' ? expectedRevision : undefined);
    if (success) {
      await waitForTabCdpIdle();
      const currentOwner = getAuthorizedDomainWindow(event, targetWindowId);
      const transferredTab = getBrowserTab(tabId);
      if (!isTrustedBrowserCallerCurrent(event, snapshot.caller) || currentOwner?.context.id !== snapshot.context.id ||
          currentOwner.context.partition !== snapshot.context.partition || transferredTab?.windowId !== targetWindowId ||
          transferredTab.view?.webContents === undefined || transferredTab.view.webContents.isDestroyed()) {
        return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      }
    }
    return success ? { success: true } : { success: false, error: 'WINDOW_UNAVAILABLE' };
  });

  ipcMain.handle('tab-open-window', async (event, tabId: unknown) => {
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
    const snapshot = captureAuthorizedTab(event, tabId);
    if (!snapshot) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const busy = rejectIfAgentBusy(event, tabId);
    if (busy) return busy;
    const success = await openTabInNewWindow(tabId);
    if (success) {
      await waitForTabCdpIdle();
      if (!isTrustedBrowserCallerCurrent(event, snapshot.caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    }
    return success ? { success: true } : { success: false, error: 'WINDOW_UNAVAILABLE' };
  });

  ipcMain.handle('tab-media-state', async (event, tabId: unknown) => {
    if (!validateTabId(tabId)) return { success: false, error: 'INVALID_ARGUMENT' };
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
      return { success: false, error: `Provider model listing failed (${safeErrorNameForLog(error)}).` };
    }
  });

  // Modelos do provider ativo — sempre dinâmico via listModels() do provider.
  ipcMain.handle('provider-list-models', async (_event, provider?: ModelProvider) => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateModelProvider(provider)) return { success: false, error: 'INVALID_ARGUMENT' };
    const target = provider ?? settingsCache.provider;
    try {
      if (!await waitForApiKeysLoaded()) {
        return { success: false, provider: target, error: 'CREDENTIAL_STORAGE_UNAVAILABLE' };
      }
      await deps.waitForProviderCredentials?.();
      if (target === 'embedded') throw new Error('Embedded models are disabled');
      const sidecar = deps.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      const models = await sidecar.listProviderModels(target, target === 'ollama' ? settingsCache.ollamaUrl : undefined);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, provider: target, models };
    } catch (error) {
      if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, provider: target, error: `Provider model listing failed (${safeErrorNameForLog(error)}).` };
    }
  });

  // Status e download dos modelos embarcados de reasoning e visão.
  ipcMain.handle('embedded-model-status', async (_event, modelId: string = 'showui-2b') => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { status: 'unavailable', available: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateEmbeddedModelId(modelId)) return { status: 'unavailable', available: false, error: 'INVALID_ARGUMENT' };
    return { status: 'unavailable', available: false, error: 'EMBEDDED_MODELS_DISABLED' };
  });

  ipcMain.handle('embedded-model-download', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return { success: false, error: 'EMBEDDED_MODELS_DISABLED' };
  });

  ipcMain.handle('embedded-model-cancel', async (_event, modelId: string = 'showui-2b') => {
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateEmbeddedModelId(modelId)) return { success: false, error: 'INVALID_ARGUMENT' };
    return { success: false, error: 'EMBEDDED_MODELS_DISABLED' };
  });

  ipcMain.handle('laya-status', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false, error: 'UNAUTHORIZED_SENDER' };
    const laya = getExtensions()?.layaDecisionClient;
    return laya ? { success: true, state: laya.lifecycle, model: laya.model, version: laya.version, progress: laya.progress } : { success: true, state: 'unavailable' };
  });

  ipcMain.handle('laya-prepare', async (event) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false, state: 'unavailable', error: 'UNAUTHORIZED_SENDER' };
    return { success: false, state: 'unavailable', error: 'Laya is disabled' };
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
    const credentialStorageAvailable = await waitForApiKeysLoaded();
    const policy = await getAgentDataPolicies().get(caller.context);
    if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    return {
      success: true,
      settings: { ...getSettingsCache(), allowRemoteScreenshotAnalysis: policy.allowRemoteScreenshots },
      verifiedCredentialFields: verifiedPersistedApiKeyFields(),
      ...(!credentialStorageAvailable ? { credentialStorageError: 'CREDENTIAL_STORAGE_UNAVAILABLE' } : {}),
    };
  });

  ipcMain.handle('settings-migrate-legacy-credentials', async (event, value: unknown) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const fields = ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'];
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, item]) =>
      !fields.includes(key) || typeof item !== 'string' || !item.length || item.length > 8192)) return { success: false, error: 'INVALID_ARGUMENT' };
    try {
      const migrated = await migrateLegacyApiKeys(value, () => isTrustedBrowserCallerCurrent(event, caller));
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, migrated };
    } catch { return { success: false, error: 'CREDENTIAL_STORAGE_UNAVAILABLE' }; }
  });

  ipcMain.handle('settings-update', async (_event, nextSettings: any) => {
    if (!resolveTrustedBrowserCaller(_event)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (!validateAgentSettingsPayload(nextSettings)) return { success: false, error: 'INVALID_ARGUMENT' };
    const coerced = coerceSettings(nextSettings);
    if (!coerced) {
      return { success: false, error: 'Invalid settings payload' };
    }
    // Keep existing legacy configuration available for repair, but do not
    // persist a newly introduced URL containing credentials or parameters.
    if (coerced.ollamaUrl !== settingsCache.ollamaUrl && !isValidOllamaEndpoint(coerced.ollamaUrl)) {
      return { success: false, error: 'INVALID_OLLAMA_ENDPOINT' };
    }
    const caller = resolveTrustedBrowserCaller(_event);
    if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    if (coerced.provider === 'embedded' && settingsCache.provider !== 'embedded') return { success: false, error: 'EMBEDDED_MODELS_DISABLED' };
    const grantScreenshots = coerced.allowRemoteScreenshotAnalysis === true;
    const updateScreenshotPolicy = async (allowed: boolean) => {
      await getAgentDataPolicies().get(caller.context);
      if (!isTrustedBrowserCallerCurrent(_event, caller)) throw new Error('Policy caller unavailable');
      await getAgentDataPolicies().set(caller.context, allowed, () => isTrustedBrowserCallerCurrent(_event, caller));
    };
    // Revocations must take effect before other disk work. New grants wait
    // until the requested settings have been persisted successfully.
    if (!grantScreenshots) {
      try { await updateScreenshotPolicy(false); }
      catch { return { success: false, error: 'SCREENSHOT_POLICY_PERSISTENCE_FAILED' }; }
    }
    if (!isTrustedBrowserCallerCurrent(_event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    try {
      const explicitlyCleared = (['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const)
        .filter(field => typeof nextSettings[field] === 'string' && nextSettings[field].trim() === '');
      await applyAgentSettings({ ...coerced, allowRemoteScreenshotAnalysis: false }, explicitlyCleared);
    } catch (error) {
      if (error instanceof ProtectedCredentialStorageError) {
        return { success: false, error: 'CREDENTIAL_STORAGE_UNAVAILABLE' };
      }
      return { success: false, error: 'SETTINGS_PERSISTENCE_FAILED' };
    }
    if (grantScreenshots) {
      try { await updateScreenshotPolicy(true); }
      catch { return { success: false, error: 'SCREENSHOT_POLICY_PERSISTENCE_FAILED' }; }
    }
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
    const snapshot = tab ? captureAuthorizedTab(_event, tab.id) : null;
    if (tab && snapshot) {
      try {
        const result = await navigateTab(tab.id, targetUrl);
        if (!isAuthorizedTabCurrent(_event, snapshot)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return result;
      } catch (error) {
        if (!isAuthorizedTabCurrent(_event, snapshot)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return {
          success: false,
          error: `Navigation failed (${safeErrorNameForLog(error)}).`,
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
    const contents = tabId ? getBrowserTab(tabId)?.view?.webContents : undefined;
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
      console.error('[BrowserImport] Error detecting browsers:', safeErrorNameForLog(error));
      return { success: false, error: `Browser detection failed (${safeErrorNameForLog(error)}).` };
    }
  });

  ipcMain.handle('browser-import-data', async (event, profile: BrowserProfile) => {
    let initialCaller: ReturnType<typeof resolveTrustedBrowserCaller> = null;
    try {
      const caller = resolveTrustedBrowserCaller(event);
      if (!caller) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      initialCaller = caller;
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
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, data };
    } catch (error) {
      if (!initialCaller || !isTrustedBrowserCallerCurrent(event, initialCaller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      console.error('[BrowserImport] Error importing data:', safeErrorNameForLog(error));
      return { success: false, error: `Browser data import failed (${safeErrorNameForLog(error)}).` };
    }
  });


  // Agent Chat and Status via IPC
  const captureAttachmentOwner = (event: Electron.IpcMainInvokeEvent) => {
    const tab = getActiveTabForRequest(event);
    const owner = tab && captureAuthorizedTab(event, tab.id);
    if (!owner || owner.tab.closing) return null;
    const scope = {
      windowId: owner.windowId, profileId: owner.context.id, partition: owner.context.partition,
      conversation: owner.tab.messages, conversationOwnerId: owner.tab.groupId ? "group-" + owner.tab.groupId : "tab-" + owner.tab.id,
    };
    const current = () => isAuthorizedTabCurrent(event, owner) && !owner.tab.closing &&
      getActiveTabIdForWindow(owner.windowId) === owner.tab.id && owner.tab.messages === scope.conversation;
    return { scope, window: owner.caller.window, current };
  };

  ipcMain.handle('agent-chat-media',async(event,id:unknown,load:unknown) => {
    const owner = captureAttachmentOwner(event);
    if (!owner || !owner.current() || typeof id !== 'string' || typeof load !== 'boolean') return;
    const current = () => owner.current() && owner.scope.conversation.some(turn =>
      turn.surface?.sources?.some(source => source.media?.some(item => item.id === id)));
    if (!load) return current() && chatMedia.allowed(owner.scope,id);
    return chatMedia.load(owner.scope,id,current,fetch);
  });

  ipcMain.handle('agent-select-attachments', async event => {
    const owner = captureAttachmentOwner(event);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    try {
      const selection = await chatAttachments.select(owner.scope, async () => {
        const picked = await dialog.showOpenDialog(owner.window, {
          properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Text, PDF, images', extensions: ['txt', 'md', 'csv', 'pdf', 'png', 'jpg', 'jpeg'] }],
        });
        return picked.canceled ? [] : picked.filePaths;
      }, owner.current);
      return { success: true, ...selection };
    } catch (error) {
      const known = ['SELECTION_BUSY', 'CONVERSATION_CHANGED', 'TOO_MANY_ATTACHMENTS'];
      return { success: false, error: error instanceof Error && known.includes(error.message) ? error.message : 'SELECTION_FAILED' };
    }
  });

  ipcMain.handle('agent-list-attachments', event => {
    const owner = captureAttachmentOwner(event);
    return owner ? chatAttachments.list(owner.scope) : [];
  });

  ipcMain.handle('agent-remove-attachment', async (event, id: unknown) => {
    const owner = captureAttachmentOwner(event);
    if (!owner || typeof id !== 'string') return false;
    const file = chatAttachments.resolve(owner.scope,id);
    if (!file) return false;
    file.lifetime.abort();
    const saved = chatAttachments.savedConversation(owner.scope.conversation);
    if (saved) await attachmentVault.removeSource(owner.scope,saved,id);
    chatAttachments.remove(owner.scope,id);
    revokeAttachmentCheckpoint(owner.scope,id);
    const tab = getActiveTabForRequest(event);
    if (tab && owner.current()) owner.window.webContents.send('tab-messages-updated', {tabId:tab.id, messages:tab.messages});
    return true;
  });

  function selectedAttachmentDestination(profileId: string, revision: string): AttachmentDestination {
    const provider = settingsCache.provider;
    if (provider === 'embedded') throw new AttachmentError('EXTERNAL_MODEL_REQUIRED');
    return { provider, model: settingsCache.models.controller,
      endpoint: provider === 'ollama' ? settingsCache.ollamaUrl : undefined,
      profile_id: profileId, revision };
  }

  ipcMain.handle('agent-review-attachments', async (event, verify?: unknown) => {
    const owner = captureAttachmentOwner(event);
    if (!owner || (verify !== undefined && typeof verify !== 'boolean')) return { files: [], model: '', destination: '' };
    const infos = chatAttachments.list(owner.scope);
    const configuration = attachmentConfiguration();
    const sidecar = deps.getSidecar?.();
    const files: AttachmentReview[] = [];
    if (settingsCache.provider === 'embedded') return { model: settingsCache.models.controller, destination: 'Embedded',
      files: infos.map(info => ({ ...info, state: 'incompatible', reason: 'EXTERNAL_MODEL_REQUIRED' })) };
    const destination = selectedAttachmentDestination(owner.scope.profileId, configuration.revision);
    const current = () => {
      if (!owner.current() || configuration.signal.aborted || deps.getSidecar?.() !== sidecar) throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
    };
    for (const info of infos) {
      try {
        current();
        if (!sidecar) throw new AttachmentError('CAPABILITY_UNAVAILABLE');
        const file = chatAttachments.resolve(owner.scope, info.id);
        if (!file || file.info.mode !== info.mode) throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
        const signal = AbortSignal.any([configuration.signal, file.lifetime.signal]);
        const cap = verify ? await effectiveAttachmentCapability(sidecar, destination, info.mode, signal, current)
          : sidecar.getAttachmentCapability(destination, info.mode);
        files.push({ ...info, progress:file.progress, state: cap?.state ?? 'unverified', reason: cap?.reason, validUntil: cap?.expires_at_ms });
      } catch (error) {
        files.push({ ...info, state: 'unknown', reason: error instanceof AttachmentError ? error.message : capabilityFailure(error) });
      }
    }
    if (!owner.current() || configuration.signal.aborted) return { files: [], model: '', destination: '' };
    return { files, retention:owner.scope.partition === "persist:profile-" + owner.scope.profileId ? "profile" : "session", model: destination.model, destination: attachmentDestinationLabel(destination), revision:configuration.revision,
      configurationKey: JSON.stringify([destination.provider, destination.model, destination.endpoint ?? '']) };
  });

  ipcMain.handle('agent-attachment-pdf-mode', (event, id: unknown, mode: unknown) => {
    const owner = captureAttachmentOwner(event);
    return !!owner && typeof id === 'string' && (mode === 'text' || mode === 'visual') && chatAttachments.setPdfMode(owner.scope, id, mode);
  });

  const attachmentQueue = new AttachmentChatQueue();
  ipcMain.handle('agent-send-chat', async (event, payload: unknown) => {
    const owner = getAuthorizedDomainWindow(event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_SENDER' };

    const validation = validateChatPayload(payload);
    if (!validation.valid || !validation.text) {
      return { success: false, error: validation.error || 'INVALID_PAYLOAD' };
    }

    const activeId = getActiveTabIdForWindow(owner.windowId);
    const activeTab = activeId ? getBrowserTab(activeId) : undefined;
    if (!activeTab) return { success: false, error: 'NO_ACTIVE_TAB' };
    const tabId = activeTab.id;
    const requestId = validation.requestId!;

    const initialCaller = resolveTrustedBrowserCaller(event);
    const initialTab = activeTab;
    const question = validation.text;
    if (validation.surfaceEvent) return { ...await handleChatInput({text:question, interactionId:validation.interactionId,
      surfaceEvent:validation.surfaceEvent}, initialTab.id), requestId };
    const attachmentOwner = chatAttachments.hasFiles(initialTab.messages) ? captureAttachmentOwner(event) : null;
    const originalFiles = attachmentOwner ? chatAttachments.list(attachmentOwner.scope).map(file=>file.id) : [];
    const target = originalFiles.length || validation.attachmentIds?.length ? captureAttachmentTask(tabId) : undefined;
    const configAtSend = attachmentConfiguration();
    const deliver = async (signal: AbortSignal = configAtSend.signal, waited = false) => {
      let access: AttachmentAccess | undefined;
      streamLifecycleManager.startStream(requestId, tabId, event.sender.id);
      try {
        signal.throwIfAborted();
        if (attachmentOwner && !attachmentOwner.current()) throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
        const deliveryTarget = waited ? captureAttachmentTask(tabId) : target;
        const incorporated = attachmentOwner ? originalFiles.filter(id =>
          chatAttachments.resolve(attachmentOwner.scope,id)?.info.incorporated) : [];
        const authorize = async (ids: string[], purpose: string) => {
          const attachmentOwner = captureAttachmentOwner(event);
          if (!attachmentOwner || attachmentOwner.scope.conversation !== initialTab.messages || !attachmentOwner.current()) throw new AttachmentError('ATTACHMENT_UNAVAILABLE');
          if (settingsCache.provider === 'embedded') throw new AttachmentError('EXTERNAL_MODEL_REQUIRED');
          const configuration = attachmentConfiguration();
          if (validation.attachmentRevision !== undefined && validation.attachmentRevision !== configuration.revision) throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
          const destination = selectedAttachmentDestination(attachmentOwner.scope.profileId, configuration.revision);
          return authorizeAttachmentUse({
            scope: attachmentOwner.scope, store: chatAttachments, ids,
            unavailableFiles: validation.unavailableFiles,
            report: progress => {
              const file = chatAttachments.resolve(attachmentOwner.scope,progress.id);
              if (!file || !attachmentOwner.current() || configuration.signal.aborted) return;
              file.progress = progress;
              attachmentOwner.window.webContents.send('agent-attachment-progress',progress);
            },
            question: purpose, destination, configSignal: AbortSignal.any([signal, configuration.signal]),
            current: () => attachmentOwner.current() && !configuration.signal.aborted &&
              settingsCache.provider === destination.provider && settingsCache.models.controller === destination.model &&
              (destination.provider !== 'ollama' || settingsCache.ollamaUrl === destination.endpoint),
            modeFor: file => file.info.mode,
          });
        };
        const fresh = validation.attachmentIds ?? [];
        let previous = incorporated.filter(id => !fresh.includes(id));
        // An update to an active task installs only its new sources. Confirmed fields
        // and their lifetimes already belong to the running task.
        if (fresh.length && deps.getExtensions()?.isBusy) previous = [];
        if (previous.length && attachmentOwner && settingsCache.provider !== 'embedded') {
          const config = attachmentConfiguration();
          const sidecar = deps.getSidecar?.();
          if (!sidecar || !attachmentOwner.current()) throw new AttachmentError('ATTACHMENT_UNAVAILABLE');
          const dest = selectedAttachmentDestination(attachmentOwner.scope.profileId, config.revision);
          const catalog = previous.map(id => chatAttachments.resolve(attachmentOwner.scope,id)!);
          if (isProtectedAuthUrl(initialTab.url)) throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
          const preview = new AgentPrivateInputs({profileId:dest.profile_id, tabId, url:initialTab.url});
          try {
            const routingSignal = AbortSignal.any([signal, config.signal, ...catalog.map(file=>file.lifetime.signal)]);
            previous = await selectBoundSources(sidecar, dest, preview.prepare(question).display, fresh.length, catalog, routingSignal);
            routingSignal.throwIfAborted();
            if (!attachmentOwner.current() || deps.getSidecar?.() !== sidecar)
              throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
          } finally { preview.clear(); }
        }
        const ids = [...new Set([...fresh, ...previous])];
        const input = ids.length || validation.interactionId || validation.selection
          ? { text: question, ...(validation.selection ? {selection:validation.selection} : {}), ...(ids.length ? { attachmentIds: ids } : {}), ...(validation.interactionId ? { interactionId: validation.interactionId } : {}) }
          : question;
        if (ids.length) access = await authorize(ids, question);
        if (access && !deliveryTarget?.current()) throw new AttachmentError(finishedBeforeUpdate);
        const result = access
          ? await handleChatInput(input, initialTab.id, undefined, undefined, access, authorize)
          : suspendedSourceIds(initialTab.id).length
            ? await handleChatInput(input, initialTab.id, undefined, undefined, undefined, authorize)
            : await handleChatInput(input, initialTab.id);
        if (access && result.success && result.queued) access = undefined; // The active task owns this grant.
        streamLifecycleManager.terminateStream(requestId, result.success ? 'completed' : 'error');
        return { ...result, requestId };
      } catch (error) {
        streamLifecycleManager.terminateStream(requestId, 'error');
        return { success: false, error: error instanceof AttachmentError ? error.message : agentFailureMessage(error, 'pt'), requestId };
      } finally {
        access?.close();
      }
    };
    const schedule = async () => {
      if (!target) return deliver();
      try {
        return await attachmentQueue.submit(initialTab.messages, owner.windowId, target.activeTask,
          configAtSend.signal, deliver);
      } catch {
        return {success:false, error:'ATTACHMENT_ACCESS_EXPIRED', requestId};
      }
    };
    const result = target
      ? await deliverAttachmentOnce(initialTab.messages, requestId, validation.attachmentIds ?? [], question, schedule)
      : await deliver();
    if (!initialCaller || !isTrustedBrowserCallerCurrent(event, initialCaller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT', requestId };
    const currentTab = getBrowserTab(tabId);
    if (currentTab !== initialTab || currentTab.windowId !== owner.windowId) return { success: false, error: 'TAB_UNAVAILABLE', requestId };
    return { ...result, requestId };
  });

  ipcMain.handle('agent-abort', async (event) => {
    const owner = getAuthorizedDomainWindow(event, undefined);
    if (!owner) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const pending = attachmentQueue.abort(owner.windowId);
    const aborted = abortCurrentChat(owner.windowId);
    return { success: aborted || pending };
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
    const progress = ext?.isBusy ? getChatStatusProgress(caller.window) : undefined;
    return {
      busy: ext?.isBusy ?? false,
      mode: ext?.aiControl.getMode() ?? 'USER',
      ...(progress ? { progress } : {}),
    };
  });

  ipcMain.handle('agent-permission-presented', (event, requestId: unknown) => {
    if (!resolveTrustedBrowserCaller(event) || typeof requestId !== 'string' || !requestId || requestId.length > 128) return { success: false };
    return { success: agentPermissionRouter.acknowledgePresentation(sharedPermissionManager, event.sender.id, requestId) };
  });

  ipcMain.handle('agent-permission-resolve', async (event, payload: { requestId?: string; approved?: boolean; reason?: string }) => {
    if (!resolveTrustedBrowserCaller(event)) return { success: false };
    if (!validateAgentPermissionResolution(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
    return { success: agentPermissionRouter.resolve(sharedPermissionManager, event.sender.id, payload.requestId, payload.approved, payload.reason) };
  });

  registerWindowIpcHandlers();
}
