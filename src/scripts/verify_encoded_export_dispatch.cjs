/* Chromium observation and native dispatcher with synthetic source, picker and authority. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, dialog, session, clipboard } = require('electron');
const shareFixture = process.env.OYVYO_SHARE_FIXTURE === '1';
let shareMenus = [];
if (shareFixture) {
  const Module = require('node:module'), actualElectron = require('electron'), originalLoad = Module._load;
  const fixtureElectron = new Proxy(actualElectron, { get: (target, key, receiver) => key === 'ShareMenu' ? class {
    constructor(value) { shareMenus.push({ value, opened: false }); this.entry = shareMenus.at(-1); }
    popup(options) { this.entry.opened = true; setImmediate(options.callback); }
    closePopup() {}
  } : Reflect.get(target, key, receiver) });
  Module._load = function (name, ...args) { return name === 'electron' ? fixtureElectron : originalLoad.call(this, name, ...args); };
}
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const http = require('node:http'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-encoded-export-'));
app.setPath('userData', root); app.on('window-all-closed', () => {});
const tabs = require('../main/tabs');
const { windowContextRegistry: registry } = require('../profiles/window_context_registry');
const { PageToolsDispatcher } = require('../tools/page_tools_dispatcher');
const { browserToolCommandDigest } = require('../tools/browser_task_contracts');
const { TASK_OBSERVATION } = require('../core/browser_task_runtime');
const { sanitizeAgentObservation, agentPageSourceAllowed, agentPdfSourceAllowed, agentClipboardUrlAllowed, agentShareUrlAllowed } = require('../security/agent_context_privacy');
const reportPath = process.env.OYVYO_ENCODED_EXPORT_REPORT;
assert(reportPath); assert(!fs.existsSync(reportPath));
const shortFixture = process.env.OYVYO_SHORT_PRIVATE_URL_FIXTURE === '1';
const secret = shortFixture ? '123' : 'SYNTHETIC&ENCODED_EXPORT_4927';
const encoded = shortFixture ? 'x%2531%2532%2533y' : encodeURIComponent(encodeURIComponent(secret));
const report = { schemaVersion: 1, passed: false, actualChromiumObservation: true, actualDispatcherAndFiles: true,
  authorityFixture: true, saveDialogFixture: true, clipboardFixture: true, shareMenuFixture: shareFixture, actualOsClipboard: false, documentWitnessFixture: true, actualChatOrModel: false, shortFixture, cases: [] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, owner, contents, dispatcher; const originalDialog = dialog.showSaveDialog, originalWrite = clipboard.writeText, originalRead = clipboard.readText;
(async () => {
  try {
    await app.whenReady();
    let clipboardValue = 'IN_MEMORY_CLIPBOARD_FIXTURE', writes = 0;
    clipboard.writeText = value => { clipboardValue = value; writes++; }; clipboard.readText = () => clipboardValue;
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(`<!doctype html><title>Public fixture</title><p data-fixture="${req.url === '/protected' ? encoded : 'public'}">Public receipt 37</p>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const profile = { id: 'encoded-export', partition: 'persist:profile-encoded-export', status: 'active' };
    for (const tool of [...['save_pdf', 'save_page', 'copy_url'], ...(shareFixture ? ['share_page'] : [])]) for (const kind of ['public', 'protected', 'late-protected']) {
      owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      const windowId = `window-${owner.id}`, tabId = `${tool}-${kind}`, url = `http://127.0.0.1:${server.address().port}/${kind}${['copy_url','share_page'].includes(tool) && kind === 'protected' ? `?q=${encoded}` : ''}`;
      registry.bindWindow(owner, profile); assert(registry.activateWindow(owner, profile));
      tabs.registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, getBrowserSession: p => session.fromPartition(p), isBusy: () => true });
      tabs.createTab(url, profile, { id: tabId, targetWindowId: windowId, activation: 'foreground' }); tabs.switchToTab(tabId);
      contents = tabs.getBrowserTabs().get(tabId).view.webContents;
      const deadline = Date.now() + 10000; while (contents.isLoadingMainFrame() || contents.getURL() !== url) { assert(Date.now() < deadline); await delay(10); }
      const file = path.join(root, `${tabId}.${tool === 'save_pdf' ? 'pdf' : 'html'}`); let pickerCalls = 0, authorityCalls = 0, policyCalls = 0; const initialWrites = writes, initialShares = shareMenus.length;
      dialog.showSaveDialog = async () => {
        pickerCalls++;
        if (kind === 'late-protected') await contents.executeJavaScript(`document.querySelector('p').setAttribute('data-fixture', ${JSON.stringify(encoded)})`);
        return { canceled: false, filePath: file };
      };
      const scope = { task_id: `task-${tabId}`, profile_id: profile.id, window_id: windowId, tab_id: tabId, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
      const command = tool === 'save_pdf' ? { tool, landscape: false, print_background: true } : tool === 'save_page' ? { tool, format: 'html_only' } : { tool };
      const action = { actionId: `action-${tabId}`, actionType: 'native_tool', value: JSON.stringify(command) };
      const authority = { beginNativeToolAction: async () => { authorityCalls++; if (['copy_url','share_page'].includes(tool) && kind === 'late-protected') await contents.executeJavaScript(`history.replaceState(null, '', '?q=' + ${JSON.stringify(encoded)})`); return { schema_version: 1, scope, action_id: action.actionId, command_sha256: browserToolCommandDigest(command), dispatch_authorized: true }; } };
      const isAllowed = async () => {
        policyCalls++;
        const raw = await contents.executeJavaScriptInIsolatedWorld(999, [{ code: TASK_OBSERVATION }]);
        const safe = sanitizeAgentObservation(raw, [secret]);
        assert(!JSON.stringify(safe).includes(encoded));
        return tool === 'save_pdf' ? agentPdfSourceAllowed(safe) : tool === 'save_page' ? agentPageSourceAllowed(safe) : tool === 'share_page' ? agentShareUrlAllowed(safe) : agentClipboardUrlAllowed(safe);
      };
      dispatcher = new PageToolsDispatcher(); dispatcher.setAgentStatus(true, 'AI');
      const result = await dispatcher.executeTaskTool({ context: { scope, available_tools: [tool], scoped_tabs: [tabId] }, action, authority,
        document: { documentId: 'fixture-document', documentGraph: 'b'.repeat(64), mutationEpoch: 0 }, signal: new AbortController().signal, isCurrent: () => true,
        ...(tool === 'save_pdf' ? { pdfExport: { isAllowed } } : tool === 'save_page' ? { pageExport: { isAllowed } } : tool === 'share_page' ? { pageShare: { isAllowed } } : { clipboardCopy: { isAllowed } }) });
      await dispatcher.waitForNativeExportIdle(contents);
      if (tool === 'share_page') await dispatcher.waitForNativeShareIdle();
      assert(policyCalls > 0);
      if (tool === 'share_page') {
        assert.equal(shareMenus.length - initialShares, kind === 'public' ? 1 : 0);
        if (kind === 'public') { assert.equal(shareMenus.at(-1).opened, true); assert.deepEqual(shareMenus.at(-1).value, { urls: [url] }); assert.notEqual(result.executionStatus, 'dispatched'); }
        else { assert.notEqual(result.executionStatus, 'dispatched'); assert.equal(authorityCalls, kind === 'protected' ? 0 : 1); }
      } else if (tool === 'copy_url') {
        assert.equal(writes - initialWrites, kind === 'public' ? 1 : 0);
        if (kind === 'public') { assert.equal(result.executionStatus, 'dispatched'); assert.equal(clipboardValue, url); }
        else { assert.notEqual(result.executionStatus, 'dispatched'); assert.equal(authorityCalls, kind === 'protected' ? 0 : 1); }
      } else if (kind === 'protected') { assert.equal(result.executionStatus, 'denied'); assert.equal(authorityCalls, 0); assert.equal(pickerCalls, 0); assert(!fs.existsSync(file)); }
      else if (kind === 'late-protected') { assert.notEqual(result.executionStatus, 'dispatched'); assert.equal(authorityCalls, 1); assert.equal(pickerCalls, 1); assert(!fs.existsSync(file)); }
      else { assert.equal(result.executionStatus, 'dispatched'); assert(authorityCalls > 0); assert.equal(pickerCalls, 1); assert(fs.statSync(file).size > 0); }
      report.cases.push({ tool, kind, status: result.executionStatus, policyCalls, authorityCalls, pickerCalls, fileCreated: fs.existsSync(file), clipboardFixtureWrites: writes - initialWrites, shareFixtureMenus: shareMenus.length - initialShares });
      dispatcher.setAgentStatus(false, 'USER'); contents.close(); tabs.resetBrowserTabsForTests(); owner.destroy(); registry.clear(); contents = owner = undefined;
    }
    report.passed = true;
  } catch (error) { report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    dialog.showSaveDialog = originalDialog; clipboard.writeText = originalWrite; clipboard.readText = originalRead; if (contents && !contents.isDestroyed()) contents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    tabs.resetBrowserTabsForTests(); registry.clear(); server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
    report.sourceSha256 = Object.fromEntries(['src/scripts/verify_encoded_export_dispatch.cjs','src/security/agent_context_privacy.ts','src/core/browser_task_runtime.ts','src/tools/page_tools_dispatcher.ts'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
    fs.mkdirSync(path.dirname(reportPath), { recursive: true }); fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    fs.rmSync(root, { recursive: true, force: true }); console.log(JSON.stringify(report)); app.exit(process.exitCode || 0);
  }
})();
