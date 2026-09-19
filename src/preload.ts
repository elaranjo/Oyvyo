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
  updateLayout: (panelWidth: number, toolbarHeight?: number) =>
    toolbarHeight !== undefined
      ? ipcRenderer.invoke('browser-update-layout', panelWidth, toolbarHeight)
      : ipcRenderer.invoke('browser-update-layout', panelWidth),
  setToolbarHeight: (height: number) => ipcRenderer.invoke('browser-set-toolbar-height', height),
  toggleDevTools: () => ipcRenderer.invoke('browser-toggle-devtools'),

  // Tab management
  createTab: (url?: string) => ipcRenderer.invoke('tab-create', url),
  closeTab: (tabId: string) => ipcRenderer.invoke('tab-close', tabId),
  switchTab: (tabId: string) => ipcRenderer.invoke('tab-switch', tabId),
  reorderTabs: (tabIds: string[]) => ipcRenderer.invoke('tab-reorder', tabIds),
  reopenClosedTab: () => ipcRenderer.invoke('tab-reopen-closed'),
  switchNextTab: () => ipcRenderer.invoke('tab-switch-next'),
  switchPreviousTab: () => ipcRenderer.invoke('tab-switch-prev'),
  switchTabByIndex: (index: number) => ipcRenderer.invoke('tab-switch-index', index),
  getTabList: () => ipcRenderer.invoke('tab-get-list'),

  // Browser import
  detectBrowsers: () => ipcRenderer.invoke('browser-import-detect'),
  importBrowserData: (profile: any) => ipcRenderer.invoke('browser-import-data', profile),

  // Model providers
  listProviderModels: (provider?: string) =>
    ipcRenderer.invoke('provider-list-models', provider),
  getEmbeddedModelStatus: (modelId?: string) =>
    ipcRenderer.invoke('embedded-model-status', modelId),
  downloadEmbeddedModel: (modelId?: string) =>
    ipcRenderer.invoke('embedded-model-download', modelId),
  onEmbeddedModelProgress: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('embedded-model-progress', handler);
    return () => ipcRenderer.removeListener('embedded-model-progress', handler);
  },

  // Agent Settings (LLM configuration)
  getSettings: () => ipcRenderer.invoke('settings-get'),
  updateSettings: (settings: any) => ipcRenderer.invoke('settings-update', settings),

  // Browser Default Settings & Profiles
  getBrowserSettings: () => ipcRenderer.invoke('browser-settings-get'),
  updateBrowserSettings: (settings: any) => ipcRenderer.invoke('browser-settings-update', settings),
  getCurrentProfile: () => ipcRenderer.invoke('profile-current'),
  listProfiles: () => ipcRenderer.invoke('profile-list'),
  createProfile: (data: { name: string; color?: string; avatar?: string }) =>
    ipcRenderer.invoke('profile-create', data),
  renameProfile: (data: { id: string; name: string }) =>
    ipcRenderer.invoke('profile-rename', data),
  deleteProfile: (profileId: string) =>
    ipcRenderer.invoke('profile-delete-confirmed', { profileId }),
  switchProfile: (profileId: string) =>
    ipcRenderer.invoke('profile-switch', { profileId }),
  checkDefaultBrowser: () => ipcRenderer.invoke('default-browser-check'),
  requestSetDefaultBrowser: () => ipcRenderer.invoke('default-browser-request'),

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
  onTabLoading: (callback: (data: { tabId: string; isLoading: boolean }) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tab-loading', handler);
    return () => ipcRenderer.removeListener('tab-loading', handler);
  },

  // Agent Chat & Status over IPC
  sendChat: (text: string) => ipcRenderer.invoke('agent-send-chat', text),
  abortAgent: () => ipcRenderer.invoke('agent-abort'),
  checkCDP: () => ipcRenderer.invoke('agent-check-cdp'),
  getAgentStatus: () => ipcRenderer.invoke('agent-get-status'),
  onAgentStatus: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('agent-status', handler);
    return () => ipcRenderer.removeListener('agent-status', handler);
  },
  onCdpStatus: (callback: (data: { connected: boolean }) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('cdp-status', handler);
    return () => ipcRenderer.removeListener('cdp-status', handler);
  },
  onPermissionRequest: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('agent-permission-request', handler);
    return () => ipcRenderer.removeListener('agent-permission-request', handler);
  },
  resolvePermission: (requestId: string, approved: boolean) =>
    ipcRenderer.invoke('agent-permission-resolve', { requestId, approved }),

  // Site Permissions
  getSitePermissions: (origin: string, partition?: string) =>
    ipcRenderer.invoke('site-permission-get-for-origin', { origin, partition }),
  setSitePermission: (origin: string, capability: string, decision: string, partition?: string) =>
    ipcRenderer.invoke('site-permission-set-for-origin', { origin, capability, decision, partition }),
  revokeSitePermission: (origin: string, capability: string, partition?: string) =>
    ipcRenderer.invoke('site-permission-revoke', { origin, capability, partition }),
  listAllSitePermissions: (partition?: string) =>
    ipcRenderer.invoke('site-permission-list-all', { partition }),
  resolveSitePermissionPrompt: (requestId: string, decision: 'allow-once' | 'allow-always' | 'deny') =>
    ipcRenderer.invoke('site-permission-prompt-resolve', { requestId, decision }),
  onSitePermissionPrompt: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('site-permission-prompt-requested', handler);
    return () => ipcRenderer.removeListener('site-permission-prompt-requested', handler);
  },

  // Privacy Controls & Site Data
  getPrivacyDataInventory: (partition?: string) =>
    ipcRenderer.invoke('privacy-data-inventory', { partition }),
  clearPrivacyData: (payload: { origin?: string; categories: string[]; timeframe?: string; partition?: string; preservePreferences?: boolean }) =>
    ipcRenderer.invoke('privacy-data-clear', payload),
  getCookiePolicy: (partition?: string) =>
    ipcRenderer.invoke('privacy-cookie-policy-get', { partition }),
  setCookiePolicy: (payload: { blockThirdPartyCookies: boolean; partition?: string }) =>
    ipcRenderer.invoke('privacy-cookie-policy-set', payload),

  // Private Window
  openPrivateWindow: () => ipcRenderer.invoke('private-window-open'),

  platform: process.platform,
  isMac: process.platform === 'darwin',
});

