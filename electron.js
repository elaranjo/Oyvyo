#!/usr/bin/env node

// Electron launcher that properly loads TypeScript with ts-node
console.log('[electron.js] Starting Electron with ts-node...');
console.log('[electron.js] process.versions.electron:', process.versions.electron);

// Make Electron modules available globally before loading main
// This is necessary because require('electron') returns the executable path, not the module
if (process.versions.electron) {
  // Access Electron's internal module system
  const electronBinding = process._linkedBinding || process.binding;
  if (electronBinding) {
    try {
      // Make electron available as a global
      global.electronApp = electronBinding('electron_common_app');
      global.electronBrowser = electronBinding('electron_browser_window');
      console.log('[electron.js] Electron bindings loaded');
    } catch (e) {
      console.warn('[electron.js] Could not load Electron bindings:', e.message);
    }
  }
}

require('ts-node').register({
  transpileOnly: true,
  compilerOptions: {
    module: 'commonjs',
    esModuleInterop: true
  }
});

console.log('[electron.js] ts-node registered, loading main.ts...');

// Now load the main application
require('./src/main.ts');
