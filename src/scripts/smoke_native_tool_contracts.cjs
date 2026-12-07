// Read-only contract discovery on actual Electron windows/contents/registry.
// Tab-map entry is a fixture; task scope is bound to actual Rust/SDK acknowledgements.
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, dialog, clipboard } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-contracts-'));
app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime , resetBrowserTabsForTests, registerBrowserTabForTests} = require('../main/tabs');
const { windowContextRegistry } = require('../profiles/window_context_registry');
let owner, view, client, server, sideEffects = 0;
const originalDialog = dialog.showSaveDialog, originalClipboard = clipboard.writeText;
(async () => {
  try {
    await app.whenReady();
    const context = { id: 'contract-profile', partition: 'persist:contract-profile', status: 'active', name: 'Contract fixture', isDefault: true };
    owner = new BrowserWindow({ show: false, webPreferences: { partition: context.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    view = new WebContentsView({ webPreferences: { partition: context.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    owner.contentView.addChildView(view); view.setBounds({ x: 0, y: 0, width: 800, height: 600 });
    server = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>Public fixture</title><p>Native contracts fixture</p>'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await view.webContents.loadURL(`http://127.0.0.1:${server.address().port}/`);
    windowContextRegistry.bindWindow(owner, context); windowContextRegistry.bindWebContents(view.webContents, context);
    assert.ok(windowContextRegistry.activateWindow(owner, context));
    const tabId = 'contract-tab', windowId = 'contract-window';
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => true });
    registerBrowserTabForTests(tabId, { id: tabId, profileId: context.id, partition: context.partition, windowId, view,
      url: view.webContents.getURL(), title: 'Public fixture', messages: [] });
    const scope = { task_id: 'fixture-task', profile_id: context.id, window_id: windowId, tab_id: tabId,
      objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
    const zoom = view.webContents.getZoomFactor();
    const text = await view.webContents.executeJavaScript('document.body.textContent');
    dialog.showSaveDialog = () => { sideEffects++; throw new Error('No dialog is authorized by contract discovery'); };
    clipboard.writeText = () => { sideEffects++; throw new Error('No clipboard mutation is authorized by contract discovery'); };
    pageToolsDispatcher.setAgentStatus(true, 'AI');
    const manifest = pageToolsDispatcher.getTaskToolContractCapabilities(scope);
    assert.equal(manifest.executionReady, false);
    assert.equal(manifest.capabilities.length, 13);
    assert.equal(manifest.capabilities.find(capability => capability.tool === 'share_page').available, false);
    for (const tool of ['find', 'zoom_get', 'zoom_set', 'save_page', 'save_pdf', 'copy_url']) {
      assert.equal(manifest.capabilities.find(capability => capability.tool === tool).available, true, tool);
    }
    for (const invalid of [{ ...scope, window_id: 'foreign' }, { ...scope, profile_id: 'foreign' }, { ...scope, tab_id: 'foreign' }]) {
      assert.ok(pageToolsDispatcher.getTaskToolContractCapabilities(invalid).capabilities.every(capability => !capability.available));
    }
    const binary = process.env.OYVYO_SIDECAR_PATH;
    assert.ok(binary && fs.existsSync(binary), 'Set OYVYO_SIDECAR_PATH to the exact native candidate');
    const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
    const { browserToolCommandDigest, browserToolPolicy } = require('../../dist/tools/browser_task_contracts');
    client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    await client.startTask(scope.task_id, 'Inspect public native fixture', false, context.id, tabId, 'direct_local_action', 40, [], undefined, windowId);
    const observed = await client.observeTask(scope.task_id, { profileId: context.id, tabId, generation: 1,
      url: view.webContents.getURL(), title: await view.webContents.getTitle(), pageText: text, fields: [], nodes: [] });
    scope.observation_fingerprint = observed.observationFingerprint;
    const available = manifest.capabilities.filter(item => item.available).map(item => item.tool);
    const vectors = require('../tests/fixtures/browser_native_tools.v1.json').valid;
    const commands = [...vectors.filter(command => available.includes(command.tool)).map(command =>
      ['tab_activate', 'tab_close'].includes(command.tool) ? { ...command, tab_id: tabId } : command),
      { tool: 'zoom_set', factor: 1 }, { tool: 'find', text: 'Informação 🧭 \"citada\"', match_case: false }];
    const before = await client.getTaskState(scope.task_id);
    const reviews = [];
    for (const command of commands) {
      const review = await client.reviewBrowserTool({ schema_version: 1, scope, command }, available, [tabId]);
      assert.deepEqual(review.scope, scope); assert.equal(review.command_sha256, browserToolCommandDigest(command));
      assert.equal(review.risk, browserToolPolicy(command).risk); assert.equal(review.permission, browserToolPolicy(command).permission);
      assert.equal(review.execution_authorized, false); reviews.push({ tool: command.tool, risk: review.risk, permission: review.permission });
    }
    await assert.rejects(client.reviewBrowserTool({ schema_version: 1, scope, command: { tool: 'share_page' } }, available, [tabId]), /native_tool_unavailable/);
    await assert.rejects(client.reviewBrowserTool({ schema_version: 1, scope: { ...scope, window_id: 'foreign' }, command: { tool: 'zoom_get' } }, available, [tabId]), /stale_native_tool_scope/);
    await assert.rejects(client.reviewBrowserTool({ schema_version: 1, scope, command: { tool: 'tab_close', tab_id: 'foreign' } }, available, [tabId]), /native_tool_tab_outside_scope/);
    for (const changed of [{ ...scope, profile_id: 'foreign' }, { ...scope, generation: 2 }, { ...scope, objective_revision: 2 }, { ...scope, observation_fingerprint: 'f'.repeat(64) }]) {
      const raw = await client.request('agent_review_browser_tool', { task_id: scope.task_id,
        proposal: { schema_version: 1, scope: changed, command: { tool: 'zoom_get' } }, available_tools: available, scoped_tabs: [tabId] });
      assert.equal(raw.type, 'agent_rejected');
    }
    assert.deepEqual(await client.getTaskState(scope.task_id), before);
    assert.equal(before.step_count, 0); assert.equal(before.status, 'Planning');
    const nativeReviewProof = { reviews, actualRustTaskWindowBinding: true, unchangedTaskStateAndActionCount: true,
      staleScopesRejectedByRust: true, unavailableToolRejected: true, foreignTabRejected: true, executionAuthorized: false };
    assert.ok(windowContextRegistry.beginWindowClose(owner));
    assert.ok(pageToolsDispatcher.getTaskToolContractCapabilities(scope).capabilities.every(capability => !capability.available));
    assert.ok(windowContextRegistry.cancelWindowClose(owner));
    const blocked = await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 1.25 });
    assert.equal(blocked.status, 'error'); assert.ok(blocked.error.includes('bloqueado'));
    assert.equal(view.webContents.getZoomFactor(), zoom);
    assert.equal(await view.webContents.executeJavaScript('document.body.textContent'), text);
    assert.equal(getBrowserTabs().size, 1); assert.equal(sideEffects, 0);
    const report = { passed: true, actualElectronWindowAndContents: true, actualWindowProfileRegistry: true,
      fixtureTabMap: true, rustTaskContractReviewExercised: true, nativeReviewProof, executionReady: false,
      platform: process.platform, arch: process.arch, manifest, foreignScopesRejected: true, closingWindowRejected: true,
      manualMutationStillBlocked: true, dialogs: 0, clipboardWrites: 0, zoomUnchanged: true, pageTextUnchanged: true, tabCountUnchanged: true };
    if (process.env.OYVYO_NATIVE_TOOL_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_TOOL_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native tool contract discovery smoke failed:', error); process.exitCode = 1; }
  finally {
    if (client) await client.stop(1500);
    dialog.showSaveDialog = originalDialog; clipboard.writeText = originalClipboard;
    pageToolsDispatcher.setAgentStatus(false, 'USER'); resetBrowserTabsForTests();
    registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})();
