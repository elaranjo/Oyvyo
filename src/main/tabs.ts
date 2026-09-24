import { BrowserView } from 'electron';
import type { BrowserWindow } from 'electron';
import { t } from '../i18n/i18n';
import { settingsCache } from './settings';
import {
  createSecureBrowserViewOptions,
  createSecureBrowserWindowOptions,
} from '../security/web_content_config';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { isProtectedAuthUrl } from '../security/protected_auth';
import type {
  CommandExecutionSummary,
  PlanStep,
} from '../ai/assistant_response';

import type {
  NavigationSnapshot,
  DocumentStatus,
  ErrorCategory,
  CertErrorDetails,
} from '../navigation/types';
import { classifyOriginSecurity } from '../navigation/origin_security';
import { storeNavigationError } from '../navigation/error_page';
import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import { findSessionManager } from '../tools/find_session';

export interface ChatMessage {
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
  id: string;
  view: BrowserView;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  messages: ChatMessage[];
  popups?: Set<BrowserWindow>;
  revision?: number;
  snapshot?: NavigationSnapshot;
  certError?: CertErrorDetails;
  attemptedUrl?: string;
  pendingUrl?: string;
  errorCategory?: ErrorCategory;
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

export function getToolbarHeight(): number {
  return currentToolbarHeight;
}

export function setToolbarHeight(height: number): void {
  currentToolbarHeight = height;
}

export const TOOLBAR_HEIGHT = DEFAULT_TOOLBAR_HEIGHT; // Tab bar + Bookmark bar + Toolbar + borders

// --- Tabs runtime (dependency injection) ---------------------------------
// main.ts owns mainWindow/extensions state and registers accessors so this
// module (and its peers) can reach them without a circular runtime import.
export interface TabsRuntime {
  getMainWindow: () => BrowserWindow | null;
  isBusy: () => boolean;
  getBrowserManager?: () => any;
  getHistoryService?: () => any;
  getSessionCoordinator?: () => any;
}

let tabsRuntime: TabsRuntime = {
  getMainWindow: () => null,
  isBusy: () => false,
  getBrowserManager: () => null,
  getHistoryService: () => null,
  getSessionCoordinator: () => null,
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

export function goToTabHistoryIndex(index: number, tabId?: string): boolean {
  const targetId = tabId || activeTabId;
  if (!targetId) return false;
  const tab = browserTabs.get(targetId);
  if (!tab || !tab.view || !tab.view.webContents || tab.view.webContents.isDestroyed?.()) return false;

  const wc = tab.view.webContents as any;
  if (wc.navigationHistory && typeof wc.navigationHistory.goToIndex === 'function') {
    wc.navigationHistory.goToIndex(index);
    notifyNavigationState();
    return true;
  } else if (typeof wc.goToIndex === 'function') {
    wc.goToIndex(index);
    notifyNavigationState();
    return true;
  } else if (typeof wc.goToOffset === 'function') {
    const currentIdx = typeof wc.getActiveIndex === 'function' ? wc.getActiveIndex() : 0;
    wc.goToOffset(index - currentIdx);
    notifyNavigationState();
    return true;
  }
  return false;
}

export function notifyNavigationState(): void {
  const win = getMainWindow();
  if (win && !win.isDestroyed()) {
    const state = getTabNavigationState();
    win.webContents.send('navigation-state-changed', state);
    if (activeTabId) {
      const activeTab = browserTabs.get(activeTabId);
      if (activeTab) {
        const snap = activeTab.snapshot || updateTabSnapshot(activeTab);
        win.webContents.send('navigation:snapshot-changed', snap);
      }
    }
  }
}

export function getMainWindow(): BrowserWindow | null {
  return tabsRuntime.getMainWindow();
}

export function getMainWindowRef(): BrowserWindow | null {
  return getMainWindow();
}

const browserTabs: Map<string, BrowserTab> = new Map();
let activeTabId: string | null = null;
let currentPanelWidth = 0;

export function notifySessionChanged(): void {
  const sc = tabsRuntime.getSessionCoordinator?.();
  const mainWindow = getMainWindow();
  if (!sc || !mainWindow || mainWindow.isDestroyed()) return;

  const context = windowContextRegistry.getContextForWindow(mainWindow);
  if (!context) return;

  const tabList = Array.from(browserTabs.values());
  const activeIndex = activeTabId ? tabList.findIndex((t) => t.id === activeTabId) : 0;
  const bounds = mainWindow.getBounds();

  sc.notifyTabsChanged(context, [
    {
      id: `win-${mainWindow.id}`,
      tabs: tabList.map((t) => ({
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
      })),
      activeTabIndex: activeIndex >= 0 ? activeIndex : 0,
      bounds,
      isMaximized: mainWindow.isMaximized(),
      partition: context.partition,
    },
  ]);
}

export interface ClosedTabInfo {
  url: string;
  title: string;
}


const closedTabsHistory: ClosedTabInfo[] = [];

export function getClosedTabsHistory(): ClosedTabInfo[] {
  return closedTabsHistory;
}

export function reorderTabs(orderedIds: string[]): boolean {
  // Validate that all IDs in orderedIds exist in browserTabs
  const validIds = orderedIds.filter(id => browserTabs.has(id));
  if (validIds.length === 0 && browserTabs.size > 0) return false;

  // Add any remaining tabs not in orderedIds to the end
  for (const id of browserTabs.keys()) {
    if (!validIds.includes(id)) {
      validIds.push(id);
    }
  }

  // Re-populate Map in the new order
  const newMap = new Map<string, BrowserTab>();
  for (const id of validIds) {
    const tab = browserTabs.get(id);
    if (tab) {
      newMap.set(id, tab);
    }
  }

  browserTabs.clear();
  for (const [id, tab] of newMap.entries()) {
    browserTabs.set(id, tab);
  }

  // Notify renderer of updated tabs list
  notifyTabsList();
  notifySessionChanged();
  return true;
}

export function notifyTabsList(): void {
  const mainWindow = getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    const tabs = Array.from(browserTabs.values()).map(t => {
      const snap = t.snapshot || updateTabSnapshot(t);
      return {
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        isLoading: t.isLoading,
        snapshot: snap,
      };
    });
    mainWindow.webContents.send('tabs-list', { tabs, activeTabId });
  }
}

export function reopenClosedTab(): string | null {
  if (closedTabsHistory.length === 0) {
    return null;
  }
  const lastClosed = closedTabsHistory.pop();
  if (!lastClosed || !lastClosed.url) {
    return null;
  }
  const newTabId = createTab(lastClosed.url);
  if (newTabId) {
    switchToTab(newTabId);
    notifyTabsList();
  }
  return newTabId;
}

export function switchNextTab(): boolean {
  if (browserTabs.size <= 1 || !activeTabId) return false;
  const tabIds = Array.from(browserTabs.keys());
  const currentIndex = tabIds.indexOf(activeTabId);
  if (currentIndex === -1) return false;
  const nextIndex = (currentIndex + 1) % tabIds.length;
  const nextTabId = tabIds[nextIndex];
  if (switchToTab(nextTabId)) {
    notifyTabsList();
    return true;
  }
  return false;
}

export function switchPreviousTab(): boolean {
  if (browserTabs.size <= 1 || !activeTabId) return false;
  const tabIds = Array.from(browserTabs.keys());
  const currentIndex = tabIds.indexOf(activeTabId);
  if (currentIndex === -1) return false;
  const prevIndex = (currentIndex - 1 + tabIds.length) % tabIds.length;
  const prevTabId = tabIds[prevIndex];
  if (switchToTab(prevTabId)) {
    notifyTabsList();
    return true;
  }
  return false;
}

export function switchToTabIndex(index: number): boolean {
  const tabIds = Array.from(browserTabs.keys());
  if (tabIds.length === 0) return false;

  // If index is 8 (representing 9th tab in 1-based or last tab) and tabIds.length <= 8, or index >= tabIds.length
  let targetTabId: string | undefined;
  if (index === 8 || index >= tabIds.length) {
    // Cmd+9 / index 8 refers to last tab in browser conventions if less than 9 tabs
    targetTabId = tabIds[Math.min(index, tabIds.length - 1)];
  } else if (index >= 0 && index < tabIds.length) {
    targetTabId = tabIds[index];
  }

  if (targetTabId && targetTabId !== activeTabId) {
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
}): boolean {
  if (input.type !== 'keyDown' && input.type !== 'rawKeyDown') {
    return false;
  }

  const isMac = process.platform === 'darwin';
  const primaryModifier = isMac ? input.meta : input.control;
  const key = input.key.toLowerCase();

  // 1. Cmd+T / Ctrl+T -> New Tab
  if (primaryModifier && !input.shift && !input.alt && key === 't') {
    const newTabId = createTab();
    if (newTabId) {
      switchToTab(newTabId);
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        const tabs = Array.from(browserTabs.values()).map(t => ({
          id: t.id,
          url: t.url,
          title: t.title,
          favicon: t.favicon,
          isLoading: t.isLoading,
        }));
        win.webContents.send('tabs-list', { tabs, activeTabId: newTabId });
      }
    }
    return true;
  }

  // 2. Cmd+Shift+T / Ctrl+Shift+T -> Reopen closed tab
  if (primaryModifier && input.shift && !input.alt && key === 't') {
    return !!reopenClosedTab();
  }

  // 3. Cmd+W / Ctrl+W -> Close active tab
  if (primaryModifier && !input.shift && !input.alt && key === 'w') {
    if (activeTabId) {
      closeTab(activeTabId);
      return true;
    }
  }

  // 4. Ctrl+Tab or Cmd+Option+Right / Cmd+Shift+] -> Next Tab
  if (
    (!input.shift && input.control && (key === 'tab' || input.code === 'Tab')) ||
    (isMac && input.meta && input.alt && (key === 'arrowright' || input.code === 'ArrowRight')) ||
    (isMac && input.meta && input.shift && (key === ']' || key === '}')) ||
    (input.control && (key === 'pagedown' || input.code === 'PageDown'))
  ) {
    return switchNextTab();
  }

  // 5. Ctrl+Shift+Tab or Cmd+Option+Left / Cmd+Shift+[ -> Previous Tab
  if (
    (input.shift && input.control && (key === 'tab' || input.code === 'Tab')) ||
    (isMac && input.meta && input.alt && (key === 'arrowleft' || input.code === 'ArrowLeft')) ||
    (isMac && input.meta && input.shift && (key === '[' || key === '{')) ||
    (input.control && (key === 'pageup' || input.code === 'PageUp'))
  ) {
    return switchPreviousTab();
  }

  // 6. Cmd+1..9 / Ctrl+1..9 -> Switch to Tab index (1 to 9)
  if (primaryModifier && !input.shift && !input.alt) {
    const digitMatch = key.match(/^[1-9]$/);
    if (digitMatch) {
      const num = parseInt(digitMatch[0], 10);
      if (num === 9) {
        // Tab 9 is last tab
        return switchToTabIndex(8);
      } else {
        return switchToTabIndex(num - 1);
      }
    }
  }

  // 7. Cmd+H / Ctrl+H or Cmd+Y -> History
  if (primaryModifier && !input.shift && !input.alt && (key === 'h' || key === 'y')) {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('open-history-modal');
    }
    return true;
  }

  // 8. Cmd+J / Ctrl+J -> Downloads
  if (primaryModifier && !input.shift && !input.alt && key === 'j') {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('open-downloads-modal');
    }
    return true;
  }

  // 9. Cmd+L / Ctrl+L -> Focus Omnibox
  if (primaryModifier && !input.shift && !input.alt && key === 'l') {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('navigation:focus-location');
    }
    return true;
  }

  // 10. Cmd+R / Ctrl+R / F5 -> Reload
  if ((primaryModifier && !input.shift && !input.alt && key === 'r') || key === 'f5') {
    if (activeTabId) {
      const tab = browserTabs.get(activeTabId);
      if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.reload();
        return true;
      }
    }
  }

  // 11. Cmd+Shift+R / Ctrl+Shift+R -> Reload ignoring cache
  if (primaryModifier && input.shift && !input.alt && key === 'r') {
    if (activeTabId) {
      const tab = browserTabs.get(activeTabId);
      if (tab?.view?.webContents && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.reloadIgnoringCache();
        return true;
      }
    }
  }

  // 12. Alt+Left / Cmd+[ / Cmd+Left -> Back
  if (
    (!input.shift && input.alt && (key === 'arrowleft' || input.code === 'ArrowLeft')) ||
    (isMac && input.meta && !input.shift && (key === 'arrowleft' || key === '['))
  ) {
    if (activeTabId) {
      const tab = browserTabs.get(activeTabId);
      if (tab?.view?.webContents && !tab.view.webContents.isDestroyed() && tab.view.webContents.canGoBack()) {
        tab.view.webContents.goBack();
        return true;
      }
    }
  }

  // 13. Alt+Right / Cmd+] / Cmd+Right -> Forward
  if (
    (!input.shift && input.alt && (key === 'arrowright' || input.code === 'ArrowRight')) ||
    (isMac && input.meta && !input.shift && (key === 'arrowright' || key === ']'))
  ) {
    if (activeTabId) {
      const tab = browserTabs.get(activeTabId);
      if (tab?.view?.webContents && !tab.view.webContents.isDestroyed() && tab.view.webContents.canGoForward()) {
        tab.view.webContents.goForward();
        return true;
      }
    }
  }

  // 14. Escape -> Stop loading if active tab is loading
  if (key === 'escape') {
    if (activeTabId) {
      const tab = browserTabs.get(activeTabId);
      if (tab?.isLoading && tab.view?.webContents && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.stop();
        return true;
      }
    }
  }

  return false;
}

export function getBrowserTabs(): Map<string, BrowserTab> {
  return browserTabs;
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
          console.log(`[TabSleeper] 💤 Aba inativa suspensa (${id}: ${tab.url})`);
        }
      } catch (err) {
        console.warn(`[TabSleeper] Erro ao suspender aba ${id}:`, err);
      }
    }
  }

  return discardedCount;
}

export function getActiveTabId(): string | null {
  return activeTabId;
}

export function getPanelWidth(): number {
  return currentPanelWidth;
}

const activeOverlays = new Set<string>();

export function setOverlayState(id: string, active: boolean): void {
  const wasActive = activeOverlays.size > 0;
  if (active) {
    activeOverlays.add(id);
  } else {
    activeOverlays.delete(id);
  }
  const isNowActive = activeOverlays.size > 0;
  const mainWindow = getMainWindow();

  if (!wasActive && isNowActive) {
    const activeTab = getActiveTab();
    if (activeTab && activeTab.view && !activeTab.view.webContents.isDestroyed()) {
      // 1. Immediately send cached preview if available
      if (activeTab.previewDataUrl && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tab-preview-updated', {
          tabId: activeTab.id,
          dataUrl: activeTab.previewDataUrl,
        });
      }

      // 2. Capture fresh page snapshot
      if (typeof activeTab.view.webContents.capturePage === 'function') {
        activeTab.view.webContents
          .capturePage()
          .then((image) => {
            if (image && typeof image.isEmpty === 'function' && !image.isEmpty()) {
              activeTab.previewDataUrl = image.toDataURL();
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('tab-preview-updated', {
                  tabId: activeTab.id,
                  dataUrl: activeTab.previewDataUrl,
                });
              }
            }
          })
          .catch((err) => {
            console.warn('[Tabs] Failed to capture page for overlay:', err);
          });
      }
    }
  } else if (wasActive && !isNowActive) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tab-preview-updated', {
        tabId: activeTabId,
        dataUrl: null,
      });
    }
  }

  updateAllTabsBounds();
}

export function isOverlayActive(): boolean {
  return activeOverlays.size > 0;
}

let currentCanvasBounds: { x: number; y: number; width: number; height: number } | null = null;

export function setCanvasBounds(bounds: { x: number; y: number; width: number; height: number }): void {
  currentCanvasBounds = bounds;
  updateAllTabsBounds();
}

export function updateAllTabsBounds(): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const windowBounds = mainWindow.getContentBounds();
  const th = getToolbarHeight();
  const isHidden = activeOverlays.size > 0;
  
  let newBounds: { x: number; y: number; width: number; height: number };

  if (isHidden) {
    newBounds = { x: 0, y: th, width: 0, height: 0 };
  } else if (currentCanvasBounds && currentCanvasBounds.width > 0 && currentCanvasBounds.height > 0) {
    newBounds = {
      x: Math.max(0, Math.round(currentCanvasBounds.x)),
      y: Math.max(0, Math.round(currentCanvasBounds.y)),
      width: Math.max(0, Math.round(currentCanvasBounds.width)),
      height: Math.max(0, Math.round(currentCanvasBounds.height)),
    };
  } else {
    newBounds = {
      x: 0,
      y: th,
      width: Math.max(0, windowBounds.width - currentPanelWidth),
      height: Math.max(0, windowBounds.height - th),
    };
  }

  for (const tab of browserTabs.values()) {
    try {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.setBounds(newBounds);
      }
    } catch (err) {
      console.warn('[Tabs] Failed to set bounds on tab:', tab.id, err);
    }
  }

  if (overlayView && !overlayView.webContents.isDestroyed()) {
    try {
      overlayView.setBounds(newBounds);
    } catch (err) {
      console.warn('[Tabs] Failed to set bounds on overlay view:', err);
    }
  }
}

export function setPanelWidth(width: number): void {
  currentPanelWidth = width;
  updateAllTabsBounds();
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
  const mainWindow = getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-messages-updated', {
      tabId,
      messages: tab.messages,
    });
  }
  return true;
}

// --- Overlay BrowserView -------------------------------------------------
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

  overlayView = new BrowserView(
    createSecureBrowserViewOptions('overlay')
  );

  overlayView.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(overlayHtml(t('overlay.busy', undefined, settingsCache.language as any)))}`);
  return overlayView;
}

export function updateOverlayState(isBusy: boolean): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;

  // O overlay era um BrowserView adicional. Isso criava um target CDP
  // concorrente e podia cobrir a página visível durante a execução. O estado
  // ocupado já é exibido pelo painel de chat; não criar outro documento.
  if (isBusy) return;

  if (overlayView) {
      mainWindow.removeBrowserView(overlayView);
      // Destroy the overlay's webContents so busy-toggles don't accumulate
      // memory: removeBrowserView only drops the window's reference, leaving
      // the webContents alive in the render process.
      try {
        if (!overlayView.webContents.isDestroyed()) {
          overlayView.webContents.close();
        }
      } catch (error) {
        // View might already be destroyed, ignore error
      }
      overlayView = null;
  }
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
  } catch {}
`;

export function immunizeWebContents(webContents: any, initialUrl?: string): void {
  if (!webContents || typeof webContents.on !== 'function') return;

  let protectedNavigation = isProtectedAuthUrl(initialUrl);

  try {
    webContents.on('enter-html-full-screen', (event: any) => {
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      try {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.setFullScreen(false);
        }
      } catch {}
    });
  } catch {}

  const inject = () => {
    try {
      const currentUrl = typeof webContents.getURL === 'function' ? webContents.getURL() : undefined;
      if (protectedNavigation || isProtectedAuthUrl(currentUrl)) return;
      if (!webContents.isDestroyed?.() && typeof webContents.executeJavaScript === 'function') {
        webContents.executeJavaScript(IMMUNIZE_WINDOW_SCRIPT).catch(() => {});
      }
    } catch {}
  };

  try {
    webContents.on('did-start-navigation', (_event: unknown, url: string, _isInPlace: boolean, isMainFrame: boolean) => {
      if (isMainFrame !== false) protectedNavigation = isProtectedAuthUrl(url);
    });
    webContents.on('dom-ready', inject);
  } catch {}

  inject();
}

export function createTab(
  url: string = 'aether://newtab',
  profileContext?: ProfileContext,
  options?: { background?: boolean }
): string {
  const mainWindow = getMainWindow();
  if (!mainWindow) {
    // eslint-disable-next-line no-console
    console.log('[Tab] No main window available');
    return '';
  }

  const context = profileContext ?? windowContextRegistry.getContextForWindow(mainWindow);
  const partition = context?.partition;

  const tabId = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  const view = new BrowserView(
    createSecureBrowserViewOptions('browser_tab', {
      webPreferences: partition ? { partition } : {},
    })
  );

  if (context) {
    windowContextRegistry.bindWebContents(view.webContents, context);
  }

  const popups = new Set<BrowserWindow>();

  const tab: BrowserTab = {
    id: tabId,
    view,
    url,
    title: t('tab.new', undefined, settingsCache.language as any),
    isLoading: false,
    messages: [],
    popups,
  };

  updateTabSnapshot(tab);
  browserTabs.set(tabId, tab);
  mainWindow.addBrowserView(view);
  pageToolsDispatcher.attachTabEventListeners(tab, context?.id || 'default');

  // Helper para registrar e gerenciar popups filhos
  const registerChildPopup = (childWindow: BrowserWindow, initialUrl?: string) => {
    popups.add(childWindow);
    if (context) {
      windowContextRegistry.bindWebContents(childWindow.webContents, context);
    }
    immunizeWebContents(childWindow.webContents, initialUrl);
    childWindow.once('closed', () => {
      popups.delete(childWindow);
    });

    childWindow.webContents.setWindowOpenHandler((childDetails) => {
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
      const newTabId = createTab(childDetails.url, context);
      if (newTabId) {
        switchToTab(newTabId);
      }
      return { action: 'deny' };
    });
  };

  // Intercept window.open and links with target="_blank"
  view.webContents.setWindowOpenHandler((details) => {
    if (isPopupRequest(details)) {
      // eslint-disable-next-line no-console
      console.log('[Tab] Allowing popup window for:', details.url);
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
    console.log('[Tab] Intercepted new window request (opening as tab):', details.url);
    const newTabId = createTab(details.url, context);
    if (newTabId) {
      switchToTab(newTabId);
    }
    return { action: 'deny' };
  });

  view.webContents.on('did-create-window', (childWindow, createDetails) => {
    // eslint-disable-next-line no-console
    console.log('[Tab] Child popup window created for URL:', (createDetails as any)?.url);
    registerChildPopup(childWindow, (createDetails as any)?.url);
  });

  // Ensure newly created tab immediately respects the current canvas bounds or fallback
  const windowBounds = mainWindow.getContentBounds();
  const th = getToolbarHeight();
  const initialBounds = currentCanvasBounds && currentCanvasBounds.width > 0 && currentCanvasBounds.height > 0
    ? {
        x: Math.max(0, Math.round(currentCanvasBounds.x)),
        y: Math.max(0, Math.round(currentCanvasBounds.y)),
        width: Math.max(0, Math.round(currentCanvasBounds.width)),
        height: Math.max(0, Math.round(currentCanvasBounds.height)),
      }
    : {
        x: 0,
        y: th,
        width: Math.max(0, windowBounds.width - currentPanelWidth),
        height: Math.max(0, windowBounds.height - th),
      };
  view.setBounds(initialBounds);

  // Listen for loading events
  view.webContents.on('did-start-loading', () => {
    tab.isLoading = true;
    updateTabSnapshot(tab);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: true });
    }
  });

  // Listen for navigation start
  view.webContents.on('did-start-navigation', (_event, navUrl, _isInPlace, isMainFrame) => {
    if (isMainFrame !== false) {
      tab.pendingUrl = navUrl;
      tab.isLoading = true;
      updateTabSnapshot(tab);
      if (activeTabId === tabId) {
        notifyNavigationState();
      }
      if (isProtectedAuthUrl(navUrl)) {
        const bm = tabsRuntime.getBrowserManager?.();
        void bm?.detachFromTab?.(tabId);
      }
    }
  });

  // Intercept keyboard shortcuts even when focus is inside the web content
  view.webContents.on('before-input-event', (event, input) => {
    if (handleTabKeyboardShortcut(input)) {
      event.preventDefault();
    }
  });

  // Impedir terminantemente que scripts da página web redimensionem ou maximizem a janela do navegador
  immunizeWebContents(view.webContents, url);

  view.webContents.on('did-stop-loading', () => {
    tab.isLoading = false;
    updateTabSnapshot(tab);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
    if (activeTabId === tabId) {
      notifyNavigationState();
    }
    if (typeof view.webContents.capturePage === 'function' && !view.webContents.isDestroyed()) {
      view.webContents
        .capturePage()
        .then((image) => {
          if (image && typeof image.isEmpty === 'function' && !image.isEmpty()) {
            tab.previewDataUrl = image.toDataURL();
            if (isOverlayActive() && activeTabId === tabId && win && !win.isDestroyed()) {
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
    tab.isLoading = false;
    if (isMainFrame !== false) {
      tab.errorCategory = categorizeErrorCode(errorCode, errorDescription);
      tab.attemptedUrl = validatedURL || tab.url;
      updateTabSnapshot(tab);
    }
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
    if (activeTabId === tabId) {
      notifyNavigationState();
    }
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
      if (activeTabId === tabId) {
        notifyNavigationState();
      }
    } catch {
      // ignore
    }
  });

  // Listen for navigation events
  view.webContents.on('did-navigate', (_event, url) => {
    tab.url = url;
    tab.pendingUrl = undefined;
    tab.attemptedUrl = undefined;
    tab.errorCategory = undefined;
    tab.certError = undefined;
    updateTabSnapshot(tab);

    if (isProtectedAuthUrl(url)) {
      const bm = tabsRuntime.getBrowserManager?.();
      void bm?.detachFromTab?.(tabId);
    }
    const win = getMainWindow();
    if (win && activeTabId === tabId) {
      win.webContents.send('tab-updated', { id: tabId, url, title: tab.title, favicon: tab.favicon, snapshot: tab.snapshot });
      notifyNavigationState();
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs) {
      hs.handleNavigation({
        webContents: view.webContents,
        url,
        isMainFrame: true,
        title: tab.title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to record history navigation:', err);
      });
    }
    notifySessionChanged();
  });

  view.webContents.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    tab.pendingUrl = undefined;
    updateTabSnapshot(tab);

    if (isProtectedAuthUrl(url)) {
      const bm = tabsRuntime.getBrowserManager?.();
      void bm?.detachFromTab?.(tabId);
    }
    const win = getMainWindow();
    if (win && activeTabId === tabId) {
      win.webContents.send('tab-updated', { id: tabId, url, title: tab.title, favicon: tab.favicon, snapshot: tab.snapshot });
      notifyNavigationState();
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs) {
      hs.handleNavigation({
        webContents: view.webContents,
        url,
        isMainFrame: true,
        title: tab.title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to record history in-page navigation:', err);
      });
    }
    notifySessionChanged();
  });

  // Listen for title updates
  view.webContents.on('page-title-updated', (_event, title) => {
    tab.title = title;
    updateTabSnapshot(tab);
    const win = getMainWindow();
    if (win) {
      win.webContents.send('tab-updated', { id: tabId, url: tab.url, title, favicon: tab.favicon, snapshot: tab.snapshot });

      // Also update the tabs list
      const tabs = Array.from(browserTabs.values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        isLoading: t.isLoading,
        snapshot: t.snapshot,
      }));
      win.webContents.send('tabs-list', { tabs, activeTabId });
    }

    const hs = tabsRuntime.getHistoryService?.();
    if (hs) {
      hs.handleTitleUpdate({
        webContents: view.webContents,
        url: tab.url,
        title,
        favicon: tab.favicon,
      }).catch((err: unknown) => {
        console.warn('[Tabs] Failed to update history title:', err);
      });
    }
    notifySessionChanged();
  });

  // Listen for favicon updates
  view.webContents.on('page-favicon-updated', (_event, favicons) => {
    if (favicons && favicons.length > 0) {
      tab.favicon = favicons[0];
      updateTabSnapshot(tab);
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('tab-updated', {
          id: tabId,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
          snapshot: tab.snapshot,
        });

        const tabs = Array.from(browserTabs.values()).map(t => ({
          id: t.id,
          url: t.url,
          title: t.title,
          favicon: t.favicon,
          isLoading: t.isLoading,
          snapshot: t.snapshot,
        }));
        win.webContents.send('tabs-list', { tabs, activeTabId });
      }
    }
  });

  // Load URL
  view.webContents.loadURL(url).catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[Tab] Failed to load URL:', err);
  });

  // eslint-disable-next-line no-console
  console.log('[Tab] Created:', tabId);

  notifySessionChanged();
  return tabId;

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

  // Show the selected view above the other registered views.
  mainWindow.setTopBrowserView(tab.view);
  activeTabId = tabId;
  updateTabSnapshot(tab);

  const ctx = windowContextRegistry.getContextForSender(tab.view.webContents) ?? windowContextRegistry.getContextForWindow(mainWindow);
  pageToolsDispatcher.applyEffectiveZoom(tab, ctx?.id || 'default');

  // Position all BrowserViews correctly, accounting for panel width and dynamic toolbar height
  updateAllTabsBounds();

  // Re-apply overlay if busy, as setBrowserView clears others
  if (tabsRuntime.isBusy()) {
    updateOverlayState(true);
  }

  const bounds = mainWindow.getContentBounds();
  const th = getToolbarHeight();
  // eslint-disable-next-line no-console
  console.log('[Tab] Switched to:', tabId, 'bounds:', {
    x: 0,
    y: th,
    width: Math.max(0, bounds.width - currentPanelWidth),
    height: Math.max(0, bounds.height - th),
  }, 'panelWidth:', currentPanelWidth);
  if (isOverlayActive() && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-preview-updated', {
      tabId: tab.id,
      dataUrl: tab.previewDataUrl || null,
    });
  }
  notifySessionChanged();
  notifyTabsList();
  notifyNavigationState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tab-messages-updated', {
      tabId: tab.id,
      messages: tab.messages || [],
    });
  }
  return true;
}

export function closeTab(tabId: string): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  const mainWindow = getMainWindow();
  const wasActive = activeTabId === tabId;
  const tabIds = Array.from(browserTabs.keys());
  const closingIndex = tabIds.indexOf(tabId);

  if (wasActive) {
    activeTabId = null;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.removeBrowserView(tab.view);
    } catch (error) {
      // View might already be detached, ignore error
    }
  }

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

  // Destroy the view
  try {
    if (!tab.view.webContents.isDestroyed()) {
      // Close the webContents to free resources
      tab.view.webContents.close();
    }
  } catch (error) {
    // View might already be destroyed, ignore error
  }

  // Save closed tab to memory and session coordinator
  if (tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('data:')) {
    closedTabsHistory.push({ url: tab.url, title: tab.title });
    if (closedTabsHistory.length > 50) {
      closedTabsHistory.shift();
    }

    const sc = tabsRuntime.getSessionCoordinator?.();
    if (sc && mainWindow && !mainWindow.isDestroyed()) {
      const context = windowContextRegistry.getContextForWindow(mainWindow);
      if (context) {
        sc.recordClosedTab(context, { url: tab.url, title: tab.title, favicon: tab.favicon }).catch(() => {});
      }
    }
  }

  browserTabs.delete(tabId);

  if (browserTabs.size === 0) {
    activeTabId = null;
  } else if (wasActive) {
    // Switch to adjacent tab (prefer same index, otherwise previous)
    const remainingIds = Array.from(browserTabs.keys());
    const nextIndex = Math.min(closingIndex, remainingIds.length - 1);
    const nextTabId = remainingIds[Math.max(0, nextIndex)];
    if (nextTabId) {
      switchToTab(nextTabId);
    }
  }

  notifyTabsList();
  notifySessionChanged();
  return true;
}
