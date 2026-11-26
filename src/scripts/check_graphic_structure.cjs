const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.OYVYO_CANDIDATE_DIST;
assert.ok(root && path.isAbsolute(root));
const { BrowserManager } = require(path.join(root, 'core/browser_manager'));
const { PageUnderstandingService } = require(path.join(root, 'ai/page_understanding_service'));
(async () => {
  let window, manager;
  try {
    await app.whenReady();
    window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const html = `<!doctype html><html><body><canvas width="200" height="100" aria-label="Visible canvas"></canvas><canvas width="200" height="100" style="display:none" aria-label="Hidden canvas"></canvas><svg width="100" height="100" role="img" aria-label="Visible chart"><circle cx="50" cy="50" r="40"/></svg><svg width="100" height="100" style="display:none" aria-label="Hidden chart"></svg><canvas width="100" height="100"></canvas></body></html>`;
    await window.loadURL(`data:text/html,${encodeURIComponent(html)}`);
    manager = new BrowserManager();
    assert.ok(await manager.attachToWebContents(window.webContents, 'synthetic-tab'));
    const snapshot = await new PageUnderstandingService(manager).capture();
    const images = snapshot.contentBlocks.filter(block => block.type === 'image').map(block => block.text);
    assert.deepEqual(images, ['Visible canvas', 'Visible chart', '']);
    console.log(JSON.stringify({ visibleImageBlocks: images, hiddenExcluded: true, unnamedRetained: true }));
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { await manager?.disconnect(); if (window && !window.isDestroyed()) window.destroy(); app.exit(process.exitCode || 0); }
})();
