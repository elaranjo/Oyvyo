import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronBrowser', {
  navigate: (url: string) => ipcRenderer.invoke('browser-navigate', url),
  goBack: () => ipcRenderer.invoke('browser-go-back'),
  goForward: () => ipcRenderer.invoke('browser-go-forward'),
  reload: () => ipcRenderer.invoke('browser-reload'),
  getURL: () => ipcRenderer.invoke('browser-get-url'),
  setBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('browser-set-bounds', bounds),
  openDevTools: () => ipcRenderer.invoke('browser-open-devtools'),
  closeDevTools: () => ipcRenderer.invoke('browser-close-devtools'),
  toggleDevTools: () => ipcRenderer.invoke('browser-toggle-devtools'),
  show: () => ipcRenderer.invoke('browser-show'),
  hide: () => ipcRenderer.invoke('browser-hide'),
});
