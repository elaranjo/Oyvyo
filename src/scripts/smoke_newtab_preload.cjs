const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, WebContentsView, ipcMain, protocol } = require('electron');
const { NEWTAB_PAGE_DEFINITION } = require('../../dist/newtab/newtab_page.js');

protocol.registerSchemesAsPrivileged([{
  scheme: 'oyvyo',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-newtab-preload-'));
const html = NEWTAB_PAGE_DEFINITION.renderHtml({});
const calls = [];
let owner;

(async () => {
  try {
    app.setPath('userData', path.join(userData, 'profile'));
    await app.whenReady();
    await protocol.handle('oyvyo', () => new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': NEWTAB_PAGE_DEFINITION.csp,
      },
    }));
    ipcMain.handle('newtab:get-data', async () => ({
      searchUrlTemplate: "https://catalog.example/lookup?term={searchTerms}",
      shortcuts: [],
      preferences: { showShortcuts: true, showRecent: true, showSearch: true },
      recentVisits: [],
    }));
    ipcMain.handle('newtab:search', async (event, query) => {
      assert.equal(event.sender.getURL(), 'oyvyo://newtab/');
      calls.push(query);
      return { success: true };
    });

    const preload = path.resolve(__dirname, '../../dist/newtab/newtab_preload.js');
    assert.ok(fs.existsSync(preload), `New Tab preload bundle is missing: ${preload}`);
    owner = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    const view = new WebContentsView({ webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true } });
    owner.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 640, height: 480 });
    await view.webContents.loadURL('oyvyo://newtab/');

    const exposed = await view.webContents.executeJavaScript('typeof window.oyvyoNewTabAPI?.search');
    assert.equal(exposed, 'function', 'New Tab must expose its search bridge');
    const navigations = [];
    view.webContents.on('will-navigate', (event, url) => {
      event.preventDefault();
      navigations.push(url);
    });
    await view.webContents.executeJavaScript(`(async () => {
      const input = document.getElementById('search-input');
      input.value = 'A & B';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('search-submit').click();
    })()`);
    const expected = 'https://catalog.example/lookup?term=A%20%26%20B';
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.deepEqual(navigations, [expected]);
    assert.deepEqual(calls, []);
    await view.webContents.executeJavaScript(`document.getElementById('search-input')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.deepEqual(navigations, [expected, expected]);

    const destinations = await view.webContents.executeJavaScript(`(() => {
      const input = document.getElementById('search-input');
      return ['oyvyo://settings/', 'ftp://files.example/'].map(value => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
        return document.getElementById('search-submit').getAttribute('href');
      });
    })()`);
    assert.deepEqual(destinations, ['oyvyo://settings/', null]);

    const remotePage = path.join(userData, 'remote.html');
    fs.writeFileSync(remotePage, '<!doctype html><title>External</title>');
    await view.webContents.loadFile(remotePage);
    const remoteBridge = await view.webContents.executeJavaScript('typeof window.oyvyoNewTabAPI');
    assert.equal(remoteBridge, 'undefined', 'External pages must not receive the New Tab bridge');

    console.log(JSON.stringify({ passed: true, internalBridge: exposed, externalBridge: remoteBridge, searchCalls: calls.length }));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (owner && !owner.isDestroyed()) owner.destroy();
    fs.rmSync(userData, { recursive: true, force: true });
    app.quit();
  }
})();
