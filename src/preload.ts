import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronBrowser', {
  // Browser control (active tab)
  navigate: (url: string) => ipcRenderer.invoke('browser-navigate', url),
  goBack: () => ipcRenderer.invoke('browser-go-back'),
  goForward: () => ipcRenderer.invoke('browser-go-forward'),
  getNavigationState: () => ipcRenderer.invoke('browser-get-navigation-state'),
  goToHistoryIndex: (index: number) => ipcRenderer.invoke('browser-go-to-history-index', index),
  reload: () => ipcRenderer.invoke('browser-reload'),
  getURL: () => ipcRenderer.invoke('browser-get-url'),
  updateLayout: (panelWidth: number, toolbarHeight?: number) =>
    toolbarHeight !== undefined
      ? ipcRenderer.invoke('browser-update-layout', panelWidth, toolbarHeight)
      : ipcRenderer.invoke('browser-update-layout', panelWidth),
  updateCanvasBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('browser-update-canvas-bounds', bounds),
  setToolbarHeight: (height: number) => ipcRenderer.invoke('browser-set-toolbar-height', height),
  setOverlayState: (id: string, active: boolean) => ipcRenderer.invoke('browser-set-overlay-state', id, active),
  setModalOpen: (open: boolean) => ipcRenderer.invoke('browser-set-modal-open', open),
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
  onTabPreviewUpdated: (callback: (data: { tabId: string; dataUrl: string | null }) => void) => {
    const handler = (_event: any, data: { tabId: string; dataUrl: string | null }) => callback(data);
    ipcRenderer.on('tab-preview-updated', handler);
    return () => {
      ipcRenderer.removeListener('tab-preview-updated', handler);
    };
  },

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
  cancelEmbeddedModelDownload: (modelId?: string) =>
    ipcRenderer.invoke('embedded-model-cancel', modelId),
  onEmbeddedModelProgress: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('embedded-model-progress', handler);
    return () => ipcRenderer.removeListener('embedded-model-progress', handler);
  },
  getLayaStatus: () => ipcRenderer.invoke('laya-status'),
  onLayaProgress: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('laya-progress', handler);
    return () => ipcRenderer.removeListener('laya-progress', handler);
  },
    prepareLaya: () => ipcRenderer.invoke('laya-prepare'),

  // Agent Settings (LLM configuration)
  getRustSidecarStatus: () => ipcRenderer.invoke('rust-sidecar-status'),
  onRustSidecarStatus: (callback: (status: { state: string; error?: string; capabilities: string[] }) => void) => {
    const handler = (_event: any, status: { state: string; error?: string; capabilities: string[] }) => callback(status);
    ipcRenderer.on('rust-sidecar-status', handler);
    return () => ipcRenderer.removeListener('rust-sidecar-status', handler);
  },
  getSettings: () => ipcRenderer.invoke('settings-get'),
  updateSettings: (settings: any) => ipcRenderer.invoke('settings-update', settings),
  setChatOpen: (isOpen: boolean) => ipcRenderer.invoke('agent-chat-open-state', isOpen),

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
  onNavigationStateChanged: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('navigation-state-changed', handler);
    return () => ipcRenderer.removeListener('navigation-state-changed', handler);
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
  onPermissionSettled: (callback: (data: { requestId: string; approved: boolean; reason?: string }) => void) => {
    const handler = (_event: any, data: { requestId: string; approved: boolean; reason?: string }) => callback(data);
    ipcRenderer.on('agent-permission-settled', handler);
    return () => ipcRenderer.removeListener('agent-permission-settled', handler);
  },
  resolvePermission: (requestId: string, approved: boolean, reason?: string) =>
    ipcRenderer.invoke('agent-permission-resolve', { requestId, approved, reason }),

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

  // Browser History
  queryHistory: (options?: any) => ipcRenderer.invoke('history-query', options),
  deleteHistoryItem: (urlOrId: string) => ipcRenderer.invoke('history-delete-item', { urlOrId }),
  deleteHistoryRange: (startTime: number, endTime: number) => ipcRenderer.invoke('history-delete-range', { startTime, endTime }),
  clearAllHistory: (clearRelatedData?: boolean) => ipcRenderer.invoke('history-clear-all', { clearRelatedData }),

  // Session Recovery & Recently Closed
  getRecoverableSession: () => ipcRenderer.invoke('session-get-recoverable'),
  restoreCrashSession: () => ipcRenderer.invoke('session-restore-crash'),
  discardCrashSession: () => ipcRenderer.invoke('session-discard-crash'),
  getRecentlyClosedTabs: () => ipcRenderer.invoke('session-get-recently-closed'),
  reopenRecentlyClosedTab: () => ipcRenderer.invoke('session-reopen-closed-tab'),

  // Web Download Management
  queryDownloads: (options?: any) => ipcRenderer.invoke('download-query', options),
  executeDownloadCommand: (id: string, command: string) =>
    ipcRenderer.invoke('download-command', { id, command }),
  onDownloadUpdated: (callback: (event: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('download-updated', handler);
    return () => ipcRenderer.removeListener('download-updated', handler);
  },

  // Omnibox Navigation & Commands
  getNavigationSnapshot: (tabId?: string) => ipcRenderer.invoke('navigation:get-snapshot', tabId),
  getOmniboxSuggestions: (request: any) => ipcRenderer.invoke('navigation:get-suggestions', request),
  executeNavigationCommand: (payload: any) => ipcRenderer.invoke('navigation:execute-command', payload),
  onNavigationSnapshotChanged: (callback: (snapshot: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('navigation:snapshot-changed', handler);
    return () => ipcRenderer.removeListener('navigation:snapshot-changed', handler);
  },
  onFocusLocation: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('navigation:focus-location', handler);
    return () => ipcRenderer.removeListener('navigation:focus-location', handler);
  },

  // Bookmarks Management
  getBookmarksSnapshot: () => ipcRenderer.invoke('bookmarks:get-snapshot'),
  findBookmarkByUrl: (url: string) => ipcRenderer.invoke('bookmarks:find-by-url', url),
  queryBookmarks: (queryStr: string) => ipcRenderer.invoke('bookmarks:query', queryStr),
  addBookmark: (input: any, baseRevision?: number) => ipcRenderer.invoke('bookmarks:add', input, baseRevision),
  updateBookmark: (id: string, updates: any, baseRevision?: number) =>
    ipcRenderer.invoke('bookmarks:update', id, updates, baseRevision),
  removeBookmark: (id: string, baseRevision?: number) =>
    ipcRenderer.invoke('bookmarks:remove', id, baseRevision),
  moveBookmark: (input: any, baseRevision?: number) =>
    ipcRenderer.invoke('bookmarks:move', input, baseRevision),
  reorderBookmarks: (input: any, baseRevision?: number) =>
    ipcRenderer.invoke('bookmarks:reorder', input, baseRevision),
  setBookmarkBarPreferences: (prefs: any, baseRevision?: number) =>
    ipcRenderer.invoke('bookmarks:set-bar-preferences', prefs, baseRevision),
  migrateLegacyBookmarks: (payload: any) => ipcRenderer.invoke('bookmarks:migrate-legacy', payload),
  importBookmarksHtml: (htmlContent: string) => ipcRenderer.invoke('bookmarks:import-html', htmlContent),
  exportBookmarksHtml: () => ipcRenderer.invoke('bookmarks:export-html'),
  onBookmarksChanged: (callback: (data: { profileId: string; revision: number }) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('bookmarks:changed', handler);
    return () => ipcRenderer.removeListener('bookmarks:changed', handler);
  },

  // Page Tools (Find, Zoom, Print, Save, Copy, Share)
  findInPage: (options: { text: string; matchCase?: boolean; forward?: boolean; findNext?: boolean }) =>
    ipcRenderer.invoke('page-tools:find-in-page', options),
  findNext: (forward?: boolean) => ipcRenderer.invoke('page-tools:find-next', forward),
  findPrevious: () => ipcRenderer.invoke('page-tools:find-previous'),
  stopFind: (action?: 'clearSelection' | 'keepSelection' | 'activateSelection') =>
    ipcRenderer.invoke('page-tools:stop-find', action),
  getZoom: () => ipcRenderer.invoke('page-tools:get-zoom'),
  zoomIn: () => ipcRenderer.invoke('page-tools:zoom-in'),
  zoomOut: () => ipcRenderer.invoke('page-tools:zoom-out'),
  resetZoom: () => ipcRenderer.invoke('page-tools:zoom-reset'),
  setZoom: (zoomLevel: number) => ipcRenderer.invoke('page-tools:set-zoom', { zoomLevel }),
  print: (options?: any) => ipcRenderer.invoke('page-tools:print', options),
  printToPdf: (options?: any) => ipcRenderer.invoke('page-tools:print-to-pdf', options),
  savePage: (options?: any) => ipcRenderer.invoke('page-tools:save-page', options),
  copyUrl: () => ipcRenderer.invoke('page-tools:copy-url'),
  sharePage: (payload?: any) => ipcRenderer.invoke('page-tools:share-page', payload),
  onFindResult: (callback: (result: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('page-tools:find-result', handler);
    return () => ipcRenderer.removeListener('page-tools:find-result', handler);
  },
  onOpenFind: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('page-tools:open-find', handler);
    return () => ipcRenderer.removeListener('page-tools:open-find', handler);
  },
  onCloseFind: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('page-tools:close-find', handler);
    return () => ipcRenderer.removeListener('page-tools:close-find', handler);
  },
  onZoomChanged: (callback: (state: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('page-tools:zoom-changed', handler);
    return () => ipcRenderer.removeListener('page-tools:zoom-changed', handler);
  },

  // Window controls (Windows & Linux embedded buttons)
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window-maximize'),
  closeWindow: () => ipcRenderer.invoke('window-close'),
  isWindowMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onWindowMaximizedChanged: (callback: (isMaximized: boolean) => void) => {
    const handler = (_event: any, isMaximized: boolean) => callback(isMaximized);
    ipcRenderer.on('window-maximized-changed', handler);
    return () => ipcRenderer.removeListener('window-maximized-changed', handler);
  },

  platform: process.platform,
  isMac: process.platform === 'darwin',
});


// Forward global modal shortcuts dispatched from main process
ipcRenderer.on('open-history-modal', () => {
  window.dispatchEvent(new CustomEvent('openHistory'));
});

ipcRenderer.on('open-downloads-modal', () => {
  window.dispatchEvent(new CustomEvent('openDownloads'));
});

ipcRenderer.on('navigation:focus-location', () => {
  window.dispatchEvent(new CustomEvent('navigation:focus-location'));
});
