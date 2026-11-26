"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const preload_api_js_1 = require("./preload_api.js");
// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
electron_1.contextBridge.exposeInMainWorld('electronBrowser', (0, preload_api_js_1.createPreloadApi)(electron_1.ipcRenderer, process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS === '1'));
// Forward global modal shortcuts dispatched from main process
electron_1.ipcRenderer.on('open-history-modal', () => {
    window.dispatchEvent(new CustomEvent('openHistory'));
});
electron_1.ipcRenderer.on('open-downloads-modal', () => {
    window.dispatchEvent(new CustomEvent('openDownloads'));
});
electron_1.ipcRenderer.on('navigation:focus-location', () => {
    window.dispatchEvent(new CustomEvent('navigation:focus-location'));
});
electron_1.ipcRenderer.on('browser:open-settings', () => {
    window.dispatchEvent(new CustomEvent('browser:open-settings'));
});
electron_1.ipcRenderer.on('browser:toggle-sidebar', () => {
    window.dispatchEvent(new CustomEvent('browser:toggle-sidebar'));
});
//# sourceMappingURL=preload.js.map