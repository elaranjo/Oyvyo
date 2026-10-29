import { contextBridge, ipcRenderer } from 'electron';
import { createPreloadApi } from './preload_api.js';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld(
  'electronBrowser',
  createPreloadApi(ipcRenderer, process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1'),
);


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

ipcRenderer.on('browser:open-settings', () => {
  window.dispatchEvent(new CustomEvent('browser:open-settings'));
});

ipcRenderer.on('browser:toggle-sidebar', () => {
  window.dispatchEvent(new CustomEvent('browser:toggle-sidebar'));
});
