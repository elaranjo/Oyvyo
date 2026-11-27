// Run with Electron after npm run build. All document bytes stay on loopback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { readCurrentPageForChat } = require('../../dist/core/browser_task_runtime');
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-pdf-read-'));
app.setPath('userData', profile);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  const manager = new BrowserManager();
  let document, cacheControl, requests = 0;
  const server = http.createServer((request, response) => {
    if (request.url !== '/document') { response.writeHead(404).end(); return; }
    requests++;
    response.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': cacheControl }).end(document);
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port + '/document';
    const inputs = new AgentPrivateInputs({ profileId: 'test', tabId: 'reader', url });
    for (const [html, expected, policy, issue] of [
      ['<p>Nine nests were recorded.</p>', 'Nine nests were recorded.', 'no-cache', undefined],
      ['<svg width="100" height="100"><circle cx="50" cy="50" r="30"/></svg>', '', 'no-cache', 'no_text'],
      ['<p>Uncached replacement</p>', '', 'no-store', 'unavailable'],
    ]) {
      cacheControl = policy;
      await win.loadURL('data:text/html,' + encodeURIComponent(html));
      document = await win.webContents.printToPDF({});
      await win.loadURL(url);
      await manager.attachToWebContents(win.webContents, 'reader');
      const delivered = requests;
      let read;
      const deadline = Date.now() + 8000;
      while (!read && Date.now() < deadline) {
        read = await readCurrentPageForChat(manager, inputs, 'Describe this document', { isCurrent: () => true, timeoutMs: 5000 });
        if (!read) await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(read?.url, url);
      assert.equal(read.text.trim(), expected);
      assert.equal(read.pdfIssue, issue);
      assert.equal(requests, delivered, 'Reading the committed PDF must not reissue the network request');
    }
    console.log('Read text, distinguished image-only and unavailable resources at the same URL, and issued no extra request.');
  } finally {
    await manager.disconnect();
    win.destroy();
    server.close();
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.on('quit', () => fs.rmSync(profile, { recursive: true, force: true }));
