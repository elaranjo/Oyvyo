import type { ChatInput } from './security/ipc_contracts';
type IpcRendererApi = Pick<Electron.IpcRenderer, 'invoke' | 'on' | 'removeListener'>;

export function createPreloadApi(ipcRenderer: IpcRendererApi, allowSmokeDiagnostics = false) {
  const api = {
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
  onOpenCommandBar: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('browser:open-command-bar', handler);
    return () => ipcRenderer.removeListener('browser:open-command-bar', handler);
  },
  onCloseCommandBar: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('browser:close-command-bar', handler);
    return () => ipcRenderer.removeListener('browser:close-command-bar', handler);
  },
  focusActiveTab: () => ipcRenderer.invoke('browser-focus-active-tab'),
  isPrimaryWindow: () => ipcRenderer.invoke('browser-is-primary-window'),
  setModalOpen: (open: boolean) => ipcRenderer.invoke('browser-set-modal-open', open),
  toggleDevTools: () => ipcRenderer.invoke('browser-toggle-devtools'),

  // Tab management
  createTab: (url?: string, options?: any) => options === undefined
    ? ipcRenderer.invoke('tab-create', url)
    : ipcRenderer.invoke('tab-create', url, options),
  closeTab: (tabId: string, options?: any) => options === undefined
    ? ipcRenderer.invoke('tab-close', tabId)
    : ipcRenderer.invoke('tab-close', tabId, options),
  switchTab: (tabId: string) => ipcRenderer.invoke('tab-switch', tabId),
  reorderTabs: (tabIds: string[]) => ipcRenderer.invoke('tab-reorder', tabIds),
  reopenClosedTab: () => ipcRenderer.invoke('tab-reopen-closed'),
  switchNextTab: (options?: { cycleByRecentlyUsed?: boolean }) => options === undefined ? ipcRenderer.invoke('tab-switch-next') : ipcRenderer.invoke('tab-switch-next', options),
  switchPreviousTab: (options?: { cycleByRecentlyUsed?: boolean }) => options === undefined ? ipcRenderer.invoke('tab-switch-prev') : ipcRenderer.invoke('tab-switch-prev', options),
  switchTabByIndex: (index: number) => ipcRenderer.invoke('tab-switch-index', index),
  getTabList: () => ipcRenderer.invoke('tab-get-list'),
  getTabDomainSnapshot: (profileId?: string) => ipcRenderer.invoke('tab-domain-snapshot', profileId),
  searchTabs: (payload: { query: string; limit?: number }) => ipcRenderer.invoke('tab-search', payload),
  duplicateTab: (tabId: string, options?: { activation?: 'foreground' | 'background' }) => ipcRenderer.invoke('tab-duplicate', tabId, options),
  pinTab: (tabId: string, pinned: boolean, expectedRevision?: number) => ipcRenderer.invoke('tab-pin', tabId, pinned, expectedRevision),
  muteTab: (tabId: string, muted: boolean, expectedRevision?: number) => ipcRenderer.invoke('tab-mute', tabId, muted, expectedRevision),
  closeOtherTabs: (tabId: string, options?: any) => ipcRenderer.invoke('tab-close-others', tabId, options),
  closeTabsToRight: (tabId: string, options?: any) => ipcRenderer.invoke('tab-close-right', tabId, options),
  closeTabs: (payload: any) => ipcRenderer.invoke('tab-close-many', payload),
  createTabGroup: (payload: { name: string; color: string; windowId?: string }) => ipcRenderer.invoke('tab-group-create', payload),
  updateTabGroup: (groupId: string, updates: any) => ipcRenderer.invoke('tab-group-update', groupId, updates),
  moveTabToGroup: (tabId: string, groupId: string | null) => ipcRenderer.invoke('tab-group-move', tabId, groupId),
  transferTabToWindow: (tabId: string, targetWindowId: string, expectedRevision?: number) => ipcRenderer.invoke('tab-transfer-window', tabId, targetWindowId, expectedRevision),
  openTabInNewWindow: (tabId: string) => ipcRenderer.invoke('tab-open-window', tabId),
  getTabMediaState: (tabId: string) => ipcRenderer.invoke('tab-media-state', tabId),
  getTabPreferences: () => ipcRenderer.invoke('tab-preferences-get'),
  updateTabPreferences: (updates: any) => ipcRenderer.invoke('tab-preferences-update', updates),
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
  migrateLegacyCredentials: (values: Record<string, string>) => ipcRenderer.invoke('settings-migrate-legacy-credentials', values),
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
  onTabsDelta: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tabs-delta', handler);
    return () => ipcRenderer.removeListener('tabs-delta', handler);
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
  onTabMediaState: (callback: (data: { tabId: string; documentGeneration: number; revision: number; audible: boolean; muted: boolean }) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tab-media-state', handler);
    return () => ipcRenderer.removeListener('tab-media-state', handler);
  },
  onTabOperationError: (callback: (data: { code: string; tabId?: string; message: string }) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('tab-operation-error', handler);
    return () => ipcRenderer.removeListener('tab-operation-error', handler);
  },
  onNavigationStateChanged: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('navigation-state-changed', handler);
    return () => ipcRenderer.removeListener('navigation-state-changed', handler);
  },

  // Agent Chat & Status over IPC
  continueTerminalTaskResult:(reference:import('./tools/terminal_task_results').TerminalResultAcknowledgement)=>ipcRenderer.invoke('agent-terminal-result-continue',reference),
  getOperationalRecoveryInputs:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>ipcRenderer.invoke('agent-operational-recovery-inputs',{...reference}),
  listOperationalRecoveryTasks:()=>ipcRenderer.invoke('agent-operational-recovery-list'),
  discardOperationalRecoveryTask:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>ipcRenderer.invoke('agent-operational-recovery-discard',{...reference}),
  resumeOperationalRecoveryTask:(reference:import('./tools/operational_recovery_catalog').OperationalRecoveryReference)=>ipcRenderer.invoke('agent-operational-recovery-resume',reference),
  reenterOperationalRecoveryTask:(request:import('./tools/operational_recovery_catalog').OperationalRecoveryReentryRequest)=>ipcRenderer.invoke('agent-operational-recovery-reenter',{...request,values:[...request.values],...(request.fields?{fields:request.fields.map(field=>({id:field.id,values:[...field.values]}))}:{}),destination:{...request.destination}}),
  confirmRecoveredTaskDelivery:(reference:import('./tools/recovered_task_delivery').RecoveredTaskDeliveryReference)=>ipcRenderer.invoke('agent-recovered-delivery-confirm',reference),
  getTerminalTaskResults:()=>ipcRenderer.invoke('agent-terminal-results-list'),
  acknowledgeTerminalTaskResult:(reference:import('./tools/terminal_task_results').TerminalResultAcknowledgement)=>ipcRenderer.invoke('agent-terminal-result-acknowledge',reference),
  onTerminalTaskResultsChanged:(callback:()=>void)=>{
    const handler=()=>callback();ipcRenderer.on('agent-terminal-results-changed',handler);
    return()=>ipcRenderer.removeListener('agent-terminal-results-changed',handler);
  },
  selectChatAttachments: () => ipcRenderer.invoke('agent-select-attachments'),
  onChatAttachmentProgress: (callback: (progress: import('./attachments/contracts').AttachmentProgress) => void) => {
    const listener = (_event: unknown, progress: import('./attachments/contracts').AttachmentProgress) => callback(progress);
    ipcRenderer.on('agent-attachment-progress', listener);
    return () => { ipcRenderer.removeListener('agent-attachment-progress',listener); };
  },
  reviewChatAttachments: (verify = false) => ipcRenderer.invoke('agent-review-attachments', verify),
  setAttachmentPdfMode: (id: string, mode: 'text' | 'visual') => ipcRenderer.invoke('agent-attachment-pdf-mode', id, mode),
  chatMedia:(id:string,load:boolean) => ipcRenderer.invoke('agent-chat-media',id,load),
  listChatAttachments: () => ipcRenderer.invoke('agent-list-attachments'),
  removeChatAttachment: (id: string) => ipcRenderer.invoke('agent-remove-attachment', id),
  sendChat: (input: ChatInput) => ipcRenderer.invoke('agent-send-chat', input),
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
  onPermissionSettled: (callback: (data: import('./agents/agent_permissions').ConsentSettlement) => void) => {
    const handler = (_event: any, data: import('./agents/agent_permissions').ConsentSettlement) => callback(data);
    ipcRenderer.on('agent-permission-settled', handler);
    return () => ipcRenderer.removeListener('agent-permission-settled', handler);
  },
  acknowledgePermissionPresentation: (requestId: string) => ipcRenderer.invoke('agent-permission-presented', requestId),
  resolvePermission: (requestId: string, approved: boolean, reason?: string) =>
    ipcRenderer.invoke('agent-permission-resolve', { requestId, approved, reason }),

  // Site Permissions
  getSitePermissions: (origin: string) =>
    ipcRenderer.invoke('site-permission-get-for-origin', { origin }),
  setSitePermission: (origin: string, capability: string, decision: string) =>
    ipcRenderer.invoke('site-permission-set-for-origin', { origin, capability, decision }),
  revokeSitePermission: (origin: string, capability: string) =>
    ipcRenderer.invoke('site-permission-revoke', { origin, capability }),
  listAllSitePermissions: () =>
    ipcRenderer.invoke('site-permission-list-all', {}),
  resolveSitePermissionPrompt: (requestId: string, decision: 'allow-once' | 'allow-always' | 'deny') =>
    ipcRenderer.invoke('site-permission-prompt-resolve', { requestId, decision }),
  onSitePermissionPrompt: (callback: (data: any) => void) => {
    const handler = (_event: any, data: any) => callback(data);
    ipcRenderer.on('site-permission-prompt-requested', handler);
    return () => ipcRenderer.removeListener('site-permission-prompt-requested', handler);
  },
  onSitePermissionPromptDismissed: (callback: (data: { requestId: string }) => void) => {
    const handler = (_event: any, data: { requestId: string }) => callback(data);
    ipcRenderer.on('site-permission-prompt-dismissed', handler);
    return () => ipcRenderer.removeListener('site-permission-prompt-dismissed', handler);
  },
  onSitePermissionStreamRevoked: (callback: (data: { tabId: string; origin: string; capability: string }) => void) => {
    const handler = (_event: any, data: { tabId: string; origin: string; capability: string }) => callback(data);
    ipcRenderer.on('site-permission-stream-revoked', handler);
    return () => ipcRenderer.removeListener('site-permission-stream-revoked', handler);
  },

  // Privacy Controls & Site Data
  getPrivacyDataInventory: () =>
    ipcRenderer.invoke('privacy-data-inventory', {}),
  clearPrivacyData: (payload: { origin?: string; categories: string[]; timeframe?: string; preservePreferences?: boolean }) =>
    ipcRenderer.invoke('privacy-data-clear', payload),
  getCookiePolicy: () =>
    ipcRenderer.invoke('privacy-cookie-policy-get', {}),
  setCookiePolicy: (payload: { blockThirdPartyCookies: boolean }) =>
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
  getRecentlyClosedWindows: () => ipcRenderer.invoke('session-get-recently-closed-windows'),
  reopenRecentlyClosedWindow: () => ipcRenderer.invoke('session-reopen-closed-window'),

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
  saveTabsAsBookmarks: (payload: { tabIds: string[]; tabs?: any[]; folderTitle?: string; baseRevision?: number }) => ipcRenderer.invoke('bookmarks:save-tabs', payload),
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
  };
  if (allowSmokeDiagnostics) {
    Object.assign(api, {
      smokeCrashTab: (tabId: string) => ipcRenderer.invoke('smoke:crash-tab', tabId),
    });
  }
  return api;
}
