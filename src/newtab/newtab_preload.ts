import { contextBridge, ipcRenderer } from 'electron';

// Expose safe, least-privilege APIs for internal New Tab page
contextBridge.exposeInMainWorld('aetherNewTabAPI', {
  getData: () => ipcRenderer.invoke('newtab:get-data'),
  addShortcut: (data: { title: string; url: string }) => ipcRenderer.invoke('newtab:add-shortcut', data),
  removeShortcut: (id: string) => ipcRenderer.invoke('newtab:remove-shortcut', id),
  reorderShortcuts: (ids: string[]) => ipcRenderer.invoke('newtab:reorder-shortcuts', ids),
  updatePreferences: (prefs: any) => ipcRenderer.invoke('newtab:update-preferences', prefs),
  navigate: (url: string) => ipcRenderer.invoke('browser-navigate', url),
  search: (query: string) => ipcRenderer.invoke('newtab:search', query),
  focusOmnibox: () => ipcRenderer.invoke('newtab:focus-omnibox'),
});
