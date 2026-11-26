import { contextBridge, ipcRenderer } from 'electron';
import { isInternalNewTabUrl } from './newtab_origin';

// Browser tabs share a preload path. Expose this bridge only for the exact
// internal New Tab route; normal websites never receive these capabilities.
if (isInternalNewTabUrl(location.href)) {
  contextBridge.exposeInMainWorld('oyvyoNewTabAPI', {
    getData: () => ipcRenderer.invoke('newtab:get-data'),
    addShortcut: (data: { title: string; url: string }) => ipcRenderer.invoke('newtab:add-shortcut', data),
    removeShortcut: (id: string) => ipcRenderer.invoke('newtab:remove-shortcut', id),
    reorderShortcuts: (ids: string[]) => ipcRenderer.invoke('newtab:reorder-shortcuts', ids),
    updatePreferences: (prefs: any) => ipcRenderer.invoke('newtab:update-preferences', prefs),
    navigate: (url: string) => ipcRenderer.invoke('browser-navigate', url),
    search: (query: string) => ipcRenderer.invoke('newtab:search', query),
    focusOmnibox: () => ipcRenderer.invoke('newtab:focus-omnibox'),
  });
}
