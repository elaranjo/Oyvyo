/* Actual Electron readback and Rust validation. Planner/assessor/tab map are
 * fixtures. This does not exercise chat/runtime orchestration or model judgement. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, clipboard, dialog } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-observation-')); app.setPath('userData', temp);
const { createHash } = require('node:crypto');
const { findSessionManager } = require('../tools/find_session');
const { TASK_OBSERVATION } = require('../core/browser_task_runtime');
const { browserToolCommandDigest } = require('../tools/browser_task_contracts');
const { nativeToolObservationDigest } = require('../../dist/tools/native_tool_observation');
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
    async function observe(id, generation, nativeTool) {
      const observation = await client.observeTask(id, { ...scope, generation, url: view.webContents.getURL(), title: view.webContents.getTitle(),
        pageText: await view.webContents.executeJavaScript('document.body.textContent'), fields: [], nodes: [], ...(nativeTool ? { nativeTool } : {}) });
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
    async function readDocument() {
      const page = await view.webContents.executeJavaScriptInIsolatedWorld(975, [{ code: TASK_OBSERVATION }]);
      const stats = page.documentStats;
      return { documentId: stats.documentId, mutationEpoch: stats.mutationEpoch,
        documentGraph: createHash('sha256').update(JSON.stringify(stats.documentRoots ?? [stats.documentId])).digest('hex') };
    }
    function effect(context, decision, next, packet, confirmed = true) {
      return { taskId: context.scope.task_id, objectiveRevision: 1, actionId: decision.action.actionId,
        beforeGeneration: context.scope.generation, afterGeneration: next.scope.generation, effect: confirmed ? 'confirmed' : 'uncertain', impact: confirmed ? 'nonblocking' : 'uncertain',
        assessor: 'local_reasoning', ...(confirmed ? {} : { uncertainty: 'Native evidence does not support the commanded state.' }), evidence: [
          { generation: context.scope.generation, source: 'page_observation', fingerprint: context.scope.observation_fingerprint },
          { generation: next.scope.generation, source: 'page_observation', fingerprint: next.scope.observation_fingerprint },
          { generation: next.scope.generation, source: 'native_tool_observation', fingerprint: nativeToolObservationDigest(packet) }] };
    }
    function completion(next, packet, native = true) {
      return { taskId: next.scope.task_id, objectiveRevision: 1, generation: next.scope.generation, observationFingerprint: next.scope.observation_fingerprint,
        completed: true, status: 'complete', assessor: 'local_reasoning', explanation: 'Fixture evaluator compares current native evidence with its controlled objective.',
        ...(native ? {} : { quote: 'Public receipt' }), evidence: [{ generation: next.scope.generation, source: 'page_observation', fingerprint: next.scope.observation_fingerprint },
          ...(native ? [{ generation: next.scope.generation, source: 'native_tool_observation', fingerprint: nativeToolObservationDigest(packet) }] : [])] };
    }
    const results = [];
    for (const variant of ['correct', 'changed-factor', 'document-replaced', 'find', 'find-zero', 'find-mutated', 'find-next', 'find-session-replaced', 'find-stop']) {
      let context = await start();
      if (variant === 'find-next') {
        const first = { tool: 'find', text: 'Public receipt', match_case: false }, firstDecision = await propose(context, first);
        const firstResult = await pageToolsDispatcher.executeTaskTool({ context, action: firstDecision.action, authority: client, isCurrent: () => true, document: await readDocument() });
        await record(context, firstDecision, firstResult);
        const firstPacket = await pageToolsDispatcher.observeTaskTool({ before: context.scope, actionId: firstDecision.action.actionId, commandSha256: browserToolCommandDigest(first), readDocument });
        const next = await observe(context.scope.task_id, 2, firstPacket);
        await client.assessTaskEffect(effect(context, firstDecision, next, firstPacket)); context = next;
      }
      const value = variant === 'find-next' ? { tool: 'find_next', forward: true } : variant.startsWith('find') ? variant === 'find-stop' ? { tool: 'find_stop', keep_selection: false }
        : { tool: 'find', text: variant === 'find-zero' ? 'Absent controlled phrase' : 'Public receipt', match_case: false } : { tool: 'zoom_set', factor: 1.25 };
      const decision = await propose(context, value), document = await readDocument();
      const result = await pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority: client, isCurrent: () => true, document });
      assert.ok(['succeeded', 'dispatched'].includes(result.executionStatus));
      await record(context, decision, result);
      if (variant === 'changed-factor') actualZoom(2);
      if (variant === 'document-replaced') { const loaded = new Promise(resolve => view.webContents.once('did-finish-load', resolve)); view.webContents.reload(); await loaded; }
      if (variant === 'find-mutated') await view.webContents.executeJavaScript("document.body.append(document.createElement('hr'))");
      if (variant === 'find-session-replaced') findSessionManager.startFind('execution-tab', view.webContents, { text: 'Different controlled query' });
      const packet = await pageToolsDispatcher.observeTaskTool({ before: context.scope, actionId: decision.action.actionId,
        commandSha256: browserToolCommandDigest(value), readDocument });
      const positive = ['correct', 'find', 'find-zero', 'find-next'].includes(variant);
      if (variant === 'correct' || variant === 'changed-factor') { assert.equal(result.observation.factor, 1.25); assert.equal(packet.state.factor, variant === 'correct' ? 1.25 : 2); }
      else if (variant === 'find' || variant === 'find-zero' || variant === 'find-next') {
        assert.equal(packet.state.kind, 'find_result'); assert.equal(packet.state.matches, variant === 'find-zero' ? 0 : 2);
        assert.equal(packet.state.final_update, true); assert.equal(packet.state.request_id, result.observation.requestId);
      } else assert.equal(packet.state.kind, 'unavailable');
      const next = await observe(context.scope.task_id, context.scope.generation + 1, packet);
      await assert.rejects(client.assessTaskCompletion(completion(next, packet)));
      if (positive) {
        const wrong = effect(context, decision, next, packet); wrong.evidence[2].fingerprint = 'f'.repeat(64);
        await assert.rejects(client.assessTaskEffect(wrong));
        await client.assessTaskEffect(effect(context, decision, next, packet));
        await assert.rejects(client.assessTaskCompletion(completion(next, packet, false)));
        assert.equal((await client.assessTaskCompletion(completion(next, packet))).completed, true);
      } else {
        await assert.rejects(client.assessTaskEffect(effect(context, decision, next, packet)));
        await client.assessTaskEffect(effect(context, decision, next, packet, false));
        await assert.rejects(client.assessTaskCompletion(completion(next, packet)));
        await assert.rejects(client.assessTaskCompletion(completion(next, packet, false)));
      }
      await client.cancelTask(context.scope.task_id);
      results.push({ variant, tool: value.tool, currentState: packet.state, fixtureCompletionAccepted: positive });
    }
    assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    const report = { passed: true, actualElectronReadback: true, actualRustAuthority: true, fixtureTabMap: true, fixturePlanner: true, fixtureAssessor: true,
      documentWitness: 'TASK_OBSERVATION in Electron isolated world975', chatRuntimeIntegrated: false, realModelQualityAttested: false,
      platform: process.platform, arch: process.arch, results, modelCalls, clipboardWrites, fileExports, dialogs };
    if (process.env.OYVYO_NATIVE_OBSERVATION_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_OBSERVATION_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native observation smoke failed:', error); process.exitCode = 1; }
  finally {
    if (client) await client.stop(1500); clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER'); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native observation smoke failed:', error); app.exit(1); });
