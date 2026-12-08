import type { WindowInput } from '../session/session_serializer';
import { chatAttachments } from '../attachments/store';
import type { HumanActivitySnapshot } from '../core/human_quiet';
import path from 'node:path';
import { WindowInputActivity } from './window_input_activity';
import { beginAgentInputFence } from '../core/agent_input_fence';
import { consumeAgentPointerInput, hasAgentPointerInput, clearAgentPointerInput } from '../core/agent_pointer_input';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import { terminalWindowCloseDigest, isTerminalWindowCloseEvidence, type TerminalWindowCloseEvidence } from '../tools/terminal_window_close';
import { isBrowserToolDispatchReceipt, isBrowserTabTransitionReceipt, isBrowserToolScope, browserToolCommandDigest, type BrowserToolScope, type BrowserToolDispatchReceipt } from '../tools/browser_task_contracts';
import { app, WebContentsView, dialog, session, type Session } from 'electron';
import type { BrowserWindow, WebContents } from 'electron';
import { t } from '../i18n/i18n';
import { settingsCache } from './settings';
import {
  createSecureWebContentsViewOptions,
  createSecureBrowserWindowOptions,
} from '../security/web_content_config';
import type { ProfileContext } from '../profiles/schemas';
import type { BrowserManager } from '../core/browser_manager';
import type { HistoryService } from '../history/history_service';
import type { SessionCoordinator } from '../session/session_coordinator';
import type { PageToolsDispatcher } from '../tools/page_tools_dispatcher';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isGoogleAuthUrl, isProtectedAuthUrl } from '../security/protected_auth';
import { safeErrorNameForLog, sanitizeUrlForLog } from '../security/log_redaction';
import type {
  CommandExecutionSummary,
  PlanStep,
} from '../agents/task_contracts';

import type {
  NavigationSnapshot,
  DocumentStatus,
  ErrorCategory,
  CertErrorDetails,
} from '../navigation/types';
import { classifyOriginSecurity } from '../navigation/origin_security';
import { findSessionManager } from '../tools/find_session';
import { internalPageRegistry } from '../security/internal_page_registry';
import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';
import { isEligibleForHistory } from '../history/url_sanitizer';
import {
  TabDomain,
  type TabClosingPolicy,
  type TabActivationMode,
  type TabDomainSnapshot,
  type TabSearchResult,
  type TabGroupMetadata,
} from './tab_domain';
import { TabCdpCoordinator } from './tab_cdp_coordinator';
import { diffTabSnapshots } from './tab_projector';
import { BeforeUnloadCoordinator } from './tab_close_coordinator';

export interface ChatMessage {
  taskOutcome?: import('../agents/chat_outcome').ChatTaskOutcome;
  goal?: { id: string; text: string };
  failureDiagnostic?: import('../agents/task_contracts').AgentFailureDiagnostic;
  recoveredDelivery?: import('../tools/recovered_task_delivery').RecoveredTaskDeliveryReference;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  progressLog?: import('../agents/task_contracts').AgentProgressSummary[];
  plan?: PlanStep[];
  currentStep?: number;
  mode?: string;
  execution?: CommandExecutionSummary[];
  success?: boolean;
}

export interface NavigationEntry {
  index: number;
  url: string;
  title: string;
}

export interface NavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
  activeIndex: number;
  entries: NavigationEntry[];
}

export interface BrowserTab {
  /** HTTP status of the last committed top-level document in this view. */
  documentResponseStatus?: number;
  id: string;
  view: WebContentsView;
  windowId?: string;
  profileId?: string;
  partition?: string;
  openerTabId?: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  isPinned?: boolean;
  groupId?: string;
  muted?: boolean;
  audible?: boolean;
  documentGeneration?: number;
  mediaRevision?: number;
  lastAccessed?: number;
  agentActive?: boolean;
  pendingSensitiveAction?: { kind: 'authentication' | 'permission' | 'certificate'; reason?: string };
  /** Set when the page requested a beforeunload confirmation. */
  beforeUnloadPending?: boolean;
  /** One-shot acknowledgement for an explicit close confirmation. */
  beforeUnloadAllowOnce?: boolean;
  /** A native beforeunload decision is currently being shown. */
  beforeUnloadPromptPending?: boolean;
  closing?: boolean;
  pendingNativeMute?: boolean;
  messages: ChatMessage[];
  popups?: Set<BrowserWindow>;
  revision?: number;
  snapshot?: NavigationSnapshot;
  certError?: CertErrorDetails;
  attemptedUrl?: string;
  pendingUrl?: string;
  errorCategory?: ErrorCategory;
  rendererState?: 'unresponsive' | 'crashed';
  previewDataUrl?: string;
}

export function categorizeErrorCode(errorCode: number, errorDescription?: string): ErrorCategory {
  const desc = (errorDescription || '').toUpperCase();
  if (errorCode === -105 || desc.includes('NAME_NOT_RESOLVED') || desc.includes('DNS')) return 'dns';
  if (errorCode === -106 || desc.includes('INTERNET_DISCONNECTED')) return 'offline';
  if (errorCode === -118 || errorCode === -7 || desc.includes('TIMED_OUT')) return 'timeout';
  if ((errorCode >= -299 && errorCode <= -200) || desc.includes('CERT') || desc.includes('SSL') || desc.includes('TLS')) return 'tls';
  if (errorCode === -3 || desc.includes('ABORTED')) return 'aborted';
  if (errorCode === -10 || desc.includes('BLOCKED') || desc.includes('ACCESS_DENIED')) return 'blocked';
  if (errorCode < 0) return 'network';
  return 'unknown';
}

export function updateTabSnapshot(tab: BrowserTab): NavigationSnapshot {
  const nextRev = (tab.revision || 0) + 1;
  tab.revision = nextRev;

  const wc = tab.view?.webContents;
  const isDestroyed = !wc || (typeof wc.isDestroyed === 'function' && wc.isDestroyed());

  const navHistory = !isDestroyed ? (wc as any).navigationHistory : null;
  const canGoBack = !isDestroyed
    ? (navHistory && typeof navHistory.canGoBack === 'function'
        ? navHistory.canGoBack()
        : (typeof wc.canGoBack === 'function' ? wc.canGoBack() : false))
    : false;
  const canGoForward = !isDestroyed
    ? (navHistory && typeof navHistory.canGoForward === 'function'
        ? navHistory.canGoForward()
        : (typeof wc.canGoForward === 'function' ? wc.canGoForward() : false))
    : false;

  const currentUrl = tab.url || 'about:blank';
  const originSecurity = classifyOriginSecurity(currentUrl, tab.certError);

  let documentStatus: DocumentStatus = 'committed';
  if (tab.isLoading) {
    documentStatus = 'loading';
  } else if (tab.errorCategory && tab.errorCategory !== 'aborted') {
    documentStatus = 'error';
  } else if (!tab.url || tab.url === 'about:blank') {
    documentStatus = 'idle';
  }

  const snapshot: NavigationSnapshot = {
    id: `nav-${tab.id}-${nextRev}`,
    tabId: tab.id,
    revision: nextRev,
    committedUrl: currentUrl,
    displayUrl: originSecurity.displayUrl,
    pendingUrl: tab.pendingUrl,
    title: tab.title || '',
    favicon: tab.favicon,
    canGoBack,
    canGoForward,
    isLoading: Boolean(tab.isLoading),
    documentStatus,
    errorCategory: tab.errorCategory,
    attemptedUrl: tab.attemptedUrl,
    originKind: originSecurity.originKind,
    securityState: originSecurity.securityState,
    certErrorDetails: tab.certError,
  };

  tab.snapshot = snapshot;
  return snapshot;
}

export const DEFAULT_TOOLBAR_HEIGHT = 124;
let currentToolbarHeight = DEFAULT_TOOLBAR_HEIGHT;
const toolbarHeightByWindow = new Map<string, number>();

export function getToolbarHeight(windowId?: string): number {
  return windowId ? toolbarHeightByWindow.get(windowId) ?? currentToolbarHeight : currentToolbarHeight;
}

export function setToolbarHeight(height: number, windowId?: string): void {
  if (windowId) toolbarHeightByWindow.set(windowId, height);
  else currentToolbarHeight = height;
}

export const TOOLBAR_HEIGHT = DEFAULT_TOOLBAR_HEIGHT; // Tab bar + Bookmark bar + Toolbar + borders

// --- Tabs runtime (dependency injection) ---------------------------------
// main.ts owns mainWindow/extensions state and registers accessors so this
// module (and its peers) can reach them without a circular runtime import.
export interface TabsRuntime {
  eraseAttachmentConversation?: (scope: import('../attachments/store').AttachmentScope, id:string) => void;
  getMainWindow: () => BrowserWindow | null;
  getWindowById?: (windowId: string) => BrowserWindow | null;
  isBusy: () => boolean;
  getBrowserManager?: () => BrowserManager | undefined;
  getHistoryService?: () => HistoryService | undefined;
  getSessionCoordinator?: () => SessionCoordinator | undefined;
  getPageToolsDispatcher?: () => Pick<PageToolsDispatcher, 'attachTabEventListeners' | 'applyEffectiveZoom'>;
  getBrowserSession?: (partition?: string) => Session;
  openTabInNewWindow?: (tab: BrowserTab, context: ProfileContext) => Promise<boolean> | boolean;
}

let tabsRuntime: TabsRuntime = {
  getMainWindow: () => null,
  isBusy: () => false,
  getBrowserManager: () => undefined,
  getHistoryService: () => undefined,
  getSessionCoordinator: () => undefined,
};

export function registerTabsRuntime(runtime: TabsRuntime): void {
  tabsRuntime = runtime;
}

export function getTabNavigationState(tabId?: string): NavigationState {
  const targetId = tabId || activeTabId;
  if (!targetId) {
    return { canGoBack: false, canGoForward: false, activeIndex: -1, entries: [] };
  }
  const tab = browserTabs.get(targetId);
  if (!tab || !tab.view || !tab.view.webContents || tab.view.webContents.isDestroyed?.()) {
    return { canGoBack: false, canGoForward: false, activeIndex: -1, entries: [] };
  }

  const wc = tab.view.webContents as any;
  const navHistory = wc.navigationHistory;

  let canGoBack = false;
  let canGoForward = false;
  let activeIndex = 0;
  const entries: NavigationEntry[] = [];

  if (navHistory) {
    canGoBack = typeof navHistory.canGoBack === 'function' ? navHistory.canGoBack() : false;
    canGoForward = typeof navHistory.canGoForward === 'function' ? navHistory.canGoForward() : false;
    activeIndex = typeof navHistory.getActiveIndex === 'function' ? navHistory.getActiveIndex() : 0;
    const len = typeof navHistory.length === 'number' ? navHistory.length : 0;
    for (let i = 0; i < len; i++) {
      try {
        const entry = navHistory.getEntryAtIndex(i);
        if (entry) {
          entries.push({
            index: i,
            url: entry.url || '',
            title: entry.title || entry.url || '',
          });
        }
      } catch (err) {
        // ignore entry extraction error
      }
    }
  } else {
    canGoBack = typeof wc.canGoBack === 'function' ? wc.canGoBack() : false;
    canGoForward = typeof wc.canGoForward === 'function' ? wc.canGoForward() : false;
    activeIndex = typeof wc.getActiveIndex === 'function' ? wc.getActiveIndex() : 0;
  }

  return { canGoBack, canGoForward, activeIndex, entries };
}

export async function navigateTab(tabId: string, url: string): Promise<{ success: boolean; error?: string }> {
  const tab = browserTabs.get(tabId);
  const targetUrl = getNavigableUrl(resolveOmniboxInput(url));
  if (!tab || !targetUrl) return { success: false, error: 'INVALID_DESTINATION' };
  const wc = tab.view?.webContents;
  if (!wc || wc.isDestroyed?.()) return { success: false, error: 'TARGET_DESTROYED' };
  try {
    await wc.loadURL(targetUrl);
    return { success: true };
  } catch (error) {
    return { success: false, error: `Navigation failed (${safeErrorNameForLog(error)}).` };
  }
}

export function goToTabHistoryIndex(index: number, tabId?: string): boolean {
  const targetId = tabId || activeTabId;
  if (!targetId) return false;
  const tab = browserTabs.get(targetId);
  if (!tab || !tab.view || !tab.view.webContents || tab.view.webContents.isDestroyed?.()) return false;

  const wc = tab.view.webContents as any;
  if (wc.navigationHistory && typeof wc.navigationHistory.goToIndex === 'function') {
    wc.navigationHistory.goToIndex(index);
    notifyNavigationState(targetId);
    return true;
  } else if (typeof wc.goToIndex === 'function') {
    wc.goToIndex(index);
    notifyNavigationState(targetId);
    return true;
  } else if (typeof wc.goToOffset === 'function') {
    const currentIdx = typeof wc.getActiveIndex === 'function' ? wc.getActiveIndex() : 0;
    wc.goToOffset(index - currentIdx);
    notifyNavigationState(targetId);
    return true;
  }
  return false;
}

export function notifyNavigationState(tabId?: string): void {
  const targetTabId = tabId ?? activeTabId ?? undefined;
  const scopedTab = targetTabId ? browserTabs.get(targetTabId) : undefined;
  if (targetTabId && !scopedTab) return;
  const win = scopedTab ? getWindowRefForTab(scopedTab.id) : getMainWindow();
  if (win && !win.isDestroyed()) {
    const state = getTabNavigationState(scopedTab?.id);
    win.webContents.send('navigation-state-changed', state);
    if (scopedTab) {
      const snap = scopedTab.snapshot || updateTabSnapshot(scopedTab);
      win.webContents.send('navigation:snapshot-changed', snap);
    }
  }
}

export function getMainWindow(): BrowserWindow | null {
  return tabsRuntime.getMainWindow();
}

export function getMainWindowRef(tabId?: string): BrowserWindow | null {
  return tabId ? getWindowRefForTab(tabId) : getMainWindow();
}

/** Resolves the live owning window without falling back to another profile's main window. */
export function getWindowRefForTab(tabId: string): BrowserWindow | null {
  const tab = browserTabs.get(tabId);
  if (!tab || typeof tab.windowId !== 'string') return null;
  const mainWindow = getMainWindow();
  const owner = tabsRuntime.getWindowById?.(tab.windowId)
    ?? (getTabWindowId(mainWindow) === tab.windowId ? mainWindow : null);
  if (!owner || owner.isDestroyed()) return null;
  const tabContext = tab.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
  const ownerContext = windowContextRegistry.getContextForWindow(owner);
  if (!tabContext || !ownerContext || tabContext.id !== ownerContext.id || tabContext.partition !== ownerContext.partition) return null;
  return owner;
}

function sendTabOperationError(tabId: string, details: Record<string, unknown>): void {
  const owner = getWindowRefForTab(tabId);
  if (owner && !owner.isDestroyed()) owner.webContents.send('tab-operation-error', { tabId, ...details });
}

const browserTabs: Map<string, BrowserTab> = new Map();
let activeTabId: string | null = null;
const pendingCloseFinalizers = new Map<string, () => void>();
interface PendingCloseWaiter {
  resolve: (closed: boolean) => void;
  pauseForNativeDecision: () => void;
  resumeAfterNativeDecision: () => void;
}
const pendingCloseWaiters = new Map<string, Set<PendingCloseWaiter>>();
interface NativeCloseDecisionObserver { start: () => void; finish: () => void }
// Scoped to the original physical contents; these observers only pause completion
// clocks during the native modal, never task/permission/shutdown authority.
const nativeCloseDecisionObservers = new WeakMap<WebContents, Set<NativeCloseDecisionObserver>>();
let currentPanelWidth = 0;
const panelWidthByWindow = new Map<string, number>();
const lastPublishedDomainSnapshots = new Map<string, TabDomainSnapshot>();
export const tabDomain = new TabDomain();
// The individual conversation lives exactly as long as its tab. A grouped
// conversation is owned by its live members, never by a session or URL.
const individualChats = new WeakMap<BrowserTab, ChatMessage[]>();
function releaseTabAttachments(tab: BrowserTab, erase = false): void {
  const cleanup = erase ? tabsRuntime.eraseAttachmentConversation : undefined;
  const individual = individualChats.get(tab);
  if (individual && individual !== tab.messages) chatAttachments.dispose(individual,cleanup);
  if (![...browserTabs.values()].some(other => other !== tab && other.messages === tab.messages)) chatAttachments.dispose(tab.messages,cleanup);
}
function bindTabChat(tab: BrowserTab, groupId?: string): void {
  const individual = individualChats.get(tab) ?? tab.messages;
  individualChats.set(tab, individual);
  const member = groupId && [...browserTabs.values()].find(other =>
    other !== tab && other.groupId === groupId && other.windowId === tab.windowId &&
    other.profileId === tab.profileId && other.partition === tab.partition);
  if (tab.groupId && ![...browserTabs.values()].some(other => other !== tab && other.messages === tab.messages)) chatAttachments.dispose(tab.messages,tabsRuntime.eraseAttachmentConversation);
  tab.messages = groupId ? (member ? member.messages : []) : individual;
  tab.groupId = groupId;
}

const tabCdpCoordinator = new TabCdpCoordinator();
const beforeUnloadCoordinator = new BeforeUnloadCoordinator();
const smokeBeforeUnloadChoices = process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1'
  ? (process.env.OYVYO_BROWSER_SMOKE_BEFOREUNLOAD_CHOICES ?? '').split(',').map((choice) => choice.trim()).filter(Boolean)
  : [];
let smokeBeforeUnloadChoiceIndex = 0;

export function waitForTabCdpIdle(): Promise<void> {
  return tabCdpCoordinator.whenIdle();
}

export function pinTabDebugger(tabId: string): boolean {
  const manager = tabsRuntime.getBrowserManager?.();
  if (manager?.pinTaskTarget && !manager.pinTaskTarget(tabId)) return false;
  if (tabCdpCoordinator.pin(tabId)) return true;
  manager?.releaseTaskTarget?.(tabId);
  return false;
}

export function releaseTabDebugger(tabId: string): Promise<unknown> {
  const manager = tabsRuntime.getBrowserManager?.();
  manager?.releaseTaskTarget?.(tabId);
  return tabCdpCoordinator.release(manager, tabId);
}

export async function transferTabDebuggerPin(fromTabId: string, targetTabId: string): Promise<boolean> {
  const target = browserTabs.get(targetTabId);
  if (!target || target.closing || target.view.webContents.isDestroyed()) return false;
  const manager = tabsRuntime.getBrowserManager?.();
  if (manager?.transferTaskTarget && !manager.transferTaskTarget(fromTabId, targetTabId)) return false;
  const transferred = await tabCdpCoordinator.transfer(manager, fromTabId, {
    tabId: target.id, webContents: target.view.webContents, url: target.url, title: target.title,
  });
  if (!transferred) manager?.transferTaskTarget?.(targetTabId, fromTabId);
  return transferred;
}

export function detachTabDebugger(tabId: string): Promise<void> {
  const manager = tabsRuntime.getBrowserManager?.();
  manager?.releaseTaskTarget?.(tabId);
  return tabCdpCoordinator.detach(manager, tabId);
}

export interface TabPreferences {
  lastTabPolicy: TabClosingPolicy;
  openLinksInBackground: boolean;
  cycleByRecentlyUsed: boolean;
  maxRecentlyClosed: number;
}
const defaultTabPreferences: TabPreferences = {
  lastTabPolicy: 'new-tab',
  openLinksInBackground: false,
  cycleByRecentlyUsed: false,
  maxRecentlyClosed: 50,
};
const tabPreferencesByProfile = new Map<string, TabPreferences>();

export function getTabPreferences(profileId = 'default'): TabPreferences {
  return { ...(tabPreferencesByProfile.get(profileId) ?? defaultTabPreferences) };
}

export function setTabPreferences(updates: Partial<TabPreferences>, profileId = 'default'): TabPreferences {
  const current = getTabPreferences(profileId);
  const next: TabPreferences = {
    ...current,
    ...updates,
    lastTabPolicy: updates.lastTabPolicy === 'close-window' ? 'close-window' : updates.lastTabPolicy === 'new-tab' ? 'new-tab' : current.lastTabPolicy,
    openLinksInBackground: updates.openLinksInBackground ?? current.openLinksInBackground,
    cycleByRecentlyUsed: updates.cycleByRecentlyUsed ?? current.cycleByRecentlyUsed,
    maxRecentlyClosed: Number.isSafeInteger(updates.maxRecentlyClosed) ? Math.max(0, Math.min(500, updates.maxRecentlyClosed as number)) : current.maxRecentlyClosed,
  };
  tabPreferencesByProfile.set(profileId, next);
  for (const window of tabDomain.snapshot(profileId).windows) {
    tabDomain.setClosingPolicy(window.id, next.lastTabPolicy);
  }
  return { ...next };
}

function getTabWindowId(mainWindow = getMainWindow()): string {
  return mainWindow && Number.isFinite(mainWindow.id) ? `window-${mainWindow.id}` : 'window-primary';
}

function getTabContext(tab?: BrowserTab): { profileId: string; partition: string } {
  const mainWindow = getMainWindow();
  const ownerWindow = tab?.windowId
    ? (tabsRuntime.getWindowById?.(tab.windowId) ?? mainWindow)
    : mainWindow;
  const context = ownerWindow ? windowContextRegistry.getContextForWindow(ownerWindow) : undefined;
  return {
    profileId: tab?.profileId ?? context?.id ?? 'default',
    partition: tab?.partition ?? context?.partition ?? 'persist:default',
  };
}

function ensureTabDomainWindow(mainWindow = getMainWindow(), closingPolicy?: TabClosingPolicy): string {
  const windowId = getTabWindowId(mainWindow);
  const context = mainWindow ? windowContextRegistry.getContextForWindow(mainWindow) : undefined;
  tabDomain.registerWindow({
    id: windowId,
    profileId: context?.id ?? 'default',
    partition: context?.partition ?? 'persist:default',
    closingPolicy,
  });
  // Tests, renderer reloads and crash recovery can discard the runtime map
  // before the persistence/domain registry is rebuilt. Reconcile only the
  // current window here so stale IDs cannot poison a reorder or close batch.
  const domainWindow = tabDomain.getWindow(windowId);
  for (const staleId of domainWindow?.orderedTabIds ?? []) {
    if (!browserTabs.has(staleId)) tabDomain.removeTab(staleId, true);
  }
  return windowId;
}

function syncTabDomain(tab: BrowserTab): void {
  const mainWindow = tab.windowId ? (tabsRuntime.getWindowById?.(tab.windowId) ?? getMainWindow()) : getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { profileId, partition } = getTabContext(tab);
  const windowId = tab.windowId ?? ensureTabDomainWindow(mainWindow);
  tab.windowId = windowId;
  tab.profileId = profileId;
  tab.partition = partition;
  const result = tabDomain.upsertTab({
    id: tab.id,
    windowId,
    profileId,
    partition,
    url: tab.url || 'about:blank',
    title: tab.title || '',
    favicon: tab.favicon,
    pinned: Boolean(tab.isPinned),
    groupId: tab.groupId,
    muted: Boolean(tab.muted),
    audible: Boolean(tab.audible),
    documentGeneration: tab.documentGeneration,
    mediaRevision: tab.mediaRevision,
    lastAccessed: tab.lastAccessed,
    isLoading: Boolean(tab.isLoading),
    errorCategory: tab.errorCategory,
  });
  if (!result.success) console.warn('[Tabs] Failed to sync tab domain:', safeErrorNameForLog(result.error));
}

export function getTabDomainSnapshot(profileId?: string, partition?: string): TabDomainSnapshot {
  const snapshot = tabDomain.snapshot(profileId);
  if (partition === undefined) return snapshot;
  return {
    ...snapshot,
    windows: snapshot.windows.filter((window) => window.partition === partition),
  };
}

export function searchOpenTabs(query: string, profileId?: string, limit = 50, partition?: string): TabSearchResult[] {
  return tabDomain.search(query, profileId, limit, partition);
}

export function getTabDomainWindowId(): string {
  return ensureTabDomainWindow();
}

export function transferTabToWindow(tabId: string, targetWindowId: string, expectedRevision?: number): boolean {
  if (rejectMutationWhileAgentBusy(tabId, 'mover a aba')) return false;
  const tab = browserTabs.get(tabId);
  const targetWindow = tabsRuntime.getWindowById?.(targetWindowId);
  if (!tab || !targetWindow || targetWindow.isDestroyed()) return false;
  if (tab.pendingSensitiveAction) {
    sendTabOperationError(tabId, {
      code: 'SENSITIVE_ACTION_PENDING',
      message: tab.pendingSensitiveAction.reason || 'A aba aguarda uma decisão antes de ser movida.',
    });
    return false;
  }
  const sourceWindowId = tab.windowId ?? getTabWindowId();
  const sourceWindow = tabsRuntime.getWindowById?.(sourceWindowId) ?? getMainWindow();
  if (!sourceWindow || sourceWindow.isDestroyed()) return false;
  if (sourceWindowId === targetWindowId) return true;
  const sourceContext = windowContextRegistry.getContextForWindow(sourceWindow);
  const targetContext = windowContextRegistry.getContextForWindow(targetWindow);
  if (!sourceContext || !targetContext || sourceContext.id !== targetContext.id || sourceContext.partition !== targetContext.partition) {
    return false;
  }
  const targetDomainWindow = tabDomain.getWindow(targetWindowId);
  if (!targetDomainWindow || targetDomainWindow.profileId !== targetContext.id || targetDomainWindow.partition !== targetContext.partition) {
    return false;
  }
  const bm = tabsRuntime.getBrowserManager?.();
  void tabCdpCoordinator.detach(bm, tabId).catch(() => {});
  const result = tabDomain.transferTab(tabId, targetWindowId, expectedRevision);
  if (!result.success) return false;
  let removedFromSource = false;
  try {
    sourceWindow.contentView.removeChildView(tab.view);
    removedFromSource = true;
    if (targetWindow.isDestroyed()) throw new Error('Target window closed during transfer.');
    targetWindow.contentView.addChildView(tab.view);
    releaseTabAttachments(tab);
    tab.windowId = targetWindowId;
    tabWindowInput.get(tab)?.retire(tab.view.webContents.id);
    tabWindowInput.set(tab, ensureWindowInput(targetWindow));
    tab.profileId = targetContext.id;
    tab.partition = targetContext.partition;
    windowContextRegistry.bindWebContents(tab.view.webContents, targetContext);
    tab.view.setBounds(targetWindow.getContentBounds());
    const activeTargetId = tabDomain.getWindow(targetWindowId)?.activeTabId;
    if (activeTargetId === tabId && typeof targetWindow.focus === 'function') targetWindow.focus();
    void tabCdpCoordinator.retarget(bm, { tabId, webContents: tab.view.webContents, url: tab.url, title: tab.title });
    if (tab.groupId) bindTabChat(tab);
    notifyTabsList();
    notifySessionChanged();
    return true;
  } catch (error) {
    tabDomain.transferTab(tabId, sourceWindowId);
    if (removedFromSource) {
      try {
        if (!sourceWindow.isDestroyed()) sourceWindow.contentView.addChildView(tab.view);
        tab.view.setBounds(sourceWindow.getContentBounds());
      } catch (restoreError) {
        console.error('[Tabs] WebContentsView transfer failed and source restore failed:', safeErrorNameForLog(restoreError));
      }
    }
    tab.windowId = sourceWindowId;
    tab.profileId = sourceContext.id;
    tab.partition = sourceContext.partition;
    tabWindowInput.get(tab)?.retire(tab.view.webContents.id);
    tabWindowInput.set(tab, ensureWindowInput(sourceWindow));
    windowContextRegistry.bindWebContents(tab.view.webContents, sourceContext);
    console.warn('[Tabs] WebContentsView transfer failed; ownership restored:', safeErrorNameForLog(error));
    return false;
  }
}

export async function openTabInNewWindow(tabId: string): Promise<boolean> {
  if (rejectMutationWhileAgentBusy(tabId, 'abrir a aba em uma nova janela')) return false;
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  if (tab.pendingSensitiveAction) {
    sendTabOperationError(tabId, {
      code: 'SENSITIVE_ACTION_PENDING',
      message: tab.pendingSensitiveAction.reason || 'A aba aguarda uma decisão antes de ser movida.',
    });
    return false;
  }
  const context = windowContextRegistry.getContextForSender(tab.view.webContents);
  if (!context || !tabsRuntime.openTabInNewWindow) {
    sendTabOperationError(tabId, {
      code: 'WINDOW_UNAVAILABLE',
      message: 'Nenhuma fábrica de janelas está disponível para mover esta aba.',
    });
    return false;
  }
  return Boolean(await tabsRuntime.openTabInNewWindow(tab, context));
}

export type TabInteractionOrigin = 'human' | 'unknown';
export type TabInteractionSnapshot = HumanActivitySnapshot;

interface TrackedTabInteraction extends TabInteractionSnapshot {
  agentActionDepth: number;
  restoreBackgroundThrottling?: () => void;
  lastAtMonotonic?: number;
}
const tabInteractions = new Map<string, TrackedTabInteraction>();
const windowInput = new WeakMap<WebContents, WindowInputActivity>();
const tabWindowInput = new WeakMap<BrowserTab, WindowInputActivity>();
const tabInputSourceId = new WeakMap<BrowserTab, number>();

function ensureWindowInput(owner: BrowserWindow): WindowInputActivity {
  const contents = owner.webContents;
  const existing = windowInput.get(contents);
  if (existing) return existing;
  const state = new WindowInputActivity(); windowInput.set(contents, state);
  // Track native holds across chrome/page WebContents so releases can be
  // matched, but keep chrome activity out of every page's task signal.
  contents.on?.('before-input-event', (_event, input) => { state.key(contents.id, input); });
  contents.on?.('before-mouse-event', (_event, input) => { state.mouse(contents.id, input); });
  contents.on?.('render-process-gone', () => { state.retire(contents.id); });
  contents.on?.('destroyed', () => { state.reset(); windowInput.delete(contents); });
  owner.on?.('blur', () => { state.reset(); });
  return state;
}

function recordTabInteraction(tabId: string, origin: TabInteractionOrigin, nativeInput = false): void {
  const tracked = tabInteractions.get(tabId);
  if (!tracked) return;
  // CDP keyboard dispatch bypasses before-input-event; native keyboard input
  // still belongs to the user while a longer agent action is in flight.
  // Mouse input is checked against one exact host-dispatch expectation below;
  // the action-wide guard only remains for navigation provenance.
  if (tracked.agentActionDepth > 0 && !nativeInput) return;
  tracked.sequence += 1;
  tracked.lastAt = Date.now();
  tracked.lastAtMonotonic = performance.now();
  tracked.origin = origin;
}

export function getTabInteractionSnapshot(tabId: string): TabInteractionSnapshot {
  const tracked = tabInteractions.get(tabId);
  const tab = browserTabs.get(tabId), sourceId = tab ? tabInputSourceId.get(tab) : undefined;
  const native = tab && sourceId !== undefined ? tabWindowInput.get(tab)?.snapshotFor(sourceId) : undefined;
  const idle = tracked?.lastAtMonotonic === undefined ? undefined : Math.max(0, performance.now() - tracked.lastAtMonotonic);
  const useNative = native?.idleForMs !== undefined && (idle === undefined || native.idleForMs < idle);
  return tracked
    ? { sequence: tracked.sequence, lastAt: useNative ? native.lastAt! : tracked.lastAt, origin: tracked.origin,
        ...(useNative ? { idleForMs: native.idleForMs } : idle === undefined ? {} : { idleForMs: idle }),
        ...(native?.isInteracting ? { isInteracting: true } : {}) }
    : { sequence: 0, lastAt: 0, origin: 'unknown' };
}

export function beginAgentTabAction(tabId: string, isCurrent: () => boolean = () => true): () => void {
  const tracked = tabInteractions.get(tabId);
  if (!tracked) return () => {};
  const tab = browserTabs.get(tabId), contents = tab?.view.webContents;
  const sequence = tracked.sequence, profile = tab?.profileId, partition = tab?.partition,
    windowId = tab?.windowId, generation = tab?.documentGeneration;
  let ended = false;
  // Chromium can acknowledge pointer dispatch to an occluded renderer while
  // dropping the press and release. Keep only this task's renderer active.
  if (tracked.agentActionDepth === 0 && contents?.getBackgroundThrottling?.()) {
    contents.setBackgroundThrottling(false);
    tracked.restoreBackgroundThrottling = () => {
      if (!contents.isDestroyed()) contents.setBackgroundThrottling(true);
    };
  }
  const release = contents ? beginAgentInputFence(contents, () => !ended && isCurrent() &&
    tabInteractions.get(tabId) === tracked && tracked.sequence === sequence && browserTabs.get(tabId) === tab &&
    tab!.view.webContents === contents && !contents.isDestroyed() && !tab!.closing &&
    tab!.profileId === profile && tab!.partition === partition && tab!.windowId === windowId &&
    tab!.documentGeneration === generation) : () => {};
  tracked.agentActionDepth += 1;
  return () => {
    if (ended) return;
    ended = true; release();
    tracked.agentActionDepth = Math.max(0, tracked.agentActionDepth - 1);
    if (tracked.agentActionDepth === 0) {
      tracked.restoreBackgroundThrottling?.();
      delete tracked.restoreBackgroundThrottling;
    }
  };
}

export function getWindowSessionInput(ownerWindow: BrowserWindow, context: ProfileContext): WindowInput {
  const windowId = `window-${ownerWindow.id}`;
  const domainWindow = tabDomain.getWindow(windowId);
  const domainSnapshot = tabDomain.snapshot(context.id).windows.find((window) => window.id === windowId);
  const tabs = getTabsForContext(context.id, context.partition, windowId);
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const orderedTabs = (domainWindow?.orderedTabIds ?? tabs.map((tab) => tab.id))
    .map((id) => byId.get(id)).filter((tab): tab is NonNullable<typeof tab> => Boolean(tab));
  const activeTabId = domainWindow?.activeTabId ?? getActiveTabIdForWindow(windowId);
  return {
    id: `win-${ownerWindow.id}`,
    partition: context.partition,
    tabs: orderedTabs.map((tab) => ({
      id: tab.id, url: tab.url, title: tab.title, favicon: tab.favicon,
      pinned: Boolean(tab.isPinned), groupId: tab.groupId, muted: Boolean(tab.muted),
      attachmentConversationId:chatAttachments.savedConversation(tab.messages),
      ...(chatAttachments.hasFiles(tab.messages) ? {reattachFiles: true} : {}),
      lastAccessed: tab.lastAccessed, partition: tab.partition,
    })),
    activeTabIndex: Math.max(0, orderedTabs.findIndex((tab) => tab.id === activeTabId)),
    bounds: ownerWindow.getBounds(),
    isMaximized: ownerWindow.isMaximized(),
    groups: domainSnapshot?.groups,
    mruTabIds: domainWindow?.mruTabIds,
    closingPolicy: domainWindow?.closingPolicy,
  };
}

// Window close waits for beforeunload and disk I/O while tab destruction emits changes.
const closingWindowSnapshots = new WeakMap<BrowserWindow, WindowInput>();

export function captureClosingWindow(window: BrowserWindow, context: ProfileContext): WindowInput {
  const snapshot = getWindowSessionInput(window, context);
  closingWindowSnapshots.set(window, snapshot);
  return snapshot;
}

export function cancelClosingWindow(window: BrowserWindow): void {
  closingWindowSnapshots.delete(window);
  notifySessionChanged();
}

export function notifySessionChanged(): void {
  const sc = tabsRuntime.getSessionCoordinator?.();
  const mainWindow = getMainWindow();
  if (!sc || !mainWindow || mainWindow.isDestroyed()) return;

  const mainContext = windowContextRegistry.getContextForWindow(mainWindow);
  if (!mainContext) return;

  // Session writes are profile-scoped. Build one bucket per trusted owner
  // context instead of serializing every live window under the main profile;
  // otherwise a secondary window from another profile could leak its tabs
  // into the default session snapshot.
  const profileBuckets = new Map<string, {
    context: ProfileContext;
    windows: Map<string, BrowserTab[]>;
  }>();
  const mainWindowId = getTabWindowId(mainWindow);
  for (const tab of browserTabs.values()) {
    const windowId = tab.windowId ?? mainWindowId;
    const ownerWindow = tabsRuntime.getWindowById?.(windowId) ?? (windowId === mainWindowId ? mainWindow : null);
    const ownerContext = ownerWindow ? windowContextRegistry.getContextForWindow(ownerWindow) : undefined;
    const context = ownerContext ?? (windowId === mainWindowId ? mainContext : undefined);
    if (context?.partition.startsWith('private:')) continue;
    if (!context) continue;
    // Runtime metadata is never allowed to override the trusted window
    // context. A mismatched record is omitted rather than persisted under the
    // wrong profile or partition.
    if (tab.profileId && tab.profileId !== context.id) continue;
    if (tab.partition && tab.partition !== context.partition) continue;
    const bucket = profileBuckets.get(context.id) ?? { context, windows: new Map<string, BrowserTab[]>() };
    bucket.windows.set(windowId, [...(bucket.windows.get(windowId) ?? []), tab]);
    profileBuckets.set(context.id, bucket);
  }

  for (const { context, windows } of profileBuckets.values()) {
    const domainSnapshot = tabDomain.snapshot(context.id);
    sc.notifyTabsChanged(context, [...windows.entries()].map(([windowId, tabList]) => {
      const ownerWindow = tabsRuntime.getWindowById?.(windowId) ?? (windowId === mainWindowId ? mainWindow : null);
      const ownerContext = ownerWindow ? windowContextRegistry.getContextForWindow(ownerWindow) : undefined;
      const domainWindow = domainSnapshot.windows.find((window) => window.id === windowId);
      const runtimeById = new Map(tabList.map((tab) => [tab.id, tab]));
      const orderedTabList = (domainWindow?.orderedTabIds ?? tabList.map((tab) => tab.id))
        .map((id) => runtimeById.get(id))
        .filter((tab): tab is BrowserTab => Boolean(tab));
      const activeId = domainWindow?.activeTabId ?? (activeTabId && tabList.some((tab) => tab.id === activeTabId) ? activeTabId : null);
      const activeIndex = activeId ? orderedTabList.findIndex((tab) => tab.id === activeId) : 0;
      return {
        id: `win-${windowId.replace(/^window-/, '')}`,
        tabs: orderedTabList.map((t) => ({
          id: t.id,
          url: t.url,
          title: t.title,
          favicon: t.favicon,
          pinned: Boolean(t.isPinned),
          groupId: t.groupId,
          muted: Boolean(t.muted),
          attachmentConversationId:chatAttachments.savedConversation(t.messages),
          ...(chatAttachments.hasFiles(t.messages) ? {reattachFiles: true} : {}),
          lastAccessed: t.lastAccessed,
          partition: t.partition ?? ownerContext?.partition ?? context.partition,
        })),
        activeTabIndex: activeIndex >= 0 ? activeIndex : 0,
        bounds: ownerWindow && !ownerWindow.isDestroyed() ? ownerWindow.getBounds() : mainWindow.getBounds(),
        isMaximized: ownerWindow && !ownerWindow.isDestroyed() ? ownerWindow.isMaximized() : mainWindow.isMaximized(),
        partition: ownerContext?.partition ?? context.partition,
        groups: domainWindow?.groups,
        mruTabIds: domainWindow?.mruTabIds,
        closingPolicy: domainWindow?.closingPolicy,
      };
    }));
  }
}

export interface ClosedTabInfo {
  url: string;
  title: string;
  windowId?: string;
  profileId?: string;
  partition?: string;
}


const closedTabsHistory: ClosedTabInfo[] = [];

export function getClosedTabsHistory(): ClosedTabInfo[] {
  return closedTabsHistory;
}

export function reorderTabs(orderedIds: string[], requestedWindowId?: string): boolean {
  const requestedWindow = requestedWindowId
    ? tabsRuntime.getWindowById?.(requestedWindowId) ?? (requestedWindowId === getTabWindowId() ? getMainWindow() : null)
    : getMainWindow();
  if (!requestedWindow || requestedWindow.isDestroyed()) return false;
  const windowId = ensureTabDomainWindow(requestedWindow);
  const currentIds = orderedTabIdsForWindow(windowId);
  const requested = [...new Set(orderedIds)];
  if (requested.some((id) => !currentIds.includes(id))) return false;
  const validIds = [
    ...requested,
    ...currentIds.filter((id) => !requested.includes(id)),
  ];
  if (validIds.length === 0 && currentIds.length > 0) return false;

  const domainResult = tabDomain.reorderTabs(windowId, validIds);
  if (!domainResult.success) return false;

  // Keep legacy Map iteration compatible with the single-window renderer while
  // leaving the domain collection as the ordering authority. Tabs owned by
  // other windows remain in their existing relative order.
  const newMap = new Map<string, BrowserTab>();
  for (const id of validIds) if (browserTabs.has(id)) newMap.set(id, browserTabs.get(id)!);
  for (const [id, tab] of browserTabs) if (!newMap.has(id)) newMap.set(id, tab);

  browserTabs.clear();
  for (const [id, tab] of newMap.entries()) {
    browserTabs.set(id, tab);
  }

  // Notify renderer of updated tabs list
  notifyTabsList();
  notifySessionChanged();
  return true;
}

export function projectTabList(visibleTabs: BrowserTab[], orderedIds: string[] = []) {
  const runtimeById = new Map(visibleTabs.map((tab) => [tab.id, tab]));
  const orderedTabs = [
    ...orderedIds.map((id) => runtimeById.get(id)).filter((tab): tab is BrowserTab => Boolean(tab)),
    ...visibleTabs.filter((tab) => !orderedIds.includes(tab.id)),
  ];
  return orderedTabs.map(t => {
    const snap = t.snapshot || updateTabSnapshot(t);
    return {
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isLoading: t.isLoading,
      rendererState: t.rendererState,
      isPinned: Boolean(t.isPinned),
      groupId: t.groupId,
      groupName: t.groupId ? tabDomain.getGroup(t.groupId)?.name : undefined,
      muted: Boolean(t.muted),
      audible: Boolean(t.audible),
      windowId: t.windowId,
      profileId: t.profileId,
      lastAccessed: t.lastAccessed,
      snapshot: snap,
    };
  });
}

export function notifyTabsList(): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const mainContext = windowContextRegistry.getContextForWindow(mainWindow);
  // A shell can belong to any active profile. Publish a per-window projection
  // to every registered owner instead of limiting events to the primary
  // window's profile; each projection below is still filtered by its exact
  // profile, partition, and window ID.
  const targetWindows = windowContextRegistry.getAllBrowserWindows();
  if (!targetWindows.some((window) => window === mainWindow)) targetWindows.push(mainWindow);

  for (const targetWindow of targetWindows) {
    if (targetWindow.isDestroyed()) continue;
    const context = windowContextRegistry.getContextForWindow(targetWindow);
    // Preserve the primary-window startup fallback for legacy/test paths, but
    // never send another unregistered window a projection from the primary.
    if (!context && targetWindow !== mainWindow) continue;
    const effectiveContext = context ?? mainContext;
    const windowId = getTabWindowId(targetWindow);
    const profileSnapshot = effectiveContext ? getTabDomainSnapshot(effectiveContext.id, effectiveContext.partition) : undefined;
    const currentDomainSnapshot: TabDomainSnapshot = profileSnapshot
      ? { ...profileSnapshot, windows: profileSnapshot.windows.filter((window) => window.id === windowId) }
      : { schemaVersion: 1, revision: 0, windows: [] };
    const previousSnapshot = lastPublishedDomainSnapshots.get(windowId);
    const delta = diffTabSnapshots(previousSnapshot, currentDomainSnapshot);
    lastPublishedDomainSnapshots.set(windowId, currentDomainSnapshot);
    const visibleTabs = effectiveContext
      ? getTabsForContext(effectiveContext.id, effectiveContext.partition, windowId)
      : [...browserTabs.values()].filter((tab) => (tab.windowId ?? windowId) === windowId);
    const tabs = projectTabList(visibleTabs, currentDomainSnapshot.windows[0]?.orderedTabIds);
    const activeId = effectiveContext
      ? (currentDomainSnapshot.windows[0]?.activeTabId ?? getActiveTabIdForWindow(windowId))
      : getActiveTabId();
    const previous = previousSnapshot?.windows[0];
    const current = visibleTabs.find(tab => tab.id === activeId);
    const changedChat = !previous || previous.activeTabId !== activeId ||
      previous.tabs.find(item => item.id === activeId)?.groupId !== current?.groupId;
    targetWindow.webContents.send('tabs-list', { tabs, activeTabId: activeId });
    if (changedChat && current) targetWindow.webContents.send('tab-messages-updated', { tabId: current.id, messages: current.messages });
    targetWindow.webContents.send('tabs-delta', delta);
  }
}

export function reopenClosedTab(requestedWindowId?: string): string | null {
  if (closedTabsHistory.length === 0) return null;
  let index = closedTabsHistory.length - 1;
  if (requestedWindowId) {
    index = -1;
    for (let candidate = closedTabsHistory.length - 1; candidate >= 0; candidate -= 1) {
      const closed = closedTabsHistory[candidate];
      if (!closed.windowId || closed.windowId === requestedWindowId) {
        index = candidate;
        break;
      }
    }
  }
  if (index < 0) return null;
  const lastClosed = closedTabsHistory[index];
  if (!lastClosed?.url) return null;
  const targetWindowId = requestedWindowId ?? lastClosed.windowId ?? getTabWindowId();
  const targetWindow = tabsRuntime.getWindowById?.(targetWindowId) ?? (targetWindowId === getTabWindowId() ? getMainWindow() : null);
  if (!targetWindow || targetWindow.isDestroyed()) return null;
  const context = windowContextRegistry.getContextForWindow(targetWindow);
  if (context && ((lastClosed.profileId && lastClosed.profileId !== context.id) || (lastClosed.partition && lastClosed.partition !== context.partition))) return null;
  closedTabsHistory.splice(index, 1);
  const newTabId = createTab(lastClosed.url, context, { targetWindowId, activation: 'foreground' });
  if (newTabId) {
    switchToTab(newTabId);
    notifyTabsList();
  } else {
    closedTabsHistory.splice(index, 0, lastClosed);
  }
  return newTabId;
}

export function switchNextTab(useRecentlyUsed = false, requestedWindowId?: string): boolean {
  if (browserTabs.size <= 1) return false;
  const windowId = requestedWindowId ?? browserTabs.get(activeTabId ?? '')?.windowId ?? getTabWindowId();
  const currentActiveTabId = getActiveTabIdForWindow(windowId);
  if (!currentActiveTabId) return false;
  const visualIds = orderedTabIdsForWindow(windowId);
  if (visualIds.length <= 1) return false;
  const mruIds = tabDomain.getWindow(windowId)?.mruTabIds ?? [];
  const tabIds = useRecentlyUsed ? [...mruIds, ...visualIds.filter((id) => !mruIds.includes(id))] : visualIds;
  const currentIndex = tabIds.indexOf(currentActiveTabId);
  if (currentIndex === -1) return false;
  const nextIndex = (currentIndex + 1) % tabIds.length;
  const nextTabId = tabIds[nextIndex];
  if (switchToTab(nextTabId)) {
    notifyTabsList();
    return true;
  }
  return false;
}

export function switchPreviousTab(useRecentlyUsed = false, requestedWindowId?: string): boolean {
  if (browserTabs.size <= 1) return false;
  const windowId = requestedWindowId ?? browserTabs.get(activeTabId ?? '')?.windowId ?? getTabWindowId();
  const currentActiveTabId = getActiveTabIdForWindow(windowId);
  if (!currentActiveTabId) return false;
  const visualIds = orderedTabIdsForWindow(windowId);
  if (visualIds.length <= 1) return false;
  const mruIds = tabDomain.getWindow(windowId)?.mruTabIds ?? [];
  const tabIds = useRecentlyUsed ? [...mruIds, ...visualIds.filter((id) => !mruIds.includes(id))] : visualIds;
  const currentIndex = tabIds.indexOf(currentActiveTabId);
  if (currentIndex === -1) return false;
  const prevIndex = (currentIndex - 1 + tabIds.length) % tabIds.length;
  const prevTabId = tabIds[prevIndex];
  if (switchToTab(prevTabId)) {
    notifyTabsList();
    return true;
  }
  return false;
}

export function switchToTabIndex(index: number, requestedWindowId?: string): boolean {
  const windowId = requestedWindowId ?? browserTabs.get(activeTabId ?? '')?.windowId ?? getTabWindowId();
  const currentActiveTabId = getActiveTabIdForWindow(windowId);
  const tabIds = orderedTabIdsForWindow(windowId);
  if (tabIds.length === 0) return false;

  // If index is 8 (representing 9th tab in 1-based or last tab) and tabIds.length <= 8, or index >= tabIds.length
  let targetTabId: string | undefined;
  if (index === 8 || index >= tabIds.length) {
    // Cmd+9 / index 8 refers to last tab in browser conventions if less than 9 tabs
    targetTabId = tabIds[Math.min(index, tabIds.length - 1)];
  } else if (index >= 0 && index < tabIds.length) {
    targetTabId = tabIds[index];
  }

  if (targetTabId && targetTabId !== currentActiveTabId) {
    if (switchToTab(targetTabId)) {
      notifyTabsList();
      return true;
    }
  }
  return false;
}

export function handleTabKeyboardShortcut(input: {
  type: string;
  key: string;
  code?: string;
  control?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  isAutoRepeat?: boolean;
}, sourceWindowId?: string): boolean {
  if (input.type !== 'keyDown') {
    return false;
  }

  const isMac = process.platform === 'darwin';
  const primaryModifier = isMac ? input.meta : input.control;
  const key = input.key.toLowerCase();
  const mainWindow = tabsRuntime.getMainWindow();
  const requestedWindowId = sourceWindowId ?? getTabWindowId(mainWindow);
  const ownerWindow = sourceWindowId
    ? tabsRuntime.getWindowById?.(sourceWindowId) ?? (sourceWindowId === getTabWindowId(mainWindow) ? mainWindow : null)
    : mainWindow;
  const ownerActiveTabId = getActiveTabIdForWindow(requestedWindowId);
  const ownerActiveTab = ownerActiveTabId ? browserTabs.get(ownerActiveTabId) : undefined;

  // 1. Cmd+T / Ctrl+T -> command bar in the window that received the key.
  if (primaryModifier && !input.shift && !input.alt && key === 't') {
    if (!input.isAutoRepeat && ownerWindow && !ownerWindow.isDestroyed()) {
      ownerWindow.webContents.focus?.();
      ownerWindow.webContents.send('browser:open-command-bar');
    }
    // Do not swallow the browser's shortcut if a stale window ID prevented us
    // from routing the command to any live renderer.
    return Boolean(ownerWindow && !ownerWindow.isDestroyed());
  }

  // 2. Cmd+Shift+T / Ctrl+Shift+T -> Reopen closed tab
  if (primaryModifier && input.shift && !input.alt && key === 't') {
    return !!reopenClosedTab(requestedWindowId);
  }

  // 3. Cmd+W / Ctrl+W -> Close active tab
  if (primaryModifier && !input.shift && !input.alt && key === 'w') {
    if (ownerActiveTabId) {
      closeTab(ownerActiveTabId, { applyLastTabPolicy: true });
      return true;
    }
  }

  if (primaryModifier && !input.shift && !input.alt && key === ',') {
    if (!ownerWindow || ownerWindow.isDestroyed()) return false;
    ownerWindow.webContents.send('browser:open-settings');
    return true;
  }

  if (primaryModifier && !input.shift && !input.alt && key === 's') {
    if (!ownerWindow || ownerWindow.isDestroyed()) return false;
    ownerWindow.webContents.send('browser:toggle-sidebar');
    return true;
  }

  // 4. Ctrl+Tab or Cmd+Option+Right / Cmd+Shift+] -> Next Tab
  if (
    (!input.shift && input.control && (key === 'tab' || input.code === 'Tab')) ||
    (isMac && input.meta && input.alt && (key === 'arrowright' || input.code === 'ArrowRight')) ||
    (isMac && input.meta && input.shift && (key === ']' || key === '}')) ||
    (input.control && (key === 'pagedown' || input.code === 'PageDown'))
  ) {
    const profileId = requestedWindowId ? tabDomain.getWindow(requestedWindowId)?.profileId : undefined;
    return switchNextTab(getTabPreferences(profileId).cycleByRecentlyUsed, requestedWindowId);
  }

  // 5. Ctrl+Shift+Tab or Cmd+Option+Left / Cmd+Shift+[ -> Previous Tab
  if (
    (input.shift && input.control && (key === 'tab' || input.code === 'Tab')) ||
    (isMac && input.meta && input.alt && (key === 'arrowleft' || input.code === 'ArrowLeft')) ||
    (isMac && input.meta && input.shift && (key === '[' || key === '{')) ||
    (input.control && (key === 'pageup' || input.code === 'PageUp'))
  ) {
    const profileId = requestedWindowId ? tabDomain.getWindow(requestedWindowId)?.profileId : undefined;
    return switchPreviousTab(getTabPreferences(profileId).cycleByRecentlyUsed, requestedWindowId);
  }

  // 6. Cmd+1..9 / Ctrl+1..9 -> Switch to Tab index (1 to 9)
  if (primaryModifier && !input.shift && !input.alt) {
    const digitMatch = key.match(/^[1-9]$/);
    if (digitMatch) {
      const num = parseInt(digitMatch[0], 10);
      if (num === 9) {
        // Tab 9 is last tab
        return switchToTabIndex(8, requestedWindowId);
      } else {
        return switchToTabIndex(num - 1, requestedWindowId);
      }
    }
  }

  // 7. Cmd+H / Ctrl+H or Cmd+Y -> History
  if (primaryModifier && !input.shift && !input.alt && (key === 'h' || key === 'y')) {
    const win = ownerWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('open-history-modal');
    }
    return true;
  }

  // 8. Cmd+J / Ctrl+J -> Downloads
  if (primaryModifier && !input.shift && !input.alt && key === 'j') {
    const win = ownerWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('open-downloads-modal');
    }
    return true;
  }

  // 9. Cmd+L / Ctrl+L -> Focus Omnibox
  if (primaryModifier && !input.shift && !input.alt && key === 'l') {
    const win = ownerWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('navigation:focus-location');
    }
    return true;
  }

  // 10. Cmd+R / Ctrl+R / F5 -> Reload
  if ((primaryModifier && !input.shift && !input.alt && key === 'r') || key === 'f5') {
    if (ownerActiveTab) {
      if (ownerActiveTab.view?.webContents && !ownerActiveTab.view.webContents.isDestroyed()) {
        ownerActiveTab.view.webContents.reload();
        return true;
      }
    }
  }

  // 11. Cmd+Shift+R / Ctrl+Shift+R -> Reload ignoring cache
  if (primaryModifier && input.shift && !input.alt && key === 'r') {
    if (ownerActiveTab) {
      if (ownerActiveTab.view?.webContents && !ownerActiveTab.view.webContents.isDestroyed()) {
        ownerActiveTab.view.webContents.reloadIgnoringCache();
        return true;
      }
    }
  }

  // 12. Alt+Left / Cmd+[ / Cmd+Left -> Back
  if (
    (!input.shift && input.alt && (key === 'arrowleft' || input.code === 'ArrowLeft')) ||
    (isMac && input.meta && !input.shift && (key === 'arrowleft' || key === '['))
  ) {
    if (ownerActiveTab) {
      if (ownerActiveTab.view?.webContents && !ownerActiveTab.view.webContents.isDestroyed() && ownerActiveTab.view.webContents.canGoBack()) {
        ownerActiveTab.view.webContents.goBack();
        return true;
      }
    }
  }

  // 13. Alt+Right / Cmd+] / Cmd+Right -> Forward
  if (
    (!input.shift && input.alt && (key === 'arrowright' || input.code === 'ArrowRight')) ||
    (isMac && input.meta && !input.shift && (key === 'arrowright' || key === ']'))
  ) {
    if (ownerActiveTab) {
      if (ownerActiveTab.view?.webContents && !ownerActiveTab.view.webContents.isDestroyed() && ownerActiveTab.view.webContents.canGoForward()) {
        ownerActiveTab.view.webContents.goForward();
        return true;
      }
    }
  }

  // 14. Escape -> Stop loading if active tab is loading
  if (key === 'escape') {
    if (ownerActiveTab) {
      if (ownerActiveTab.isLoading && ownerActiveTab.view?.webContents && !ownerActiveTab.view.webContents.isDestroyed()) {
        ownerActiveTab.view.webContents.stop();
        return true;
      }
    }
  }

  return false;
}

export function getBrowserTabs(): ReadonlyMap<string, BrowserTab> {
  // Compatibility read API. Callers receive a point-in-time snapshot and can
  // never mutate the registry's backing Map.
  return new Map(browserTabs);
}

export function getBrowserTab(tabId: string): BrowserTab | undefined {
  return browserTabs.get(tabId);
}

export function getBrowserTabsSnapshot(): readonly BrowserTab[] {
  return [...browserTabs.values()];
}

export function getBrowserTabsForWindow(windowId: string): readonly BrowserTab[] {
  return orderedTabIdsForWindow(windowId).flatMap(id => {
    const tab = browserTabs.get(id);
    return tab ? [tab] : [];
  });
}

export function getBrowserTabCount(): number {
  return browserTabs.size;
}

/** Test/smoke isolation seam; production mutations go through tab commands. */
export function resetBrowserTabsForTests(): void {
  browserTabs.clear();
}

/** Narrow fixture seam for boundary smokes that must simulate a stale owner. */
export function replaceBrowserTabForTests(tabId: string, tab: BrowserTab): void {
  if (!browserTabs.has(tabId)) throw new Error(`Cannot replace unregistered tab ${tabId}`);
  browserTabs.set(tabId, tab);
}

export function registerBrowserTabForTests(tab: BrowserTab): void {
  if (browserTabs.has(tab.id)) throw new Error(`Test tab ${tab.id} is already registered`);
  browserTabs.set(tab.id, tab);
}

function orderedTabIdsForWindow(windowId: string): string[] {
  const domainIds = tabDomain.getWindow(windowId)?.orderedTabIds ?? [];
  const ids = domainIds.filter((id) => {
    const tab = browserTabs.get(id);
    return tab && (tab.windowId === windowId || (!tab.windowId && windowId === getTabWindowId()));
  });
  const seen = new Set(ids);
  for (const [id, tab] of browserTabs) {
    if ((tab.windowId ?? getTabWindowId()) === windowId && !seen.has(id)) ids.push(id);
  }
  return ids;
}

/**
 * Tab Sleeper: suspende abas inativas de segundo plano chamando
 * `webContents.discard()` para liberar de 500 MB a 1 GB de RAM
 * durante tarefas de automação ativas em máquinas com recursos restritos (ex: 8 GB RAM).
 */
export function suspendInactiveTabs(activeId?: string): number {
  const currentActive = activeId ?? activeTabId;
  let discardedCount = 0;

  for (const [id, tab] of browserTabs.entries()) {
    if (id === currentActive) continue;
    const wc = tab.view?.webContents;
    if (wc && !wc.isDestroyed?.()) {
      try {
        if (typeof (wc as any).discard === 'function') {
          (wc as any).discard();
          discardedCount++;
          console.log(`[TabSleeper] 💤 Aba inativa suspensa (${id}: ${sanitizeUrlForLog(tab.url, { privateContext: tab.partition?.startsWith('private:') })})`);
        }
      } catch (err) {
        console.warn('[TabSleeper] Erro ao suspender aba:', safeErrorNameForLog(err));
      }
    }
  }

  return discardedCount;
}

export function getActiveTabId(): string | null {
  return activeTabId;
}

/** Returns the active tab for a specific authorized window collection. */
export function getActiveTabIdForWindow(windowId?: string): string | null {
  if (!windowId) return activeTabId;
  const candidate = tabDomain.getWindow(windowId)?.activeTabId;
  return candidate && browserTabs.has(candidate) ? candidate : null;
}

/** Resolves a renderer's owning collection without trusting renderer input. */
export function getTabWindowIdForWebContents(webContents: any): string | null {
  const ownerWindow = windowContextRegistry.getWindowForSender(webContents);
  return ownerWindow ? getTabWindowId(ownerWindow) : null;
}

export function getTabsForContext(profileId: string, partition: string, windowId?: string): BrowserTab[] {
  return [...browserTabs.values()].filter((tab) =>
    tab.profileId === profileId &&
    tab.partition === partition &&
    (windowId === undefined || (tab.windowId ?? getTabWindowId()) === windowId)
  );
}

export function getPanelWidth(windowId?: string): number {
  return windowId ? panelWidthByWindow.get(windowId) ?? currentPanelWidth : currentPanelWidth;
}

interface WindowOverlayState {
  active: Set<string>;
  generation: number;
  hidden: boolean;
}

const overlayStatesByWindow = new Map<string, WindowOverlayState>();

function getWindowOverlayState(windowId = getTabWindowId()): WindowOverlayState {
  let state = overlayStatesByWindow.get(windowId);
  if (!state) {
    state = { active: new Set(), generation: 0, hidden: false };
    overlayStatesByWindow.set(windowId, state);
  }
  return state;
}

export function setOverlayState(id: string, active: boolean, windowId = getTabWindowId()): void {
  const normalizedId = id.trim();
  if (!normalizedId) return;
  const state = getWindowOverlayState(windowId);
  const wasActive = state.active.size > 0;
  const wasThisOverlayActive = state.active.has(normalizedId);
  if (active === wasThisOverlayActive) return;

  if (active) {
    state.active.add(normalizedId);
  } else {
    state.active.delete(normalizedId);
  }
  // One capture belongs to the whole overlay cycle.  Adding/removing a
  // second overlay must not invalidate the first capture while another
  // overlay is still open.
  if (!wasActive && state.active.size > 0) state.generation += 1;
  if (wasActive && state.active.size === 0) state.generation += 1;
  console.info('[Tabs] Browser overlay state changed:', {
    id: normalizedId,
    active,
    windowId,
    activeOverlays: Array.from(state.active),
  });
  const isNowActive = state.active.size > 0;
  const owner = tabsRuntime.getWindowById?.(windowId) ?? (windowId === getTabWindowId() ? getMainWindow() : null);

  if (!wasActive && isNowActive) {
    const currentActiveTabId = getActiveTabIdForWindow(windowId);
    const activeTab = currentActiveTabId ? browserTabs.get(currentActiveTabId) : null;
    if (activeTab && activeTab.view && !activeTab.view.webContents.isDestroyed()) {
      const captureGeneration = state.generation;
      const capturedTabId = activeTab.id;
      const hideWebContentsViews = () => {
        if (
          captureGeneration !== state.generation ||
          state.active.size === 0 ||
          getActiveTabIdForWindow(windowId) !== capturedTabId
        ) return;
        state.hidden = true;
        updateAllTabsBounds();
      };

      // Start the capture while the native surface still has its real bounds.
      // Shrinking it first can produce an empty or incorrectly sized image.
      let capture: ReturnType<typeof activeTab.view.webContents.capturePage> | undefined;
      if (typeof activeTab.view.webContents.capturePage === 'function') {
        try {
          capture = activeTab.view.webContents.capturePage();
        } catch (err) {
          console.warn('[Tabs] Failed to start page capture for overlay:', safeErrorNameForLog(err));
        }
      }

      // Hide the native surface synchronously because renderer overlays cannot
      // paint above a WebContentsView, regardless of their z-index. A cached
      // or fresh snapshot fills the canvas while the overlay is open.
      state.hidden = true;
      updateAllTabsBounds();

      // 1. Immediately send cached preview if available.
      if (activeTab.previewDataUrl && owner && !owner.isDestroyed()) {
        owner.webContents.send('tab-preview-updated', {
          tabId: activeTab.id,
          dataUrl: activeTab.previewDataUrl,
        });
      }

      // 2. Refresh the preview asynchronously. A failed/slow capture must not
      // make the native view reappear above the open overlay.
      if (capture) {
        capture
            .then((image) => {
              if (captureGeneration !== state.generation || state.active.size === 0 || getActiveTabIdForWindow(windowId) !== capturedTabId) return;
              if (image && typeof image.isEmpty === 'function' && !image.isEmpty()) {
                activeTab.previewDataUrl = image.toDataURL();
                if (owner && !owner.isDestroyed()) {
                  owner.webContents.send('tab-preview-updated', {
                    tabId: activeTab.id,
                    dataUrl: activeTab.previewDataUrl,
                  });
                }
              }
              hideWebContentsViews();
            })
            .catch((err) => {
              console.warn('[Tabs] Failed to capture page for overlay:', safeErrorNameForLog(err));
              hideWebContentsViews();
            });
      } else {
        // Test doubles and older Electron builds may not expose capturePage;
        // keep the previous behaviour as a safe fallback.
        hideWebContentsViews();
      }
    } else {
      // There is no active tab to snapshot (for example during the first
      // renderer handshake).  The overlay still has to be able to sit above
      // the native surfaces, so fall back to the immediate hide path.
      state.hidden = true;
      updateAllTabsBounds();
    }
  } else if (wasActive && !isNowActive) {
    state.hidden = false;
    // Restore the live native surface before clearing the renderer snapshot;
    // this prevents a blank frame while the WebContentsView is being reattached.
    updateAllTabsBounds();
    if (owner && !owner.isDestroyed()) {
      owner.webContents.send('tab-preview-updated', {
        tabId: getActiveTabIdForWindow(windowId),
        dataUrl: null,
      });
    }
  }

  // Every transition that changes visibility updates bounds in its branch.
}

export function isOverlayActive(windowId = getTabWindowId()): boolean {
  return (overlayStatesByWindow.get(windowId)?.active.size ?? 0) > 0;
}

const canvasBoundsByWindow = new Map<string, { x: number; y: number; width: number; height: number }>();
const previewRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function setCanvasBounds(bounds: { x: number; y: number; width: number; height: number }, windowId = getTabWindowId()): boolean {
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0) {
    return false;
  }
  const owner = tabsRuntime.getWindowById?.(windowId) ?? (windowId === getTabWindowId() ? getMainWindow() : null);
  if (owner && !owner.isDestroyed()) {
    const contentBounds = owner.getContentBounds();
    if (bounds.x + bounds.width > contentBounds.width + 2 || bounds.y + bounds.height > contentBounds.height + 2) return false;
  }
  canvasBoundsByWindow.set(windowId, {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  });
  updateAllTabsBounds(windowId);
  // Refresh the fallback after a resize settles, while the page is still
  // visible. Overlay capture is asynchronous, so a current-sized fallback
  // prevents a blank canvas while that capture is being prepared.
  const previousTimer = previewRefreshTimers.get(windowId);
  if (previousTimer) clearTimeout(previousTimer);
  previewRefreshTimers.set(windowId, setTimeout(() => {
    previewRefreshTimers.delete(windowId);
    const tabId = getActiveTabIdForWindow(windowId);
    const tab = tabId ? browserTabs.get(tabId) : null;
    if (!tab || isOverlayActive(windowId) || tab.view.webContents.isDestroyed() ||
        typeof tab.view.webContents.capturePage !== 'function') return;
    const expectedBounds = canvasBoundsByWindow.get(windowId);
    void tab.view.webContents.capturePage().then((image) => {
      if (getActiveTabIdForWindow(windowId) !== tabId || isOverlayActive(windowId) ||
          canvasBoundsByWindow.get(windowId) !== expectedBounds || tab.view.webContents.isDestroyed()) return;
      if (image && !image.isEmpty()) tab.previewDataUrl = image.toDataURL();
    }).catch(() => {});
  }, 250));
  return true;
}

export function updateAllTabsBounds(targetWindowId?: string): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const boundsByWindow = new Map<number, { x: number; y: number; width: number; height: number }>();
  const getBounds = (owner: BrowserWindow): { x: number; y: number; width: number; height: number } => {
    const ownerWindowId = getTabWindowId(owner);
    const th = getToolbarHeight(ownerWindowId);
    const canvas = canvasBoundsByWindow.get(ownerWindowId);
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      return {
        x: Math.max(0, Math.round(canvas.x)),
        y: Math.max(0, Math.round(canvas.y)),
        width: Math.max(0, Math.round(canvas.width)),
        height: Math.max(0, Math.round(canvas.height)),
      };
    }
    // A native child view paints above renderer elements. Until the renderer
    // reports its actual canvas, keep it detached visually instead of using a
    // window-sized guess that can cover the sidebar or an open dialog.
    return { x: 0, y: th, width: 0, height: 0 };
  };
  for (const tab of browserTabs.values()) {
    if (targetWindowId && tab.windowId !== targetWindowId) continue;
    try {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        const owner = tab.windowId
          ? tabsRuntime.getWindowById?.(tab.windowId) ?? (tab.windowId === getTabWindowId(mainWindow) ? mainWindow : null)
          : mainWindow;
        if (!owner || owner.isDestroyed()) continue;
        let bounds = boundsByWindow.get(owner.id);
        if (!bounds) {
          bounds = getBounds(owner);
          boundsByWindow.set(owner.id, bounds);
        }
        const overlayState = overlayStatesByWindow.get(getTabWindowId(owner));
        const hidden = Boolean(overlayState?.hidden && overlayState.active.size > 0);
        // Keep the page viewport intact while a renderer overlay is shown.
        // Setting zero bounds forces Chromium to reflow and can capture or
        // briefly repaint a distorted page when the overlay is dismissed.
        if (typeof tab.view.setVisible === 'function') {
          tab.view.setBounds(bounds);
          if (typeof tab.view.getVisible !== 'function' || tab.view.getVisible() !== !hidden) {
            tab.view.setVisible(!hidden);
          }
        } else {
          // Compatibility with older view implementations and test doubles.
          tab.view.setBounds(hidden ? { x: 0, y: getToolbarHeight(getTabWindowId(owner)), width: 0, height: 0 } : bounds);
        }
      }
    } catch (err) {
      console.warn('[Tabs] Failed to set bounds on tab:', safeErrorNameForLog(err));
    }
  }

}

export function setPanelWidth(width: number, windowId?: string): void {
  if (windowId) panelWidthByWindow.set(windowId, width);
  else currentPanelWidth = width;
  updateAllTabsBounds(windowId);
}

export function getActiveTab(): BrowserTab | null {
  if (!activeTabId) return null;
  return browserTabs.get(activeTabId) || null;
}

export function pushTabMessage(tabId: string, message: ChatMessage): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) {
    return false;
  }
  tab.messages.push(message);
  const mainWindow = getMainWindowRef(tabId);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-messages-updated', {
      tabId,
      messages: tab.messages,
    });
  }
  return true;
}

export function updateOverlayState(isBusy: boolean): void {
  // Starting an agent task does not change whether a user-facing modal is
  // open. The native page surface can remain visually replaced by its latest
  // snapshot while its WebContents continues running the task.
  void isBusy;
}

export function parseWindowFeatures(featuresStr?: string): { width?: number; height?: number } {
  if (!featuresStr) return {};
  const result: { width?: number; height?: number } = {};
  const pairs = featuresStr.split(/[,;\s]+/);
  for (const pair of pairs) {
    const [rawKey, rawVal] = pair.split('=');
    const key = rawKey?.trim().toLowerCase();
    const val = rawVal?.trim().toLowerCase();
    if ((key === 'width' || key === 'innerwidth') && val) {
      const num = parseInt(val, 10);
      if (!isNaN(num) && num > 0) result.width = num;
    } else if ((key === 'height' || key === 'innerheight') && val) {
      const num = parseInt(val, 10);
      if (!isNaN(num) && num > 0) result.height = num;
    }
  }
  return result;
}

export function isAuthUrl(urlStr: string): boolean {
  return isProtectedAuthUrl(urlStr);
}

export { isGoogleAuthUrl } from '../security/protected_auth';

export function isPopupRequest(details: {
  url: string;
  frameName?: string;
  features?: string;
  disposition?: string;
}): boolean {
  // 1. Explicit window features (ex: width=500, height=600, popup=1, menubar=no, etc.)
  // Definido exclusivamente por window.open(url, name, features)
  if (details.features && details.features.trim().length > 0) {
    return true;
  }

  // 2. Nome de janela/frame personalizado (não alvos padrão como _blank, _self, _top, _parent)
  // Ex: window.open(url, 'google_oauth') ou window.open(url, 'auth_popup')
  if (
    details.frameName &&
    !['_blank', '_self', '_top', '_parent', ''].includes(details.frameName.toLowerCase())
  ) {
    return true;
  }

  // 3. URLs conhecidas de autenticação / OAuth
  if (isAuthUrl(details.url)) {
    return true;
  }

  // 4. Se disposition é 'new-window' e não é um link _blank simples sem features
  if (details.disposition === 'new-window' && details.frameName !== '_blank') {
    return true;
  }

  return false;
}

export const IMMUNIZE_WINDOW_SCRIPT = `
  try {
    const noop = () => {};
    window.resizeTo = noop;
    window.resizeBy = noop;
    window.moveTo = noop;
    window.moveBy = noop;
    Object.defineProperties(window, {
      resizeTo: { value: noop, writable: false, configurable: false },
      resizeBy: { value: noop, writable: false, configurable: false },
      moveTo: { value: noop, writable: false, configurable: false },
      moveBy: { value: noop, writable: false, configurable: false },
    });
    if (typeof Element !== 'undefined' && Element.prototype) {
      Element.prototype.requestFullscreen = () => Promise.reject(new Error('Fullscreen disabled'));
      Element.prototype.webkitRequestFullscreen = noop;
      Element.prototype.mozRequestFullScreen = noop;
      Element.prototype.msRequestFullscreen = noop;
    }
    if (typeof document !== 'undefined') {
      document.exitFullscreen = () => Promise.resolve();
      document.webkitExitFullscreen = noop;
    }
  } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
`;

export function immunizeWebContents(webContents: any, initialUrl?: string, ownerWindow?: BrowserWindow): void {
  if (!webContents || typeof webContents.on !== 'function') return;

  let protectedNavigation = isProtectedAuthUrl(initialUrl);

  try {
    webContents.on('enter-html-full-screen', (event: any) => {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      try {
        const win = ownerWindow ?? getMainWindow();
        if (win && !win.isDestroyed()) {
          win.setFullScreen(false);
        }
      } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
    });
  } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }

  const inject = () => {
    try {
      const currentUrl = typeof webContents.getURL === 'function' ? webContents.getURL() : undefined;
      if (protectedNavigation || isProtectedAuthUrl(currentUrl)) return;
      if (!webContents.isDestroyed?.() && typeof webContents.executeJavaScript === 'function') {
        webContents.executeJavaScript(IMMUNIZE_WINDOW_SCRIPT).catch(() => {});
      }
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  };

  try {
    webContents.on('did-start-navigation', (_event: unknown, url: string, _isInPlace: boolean, isMainFrame: boolean) => {
      if (isMainFrame !== false) protectedNavigation = isProtectedAuthUrl(url);
    });
    webContents.on('dom-ready', inject);
  } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }

  inject();
}

export interface CreateTabOptions {
  id?: string;
  openerTabId?: string;
  activation?: TabActivationMode;
  targetWindowId?: string;
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
}

/**
 * Opens a URL from a web-content initiated action (context menu, link
 * preview, or a future page affordance).  Keeping this operation here makes
 * foreground/background semantics identical to `window.open` and omnibox
 * creation, including preserving the current CDP target for background tabs.
 */
export function openTabFromWebContents(
  url: string,
  sourceWebContents: any,
  activation: TabActivationMode = 'foreground',
): string | null {
  let sourceTab: BrowserTab | undefined;
  for (const candidate of browserTabs.values()) {
    if (candidate.view?.webContents === sourceWebContents) {
      sourceTab = candidate;
      break;
    }
  }

  const previousActiveTabId = getActiveTabId();
  const sourceContext = sourceTab?.view?.webContents
    ? windowContextRegistry.getContextForSender(sourceTab.view.webContents)
    : getMainWindow()
      ? windowContextRegistry.getContextForWindow(getMainWindow()!)
      : undefined;
  if (!sourceContext) return null;
  const tabId = createTab(url, sourceContext, {
    openerTabId: sourceTab?.id,
    activation,
    targetWindowId: sourceTab?.windowId,
  });
  if (!tabId) return null;

  if (activation === 'foreground') {
    if (!switchToTab(tabId)) return null;
  } else if (previousActiveTabId && previousActiveTabId !== tabId) {
    // `createTab` only registers the view.  Explicitly restoring the previous
    // selection guarantees that a background command never retargets CDP.
    switchToTab(previousActiveTabId);
  }
  return tabId;
}

/**
 * Routes an in-page navigation through the same validated tab facade used by
 * the omnibox and navigation IPC.  Context-menu callers only have a
 * WebContents reference; resolving it back to the runtime owner prevents a
 * page from bypassing tab ownership, URL sanitization, and navigation
 * bookkeeping with a raw `loadURL` call.
 */
export async function navigateTabFromWebContents(
  url: string,
  sourceWebContents: any,
): Promise<boolean> {
  const sourceTab = [...browserTabs.values()].find(
    (candidate) => candidate.view?.webContents === sourceWebContents,
  );
  if (!sourceTab) return false;
  const result = await navigateTab(sourceTab.id, url);
  return result.success;
}

export function createTab(
  url: string = 'oyvyo://newtab',
  profileContext?: ProfileContext,
  options: CreateTabOptions = {},
): string {
  const targetUrl = getNavigableUrl(resolveOmniboxInput(url));
  if (!targetUrl) {
    console.warn('[Tab] Refusing to create a tab with an invalid navigation target.');
    return '';
  }
  url = targetUrl;

  const mainWindow = getMainWindow();
  const targetWindow = options.targetWindowId
    ? tabsRuntime.getWindowById?.(options.targetWindowId) ?? (options.targetWindowId === getTabWindowId(mainWindow) ? mainWindow : null)
    : mainWindow;
  if (!targetWindow || targetWindow.isDestroyed()) {
    // eslint-disable-next-line no-console
    console.log('[Tab] Target window is unavailable');
    return '';
  }

  const context = profileContext ?? windowContextRegistry.getContextForWindow(targetWindow);
  const targetContext = windowContextRegistry.getContextForWindow(targetWindow);
  if (profileContext && targetContext && (profileContext.id !== targetContext.id || profileContext.partition !== targetContext.partition)) {
    console.warn('[Tab] Refusing to create a tab across profile/partition ownership boundaries.');
    return '';
  }
  const partition = context?.partition;
  const windowId = getTabWindowId(targetWindow);
  ensureTabDomainWindow(targetWindow);
  if (options.openerTabId) {
    const opener = browserTabs.get(options.openerTabId);
    // The target window/context was already resolved from the trusted window
    // registry above.  The opener only needs to belong to that window; using
    // renderer-supplied profile fields here would make the legacy single-
    // window wrapper depend on optional metadata that older callers omit.
    if (!opener || opener.windowId !== windowId) {
      console.warn('[Tab] Refusing an opener outside the target window/profile context.');
      return '';
    }
  }
  if (options.groupId) {
    const group = tabDomain.getGroup(options.groupId);
    if (!group || group.windowId !== windowId || Boolean(options.pinned)) {
      console.warn('[Tab] Refusing an invalid tab group assignment.');
      return '';
    }
  }
  // Named partitions must pass through the main-process session registry so
  // permission, cookie, and download handlers are installed before the first
  // WebContents is created. Falling back to session.fromPartition here would
  // silently create an ungoverned profile when runtime wiring is incomplete.
  if (partition && !tabsRuntime.getBrowserSession) {
    throw new Error('A registered browser-session factory is required for named partitions.');
  }
  const browserSession = tabsRuntime.getBrowserSession
    ? tabsRuntime.getBrowserSession(partition)
    : session.defaultSession;
  // Every tab inherits the same Oyvyo identity, including sign-in pages.
  internalPageRegistry.initializeProtocolHandler(browserSession);

  const requestedId = typeof options.id === 'string' && /^[A-Za-z0-9_-]{3,128}$/.test(options.id) ? options.id : undefined;
  const tabId = requestedId && !browserTabs.has(requestedId)
    ? requestedId
    : `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  const view = new WebContentsView(
    createSecureWebContentsViewOptions('browser_tab', {
      webPreferences: {
        ...(partition ? { partition } : {}),
        preload: path.resolve(__dirname, '../newtab/newtab_preload.js'),
      },
    })
  );
  if (options.muted && typeof (view.webContents as any).setAudioMuted === 'function') {
    (view.webContents as any).setAudioMuted(true);
  }

  if (context) {
    windowContextRegistry.bindWebContents(view.webContents, context);
  }

  const popups = new Set<BrowserWindow>();

  const tab: BrowserTab = {
    id: tabId,
    view,
    windowId,
    profileId: context?.id,
    partition,
    openerTabId: options.openerTabId,
    url,
    title: t('tab.new', undefined, settingsCache.language as any),
    isLoading: false,
    isPinned: Boolean(options.pinned),
    groupId: options.groupId,
    muted: Boolean(options.muted),
    audible: false,
    documentGeneration: 0,
    mediaRevision: 0,
    lastAccessed: Date.now(),
    messages: [],
    popups,
  };

  bindTabChat(tab, options.groupId);
  updateTabSnapshot(tab);
  browserTabs.set(tabId, tab);
  syncTabDomain(tab);
  tabInteractions.set(tabId, { sequence: 0, lastAt: 0, origin: 'unknown', agentActionDepth: 0 });
  tabWindowInput.set(tab, ensureWindowInput(targetWindow));
  const inputContents = view.webContents;
  const inputSourceId = inputContents.id;
  tabInputSourceId.set(tab, inputSourceId);
  targetWindow.contentView.addChildView(view);
  tabsRuntime.getPageToolsDispatcher?.().attachTabEventListeners(tab, context?.id || 'default');

  const openGoogleAuthInTab = (details: { url: string }) => {
    const newTabId = createTab(details.url, context, {
      openerTabId: tabId,
      activation: 'foreground',
      targetWindowId: windowId,
    });
    if (newTabId) switchToTab(newTabId);
    return { action: 'deny' as const };
  };

  // Helper para registrar e gerenciar popups filhos
  const registerChildPopup = (childWindow: BrowserWindow, initialUrl?: string) => {
    popups.add(childWindow);
    if (context) {
      windowContextRegistry.bindWebContents(childWindow.webContents, context);
    }
    immunizeWebContents(childWindow.webContents, initialUrl, targetWindow);
    childWindow.once('closed', () => {
      popups.delete(childWindow);
    });

    const rerouteGoogleAuthNavigation = (event: any, url: string) => {
      if (!isGoogleAuthUrl(url)) return;
      event?.preventDefault?.();
      openGoogleAuthInTab({ url });
      if (!childWindow.isDestroyed()) childWindow.close();
    };
    if (typeof childWindow.webContents.on === 'function') {
      childWindow.webContents.on('will-navigate', rerouteGoogleAuthNavigation);
      childWindow.webContents.on('will-redirect', rerouteGoogleAuthNavigation);
    }

    childWindow.webContents.setWindowOpenHandler((childDetails) => {
      if (isGoogleAuthUrl(childDetails.url)) {
        console.log('[Tab] Opening nested Google authentication in a full browser tab:', sanitizeUrlForLog(childDetails.url, { privateContext: partition?.startsWith('private:') }));
        return openGoogleAuthInTab(childDetails);
      }
      if (isPopupRequest(childDetails)) {
        const parsed = parseWindowFeatures(childDetails.features);
        return {
          action: 'allow',
          overrideBrowserWindowOptions: createSecureBrowserWindowOptions('browser_popup', {
            width: parsed.width || 600,
            height: parsed.height || 700,
            autoHideMenuBar: true,
            webPreferences: partition ? { partition } : {},
          }),
        };
      }
      const activation = getTabPreferences(tab.profileId).openLinksInBackground ? 'background' : 'foreground';
      const previous = getActiveTabId();
      const newTabId = createTab(childDetails.url, context, {
        openerTabId: tabId,
        activation,
        targetWindowId: windowId,
      });
      if (newTabId && activation === 'foreground') {
        switchToTab(newTabId);
      } else if (newTabId && previous) {
        switchToTab(previous);
      }
      return { action: 'deny' };
    });
  };

  // Intercept window.open and links with target="_blank"
  view.webContents.setWindowOpenHandler((details) => {
    if (isGoogleAuthUrl(details.url)) {
      // Google explicitly disallows OAuth in embedded/popup user agents.  A
      // normal tab keeps the verified origin and security indicator visible
      // while retaining the profile partition's cookies.
      console.log('[Tab] Opening Google authentication in a full browser tab:', sanitizeUrlForLog(details.url, { privateContext: partition?.startsWith('private:') }));
      return openGoogleAuthInTab(details);
    }
    if (isPopupRequest(details)) {
      // eslint-disable-next-line no-console
      console.log('[Tab] Allowing popup window for:', sanitizeUrlForLog(details.url, { privateContext: partition?.startsWith('private:') }));
      const parsed = parseWindowFeatures(details.features);
      return {
        action: 'allow',
        overrideBrowserWindowOptions: createSecureBrowserWindowOptions('browser_popup', {
          width: parsed.width || 600,
          height: parsed.height || 700,
          autoHideMenuBar: true,
          webPreferences: partition ? { partition } : {},
        }),
      };
    }

    // eslint-disable-next-line no-console
    console.log('[Tab] Intercepted new window request (opening as tab):', sanitizeUrlForLog(details.url, { privateContext: partition?.startsWith('private:') }));
    const activation = getTabPreferences(tab.profileId).openLinksInBackground ? 'background' : 'foreground';
    const previous = getActiveTabId();
    const newTabId = createTab(details.url, context, {
      openerTabId: tabId,
      activation,
      targetWindowId: windowId,
    });
    if (newTabId && activation === 'foreground') {
      switchToTab(newTabId);
    } else if (newTabId && previous) {
      switchToTab(previous);
    }
    return { action: 'deny' };
  });

  view.webContents.on('did-create-window', (childWindow, createDetails) => {
    // eslint-disable-next-line no-console
    console.log('[Tab] Child popup window created for URL:', sanitizeUrlForLog((createDetails as any)?.url, { privateContext: partition?.startsWith('private:') }));
    registerChildPopup(childWindow, (createDetails as any)?.url);
  });

  // Ensure newly created tab immediately respects the current canvas bounds or fallback
  const th = getToolbarHeight(windowId);
  const initialCanvasBounds = canvasBoundsByWindow.get(windowId);
  const initialBounds = initialCanvasBounds && initialCanvasBounds.width > 0 && initialCanvasBounds.height > 0
    ? {
        x: Math.max(0, Math.round(initialCanvasBounds.x)),
        y: Math.max(0, Math.round(initialCanvasBounds.y)),
        width: Math.max(0, Math.round(initialCanvasBounds.width)),
        height: Math.max(0, Math.round(initialCanvasBounds.height)),
      }
    : {
        x: 0,
        y: th,
        width: 0,
        height: 0,
      };
  view.setBounds(initialBounds);

  const navigationDiagnostics = process.env.OYVYO_BROWSER_NAV_DIAGNOSTICS === '1';
  let mainFrameNavigationStartedAt: number | undefined;
  let loadingStartedAt: number | undefined;
  const navigationTarget = (value: string): string => {
    try {
      const parsed = new URL(value);
      return parsed.host || parsed.protocol;
    } catch {
      return 'invalid-url';
    }
  };

  // Listen for loading events
  view.webContents.on('did-start-loading', () => {
    loadingStartedAt = performance.now();
    tab.isLoading = true;
    tab.rendererState = undefined;
    syncTabDomain(tab);
    updateTabSnapshot(tab);
    const win = targetWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: true });
    }
  });

  // Listen for navigation start
  view.webContents.on('did-start-navigation', (_event, navUrl, _isInPlace, isMainFrame) => {
    if (isMainFrame !== false) {
      mainFrameNavigationStartedAt = performance.now();
      if (navigationDiagnostics) {
        console.info('[NavigationDiagnostics] started', { tabId, target: navigationTarget(navUrl) });
      }
      clearAgentPointerInput(view.webContents);
      recordTabInteraction(tabId, 'unknown');
      const media = tabDomain.markNavigation(tabId);
      if (media.success) {
        tab.documentGeneration = media.value?.documentGeneration;
        tab.mediaRevision = media.value?.revision;
        tab.audible = false;
      }
      tab.pendingUrl = navUrl;
      tab.isLoading = true;
      updateTabSnapshot(tab);
      syncTabDomain(tab);
      if (getActiveTabIdForWindow(windowId) === tabId) {
        notifyNavigationState(tabId);
      }
      if (isProtectedAuthUrl(navUrl)) {
        const bm = tabsRuntime.getBrowserManager?.();
        void bm?.detachFromTab?.(tabId);
      }
    }
  });

  view.webContents.on('did-redirect-navigation', (_event, redirectUrl, _isInPlace, isMainFrame) => {
    if (isMainFrame === false) return;
    tab.pendingUrl = redirectUrl;
    tab.isLoading = true;
    updateTabSnapshot(tab);
    if (navigationDiagnostics) {
      console.info('[NavigationDiagnostics] redirected', { tabId, target: navigationTarget(redirectUrl) });
    }
    if (getActiveTabIdForWindow(windowId) === tabId) notifyNavigationState(tabId);
  });

  // Intercept keyboard shortcuts even when focus is inside the web content
  view.webContents.on('before-input-event', (event, input) => {
    const browserShortcut = handleTabKeyboardShortcut(input, tab.windowId);
    if (browserShortcut) {
      event.preventDefault();
      return;
    }
    if (tabWindowInput.get(tab)?.key(inputSourceId, input) === 'activity') recordTabInteraction(tabId, 'human', true);
  });
  view.webContents.on('before-mouse-event', (_event, input) => {
    const tracked = tabInteractions.get(tabId);
    if (!consumeAgentPointerInput(inputContents, input)) {
      if (tabWindowInput.get(tab)?.mouse(inputSourceId, input) === 'activity') {
        const uncertain = (tracked?.agentActionDepth ?? 0) > 0 || hasAgentPointerInput(inputContents);
        recordTabInteraction(tabId, uncertain ? 'unknown' : 'human', true);
      }
    }
    if (input.type === 'mouseDown') {
      if (!targetWindow.isDestroyed()) targetWindow.webContents.send('browser:close-command-bar');
    }
  });

  view.webContents.on('blur', () => {
    // Moving focus within this window does not release a physical key/button.
    // Its matching release may arrive in the chrome or a different page view.
    if (tabWindowInput.get(tab)?.ownsInput(inputSourceId)) recordTabInteraction(tabId, 'unknown', true);
  });

  // Electron may dispatch this after close({ waitForBeforeUnload:true }) returns.
  view.webContents.on('will-prevent-unload', (event: any) => {
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Tab] will-prevent-unload event', { tabId });
    }
    const explicitConfirmation = tab.beforeUnloadAllowOnce;
    tab.beforeUnloadAllowOnce = false;
    if (explicitConfirmation) {
      // The user already confirmed in the app's close flow. Ignore the page's
      // second veto so Chromium can complete this close attempt.
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      tab.beforeUnloadPending = false;
      tab.beforeUnloadPromptPending = false;
      beforeUnloadCoordinator.clear(tabId);
      return;
    }
    const ownerAlive = targetWindow && !targetWindow.isDestroyed();
    if (ownerAlive) {
      if (typeof targetWindow!.isVisible === 'function' && !targetWindow!.isVisible()) {
        targetWindow!.show();
      }
      // BrowserWindow.focus() alone does not activate a background macOS app.
      // The native decision must be visible and actionable before we can honor
      // the page's beforeunload veto.
      app.focus({ steal: true });
      if (typeof targetWindow!.focus === 'function') targetWindow!.focus();
    }
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Tab] beforeunload prompt owner', {
        ownerAlive: Boolean(ownerAlive),
        ownerVisible: ownerAlive && typeof targetWindow!.isVisible === 'function' ? targetWindow!.isVisible() : undefined,
        ownerFocused: ownerAlive && typeof targetWindow!.isFocused === 'function' ? targetWindow!.isFocused() : undefined,
      });
    }
    if (tab.beforeUnloadPromptPending) return;
    tab.beforeUnloadPromptPending = true;
    const settleStay = () => {
      tab.beforeUnloadPromptPending = false;
      tab.beforeUnloadPending = true;
      beforeUnloadCoordinator.markPending(tabId);
      // A WebContentsView can report the page veto after close() has returned.
      // Resolve the coordinated request so batch/window close preserves this
      // live tab instead of issuing a second, non-vetoable close.
      if (tab.closing) {
        pendingCloseFinalizers.delete(tabId);
        tab.closing = false;
        tab.beforeUnloadAllowOnce = false;
        resolveCloseWaiters(tabId, false);
      }
    };
    const promptOptions = {
      type: 'warning' as const,
      // Keep the primary and Escape actions on distinct buttons. Electron's
      // cross-platform beforeunload example uses this ordering: leave is the
      // default action, while Escape maps to the safe stay choice.
      buttons: ['Fechar aba', 'Ficar na página'],
      defaultId: 0,
      cancelId: 1,
      title: 'A página tem alterações pendentes',
      message: 'Esta página pediu confirmação antes de fechar.',
      detail: 'Se fechar agora, alterações não salvas podem ser perdidas.',
    };
    if (!ownerAlive) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      tab.beforeUnloadPromptPending = false;
      tab.beforeUnloadPending = false;
      beforeUnloadCoordinator.clear(tabId);
      return;
    }

    const smokeChoice = smokeBeforeUnloadChoices[smokeBeforeUnloadChoiceIndex++];
    let response: number;
    // This synchronous native modal blocks Electron's event loop. A queued close
    // timeout must not win over the subsequent destroyed event merely because
    // the user spent time deciding. Task/permission deadlines remain independent.
    const decisionStartedAt = performance.now();
    for (const waiter of pendingCloseWaiters.get(tabId) ?? []) waiter.pauseForNativeDecision();
    for (const observer of nativeCloseDecisionObservers.get(view.webContents) ?? []) observer.start();
    try {
      if (smokeChoice === 'close' || smokeChoice === 'stay') {
        if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[Tab] beforeunload smoke choice', { tabId, choice: smokeChoice });
        response = smokeChoice === 'close' ? 0 : 1;
      } else {
        response = dialog.showMessageBoxSync(targetWindow!, promptOptions);
      }
    } catch {
      // An unavailable decision cannot grant close or leave a live page closing.
      settleStay();
      console.warn('[Tab] Native close decision unavailable; page preserved.');
      return;
    } finally {
      tab.beforeUnloadPromptPending = false;
      for (const waiter of pendingCloseWaiters.get(tabId) ?? []) waiter.resumeAfterNativeDecision();
      for (const observer of nativeCloseDecisionObservers.get(view.webContents) ?? []) observer.finish();
    }
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Tab] beforeunload decision', { tabId, leave: response === 0, response, explicitConfirmation: false, decisionDurationMs: Math.round(performance.now()-decisionStartedAt) });
    }
    if (response === 0) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      tab.beforeUnloadPending = false;
      beforeUnloadCoordinator.clear(tabId);
    } else {
      settleStay();
    }
  });

  // Impedir terminantemente que scripts da página web redimensionem ou maximizem a janela do navegador
  immunizeWebContents(view.webContents, url, targetWindow);

  view.webContents.on('did-stop-loading', () => {
    if (navigationDiagnostics && loadingStartedAt !== undefined) {
      console.info('[NavigationDiagnostics] stopped', {
        tabId,
        durationMs: Math.round(performance.now() - loadingStartedAt),
      });
    }
    loadingStartedAt = undefined;
    tab.isLoading = false;
    syncTabDomain(tab);
    updateTabSnapshot(tab);
    const win = targetWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
    if (getActiveTabIdForWindow(windowId) === tabId) {
      notifyNavigationState(tabId);
    }
    if (typeof view.webContents.capturePage === 'function' && !view.webContents.isDestroyed()) {
      view.webContents
        .capturePage()
        .then((image) => {
          if (image && typeof image.isEmpty === 'function' && !image.isEmpty()) {
            tab.previewDataUrl = image.toDataURL();
            if (isOverlayActive(windowId) && getActiveTabIdForWindow(windowId) === tabId && win && !win.isDestroyed()) {
              win.webContents.send('tab-preview-updated', {
                tabId,
                dataUrl: tab.previewDataUrl,
              });
            }
          }
        })
        .catch(() => {});
    }
  });

  view.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (navigationDiagnostics) {
      console.warn('[NavigationDiagnostics] failed', {
        tabId,
        target: navigationTarget(validatedURL || tab.pendingUrl || tab.url),
        isMainFrame: isMainFrame !== false,
        errorCode,
        error: /^[A-Z0-9_]+$/.test(String(errorDescription || '')) ? String(errorDescription) : 'other',
        durationMs: mainFrameNavigationStartedAt === undefined
          ? undefined
          : Math.round(performance.now() - mainFrameNavigationStartedAt),
      });
    }
    tab.isLoading = false;
    if (isMainFrame !== false) {
      mainFrameNavigationStartedAt = undefined;
      tab.errorCategory = categorizeErrorCode(errorCode, errorDescription);
      tab.attemptedUrl = validatedURL || tab.url;
      updateTabSnapshot(tab);
      syncTabDomain(tab);
    }
    const win = targetWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
    if (getActiveTabIdForWindow(windowId) === tabId) {
      notifyNavigationState(tabId);
    }
  });

  view.webContents.on('render-process-gone', (_event, details) => {
    tabWindowInput.get(tab)?.retire(inputSourceId);
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Tab] render-process-gone event', { tabId, reason: details?.reason, exitCode: details?.exitCode });
    }
    if (!browserTabs.has(tabId)) return;
    tab.rendererState = 'crashed';
    tab.isLoading = false;
    const owner = targetWindow;
    if (owner && !owner.isDestroyed()) {
      owner.webContents.send('tab-operation-error', {
        code: 'RENDERER_GONE',
        tabId,
        message: 'O conteúdo desta aba parou de responder. Recarregue ou feche a aba.',
        reason: details?.reason,
      });
    }
    notifyTabsList();
  });
  view.webContents.on('unresponsive', () => {
    if (!browserTabs.has(tabId) || tab.rendererState === 'crashed') return;
    tab.rendererState = 'unresponsive';
    notifyTabsList();
  });
  view.webContents.on('responsive', () => {
    if (tab.rendererState !== 'unresponsive') return;
    tab.rendererState = undefined;
    notifyTabsList();
  });

  view.webContents.on('destroyed', () => {
    tabWindowInput.get(tab)?.retire(inputSourceId);
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[Tab] WebContents destroyed', { tabId });
    if (!browserTabs.has(tabId)) return;
    if (tab.closing) {
      const finalize = pendingCloseFinalizers.get(tabId);
      if (finalize) {
        pendingCloseFinalizers.delete(tabId);
        finalize();
      }
      return;
    }
    const windowId = tab.windowId ?? getTabWindowId();
    const wasActive = getActiveTabIdForWindow(windowId) === tabId;
    void tabCdpCoordinator.detach(tabsRuntime.getBrowserManager?.(), tabId).catch(() => {});
    const domainResult = tabDomain.removeTab(tabId, true);
    releaseTabAttachments(tab);
    browserTabs.delete(tabId);
    tabInteractions.delete(tabId);
    if (wasActive && activeTabId === tabId) activeTabId = null;
    const survivor = tabDomain.getWindow(windowId)?.activeTabId;
    if (wasActive && survivor && browserTabs.has(survivor)) switchToTab(survivor);
    if (!targetWindow.isDestroyed()) {
      targetWindow.webContents.send('tab-operation-error', {
        code: 'TARGET_DESTROYED',
        tabId,
        message: 'O destino da aba foi destruído; selecione outra aba para reconectar o agente.',
        snapshot: getTabDomainSnapshot(tab.profileId, tab.partition),
        reconciled: domainResult.success,
      });
    }
    notifyTabsList();
    notifySessionChanged();
  });

  view.webContents.on('certificate-error', (_event, certUrl, error) => {
    try {
      const parsed = new URL(certUrl);
      tab.certError = {
        errorCode: -200,
        errorDescription: error,
        url: certUrl,
        host: parsed.host,
      };
      updateTabSnapshot(tab);
      if (getActiveTabIdForWindow(windowId) === tabId) {
        notifyNavigationState(tabId);
      }
    } catch {
      // ignore
    }
  });

  // Listen for navigation events
  view.webContents.on('did-navigate', (_event, url, httpResponseCode) => {
    if (navigationDiagnostics) {
      console.info('[NavigationDiagnostics] committed', {
        tabId,
        target: navigationTarget(url),
        httpResponseCode,
        durationMs: mainFrameNavigationStartedAt === undefined
          ? undefined
          : Math.round(performance.now() - mainFrameNavigationStartedAt),
      });
    }
    mainFrameNavigationStartedAt = undefined;
    tab.documentResponseStatus = httpResponseCode;
    tab.url = url;
    tab.pendingUrl = undefined;
    tab.attemptedUrl = undefined;
    tab.errorCategory = undefined;
    tab.certError = undefined;
    updateTabSnapshot(tab);
    syncTabDomain(tab);

    if (isProtectedAuthUrl(url)) {
      const bm = tabsRuntime.getBrowserManager?.();
      void bm?.detachFromTab?.(tabId);
    }
    const win = targetWindow;
    if (win && getActiveTabIdForWindow(windowId) === tabId) {
      win.webContents.send('tab-updated', {
        id: tabId,
        url,
        title: tab.title,
        favicon: tab.favicon,
        isPinned: Boolean(tab.isPinned),
        groupId: tab.groupId,
        snapshot: tab.snapshot,
      });
      notifyNavigationState(tabId);
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs && context) {
      hs.handleNavigation({
        context,
        url,
        isMainFrame: true,
        title: tab.title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to record history navigation:', safeErrorNameForLog(err));
      });
    }
    notifySessionChanged();
  });

  view.webContents.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    tab.pendingUrl = undefined;
    updateTabSnapshot(tab);
    syncTabDomain(tab);

    if (isProtectedAuthUrl(url)) {
      const bm = tabsRuntime.getBrowserManager?.();
      void bm?.detachFromTab?.(tabId);
    }
    const win = targetWindow;
    if (win && getActiveTabIdForWindow(windowId) === tabId) {
      win.webContents.send('tab-updated', {
        id: tabId,
        url,
        title: tab.title,
        favicon: tab.favicon,
        isPinned: Boolean(tab.isPinned),
        groupId: tab.groupId,
        snapshot: tab.snapshot,
      });
      notifyNavigationState(tabId);
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs && context) {
      hs.handleNavigation({
        context,
        url,
        isMainFrame: true,
        title: tab.title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to record history in-page navigation:', safeErrorNameForLog(err));
      });
    }
    notifySessionChanged();
  });

  // Listen for title updates
  view.webContents.on('page-title-updated', (_event, title) => {
    tab.title = title;
    updateTabSnapshot(tab);
    syncTabDomain(tab);
    const win = targetWindow;
    if (win) {
      win.webContents.send('tab-updated', {
        id: tabId,
        url: tab.url,
        title,
        favicon: tab.favicon,
        isPinned: Boolean(tab.isPinned),
        groupId: tab.groupId,
        snapshot: tab.snapshot,
      });
      // Keep every projection (including pin/group metadata) canonical.
      notifyTabsList();
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs && context) {
      hs.handleTitleUpdate({
        context,
        url: tab.url,
        title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to update history title:', safeErrorNameForLog(err));
      });
    }
    notifySessionChanged();
  });

  // Listen for favicon updates
  view.webContents.on('page-favicon-updated', (_event, favicons) => {
    if (favicons && favicons.length > 0) {
      tab.favicon = favicons[0];
      updateTabSnapshot(tab);
      syncTabDomain(tab);
      const win = targetWindow;
      if (win && !win.isDestroyed()) {
        win.webContents.send('tab-updated', {
          id: tabId,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
          isPinned: Boolean(tab.isPinned),
          groupId: tab.groupId,
          snapshot: tab.snapshot,
        });
        notifyTabsList();
      }
    }
  });

  const publishMediaState = () => {
    const win = targetWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-media-state', {
        tabId: tab.id,
        documentGeneration: tab.documentGeneration ?? 0,
        revision: tab.mediaRevision ?? 0,
        audible: Boolean(tab.audible),
        muted: Boolean(tab.muted),
      });
    }
    notifyTabsList();
  };

  const applyNativeMediaEvent = (audible: boolean, revision?: number) => {
    const currentDocumentGeneration = tab.documentGeneration ?? 0;
    const currentRevision = Math.max((tab.mediaRevision ?? 0) + 1, revision ?? 0);
    const result = tabDomain.applyMediaEvent(tab.id, {
      documentGeneration: currentDocumentGeneration,
      revision: currentRevision,
      audible,
    });
    if (result.success && result.value) {
      tab.audible = result.value.audible;
      tab.mediaRevision = result.value.revision;
      publishMediaState();
    }
  };

  // Chromium emits these events for background media. They are deliberately
  // reduced to the read-only MediaState contract owned by TabDomain.
  const mediaWebContents = view.webContents as any;
  mediaWebContents.on('media-started-playing', () => applyNativeMediaEvent(true));
  mediaWebContents.on('media-paused', () => applyNativeMediaEvent(false));
  mediaWebContents.on('media-stopped-playing', () => applyNativeMediaEvent(false));
  mediaWebContents.on('audio-muted', (_event: unknown, muted: boolean) => {
    if (tab.pendingNativeMute === Boolean(muted)) {
      tab.pendingNativeMute = undefined;
      tab.muted = Boolean(muted);
      publishMediaState();
      return;
    }
    tab.muted = Boolean(muted);
    const result = tabDomain.setMuted(tab.id, tab.muted);
    if (result.success) {
      tab.mediaRevision = result.value?.revision ?? tab.mediaRevision;
      syncTabDomain(tab);
      publishMediaState();
    }
  });

  // Load URL
  view.webContents.loadURL(url).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[Tab] Failed to load URL:', safeErrorNameForLog(err));
  });

  // eslint-disable-next-line no-console
  console.log('[Tab] Created:', tabId);

  notifySessionChanged();
  return tabId;

}

const taskClosePermitKey: unique symbol = Symbol('task-tab-close');
interface TaskClosePermit { scope: BrowserToolScope; targetId: string; used: boolean; signal?: AbortSignal; terminalCurrent?: () => boolean }
const taskClosePermits = new WeakMap<object, TaskClosePermit>();
const usedTaskCloseReceipts = new WeakMap<object, Set<string>>();

export interface TabMutationOptions {
  [taskClosePermitKey]?: object;
  includePinned?: boolean;
  expectedRevision?: number;
  applyLastTabPolicy?: boolean;
  confirmSensitive?: boolean;
  confirmBeforeUnload?: boolean;
  forceCloseForClosedOwner?: boolean;
  /** The caller has awaited debugger detachment before disposing an orphaned tab. */
  skipCdpDetach?: boolean;
}

export interface BatchCloseResult {
  success: boolean;
  closed: string[];
  skipped: string[];
  cancelled?: string[];
  error?: string;
}

function rejectMutationWhileAgentBusy(tabId: string, operation: string): boolean {
  if (!tabsRuntime.isBusy()) return false;
  sendTabOperationError(tabId, {
    code: 'AGENT_BUSY',
    message: `A operação ${operation} foi bloqueada enquanto o agente está executando uma tarefa.`,
  });
  return true;
}

function applyLastTabPolicy(windowId: string, mainWindow: BrowserWindow | null): void {
  const window = tabDomain.getWindow(windowId);
  if (window?.orderedTabIds.length) return;
  const policy = window?.closingPolicy ?? getTabPreferences(window?.profileId).lastTabPolicy;
  if (policy === 'close-window') {
    const target = tabsRuntime.getWindowById?.(windowId) ?? mainWindow;
    try { target?.close(); } catch { /* best effort */ }
    return;
  }

  // A new tab is created only after the domain has observed an empty
  // collection, so the replacement cannot race the selection of a survivor.
  const replacement = createTab('oyvyo://newtab', undefined, {
    activation: 'foreground',
    targetWindowId: windowId,
  });
  if (replacement) switchToTab(replacement);
}

export function setTabPendingSensitiveAction(tabId: string, action: BrowserTab['pendingSensitiveAction']): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  tab.pendingSensitiveAction = action;
  notifyTabsList();
  return true;
}

export function clearTabPendingSensitiveAction(tabId: string): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  tab.pendingSensitiveAction = undefined;
  notifyTabsList();
  return true;
}

export function setTabPinned(tabId: string, pinned: boolean, expectedRevision?: number): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  if (pinned && tab.groupId && rejectMutationWhileAgentBusy(tabId, 'desagrupar a aba ao fixar')) return false;
  const result = tabDomain.setPinned(tabId, pinned, expectedRevision);
  if (!result.success) return false;
  if (pinned && tab.groupId) bindTabChat(tab);
  tab.isPinned = pinned;
  syncTabDomain(tab);
  notifyTabsList();
  notifySessionChanged();
  return true;
}

export function setTabMuted(tabId: string, muted: boolean, expectedRevision?: number): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  const previousMedia = tabDomain.getTab(tabId);
  const previousWindow = tab.windowId ? tabDomain.getWindow(tab.windowId) : undefined;
  const result = tabDomain.setMuted(tabId, muted, expectedRevision);
  if (!result.success) return false;
  tab.muted = muted;
  tab.mediaRevision = result.value?.revision ?? tab.mediaRevision;
  tab.pendingNativeMute = muted;
  try {
    const wc = tab.view?.webContents as any;
    if (!wc || wc.isDestroyed?.() || typeof wc.setAudioMuted !== 'function') {
      throw new Error('MUTE_UNAVAILABLE');
    }
    wc.setAudioMuted(muted);
  } catch (error) {
    console.warn('[Tabs] Failed to apply mute to WebContentsView:', safeErrorNameForLog(error));
    // Keep the domain and runtime in lockstep if Chromium rejects the native
    // operation.  A later retry can then use the same expected revision.
    if (previousMedia) {
      tabDomain.restoreMediaState(tabId, {
        documentGeneration: previousMedia.documentGeneration,
        revision: previousMedia.mediaRevision,
        audible: previousMedia.audible,
        muted: previousMedia.muted,
      }, previousWindow?.revision);
      tab.muted = previousMedia.muted;
      tab.audible = previousMedia.audible;
      tab.documentGeneration = previousMedia.documentGeneration;
      tab.mediaRevision = previousMedia.mediaRevision;
    }
    tab.pendingNativeMute = undefined;
    return false;
  }
  notifyTabsList();
  const win = getWindowRefForTab(tabId);
  win?.webContents.send('tab-media-state', {
    tabId,
    documentGeneration: tab.documentGeneration ?? 0,
    revision: tab.mediaRevision ?? 0,
    audible: Boolean(tab.audible),
    muted: Boolean(tab.muted),
  });
  notifySessionChanged();
  return true;
}

export function duplicateTab(tabId: string, activation: TabActivationMode = 'foreground', confirmSensitive = false): string | null {
  if (rejectMutationWhileAgentBusy(tabId, 'duplicar a aba')) return null;
  const source = browserTabs.get(tabId);
  if (!source) return null;
  if (source.pendingSensitiveAction && !confirmSensitive) {
    sendTabOperationError(tabId, {
      code: 'SENSITIVE_ACTION_PENDING',
      message: source.pendingSensitiveAction.reason || 'A aba aguarda uma decisão antes de ser duplicada.',
    });
    return null;
  }
  const sourceContext = windowContextRegistry.getContextForSender(source.view.webContents) ??
    (getMainWindow() ? windowContextRegistry.getContextForWindow(getMainWindow()!) : undefined);
  const duplicateId = createTab(source.url, sourceContext, {
    openerTabId: tabId,
    groupId: source.groupId,
    activation,
    targetWindowId: source.windowId,
    pinned: Boolean(source.isPinned),
    muted: Boolean(source.muted),
  });
  if (!duplicateId) return null;
  const duplicate = browserTabs.get(duplicateId);
  if (duplicate) {
    duplicate.title = source.title;
    duplicate.favicon = source.favicon;
    duplicate.isPinned = source.isPinned;
    duplicate.muted = source.muted;
    syncTabDomain(duplicate);
  }
  if (activation === 'foreground') switchToTab(duplicateId);
  else notifyTabsList();
  return duplicateId;
}

export async function closeTabs(tabIds: string[], options: TabMutationOptions = {}): Promise<BatchCloseResult> {
  const uniqueIds = [...new Set(tabIds)];
  if (uniqueIds.some((id) => !browserTabs.has(id))) {
    return { success: false, closed: [], skipped: [], error: 'A lista contém uma aba inexistente.' };
  }
  if (options.expectedRevision !== undefined) {
    const windowIds = new Set(uniqueIds.map((id) => browserTabs.get(id)?.windowId ?? getTabWindowId()));
    if ([...windowIds].some((windowId) => tabDomain.getWindow(windowId)?.revision !== options.expectedRevision)) {
      return { success: false, closed: [], skipped: [], error: 'A coleção de abas mudou antes do lote ser confirmado.' };
    }
  }

  const closePlan = beforeUnloadCoordinator.planBatch(uniqueIds, Boolean(options.confirmBeforeUnload));
  if (closePlan.cancelled.length > 0) {
    return {
      success: false,
      closed: [],
      skipped: [],
      cancelled: closePlan.cancelled,
      error: 'O fechamento foi interrompido por uma confirmação pendente.',
    };
  }

  const closed: string[] = [];
  const skipped: string[] = [];
  const cancelled: string[] = [];
  const touchedWindows = new Set<string>();
  const shouldApplyLastTabPolicy = options.applyLastTabPolicy ?? true;
  for (const id of uniqueIds) {
    const tab = browserTabs.get(id);
    if (!tab) continue;
    const owningWindowId = tab.windowId ?? getTabWindowId();
    touchedWindows.add(tab.windowId ?? getTabWindowId());
    if (tab.isPinned && !options.includePinned) {
      skipped.push(id);
      continue;
    }
    // Electron only presents the beforeunload decision for a live, active
    // WebContentsView. Batch close can include background tabs, so make each
    // candidate the visible tab before asking the renderer to close. If the
    // page chooses to stay, this also leaves the surviving page focused.
    const owningWindow = tabsRuntime.getWindowById?.(owningWindowId)
      ?? (owningWindowId === getTabWindowId() ? getMainWindow() : undefined);
    if (owningWindow && !owningWindow.isDestroyed()) {
      if (typeof owningWindow.isVisible === 'function' && !owningWindow.isVisible() && typeof owningWindow.show === 'function') {
        owningWindow.show();
      }
      if (typeof owningWindow.focus === 'function') owningWindow.focus();
    }
    if (getActiveTabIdForWindow(owningWindowId) !== id) switchToTab(id);
    const didClose = await closeTabAndWait(id, {
      includePinned: true,
      applyLastTabPolicy: false,
      confirmSensitive: options.confirmSensitive,
      confirmBeforeUnload: options.confirmBeforeUnload,
      expectedRevision: closed.length === 0 ? options.expectedRevision : undefined,
    });
    if (didClose) {
      closed.push(id);
    } else {
      cancelled.push(id);
      // A beforeunload dialog is an explicit user decision boundary.  Do not
      // silently continue closing unrelated tabs after it blocks the batch.
      if (tab.beforeUnloadPending || tab.pendingSensitiveAction) break;
    }
  }

  for (const windowId of touchedWindows) {
    if (!tabDomain.getWindow(windowId)?.orderedTabIds.length && shouldApplyLastTabPolicy) {
      applyLastTabPolicy(windowId, getMainWindow());
    }
  }
  notifyTabsList();
  notifySessionChanged();
  return {
    success: cancelled.length === 0,
    closed,
    skipped,
    cancelled: cancelled.length ? cancelled : undefined,
    error: cancelled.length ? 'O fechamento foi interrompido por uma confirmação pendente.' : undefined,
  };
}

export async function closeOtherTabs(tabId: string, options: TabMutationOptions = {}): Promise<{ success: boolean; closed: string[]; skipped: string[]; error?: string }> {
  const tab = browserTabs.get(tabId);
  if (!tab) return { success: false, closed: [], skipped: [], error: 'Tab not found.' };
  const targetIds = [...browserTabs.values()].filter((candidate) => candidate.windowId === tab.windowId && candidate.id !== tabId).map((candidate) => candidate.id);
  return closeTabs(targetIds, options);
}

export async function closeTabsToRight(tabId: string, options: TabMutationOptions = {}): Promise<{ success: boolean; closed: string[]; skipped: string[]; error?: string }> {
  const tab = browserTabs.get(tabId);
  if (!tab) return { success: false, closed: [], skipped: [], error: 'Tab not found.' };
  const windowId = tab.windowId ?? getTabWindowId();
  const ids = tabDomain.getWindow(windowId)?.orderedTabIds ?? Array.from(browserTabs.keys()).filter((id) => browserTabs.get(id)?.windowId === windowId);
  const index = ids.indexOf(tabId);
  return closeTabs(ids.slice(index + 1), options);
}

export function setTabClosingPolicy(policy: TabClosingPolicy): boolean {
  const result = tabDomain.setClosingPolicy(ensureTabDomainWindow(), policy);
  return result.success;
}

export function createTabGroup(name: string, color: string, windowId = getTabWindowId()): string | null {
  const groupId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const result = tabDomain.createGroup(windowId, groupId, name, color);
  if (!result.success) return null;
  notifyTabsList();
  notifySessionChanged();
  return groupId;
}

export function restoreTabGroup(group: TabGroupMetadata, windowId = getTabWindowId()): boolean {
  // Session restore recreates groups before creating the window's first tab.
  const owner = tabsRuntime.getWindowById?.(windowId) ?? (windowId === getTabWindowId() ? getMainWindow() : null);
  if (!owner || owner.isDestroyed() || ensureTabDomainWindow(owner) !== windowId) return false;
  const result = tabDomain.restoreGroup(windowId, group);
  if (!result.success) return false;
  notifyTabsList();
  return true;
}

export function updateTabGroup(groupId: string, updates: { name?: string; color?: string; collapsed?: boolean }): boolean {
  const result = tabDomain.updateGroup(groupId, updates);
  if (!result.success) return false;
  notifyTabsList();
  notifySessionChanged();
  return true;
}

export function moveTabToGroup(tabId: string, groupId: string | null): boolean {
  if (rejectMutationWhileAgentBusy(tabId, 'mover a aba para um grupo')) return false;
  const result = tabDomain.moveTabToGroup(tabId, groupId);
  if (!result.success) return false;
  const tab = browserTabs.get(tabId);
  if (tab) {
    if (tab.groupId !== (groupId ?? undefined)) bindTabChat(tab, groupId ?? undefined);
    syncTabDomain(tab);
  }
  notifyTabsList();
  notifySessionChanged();
  return true;
}

export function getTabMediaState(tabId: string): Readonly<{ tabId: string; documentGeneration: number; revision: number; audible: boolean; muted: boolean }> | null {
  const tab = tabDomain.getTab(tabId);
  if (!tab) return null;
  return Object.freeze({
    tabId,
    documentGeneration: tab.documentGeneration,
    revision: tab.mediaRevision,
    audible: tab.audible,
    muted: tab.muted,
  });
}

export function switchToTab(tabId: string): boolean {
  const mainWindow = getMainWindow();
  if (!mainWindow) return false;

  const tab = browserTabs.get(tabId);
  if (!tab) {
    // eslint-disable-next-line no-console
    console.log('[Tab] Tab not found:', tabId);
    return false;
  }

  const owningWindow = tab.windowId
    ? tabsRuntime.getWindowById?.(tab.windowId) ?? (tab.windowId === getTabWindowId(mainWindow) ? mainWindow : null)
    : mainWindow;
  if (!owningWindow || owningWindow.isDestroyed()) return false;
  windowContextRegistry.activateWindow(owningWindow);

  // Re-adding an attached child moves it to the top of the native view stack.
  owningWindow.contentView.addChildView(tab.view);
  activeTabId = tabId;
  const activation = tabDomain.activateTab(tabId);
  // Selection changes the chrome's active view, not the document bound to an
  // in-flight task. The task coordinator keeps its own CDP target pinned.
  if (activation.success && activation.value) {
    tab.lastAccessed = activation.value.lastAccessed;
  }
  syncTabDomain(tab);
  updateTabSnapshot(tab);

  // Retarget the agent before publishing the new active state. The attach is
  // asynchronous in Electron, so a failure is surfaced as a reconciliation
  // event instead of silently falling back to another target.
  const bm = tabsRuntime.getBrowserManager?.();
  void tabCdpCoordinator.retarget(bm, { tabId, webContents: tab.view.webContents, url: tab.url, title: tab.title })
    .then((result) => {
      if (!result.success && tabsRuntime.isBusy()) {
        sendTabOperationError(tabId, {
          code: result.error || 'CDP_ATTACH_FAILED',
          message: 'Não foi possível retargetear o agente para a aba selecionada.',
        });
      }
    });

  const ctx = windowContextRegistry.getContextForSender(tab.view.webContents) ?? windowContextRegistry.getContextForWindow(mainWindow);
  tabsRuntime.getPageToolsDispatcher?.().applyEffectiveZoom(tab, ctx?.id || 'default');

  // Position all WebContentsViews correctly, accounting for panel width and dynamic toolbar height
  updateAllTabsBounds();

  // Re-apply the overlay if busy after moving this view to the top.
  if (tabsRuntime.isBusy()) {
    updateOverlayState(true);
  }

  const bounds = owningWindow.getContentBounds();
  const ownerWindowId = tab.windowId ?? getTabWindowId(owningWindow);
  const th = getToolbarHeight(ownerWindowId);
  // eslint-disable-next-line no-console
  console.log('[Tab] Switched to:', tabId, 'bounds:', {
    x: 0,
    y: th,
    width: Math.max(0, bounds.width - getPanelWidth(ownerWindowId)),
    height: Math.max(0, bounds.height - th),
  }, 'panelWidth:', getPanelWidth(ownerWindowId));
  if (isOverlayActive(ownerWindowId) && owningWindow && !owningWindow.isDestroyed()) {
    owningWindow.webContents.send('tab-preview-updated', {
      tabId: tab.id,
      dataUrl: tab.previewDataUrl || null,
    });
  }
  notifySessionChanged();
  notifyTabsList();
  notifyNavigationState(tabId);
  if (owningWindow && !owningWindow.isDestroyed()) {
    owningWindow.webContents.send('tab-messages-updated', {
      tabId: tab.id,
      messages: tab.messages || [],
    });
  }
  return true;
}

function taskCloseScopeIsLive(scope: BrowserToolScope, targetId: string): boolean {
  const source = browserTabs.get(scope.tab_id), target = browserTabs.get(targetId);
  if (!source || !target || source === target || source.profileId !== scope.profile_id || target.profileId !== scope.profile_id ||
      source.windowId !== scope.window_id || target.windowId !== scope.window_id || source.partition !== target.partition ||
      !source.view?.webContents || !target.view?.webContents || source.view.webContents.isDestroyed() || target.view.webContents.isDestroyed() ||
      isProtectedAuthUrl(source.view.webContents.getURL()) || isProtectedAuthUrl(target.view.webContents.getURL()) ||
      getActiveTabIdForWindow(scope.window_id) !== scope.tab_id) return false;
  const owner = getWindowRefForTab(source.id), targetOwner = getWindowRefForTab(targetId);
  if (!owner || owner !== targetOwner || owner.isDestroyed()) return false;
  const profile = windowContextRegistry.getContextForSender(source.view.webContents), destination = windowContextRegistry.getContextForSender(target.view.webContents);
  const ownerProfile = windowContextRegistry.getContextForWindow(owner), lifecycle = windowContextRegistry.getWindowLifecycle(owner);
  return profile?.id === scope.profile_id && destination?.id === scope.profile_id && ownerProfile?.id === scope.profile_id &&
    profile.partition === source.partition && destination.partition === source.partition && ownerProfile.partition === source.partition &&
    profile.status === 'active' && destination.status === 'active' && ownerProfile.status === 'active' && lifecycle?.state === 'active' &&
    lifecycle.ownerProfileId === scope.profile_id && lifecycle.partition === source.partition;
}

function consumeTaskClosePermit(permit: object | undefined, targetId: string): boolean {
  const entry = permit && taskClosePermits.get(permit);
  if (!entry || entry.used || entry.signal?.aborted || entry.targetId !== targetId || !(entry.terminalCurrent ? entry.terminalCurrent() : taskCloseScopeIsLive(entry.scope, targetId))) return false;
  entry.used = true;
  return true;
}

/** Main-process task service; no renderer can serialize the private permit.
 * The caller must already hold Rust's exact single-use dispatch receipt. */
/** Resolve the nearest eligible survivor in manual close order; no selection or mutation. */
export function getTaskSelfCloseSurvivor(scope: BrowserToolScope): string | undefined {
  const source = browserTabs.get(scope.tab_id), window = tabDomain.getWindow(scope.window_id);
  if (!source || source.isPinned || source.closing || source.pendingSensitiveAction || source.beforeUnloadPending || !window) return undefined;
  const index = window.orderedTabIds.indexOf(scope.tab_id);
  if (index < 0) return undefined;
  return [...window.orderedTabIds.slice(index + 1), ...window.orderedTabIds.slice(0, index).reverse()].find(id => {
    const target = browserTabs.get(id);
    return target && !target.closing && !target.pendingSensitiveAction && !target.beforeUnloadPending && taskCloseScopeIsLive(scope, id);
  });
}

/** Read-only plan for the sole live tab, using the same policy as manual closing. */
export function getTaskLastTabClosePolicy(scope: BrowserToolScope): { policy: TabClosingPolicy; revision: number } | undefined {
  const source = browserTabs.get(scope.tab_id), window = tabDomain.getWindow(scope.window_id), owner = source && getWindowRefForTab(scope.tab_id);
  const contents = source?.view?.webContents;
  if (!source || !window || !contents || contents.isDestroyed() || !owner || owner.isDestroyed() || source.closing || source.isPinned ||
      source.pendingSensitiveAction || source.beforeUnloadPending || isProtectedAuthUrl(contents.getURL()) || source.profileId !== scope.profile_id || source.windowId !== scope.window_id ||
      getActiveTabIdForWindow(scope.window_id) !== scope.tab_id || window.orderedTabIds.length !== 1 || window.orderedTabIds[0] !== scope.tab_id ||
      [...browserTabs.values()].filter(tab => tab.windowId === scope.window_id).length !== 1) return undefined;
  const profile = windowContextRegistry.getContextForSender(contents), ownerProfile = windowContextRegistry.getContextForWindow(owner), lifecycle = windowContextRegistry.getWindowLifecycle(owner);
  if (profile?.id !== scope.profile_id || profile.partition !== source.partition || profile.status !== 'active' || ownerProfile?.id !== scope.profile_id ||
      ownerProfile.partition !== source.partition || ownerProfile.status !== 'active' || lifecycle?.state !== 'active' || lifecycle.ownerProfileId !== scope.profile_id || lifecycle.partition !== source.partition) return undefined;
  return { policy: window.closingPolicy, revision: window.revision };
}

const usedTaskLastTabReplacementReceipts = new WeakMap<object, Set<string>>();
/** Preserve manual new-tab policy under the one admitted close action; never changes close-window policy. */
export async function closeLastTabWithReplacementForTask(scope: BrowserToolScope, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, prepare: (id: string) => void | Promise<void>,
  commit: (packet: import('../tools/native_tool_observation').NativeToolObservation) => Promise<import('../tools/browser_task_execution').BrowserSelfCloseHandover>,
  signal?: AbortSignal): Promise<'denied' | 'dispatched' | 'unknown'> {
  scope = { ...scope }; receipt = structuredClone(receipt);
  const initial = getTaskLastTabClosePolicy(scope), source = browserTabs.get(scope.tab_id), contents = source?.view?.webContents;
  const digest = browserToolCommandDigest({ tool: 'tab_close', tab_id: scope.tab_id });
  if (!initial || initial.policy !== 'new-tab' || !source || !contents || !receipt || signal?.aborted ||
      !isBrowserToolDispatchReceipt(receipt, { scope, actionId: receipt.action_id, digest }) || !await isCurrent() || signal?.aborted ||
      getTaskLastTabClosePolicy(scope)?.revision !== initial.revision) return 'denied';
  const used = usedTaskLastTabReplacementReceipts.get(contents) ?? new Set<string>(), key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, digest]);
  if (used.has(key) || used.size >= 2048) return 'denied';
  used.add(key); usedTaskLastTabReplacementReceipts.set(contents, used);
  let replacementId: string | undefined, creationAttempted = false;
  let boundContents: Electron.WebContents | undefined, navigationAuthorized = false, unexpectedNavigation = false;
  const isNewTab = (value: string) => value === 'oyvyo://newtab' || value === 'oyvyo://newtab/';
  const onNavigation = (_event: unknown, destination: string, _inPlace: boolean, isMainFrame: boolean) => {
    if (isMainFrame !== false && destination !== 'about:blank' && (!navigationAuthorized || !isNewTab(destination))) unexpectedNavigation = true;
  };
  try {
    creationAttempted = true;
    replacementId = createTab('about:blank', windowContextRegistry.getContextForSender(contents), { openerTabId: scope.tab_id, targetWindowId: scope.window_id, activation: 'background' });
    const replacement = replacementId && browserTabs.get(replacementId), replacementContents = replacement && replacement.view.webContents;
    if (!replacementId || !replacement || !replacementContents) return 'unknown';
    boundContents = replacementContents; replacementContents.on('did-start-navigation', onNavigation);
    const current = async () => !signal?.aborted && !unexpectedNavigation && browserTabs.get(scope.tab_id) === source && source.view?.webContents === contents && !contents.isDestroyed() &&
      browserTabs.get(replacementId!) === replacement && replacement.view?.webContents === replacementContents && !replacementContents.isDestroyed() &&
      tabDomain.getWindow(scope.window_id)?.closingPolicy === 'new-tab' && [...browserTabs.values()].filter(tab => tab.windowId === scope.window_id).length === 2 &&
      await isCurrent();
    // Finish the initial blank load before starting a second navigation. Concurrent loadURL
    // promises can settle while getURL still describes the superseded document.
    if (replacementContents.isLoading()) {
      await new Promise<void>((resolve, reject) => {
        const stopped = () => { cleanup(); resolve(); };
        const cancelled = () => { cleanup(); reject(new Error('Last-tab blank preparation cancelled')); };
        const timeout = setTimeout(cancelled, 3000);
        const cleanup = () => { clearTimeout(timeout); replacementContents.removeListener('did-stop-loading', stopped); signal?.removeEventListener('abort', cancelled); };
        replacementContents.once('did-stop-loading', stopped);
        signal?.addEventListener('abort', cancelled, { once: true });
        if (signal?.aborted) cancelled();
        else if (!replacementContents.isLoading()) stopped();
      });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([Promise.resolve().then(() => prepare(replacementId!)), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Last-tab preparation expired')), 3000); })]);
    } finally { if (timer) clearTimeout(timer); }
    if (!await current() || !['', 'about:blank'].includes(replacementContents.getURL())) return 'unknown';
    let loaded: { success: boolean };
    navigationAuthorized = true;
    try {
      loaded = await Promise.race([navigateTab(replacementId, 'oyvyo://newtab'), new Promise<{ success: false }>(resolve => { timer = setTimeout(() => resolve({ success: false }), 3000); })]);
    } finally { if (timer) clearTimeout(timer); }
    if (!loaded.success || !await current() || !isNewTab(replacementContents.getURL())) return 'unknown';
    const status = await selfCloseTabForTask(scope, replacementId, receipt, current, () => {}, async packet => {
      if (tabDomain.getWindow(scope.window_id)?.closingPolicy !== 'new-tab' || browserTabs.get(replacementId!) !== replacement) throw new Error('Last-tab replacement policy changed');
      const handover = await commit(packet);
      return { ...handover, isCurrent: async () => tabDomain.getWindow(scope.window_id)?.closingPolicy === 'new-tab' && await handover.isCurrent() };
    }, signal);
    return status === 'denied' ? 'unknown' : status;
  } catch { return creationAttempted ? 'unknown' : 'denied'; }
  finally { boundContents?.removeListener('did-start-navigation', onNavigation); }
}

const usedTaskSelfCloseReceipts = new WeakMap<object, Set<string>>();
/** One admitted close action: protect/activate survivor, accept Rust handover, then close origin. */
export async function selfCloseTabForTask(scope: BrowserToolScope, survivorId: string, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, prepare: (id: string) => void | Promise<void>,
  commit: (packet: import('../tools/native_tool_observation').NativeToolObservation) => Promise<import('../tools/browser_task_execution').BrowserSelfCloseHandover>,
  signal?: AbortSignal): Promise<'denied' | 'dispatched' | 'unknown'> {
  scope = { ...scope }; receipt = structuredClone(receipt);
  const digest = browserToolCommandDigest({ tool: 'tab_close', tab_id: scope.tab_id });
  if (!receipt || !isBrowserToolDispatchReceipt(receipt, { scope, actionId: receipt.action_id, digest }) || signal?.aborted ||
      getTaskSelfCloseSurvivor(scope) !== survivorId || !await isCurrent() || signal?.aborted || getTaskSelfCloseSurvivor(scope) !== survivorId) return 'denied';
  const source = browserTabs.get(scope.tab_id)!, survivor = browserTabs.get(survivorId)!;
  const sourceContents = source.view.webContents, survivorContents = survivor.view.webContents;
  const sourceUrl = sourceContents.getURL(), survivorUrl = survivorContents.getURL();
  const inventory = () => {
    const tabs = [...browserTabs.values()].filter(tab => tab.windowId === scope.window_id);
    if (tabs.length > 128 || tabs.some(tab => {
      const wc = tab.view?.webContents, context = wc && windowContextRegistry.getContextForSender(wc);
      return !wc || wc.isDestroyed() || tab.profileId !== scope.profile_id || tab.partition !== source.partition ||
        getWindowRefForTab(tab.id) !== getWindowRefForTab(survivorId) || context?.id !== scope.profile_id || context.partition !== source.partition || context.status !== 'active';
    })) return undefined;
    return tabs.map(tab => tab.id);
  };
  const live = (activated: boolean) => !signal?.aborted && browserTabs.get(scope.tab_id) === source && browserTabs.get(survivorId) === survivor &&
    source.view?.webContents === sourceContents && survivor.view?.webContents === survivorContents && !sourceContents.isDestroyed() && !survivorContents.isDestroyed() &&
    sourceContents.getURL() === sourceUrl && survivorContents.getURL() === survivorUrl && !source.closing && !source.isPinned && !source.pendingSensitiveAction && !source.beforeUnloadPending &&
    !survivor.closing && !survivor.pendingSensitiveAction && !survivor.beforeUnloadPending &&
    taskCloseScopeIsLive(activated ? { ...scope, tab_id: survivorId } : scope, activated ? scope.tab_id : survivorId) && Boolean(inventory());
  if (!live(false)) return 'denied';
  const used = usedTaskSelfCloseReceipts.get(sourceContents) ?? new Set<string>(), key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, digest]);
  if (used.has(key) || used.size >= 2048) return 'denied';
  used.add(key); usedTaskSelfCloseReceipts.set(sourceContents, used);
  let activated = false;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([Promise.resolve().then(() => prepare(survivorId)), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Self-close privacy preparation expired')), 3000); })]);
    } finally { if (timer) clearTimeout(timer); }
    if (!live(false) || !await isCurrent() || !live(false) || getTaskSelfCloseSurvivor(scope) !== survivorId) return 'denied';
    activated = switchToTab(survivorId);
    if (!activated || !live(true)) return 'unknown';
    const ids = inventory()!;
    const handover = await commit({ schema_version: 1, before: { ...scope }, action_id: receipt.action_id, command_sha256: digest,
      state: { kind: 'tab_close_handover', tab_ids: ids, active_tab_id: survivorId, closing_tab_id: scope.tab_id } });
    if (!handover || !isBrowserTabTransitionReceipt(handover.receipt, { before: scope, actionId: receipt.action_id, digest, targetTabId: survivorId }) ||
        !live(true) || !await handover.isCurrent() || !live(true)) return 'unknown';
    const permit = Object.freeze({});
    taskClosePermits.set(permit, { scope: { ...scope, tab_id: survivorId }, targetId: scope.tab_id, used: false, signal });
    try {
      const closed = await closeTabAndWait(scope.tab_id, { [taskClosePermitKey]: permit, applyLastTabPolicy: false });
      return closed ? 'dispatched' : 'unknown';
    } finally { taskClosePermits.delete(permit); }
  } catch { return activated ? 'unknown' : 'denied'; }
}

const usedTaskActivationReceipts = new WeakMap<object, Set<string>>();
const usedTaskCreationReceipts = new WeakMap<object, Set<string>>();
/** New views begin blank. No requested navigation or focus change precedes privacy preparation. */
export async function createTabForTask(scope: BrowserToolScope, url: string, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, prepare: (id: string) => void | Promise<void>, signal?: AbortSignal):
  Promise<{ status: 'denied' | 'dispatched' | 'unknown'; tabId?: string; previousTabs?: Map<string, Electron.WebContents> }> {
  scope = { ...scope }; receipt = structuredClone(receipt);
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { status: 'denied' }; }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password ||
      isProtectedAuthUrl(url) || /\[redacted\]|%5bredacted%5d|%5bprivate-input|\[private-input|aether-private-input|oyvyo-private-input/i.test(url)) return { status: 'denied' };
  let digest: string;
  try { digest = browserToolCommandDigest({ tool: 'tab_create', url }); } catch { return { status: 'denied' }; }
  const source = browserTabs.get(scope.tab_id), contents = source?.view?.webContents;
  const owner = source && getWindowRefForTab(source.id);
  const inventory = () => {
    if (!source || !contents || !owner || owner.isDestroyed() || contents.isDestroyed() || browserTabs.get(scope.tab_id) !== source ||
        source.view.webContents !== contents || source.profileId !== scope.profile_id || source.windowId !== scope.window_id || source.closing ||
        source.pendingSensitiveAction || source.beforeUnloadPending || isProtectedAuthUrl(contents.getURL()) || getActiveTabIdForWindow(scope.window_id) !== scope.tab_id) return undefined;
    const lifecycle = windowContextRegistry.getWindowLifecycle(owner), profile = windowContextRegistry.getContextForWindow(owner);
    if (lifecycle?.state !== 'active' || lifecycle.ownerProfileId !== scope.profile_id || lifecycle.partition !== source.partition ||
        profile?.id !== scope.profile_id || profile.partition !== source.partition || profile.status !== 'active') return undefined;
    const tabs = [...browserTabs.values()].filter(tab => tab.windowId === scope.window_id);
    if (tabs.length > 128 || tabs.some(tab => {
      const wc = tab.view?.webContents, context = wc && windowContextRegistry.getContextForSender(wc);
      return !wc || wc.isDestroyed() || getWindowRefForTab(tab.id) !== owner || tab.profileId !== scope.profile_id || tab.partition !== source.partition ||
        context?.id !== scope.profile_id || context.partition !== source.partition || context.status !== 'active';
    })) return undefined;
    return new Map(tabs.map(tab => [tab.id, tab.view.webContents]));
  };
  const previousTabs = inventory();
  if (!contents || !previousTabs || previousTabs.size >= 128 || !receipt ||
      !isBrowserToolDispatchReceipt(receipt, { scope, actionId: receipt.action_id, digest }) || signal?.aborted || !await isCurrent() || signal?.aborted) return { status: 'denied' };
  let createdContents: Electron.WebContents | undefined, unexpectedNavigation = false;
  const unchanged = (created?: string) => {
    const now = inventory(), target = created && browserTabs.get(created);
    return Boolean(now && now.size === previousTabs.size + (created ? 1 : 0) && [...previousTabs].every(([id, wc]) => now.get(id) === wc) && (!created || (now.get(created) === createdContents && !unexpectedNavigation && target && !target.closing && !target.pendingSensitiveAction && !target.beforeUnloadPending && ['', 'about:blank'].includes(createdContents?.getURL() ?? 'invalid'))));
  };
  if (!unchanged()) return { status: 'denied' };
  const used = usedTaskCreationReceipts.get(contents) ?? new Set<string>(), key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, digest]);
  if (used.has(key) || used.size >= 2048) return { status: 'denied' };
  used.add(key); usedTaskCreationReceipts.set(contents, used);
  let tabId: string | undefined;
  const onNavigation = (_event: unknown, destination: string, _inPlace: boolean, isMainFrame: boolean) => { if (isMainFrame !== false && destination !== 'about:blank') unexpectedNavigation = true; };
  try {
    const profile = windowContextRegistry.getContextForSender(contents)!;
    tabId = createTab('about:blank', profile, { openerTabId: scope.tab_id, targetWindowId: scope.window_id, activation: 'background' });
    if (!tabId) return { status: 'unknown' };
    createdContents = browserTabs.get(tabId)?.view?.webContents;
    if (!createdContents || createdContents.isDestroyed()) return { status: 'unknown', tabId, previousTabs };
    createdContents.on('did-start-navigation', onNavigation);
    let timer: ReturnType<typeof setTimeout> | undefined, onAbort: (() => void) | undefined;
    try {
      const invalidated = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Native creation preparation expired')), 3000);
        onAbort = () => reject(new Error('Native creation preparation cancelled')); signal?.addEventListener('abort', onAbort, { once: true }); if (signal?.aborted) onAbort();
      });
      await Promise.race([Promise.resolve().then(() => prepare(tabId!)), invalidated]);
    } finally { if (timer) clearTimeout(timer); if (onAbort) signal?.removeEventListener('abort', onAbort); }
    if (signal?.aborted || !unchanged(tabId) || !await isCurrent() || signal?.aborted || !unchanged(tabId)) return { status: 'unknown', tabId, previousTabs };
    // Shared navigation starts only after preparation. Its promise is not evidence of delivery.
    void navigateTab(tabId, url).catch(() => undefined);
    return { status: switchToTab(tabId) ? 'dispatched' : 'unknown', tabId, previousTabs };
  } catch { return { status: 'unknown', ...(tabId ? { tabId, previousTabs } : {}) }; }
  finally { createdContents?.removeListener('did-start-navigation', onNavigation); }
}
/** Shared physical activation after Rust admission; does not transfer task authority. */
export async function activateTabForTask(scope: BrowserToolScope, targetId: string, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, signal?: AbortSignal): Promise<'denied' | 'dispatched'> {
  if (!receipt || typeof receipt.action_id !== 'string' || !receipt.action_id.trim()) return 'denied';
  scope = { ...scope }; receipt = structuredClone(receipt);
  const digest = browserToolCommandDigest({ tool: 'tab_activate', tab_id: targetId });
  if (!isBrowserToolDispatchReceipt(receipt, { scope, actionId: receipt.action_id, digest }) || signal?.aborted ||
      !taskCloseScopeIsLive(scope, targetId) || !await isCurrent() || signal?.aborted || !taskCloseScopeIsLive(scope, targetId)) return 'denied';
  const source = browserTabs.get(scope.tab_id)!, target = browserTabs.get(targetId)!;
  if (target.closing || target.pendingSensitiveAction || target.beforeUnloadPending) return 'denied';
  const used = usedTaskActivationReceipts.get(source.view.webContents) ?? new Set<string>();
  const key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, digest]);
  if (used.has(key) || used.size >= 2048) return 'denied';
  used.add(key); usedTaskActivationReceipts.set(source.view.webContents, used);
  return switchToTab(targetId) ? 'dispatched' : 'denied';
}

export async function closeTabForTask(scope: BrowserToolScope, targetId: string, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, signal?: AbortSignal): Promise<'denied' | 'dispatched'> {
  if (!receipt || typeof receipt.action_id !== 'string' || !receipt.action_id.trim()) return 'denied';
  scope = { ...scope }; receipt = structuredClone(receipt);
  const command = { tool: 'tab_close' as const, tab_id: targetId }, digest = browserToolCommandDigest(command);
  if (!isBrowserToolDispatchReceipt(receipt, { scope, actionId: receipt.action_id, digest }) || signal?.aborted ||
      !taskCloseScopeIsLive(scope, targetId) || !await isCurrent() || signal?.aborted || !taskCloseScopeIsLive(scope, targetId)) return 'denied';
  const source = browserTabs.get(scope.tab_id)!, target = browserTabs.get(targetId)!;
  if (target.closing || target.isPinned || target.pendingSensitiveAction || target.beforeUnloadPending) return 'denied';
  const used = usedTaskCloseReceipts.get(source.view.webContents) ?? new Set<string>();
  const key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, digest]);
  if (used.has(key) || used.size >= 2048) return 'denied';
  used.add(key); usedTaskCloseReceipts.set(source.view.webContents, used);
  const permit = Object.freeze({});
  taskClosePermits.set(permit, { scope: { ...scope }, targetId, used: false, signal });
  try {
    // Preserve beforeunload/native decisions and pinned/sensitive/last-tab policy.
    await closeTabAndWait(targetId, { [taskClosePermitKey]: permit, applyLastTabPolicy: false });
    return 'dispatched';
  } finally { taskClosePermits.delete(permit); }
}

export function closeTab(tabId: string, options: TabMutationOptions & { skipDomain?: boolean } = {}): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab || tab.closing) return false;
  // Direct callers use closeTab as a low-level primitive; higher-level IPC,
  // batch, and keyboard commands opt into the resolved last-tab policy
  // explicitly so recovery code cannot create a surprise replacement.
  const shouldApplyLastTabPolicy = options.applyLastTabPolicy ?? false;
  const taskAuthorized = consumeTaskClosePermit(options[taskClosePermitKey], tabId);
  if (!taskAuthorized && rejectMutationWhileAgentBusy(tabId, 'fechar a aba')) return false;
  if (tab.isPinned && !options.includePinned) return false;
  if (tab.pendingSensitiveAction && !options.confirmSensitive) {
    sendTabOperationError(tabId, {
      code: 'SENSITIVE_ACTION_PENDING',
      message: tab.pendingSensitiveAction.reason || 'A aba aguarda uma decisão de autenticação, permissão ou certificado.',
    });
    return false;
  }
  tab.beforeUnloadPending = false;
  beforeUnloadCoordinator.clear(tabId);

  const owningWindowId = tab.windowId ?? getTabWindowId();
  // A cleanup triggered after a BrowserWindow has been destroyed must not
  // fall back to the global window: the tab may belong to another profile or
  // to a private partition whose owner no longer exists.
  const owningWindow = tabsRuntime.getWindowById?.(owningWindowId)
    ?? (options.forceCloseForClosedOwner ? null : getMainWindow());
  const domainWindow = tabDomain.getWindow(owningWindowId);
  if (!options.skipDomain && options.expectedRevision !== undefined && domainWindow?.revision !== options.expectedRevision) {
    sendTabOperationError(tabId, {
      code: 'STALE_REVISION',
      message: 'A coleção de abas mudou antes do fechamento ser confirmado.',
    });
    return false;
  }

  if (options.confirmBeforeUnload) tab.beforeUnloadAllowOnce = true;
  tab.closing = true;
  const bm = tabsRuntime.getBrowserManager?.();
  if (!options.skipCdpDetach) void tabCdpCoordinator.detach(bm, tabId).catch(() => {});
  const mainWindow = getMainWindow();
  const wasActive = getActiveTabIdForWindow(owningWindowId) === tabId;
  const tabIds = Array.from(browserTabs.keys());
  const closingIndex = tabIds.indexOf(tabId);

  const finalizeClose = () => {
    if (!browserTabs.has(tabId)) return;
    if (owningWindow && !owningWindow.isDestroyed()) {
      try {
        owningWindow.contentView.removeChildView(tab.view);
      } catch {
        // The view may already be detached or its owner may be closing.
      }
    }
    beforeUnloadCoordinator.clear(tabId);
    tab.beforeUnloadPending = false;

    if (!options.skipDomain) {
      const domainResult = tabDomain.removeTab(tabId, Boolean(options.includePinned));
      if (!domainResult.success) {
        tab.closing = false;
        resolveCloseWaiters(tabId, false);
        return;
      }
    }

    if (tab.url && isEligibleForHistory(tab.url, tab.partition)) {
      const ownerContext = owningWindow && !owningWindow.isDestroyed()
        ? windowContextRegistry.getContextForWindow(owningWindow)
        : undefined;
      closedTabsHistory.push({
        url: tab.url,
        title: tab.title,
        windowId: owningWindowId,
        profileId: ownerContext?.id,
        partition: tab.partition,
      });
      if (closedTabsHistory.length > 50) closedTabsHistory.shift();

      const sc = tabsRuntime.getSessionCoordinator?.();
      if (sc && owningWindow && !owningWindow.isDestroyed()) {
        const context = windowContextRegistry.getContextForWindow(owningWindow);
        if (context && context.partition === tab.partition) {
          sc.recordClosedTab(context, {
            url: tab.url,
            title: tab.title,
            favicon: tab.favicon,
            partition: tab.partition,
            pinned: Boolean(tab.isPinned),
            groupId: tab.groupId,
            windowId: tab.windowId,
            muted: Boolean(tab.muted),
          }).catch(() => {});
        }
      }
    }

    releaseTabAttachments(tab, !!owningWindow && !closingWindowSnapshots.has(owningWindow));
    browserTabs.delete(tabId);
    tabInteractions.delete(tabId);

    const remainingInWindow = Array.from(browserTabs.values())
      .filter((candidate) => (candidate.windowId ?? owningWindowId) === owningWindowId);
    if (remainingInWindow.length === 0) {
      activeTabId = activeTabId === tabId ? null : activeTabId;
      if (shouldApplyLastTabPolicy) applyLastTabPolicy(owningWindowId, mainWindow);
    } else if (wasActive) {
      const survivor = tabDomain.getWindow(owningWindowId)?.activeTabId
        ?? remainingInWindow[Math.min(closingIndex, remainingInWindow.length - 1)]?.id;
      if (survivor) switchToTab(survivor);
    }

    notifyTabsList();
    notifySessionChanged();
    resolveCloseWaiters(tabId, true);
  };
  pendingCloseFinalizers.set(tabId, finalizeClose);

  findSessionManager.stopFind(tabId, tab.view?.webContents, 'clearSelection');

  // Close any popups opened by this tab
  if (tab.popups) {
    for (const popup of tab.popups) {
      if (!popup.isDestroyed()) {
        try {
          popup.close();
        } catch {
          // Ignore if popup already destroyed
        }
      }
    }
    tab.popups.clear();
  }

  // Keep the physical contents reference: Electron can release the view getter during close().
  const closingContents = tab.view?.webContents;
  // Destroy the view
  try {
    if (closingContents && !closingContents.isDestroyed()) {
      // The owning BrowserWindow is already gone, so no page confirmation can
      // be presented to the user. Close the orphaned WebContents without
      // waiting for beforeunload; close() with the default option can enter a
      // native modal with no live owner.
      if (options.forceCloseForClosedOwner) {
        closingContents.close({ waitForBeforeUnload: false });
      } else if (typeof closingContents.close === 'function') {
        closingContents.close({ waitForBeforeUnload: true });
      }
    }
  } catch (error) {
    // View might already be destroyed, ignore error
  }

  // Electron may dispatch `will-prevent-unload` after close() returns. Never
  // retry with waitForBeforeUnload:false here: that would override a later
  // native choice to stay on the page.
  if (tab.beforeUnloadPending && !options.confirmBeforeUnload) {
    pendingCloseFinalizers.delete(tabId);
    tab.closing = false;
    tab.beforeUnloadAllowOnce = false;
    if (wasActive && activeTabId === null) activeTabId = tabId;
    resolveCloseWaiters(tabId, false);
    return false;
  }

  if (closingContents?.isDestroyed()) {
    pendingCloseFinalizers.delete(tabId);
    finalizeClose();
  }
  return true;
}

function resolveCloseWaiters(tabId: string, closed: boolean): void {
  const waiters = pendingCloseWaiters.get(tabId);
  if (!waiters) return;
  pendingCloseWaiters.delete(tabId);
  for (const waiter of waiters) waiter.resolve(closed);
}

export async function closeTabAndWait(
  tabId: string,
  options: TabMutationOptions & { skipDomain?: boolean } = {},
  timeoutMs = 10000
): Promise<boolean> {
  // Register first: Electron can synchronously emit `destroyed` from close().
  let resolveClose!: (closed: boolean) => void;
  const closeResult = new Promise<boolean>((resolve) => { resolveClose = resolve; });
  const waiters = pendingCloseWaiters.get(tabId) ?? new Set<PendingCloseWaiter>();
  pendingCloseWaiters.set(tabId, waiters);
  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const closingTab = browserTabs.get(tabId);
  const onClosed: PendingCloseWaiter = {
    pauseForNativeDecision: () => { if (!settled) clearTimeout(timeout); },
    resumeAfterNativeDecision: () => {
      if (settled || !pendingCloseWaiters.get(tabId)?.has(onClosed)) return;
      clearTimeout(timeout);
      if (browserTabs.get(tabId) !== closingTab) {
        waiters.delete(onClosed);if (!waiters.size && pendingCloseWaiters.get(tabId) === waiters) pendingCloseWaiters.delete(tabId);
        onClosed.resolve(false);return;
      }
      timeout = setTimeout(onTimeout, timeoutMs);
    },
    resolve: (closed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolveClose(closed);
    },
  };
  const onTimeout = () => {
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') {
      console.info('[Tab] close await timed out', {
        tabId,
        stillRegistered: browserTabs.has(tabId),
        beforeUnloadPending: browserTabs.get(tabId)?.beforeUnloadPending,
      });
    }
    waiters.delete(onClosed);
    if (waiters.size === 0) pendingCloseWaiters.delete(tabId);
    const tab = browserTabs.get(tabId);
    const contents = tab?.view?.webContents;
    if (tab === closingTab && tab?.closing && contents && !contents.isDestroyed()) {
      pendingCloseFinalizers.delete(tabId);
      tab.closing = false;
    }
    onClosed.resolve(false);
  };
  waiters.add(onClosed);
  timeout = setTimeout(onTimeout, timeoutMs);
  if (!closeTab(tabId, options)) {
    if (process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1') console.info('[Tab] close request refused', { tabId, beforeUnloadPending: browserTabs.get(tabId)?.beforeUnloadPending });
    waiters.delete(onClosed);
    if (waiters.size === 0) pendingCloseWaiters.delete(tabId);
    onClosed.resolve(false);
    return false;
  }
  if (!browserTabs.has(tabId)) onClosed.resolve(true);
  return closeResult;
}

/** Read-only physical witness. Does not close, transfer, persist or grant a task exemption. */
export function captureTerminalWindowClose(scope: BrowserToolScope, dispatch: BrowserToolDispatchReceipt):
  { readonly preparation: TerminalWindowCloseEvidence; readback: () => TerminalWindowCloseEvidence | undefined; dispose: () => void } | undefined {
  scope = { ...scope }; dispatch = structuredClone(dispatch);
  const policy = getTaskLastTabClosePolicy(scope), source = browserTabs.get(scope.tab_id), owner = source && getMainWindowRef(source.id), contents = source?.view?.webContents;
  const digest = browserToolCommandDigest({ tool: 'tab_close', tab_id: scope.tab_id });
  if (!policy || policy.policy !== 'close-window' || !source || !owner || !contents ||
      !isBrowserToolDispatchReceipt(dispatch, { scope, actionId: dispatch.action_id, digest })) return undefined;
  const preparation: TerminalWindowCloseEvidence = { schema_version: 1, before: scope, action_id: dispatch.action_id, command_sha256: digest,
    state: { kind: 'window_close_prepared', tab_ids: [scope.tab_id], active_tab_id: scope.tab_id } };
  if (!isTerminalWindowCloseEvidence(preparation)) return undefined;
  let disposed = false, navigated = false, invalidated = false;
  const reject = () => { invalidated = true; return undefined; };
  const navigation = (_event: unknown, _url: string, _inPlace: boolean, mainFrame: boolean) => { if (mainFrame !== false) navigated = true; };
  contents.on('did-start-navigation', navigation);
  const dispose = () => { if (disposed) return; disposed = true; contents.removeListener('did-start-navigation', navigation); };
  return { get preparation() { return structuredClone(preparation); }, dispose, readback: () => {
    try {
    if (disposed || navigated || invalidated) return undefined;
    const registered = browserTabs.get(scope.tab_id);
    if (registered && (registered !== source || registered.view?.webContents !== contents)) return reject();
    if (!owner.isDestroyed() && tabDomain.getWindow(scope.window_id)?.closingPolicy !== 'close-window') return reject();
    if (!owner.isDestroyed()) {
      const ownerProfile = windowContextRegistry.getContextForWindow(owner);
      if (ownerProfile?.id !== scope.profile_id || ownerProfile.partition !== source.partition || ownerProfile.status !== 'active') return reject();
    }
    const tabs = getBrowserTabsForWindow(scope.window_id);
    if (tabs.length > 128 || tabs.some(tab => {
      const wc = tab.view?.webContents, context = wc && windowContextRegistry.getContextForSender(wc);
      return !wc || wc.isDestroyed() || tab.profileId !== scope.profile_id || tab.partition !== source.partition || getMainWindowRef(tab.id) !== owner ||
        context?.id !== scope.profile_id || context.partition !== source.partition || context.status !== 'active';
    })) return reject();
    const packet: TerminalWindowCloseEvidence = { ...structuredClone(preparation), state: { kind: 'window_close_observed', tab_ids: tabs.map(tab => tab.id),
      active_tab_id: getActiveTabIdForWindow(scope.window_id) ?? null, window_destroyed: owner.isDestroyed(), closing_tab_destroyed: contents.isDestroyed() } };
    return isTerminalWindowCloseEvidence(packet) ? packet : undefined;
    } catch { return reject(); }
  } };
}


export interface TaskWindowCloseCoordinator {
  closeTab: (tabId: string) => Promise<boolean>;
  canCommit: () => boolean;
  finish: (committed?: boolean) => void;
}
const taskWindowCloseCoordinators = new WeakMap<BrowserWindow, { claimed: boolean; coordinator: TaskWindowCloseCoordinator }>();
const usedTaskWindowCloseReceipts = new WeakMap<object, Set<string>>();
/** Only the existing normal/private close listener may claim this main-process capability. */
export function claimTaskWindowCloseCoordinator(owner: BrowserWindow): TaskWindowCloseCoordinator | undefined {
  const entry = taskWindowCloseCoordinators.get(owner);
  if (!entry || entry.claimed) return undefined;
  entry.claimed = true;
  return entry.coordinator;
}

/** Physical own-window close under the admitted action. Does not assess effect/goal or grant shutdown protection. */
export async function closeLastWindowForTask(scope: BrowserToolScope, receipt: BrowserToolDispatchReceipt,
  isCurrent: () => boolean | Promise<boolean>, prepare: (packet: TerminalWindowCloseEvidence) => Promise<TerminalWindowCloseReceipt>, signal?: AbortSignal):
  Promise<{ status: 'denied' | 'dispatched' | 'unknown'; evidence?: TerminalWindowCloseEvidence }> {
  scope = { ...scope }; receipt = structuredClone(receipt);
  const policy = getTaskLastTabClosePolicy(scope), source = browserTabs.get(scope.tab_id), contents = source?.view?.webContents;
  const owner = source && getWindowRefForTab(source.id);
  if (!policy || policy.policy !== 'close-window' || !source || !contents || !owner || signal?.aborted || taskWindowCloseCoordinators.has(owner)) return { status: 'denied' };
  const witness = captureTerminalWindowClose(scope, receipt);
  if (!witness) return { status: 'denied' };
  const key = JSON.stringify([scope.task_id, receipt.action_id, scope.generation, receipt.command_sha256]);
  const used = usedTaskWindowCloseReceipts.get(contents) ?? new Set<string>();
  if (used.has(key) || used.size >= 2048) { witness.dispose(); return { status: 'denied' }; }
  let revoked = false, closeAttempted = false, preparationAttempted = false, finished = false;
  let resolve!: () => void;
  const done = new Promise<void>(settle => { resolve = settle; });
  const liveOwner = () => {
    if (revoked || signal?.aborted || owner.isDestroyed()) return false;
    const context = windowContextRegistry.getContextForWindow(owner), lifecycle = windowContextRegistry.getWindowLifecycle(owner);
    return context?.id === scope.profile_id && context.partition === source.partition && context.status === 'active' &&
      lifecycle?.ownerProfileId === scope.profile_id && lifecycle.partition === source.partition && ['active', 'closing'].includes(lifecycle.state) &&
      tabDomain.getWindow(scope.window_id)?.closingPolicy === 'close-window' && Boolean(witness.readback());
  };
  const beforeTabClose = () => liveOwner() && browserTabs.get(scope.tab_id) === source && source.view?.webContents === contents && !contents.isDestroyed() &&
    !source.closing && !source.isPinned && !source.pendingSensitiveAction && !source.beforeUnloadPending && !source.beforeUnloadPromptPending && !isProtectedAuthUrl(contents.getURL()) &&
    tabDomain.getWindow(scope.window_id)?.revision === policy.revision && getActiveTabIdForWindow(scope.window_id) === scope.tab_id &&
    [...browserTabs.values()].filter(tab => tab.windowId === scope.window_id).length === 1;
  const coordinator: TaskWindowCloseCoordinator = {
    closeTab: async tabId => {
      if (tabId !== scope.tab_id || !beforeTabClose() || !await current() || !beforeTabClose()) return false;
      const permit = Object.freeze({});
      taskClosePermits.set(permit, { scope, targetId: scope.tab_id, used: false, signal, terminalCurrent: beforeTabClose });
      try { return await closeTabAndWait(tabId, { [taskClosePermitKey]: permit, applyLastTabPolicy: false }); }
      finally { taskClosePermits.delete(permit); }
    },
    canCommit: () => liveOwner() && contents.isDestroyed() && !browserTabs.has(scope.tab_id) &&
      ![...browserTabs.values()].some(tab => tab.windowId === scope.window_id) && !getActiveTabIdForWindow(scope.window_id),
    finish: (committed = false) => { if (!committed && !finished) { finished = true; resolve(); } },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingForPhysicalClose = false;
  let nativeDecisionPending = false;
  let settlePhysicalTimeout!: () => void;
  const physicalTimeout = new Promise<void>(settle => { settlePhysicalTimeout = settle; });
  const armPhysicalTimeout = () => {
    clearTimeout(timer);
    if (waitingForPhysicalClose && !nativeDecisionPending && !revoked && !finished) timer = setTimeout(() => { revoked = true; settlePhysicalTimeout(); }, 5000);
  };
  const decisionObserver: NativeCloseDecisionObserver = {
    start: () => { nativeDecisionPending = true;clearTimeout(timer); },
    finish: () => { nativeDecisionPending = false;armPhysicalTimeout(); },
  };
  const interrupt = () => { revoked = true; resolve(); };
  const onWindowClosed = () => coordinator.finish();
  // Context checks are host callbacks too: a lost reply must not retain the capability indefinitely.
  const current = async () => {
    let currentTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([Promise.resolve().then(isCurrent), done.then(() => false),
        new Promise<false>(settle => { currentTimer = setTimeout(() => settle(false), 3000); })]);
    } finally { if (currentTimer) clearTimeout(currentTimer); }
  };
  try {
    signal?.addEventListener('abort', interrupt, { once: true });
    if (signal?.aborted) return { status: 'denied' };
    if (!await current() || !beforeTabClose()) return { status: 'denied' };
    // Reserve before invoking asynchronous preparation: an uncertain accepted ACK must not permit replay.
    used.add(key); usedTaskWindowCloseReceipts.set(contents, used);
    preparationAttempted = true;
    let preparationTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const prepared = await Promise.race([prepare(witness.preparation), done.then(() => { throw new Error('Terminal preparation cancelled'); }),
        new Promise<never>((_resolve, reject) => { preparationTimer = setTimeout(() => reject(new Error('Terminal preparation expired')), 5000); })]);
      if (!prepared || prepared.schema_version !== 1 || prepared.stage !== 'prepared' || prepared.closed !== false ||
          !isBrowserToolScope(prepared.scope) || Object.keys(scope).some(key => scope[key as keyof BrowserToolScope] !== prepared.scope[key as keyof BrowserToolScope]) ||
          prepared.action_id !== receipt.action_id || prepared.command_sha256 !== receipt.command_sha256 ||
          prepared.evidence_sha256 !== terminalWindowCloseDigest(witness.preparation) || prepared.state?.task_id !== scope.task_id || prepared.state.status !== 'Executing') {
        return { status: 'unknown', evidence: witness.readback() };
      }
    } finally { if (preparationTimer) clearTimeout(preparationTimer); }
    if (!await current() || !beforeTabClose() || taskWindowCloseCoordinators.has(owner)) return { status: 'unknown', evidence: witness.readback() };
    taskWindowCloseCoordinators.set(owner, { claimed: false, coordinator });
    if (signal?.aborted) return { status: 'unknown', evidence: witness.readback() };
    owner.once('closed', onWindowClosed);
    const decisions = nativeCloseDecisionObservers.get(contents) ?? new Set<NativeCloseDecisionObserver>();
    decisions.add(decisionObserver);nativeCloseDecisionObservers.set(contents,decisions);
    waitingForPhysicalClose = true;armPhysicalTimeout();
    closeAttempted = true; owner.close();
    await Promise.race([done, physicalTimeout]);
    const evidence = witness.readback();
    return { status: evidence?.state.kind === 'window_close_observed' && evidence.state.window_destroyed && evidence.state.closing_tab_destroyed && evidence.state.tab_ids.length === 0 ? 'dispatched' : 'unknown', evidence };
  } catch { return { status: closeAttempted || preparationAttempted ? 'unknown' : 'denied', evidence: preparationAttempted ? witness.readback() : undefined }; }
  finally {
    revoked = true;waitingForPhysicalClose = false;if (timer) clearTimeout(timer);signal?.removeEventListener('abort', interrupt);owner.removeListener('closed', onWindowClosed);
    const decisions = nativeCloseDecisionObservers.get(contents);decisions?.delete(decisionObserver);if (decisions?.size===0) nativeCloseDecisionObservers.delete(contents);
    // A coordinator holding this object still sees revoked=true after timeout/cancel.
    if (taskWindowCloseCoordinators.get(owner)?.coordinator === coordinator) taskWindowCloseCoordinators.delete(owner);
    witness.dispose();
  }
}
