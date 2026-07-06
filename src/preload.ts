import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronBrowser', {
  // Browser control (active tab)
  navigate: (url: string) => ipcRenderer.invoke('browser-navigate', url),
  goBack: () => ipcRenderer.invoke('browser-go-back'),
  goForward: () => ipcRenderer.invoke('browser-go-forward'),
  reload: () => ipcRenderer.invoke('browser-reload'),
  getURL: () => ipcRenderer.invoke('browser-get-url'),
  setBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('browser-set-bounds', bounds),
  updateLayout: (panelWidth: number) => ipcRenderer.invoke('browser-update-layout', panelWidth),
  openDevTools: () => ipcRenderer.invoke('browser-open-devtools'),
  closeDevTools: () => ipcRenderer.invoke('browser-close-devtools'),
  toggleDevTools: () => ipcRenderer.invoke('browser-toggle-devtools'),
  show: () => ipcRenderer.invoke('browser-show'),
  hide: () => ipcRenderer.invoke('browser-hide'),
  
  // Tab management
  createTab: (url?: string) => ipcRenderer.invoke('tab-create', url),
  closeTab: (tabId: string) => ipcRenderer.invoke('tab-close', tabId),
  switchTab: (tabId: string) => ipcRenderer.invoke('tab-switch', tabId),
  getTabList: () => ipcRenderer.invoke('tab-get-list'),
  
  // Tab-specific chat
  getTabMessages: (tabId: string) => ipcRenderer.invoke('tab-get-messages', tabId),
  addTabMessage: (tabId: string, message: any) => ipcRenderer.invoke('tab-add-message', tabId, message),
  clearTabMessages: (tabId: string) => ipcRenderer.invoke('tab-clear-messages', tabId),
  
  // Browser import
  detectBrowsers: () => ipcRenderer.invoke('browser-import-detect'),
  importBrowserData: (profile: any) => ipcRenderer.invoke('browser-import-data', profile),
  // Model providers
  listProviderModels: (provider?: string) =>
    ipcRenderer.invoke('provider-list-models', provider),
  // Agents
  getAgentStatus: () => ipcRenderer.invoke('agent-status'),
  runBrowserActions: (actions: BrowserActionPayload[]) =>
    ipcRenderer.invoke('agent-browser-run', actions),
  
  // Tab events
  onTabsUpdated: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tabs-list', handler);
    return () => ipcRenderer.removeListener('tabs-list', handler);
  },
  onTabUpdated: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tab-updated', handler);
    return () => ipcRenderer.removeListener('tab-updated', handler);
  },
  onTabMessagesUpdated: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tab-messages-updated', handler);
    return () => ipcRenderer.removeListener('tab-messages-updated', handler);
  },
});

type BrowserActionPayload =
  | { type: 'goto'; url: string }
  | { type: 'waitFor'; selector: string; timeoutMs?: number }
  | { type: 'click'; selector: string; waitForVisible?: boolean }
  | { type: 'type'; selector: string; text: string; submit?: boolean; replace?: boolean }
  | { type: 'scroll'; selector?: string; amount?: number }
  | { type: 'pause'; durationMs: number };
