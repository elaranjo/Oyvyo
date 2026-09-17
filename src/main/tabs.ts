import { BrowserView } from 'electron';
import type { BrowserWindow } from 'electron';
import { t } from '../i18n/i18n';
import { settingsCache } from './settings';
import type {
  CommandExecutionSummary,
  PlanStep,
} from '../ai/assistant_response';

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

export interface BrowserTab {
  id: string;
  view: BrowserView;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  messages: ChatMessage[];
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
}

let tabsRuntime: TabsRuntime = {
  getMainWindow: () => null,
  isBusy: () => false,
  getBrowserManager: () => null,
};

export function registerTabsRuntime(runtime: TabsRuntime): void {
  tabsRuntime = runtime;
}

function getMainWindow(): BrowserWindow | null {
  return tabsRuntime.getMainWindow();
}

export function getMainWindowRef(): BrowserWindow | null {
  return getMainWindow();
}

const browserTabs: Map<string, BrowserTab> = new Map();
let activeTabId: string | null = null;
let currentPanelWidth = 0;

export function getBrowserTabs(): Map<string, BrowserTab> {
  return browserTabs;
}

export function getActiveTabId(): string | null {
  return activeTabId;
}

export function getPanelWidth(): number {
  return currentPanelWidth;
}

export function updateAllTabsBounds(): void {
  const mainWindow = getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const windowBounds = mainWindow.getContentBounds();
  const th = getToolbarHeight();
  const newBounds = {
    x: 0,
    y: th,
    width: Math.max(0, windowBounds.width - currentPanelWidth),
    height: Math.max(0, windowBounds.height - th),
  };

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

  overlayView = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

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

export function createTab(url: string = 'https://www.google.com'): string {
  const mainWindow = getMainWindow();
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
    isLoading: false,
    messages: [],
  };

  browserTabs.set(tabId, tab);
  mainWindow.addBrowserView(view);

  // Ensure newly created tab immediately respects the current panel width and toolbar height
  const windowBounds = mainWindow.getContentBounds();
  const th = getToolbarHeight();
  view.setBounds({
    x: 0,
    y: th,
    width: Math.max(0, windowBounds.width - currentPanelWidth),
    height: Math.max(0, windowBounds.height - th),
  });

  // Listen for loading events
  view.webContents.on('did-start-loading', () => {
    tab.isLoading = true;
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: true });
    }
  });

  // Impedir terminantemente que scripts da página web redimensionem a janela do navegador
  view.webContents.on('dom-ready', () => {
    view.webContents.executeJavaScript(`
      try {
        Object.defineProperty(window, 'resizeTo', { value: () => {}, writable: false, configurable: false });
        Object.defineProperty(window, 'resizeBy', { value: () => {}, writable: false, configurable: false });
      } catch {}
    `).catch(() => {});
  });

  view.webContents.on('did-stop-loading', () => {
    tab.isLoading = false;
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
  });

  view.webContents.on('did-fail-load', () => {
    tab.isLoading = false;
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tab-loading', { tabId, isLoading: false });
    }
  });

  // Listen for navigation events
  view.webContents.on('did-navigate', (_event, url) => {
    tab.url = url;
    const bm = tabsRuntime.getBrowserManager?.();
    if (bm && activeTabId === tabId) void bm.attachToTab(tabId, { url, title: tab.title });
    const win = getMainWindow();
    if (win && activeTabId === tabId) {
      win.webContents.send('tab-updated', { id: tabId, url, title: tab.title });
    }
  });

  view.webContents.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    const bm = tabsRuntime.getBrowserManager?.();
    if (bm && activeTabId === tabId) void bm.attachToTab(tabId, { url, title: tab.title });
    const win = getMainWindow();
    if (win && activeTabId === tabId) {
      win.webContents.send('tab-updated', { id: tabId, url, title: tab.title });
    }
  });

  // Listen for title updates
  view.webContents.on('page-title-updated', (_event, title) => {
    tab.title = title;
    const win = getMainWindow();
    if (win) {
      win.webContents.send('tab-updated', { id: tabId, url: tab.url, title, favicon: tab.favicon });

      // Also update the tabs list
      const tabs = Array.from(browserTabs.values()).map(t => ({
        id: t.id,
        url: t.url,
        title: t.title,
        favicon: t.favicon,
        isLoading: t.isLoading,
      }));
      win.webContents.send('tabs-list', { tabs, activeTabId });
    }
  });

  // Listen for favicon updates
  view.webContents.on('page-favicon-updated', (_event, favicons) => {
    if (favicons && favicons.length > 0) {
      tab.favicon = favicons[0];
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('tab-updated', {
          id: tabId,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
        });

        const tabs = Array.from(browserTabs.values()).map(t => ({
          id: t.id,
          url: t.url,
          title: t.title,
          favicon: t.favicon,
          isLoading: t.isLoading,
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

  // Notificar o BrowserManager para chavear a sessão CDP para a aba ativa
  const bm = tabsRuntime.getBrowserManager?.();
  if (bm && typeof bm.attachToTab === 'function') {
    bm.attachToTab(tabId, { url: tab.url, title: tab.title })
      .then((attachedClient: unknown) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('cdp-status', { connected: Boolean(attachedClient) });
        }
      })
      .catch((err: unknown) => {
        console.warn(`[Tab] Falha ao chavear CDP para a aba ${tabId}:`, err);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('cdp-status', { connected: false });
        }
      });
  }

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
  return true;
}

export function closeTab(tabId: string): boolean {
  const tab = browserTabs.get(tabId);
  if (!tab) return false;
  const mainWindow = getMainWindow();

  // If this is the active tab, hide it
  if (activeTabId === tabId && mainWindow && !mainWindow.isDestroyed()) {
    try {
      activeTabId = null;
    } catch (error) {
      // Window might be closing, ignore error
    }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.removeBrowserView(tab.view);
    } catch (error) {
      // View might already be detached, ignore error
    }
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

  if (activeTabId === null && browserTabs.size > 0) {
    const nextTabId = Array.from(browserTabs.keys())[0];
    switchToTab(nextTabId);
  }

  // eslint-disable-next-line no-console
  console.log('[Tab] Closed:', tabId);

  if (browserTabs.size === 0) {
    activeTabId = null;

    // Ensure renderer is aware of the empty state
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('tabs-list', { tabs: [], activeTabId: null });
      } catch (error) {
        // Ignore errors when window is shutting down
      }
    }
  }
  return true;
}
