/* Actual Electron find/zoom services + compiled SDK/Rust task authorization.
 * Planner and effect assessments are deterministic fixtures. No chat E2E,
 * file/clipboard/share effects or native-goal completion are claimed. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, clipboard, dialog } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-execution-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime , resetBrowserTabsForTests, registerBrowserTabForTests} = require('../main/tabs');
const { windowContextRegistry } = require('../profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0;
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>Native fixture</title><p>Public receipt</p><p>Public receipt</p>'); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
        const input = JSON.parse(body); assert.ok(input.messages.at(-1).content.includes('HOST NATIVE TOOL CAPABILITIES')); modelCalls++;
        response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ message: { content: JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null,
          value: JSON.stringify(command), thought: 'Requested native service state becomes observable', effect_dependency: 'independent' }) }, done: true }));
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'execution-profile', partition: 'persist:execution-profile', status: 'active' };
    const tabId = 'execution-tab', windowId = 'execution-window';
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    view = new WebContentsView({ webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    owner.contentView.addChildView(view); view.setBounds({ x: 0, y: 0, width: 800, height: 600 }); await view.webContents.loadURL(endpoint);
    windowContextRegistry.bindWindow(owner, profile); windowContextRegistry.bindWebContents(view.webContents, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => true });
    registerBrowserTabForTests(tabId, { id: tabId, profileId: profile.id, partition: profile.partition, windowId, view, url: endpoint, title: 'Native fixture', messages: [] });
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = () => { dialogs++; throw new Error('Save dialog is outside this smoke scope'); };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    view.webContents.printToPDF = () => { fileExports++; throw new Error('PDF is outside this smoke scope'); };
    pageToolsDispatcher.setAgentStatus(true, 'AI');
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    const planner = { provider: 'ollama', endpoint, model: 'native-executor-fixture' }, scope = { profileId: profile.id, tabId };
    async function observe(id, generation) {
      const observation = await client.observeTask(id, { ...scope, generation, url: view.webContents.getURL(), title: view.webContents.getTitle(),
        pageText: await view.webContents.executeJavaScript('document.body.textContent'), fields: [], nodes: [] });
      return { scope: { task_id: id, profile_id: profile.id, tab_id: tabId, window_id: windowId, objective_revision: 1, generation,
        observation_fingerprint: observation.observationFingerprint }, available_tools: [], scoped_tabs: [tabId] };
    }
    async function start(rules = []) {
      const id = `native-execution-${++taskCounter}`;
      await client.startTask(id, 'Inspect the requested native service', false, profile.id, tabId, 'direct_local_action', 40, rules, undefined, windowId);
      return observe(id, 1);
    }
    async function propose(context, value) {
      command = value;
      context.available_tools = pageToolsDispatcher.getTaskToolExecutionCapabilities(context.scope).capabilities.filter(item => item.available).map(item => item.tool);
      const decision = await client.nextTaskAction(context.scope.task_id, scope, planner, 5000, undefined, undefined, context);
      assert.equal(decision.kind, 'action'); return decision;
    }
    async function record(context, decision, result) {
      await client.recordTaskActionResult(context.scope.task_id, context.scope.generation, decision.action, 'Native service operational receipt; effect not attested', endpoint,
        result.executionStatus === 'succeeded', result.executionStatus === 'dispatched' ? 'dispatched' : result.executionStatus === 'succeeded' ? 'succeeded' : 'failed');
    }
    const results = [];
    for (const value of [{ tool: 'zoom_set', factor: 1.25 }, { tool: 'zoom_get' }, { tool: 'zoom_reset' }]) {
      const context = await start(), decision = await propose(context, value);
      const before = zoomWrites;
      const attempts = await Promise.all(Array.from({ length: value.tool === 'zoom_set' ? 2 : 1 }, () =>
        pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority: client, isCurrent: () => true })));
      const result = attempts.find(item => item.executionStatus === 'succeeded');
      assert.ok(result); assert.equal(attempts.filter(item => item.executionStatus === 'succeeded').length, 1);
      if (value.tool === 'zoom_set') { assert.equal(attempts.filter(item => item.executionStatus === 'denied').length, 1); assert.equal(zoomWrites - before, 1); }
      assert.equal(result.executionStatus, 'succeeded'); assert.equal(result.observation.kind, 'zoom');
      assert.equal(result.observation.factor, value.tool === 'zoom_reset' ? 1 : 1.25);
      const writes = zoomWrites;
      assert.equal((await pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority: client, isCurrent: () => true })).executionStatus, 'denied');
      assert.equal(zoomWrites, writes);
      assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 2 })).status, 'error');
      assert.equal(zoomWrites, writes);
      await record(context, decision, result); await client.cancelTask(context.scope.task_id);
      results.push({ tool: value.tool, status: result.executionStatus, factor: result.observation.factor, actualZoomWrites: writes - before, concurrentDuplicateRejected: value.tool === 'zoom_set', replayRejected: true, manualBusyGuardPreserved: true });
    }
    let context = await start();
    for (const value of [{ tool: 'find', text: 'Public receipt', match_case: false }, { tool: 'find_next', forward: false }, { tool: 'find_stop', keep_selection: false }]) {
      const decision = await propose(context, value);
      let listener, timer;
      const found = value.tool !== 'find_stop' ? new Promise((resolve, reject) => {
        listener = (_event, result) => { if (result.finalUpdate) { clearTimeout(timer); view.webContents.off('found-in-page', listener); resolve(result); } };
        view.webContents.on('found-in-page', listener); timer = setTimeout(() => { view.webContents.off('found-in-page', listener); reject(new Error('Native find result deadline')); }, 4000);
      }) : undefined;
      const result = await pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority: client, isCurrent: () => true });
      let matches;
      if (found) { assert.equal(result.executionStatus, 'dispatched'); const native = await found; assert.equal(native.requestId, result.observation.requestId); assert.equal(native.matches, 2); matches = native.matches; }
      else { assert.equal(result.executionStatus, 'dispatched'); assert.equal(result.observation.kind, 'find_stop_request'); }
      await record(context, decision, result); results.push({ tool: value.tool, status: result.executionStatus, ...(matches === undefined ? {} : { actualBrowserMatches: matches, actualBrowserRequestId: result.observation.requestId }) });
      if (value.tool !== 'find_stop') {
        const before = context.scope, next = await observe(before.task_id, before.generation + 1);
        await client.assessTaskEffect({ taskId: before.task_id, objectiveRevision: 1, actionId: decision.action.actionId, beforeGeneration: before.generation, afterGeneration: next.scope.generation,
          effect: 'uncertain', impact: 'uncertain', uncertainty: 'Native result is not yet part of the independent task observation contract.', assessor: 'local_reasoning',
          evidence: [{ generation: before.generation, source: 'page_observation', fingerprint: before.observation_fingerprint }, { generation: next.scope.generation, source: 'page_observation', fingerprint: next.scope.observation_fingerprint }] });
        context = next;
      }
    }
    await client.cancelTask(context.scope.task_id);
    for (const invalidation of ['cancelled-task', 'closing-window', 'changed-observation']) {
      const context = await start();
      const decision = await propose(context, { tool: 'zoom_set', factor: 2 }); const writes = zoomWrites;
      if (invalidation === 'cancelled-task') await client.cancelTask(context.scope.task_id);
      const authority = invalidation === 'closing-window' ? { beginNativeToolAction: async (input, action) => { const receipt = await client.beginNativeToolAction(input, action); windowContextRegistry.beginWindowClose(owner); return receipt; } } : client;
      const result = await pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority, isCurrent: () => invalidation !== 'changed-observation' });
      assert.equal(result.executionStatus, 'denied'); assert.equal(zoomWrites, writes);
      if (invalidation === 'closing-window') assert.ok(windowContextRegistry.cancelWindowClose(owner));
      await client.cancelTask(context.scope.task_id);
      results.push({ invalidation, deniedBeforeServiceEffect: true });
    }
    assert.equal(getBrowserTabs().size, 1); assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    const report = { passed: true, actualElectronServices: true, actualRustSingleUseDispatch: true, fixtureTabMap: true, fixturePlanner: true, fixtureEffectAssessment: 'uncertain only',
      chatEntryIntegrated: false, nativeGoalCompletionAttested: false, platform: process.platform, arch: process.arch, results, zoomWrites, findRequests, modelCalls,
      clipboardWrites, fileExports, dialogs, shareBackendAvailable: false };
    if (process.env.OYVYO_NATIVE_EXECUTION_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_EXECUTION_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error('Native execution smoke failed:', error); process.exitCode = 1;
  } finally {
    if (client) await client.stop(1500); clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER'); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native execution smoke failed:', error); process.exitCode = 1; app.exit(1); });
