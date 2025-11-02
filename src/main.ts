import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, BrowserView, ipcMain } from 'electron';
import type { Client } from 'chrome-remote-interface';
import { BrowserManager } from './core/browser_manager';
import { AIControl } from './ai/ai_control_mode';
import { HumanInteraction } from './ai/human_interaction';
import { ActionAgent } from './agents/action_agent';
import { WebSocketBridge } from './ai/websocket_bridge';
import { detectBrowsers, importBrowserData, BrowserProfile } from './browserImporter';

const WS_PORT = Number(process.env.AETHER_WS_PORT ?? 9424);
const REMOTE_MODEL_URL = process.env.AETHER_REMOTE_WS;
const LOG_DIR = path.resolve(process.cwd(), 'logs');
const SESSION_LOG = path.join(
  LOG_DIR,
  `session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
);
const CONSENT_FILE_PREFIX = 'consent-';

// UI Layout Constants
const TOOLBAR_HEIGHT = 170; // Tab bar + Bookmark bar + Toolbar + borders

type SessionLogEntry = Record<string, unknown> & { timestamp: string };

interface AgentExtensions {
  actionAgent: ActionAgent;
  aiControl: AIControl;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface BrowserTab {
  id: string;
  view: BrowserView;
  url: string;
  title: string;
  messages: ChatMessage[];
}

let extensions: AgentExtensions | undefined;
let mainWindow: BrowserWindow | null = null;
const browserTabs: Map<string, BrowserTab> = new Map();
let activeTabId: string | null = null;
let bridge: WebSocketBridge | null = null;

const browserManager = new BrowserManager();
const aiControl = new AIControl();

function ensureLogDirectory(): void {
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
  const noop = async () => {};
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

  const tab: BrowserTab = {
    id: tabId,
    view,
    url,
    title: 'New Tab',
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
    title: 'Aether Browser — AI-Powered Web Browser',
    titleBarStyle: 'hiddenInset', // Hide native title bar on macOS
    trafficLightPosition: { x: 10, y: 10 }, // Position macOS window controls
    webPreferences: {
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false, // Allow loading local files in development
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
    mainWindow.loadURL(
      'data:text/html,<h1>Aether Browser UI bundle missing</h1><p>Run npm run build:ui</p>',
    );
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
      
      // eslint-disable-next-line no-console
      console.log('[Window] Resized, updating BrowserView bounds:', {
        width: windowBounds.width - currentPanelWidth,
        height: windowBounds.height - TOOLBAR_HEIGHT,
        panelWidth: currentPanelWidth,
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
    console.log('[BrowserView] Bounds updated:', bounds);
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
    // eslint-disable-next-line no-console
    console.log('[BrowserView] Layout updated for panel width:', panelWidth, 'new bounds:', newBounds);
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
      mainWindow.setBrowserView(tab.view);
      return { success: true };
    }
  }
  return { success: false };
});

ipcMain.handle('browser-hide', async () => {
  if (mainWindow) {
    mainWindow.setBrowserView(null);
    return { success: true };
  }
  return { success: false };
});

async function initialiseAgents(): Promise<void> {
  const client = (await browserManager.connect()) ?? createClientStub();
  const humanInteraction = new HumanInteraction({ client });

  let lastStatus: { mode: 'AI' | 'USER'; lastAction?: string } | undefined;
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
      };
      bridge?.sendStatus(status);
      if (
        !lastStatus ||
        lastStatus.mode !== status.mode ||
        lastStatus.lastAction !== status.lastAction
      ) {
        appendSessionLog({ event: 'status', ...status });
        lastStatus = status;
      }
    },
  });

  extensions = {
    actionAgent,
    aiControl,
    browserManager,
    humanInteraction,
  };
}

async function bootstrap(): Promise<void> {
  await initialiseAgents();
  if (!extensions) {
    throw new Error('Failed to bootstrap agents');
  }

  bridge = new WebSocketBridge({ agent: extensions.actionAgent });
  bridge.startServer({ port: WS_PORT });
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

  // Initialize Electron UI
  await app.whenReady();
  
  // Enable webSecurity for production, but disable for development
  app.commandLine.appendSwitch('disable-web-security');
  
  await createMainWindow();

  app.on('activate', async () => {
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
    throw new Error('Agents not initialised yet');
  }
  return extensions;
}

void bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('[main] bootstrap failed', error);
  appendSessionLog({ event: 'error', message: String(error) });
});
