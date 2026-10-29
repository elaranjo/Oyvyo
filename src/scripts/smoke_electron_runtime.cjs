// Exercise Electron's native BrowserWindow/WebContentsView lifecycle without
// opening external pages or touching the user's profile.
const { app, BrowserWindow, WebContentsView, session, dialog } = require('electron');
const assert = require('node:assert/strict');
const { once } = require('node:events');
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

  const nativeDialog = dialog.showMessageBoxSync;
  let selectedAction = 0;
  const unloadDecisions = [];
  dialog.showMessageBoxSync = () => selectedAction;
  view.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning', buttons: ['Stay', 'Leave'], defaultId: 0, cancelId: 0,
    });
    unloadDecisions.push(choice === 1 ? 'leave' : 'stay');
    if (choice === 1) event.preventDefault();
  });
  await view.webContents.executeJavaScript("window.onbeforeunload = event => { event.returnValue = 'Unsaved changes'; return 'Unsaved changes'; }; true");
  assert.equal(await view.webContents.executeJavaScript('typeof window.onbeforeunload'), 'function');
  const stayObserved = once(view.webContents, 'will-prevent-unload');
  selectedAction = 0;
  view.webContents.close({ waitForBeforeUnload: true });
  await stayObserved;
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(view.webContents.isDestroyed(), false, 'Stay must keep the dirty page alive.');
  const destroyedObserved = once(view.webContents, 'destroyed');
  selectedAction = 1;
  view.webContents.close({ waitForBeforeUnload: true });
  const destroyedBeforeCloseReturned = view.webContents.isDestroyed();
  await destroyedObserved;
  assert.deepEqual(unloadDecisions, ['stay', 'leave']);
  dialog.showMessageBoxSync = nativeDialog;

  window.destroy();
  console.log(JSON.stringify({
    status: 'passed',
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    browserApis: ['BrowserWindow', 'WebContentsView', 'sandboxed partition session', 'popup denial', 'beforeunload stay/leave'],
    beforeUnloadDestroyDecision: destroyedBeforeCloseReturned ? 'synchronous' : 'asynchronous event observed',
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
