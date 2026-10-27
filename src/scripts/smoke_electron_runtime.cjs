/* eslint-disable @typescript-eslint/no-var-requires */
// Exercise Electron's native BrowserWindow/WebContentsView lifecycle without
// opening external pages or touching the user's profile.
const { app, BrowserWindow, WebContentsView, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-electron-smoke-'));
app.setPath('userData', userData);

async function run() {
  await app.whenReady();

  const window = new BrowserWindow({
    show: false,
    width: 640,
    height: 480,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const partition = `persist:electron-smoke-${process.pid}`;
  const view = new WebContentsView({
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 640, height: 480 });
  await view.webContents.loadURL(`data:text/html,${encodeURIComponent('<!doctype html><title>Electron smoke</title><body>ready</body>')}`);
  assert.equal(view.webContents.session, session.fromPartition(partition));
  assert.match(view.webContents.getURL(), /^data:text\/html,/);

  let popupUrl = '';
  view.webContents.setWindowOpenHandler(({ url }) => {
    popupUrl = url;
    return { action: 'deny' };
  });
  await view.webContents.executeJavaScript("window.open('https://example.test/popup'); true");
  assert.equal(popupUrl, 'https://example.test/popup');

  let unloadPrevented = false;
  const unloadObserved = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for will-prevent-unload')), 5000);
    view.webContents.once('will-prevent-unload', (event) => {
      unloadPrevented = true;
      event.preventDefault();
      clearTimeout(timeout);
      resolve();
    });
  });
  await view.webContents.executeJavaScript("window.onbeforeunload = event => { event.returnValue = 'Unsaved changes'; return 'Unsaved changes'; }; true");
  assert.equal(await view.webContents.executeJavaScript('typeof window.onbeforeunload'), 'function');
  view.webContents.close({ waitForBeforeUnload: true });
  await unloadObserved;
  assert.equal(unloadPrevented, true);

  window.contentView.removeChildView(view);
  window.destroy();
  console.log(JSON.stringify({
    status: 'passed',
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    browserApis: ['BrowserWindow', 'WebContentsView', 'sandboxed partition session', 'popup denial', 'beforeunload'],
  }, null, 2));
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      fs.rmSync(userData, { recursive: true, force: true });
    } catch {
      // Chromium may still release temporary profile files during app exit.
    }
    app.exit(process.exitCode || 0);
  });
