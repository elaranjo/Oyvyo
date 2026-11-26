/* Production chat/native tab close and actual registered target lifecycle.
 * Planner, assessor, consent and anchor registration are fixtures; no scope
 * transition, rendered panel, real model quality or installed release claim. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-tab-close-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime, createTab, switchToTab, closeTab, closeTabForTask, getActiveTabIdForWindow, getTabDomainWindowId } = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { VisualPerceptionLayer } = require('../../dist/ai/visual_perception');
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime } = require('../../dist/main/chat');
const { sharedPermissionManager } = require('../../dist/agents/agent_permissions');
const { settingsCache } = require('../../dist/main/settings');
const { TASK_OBSERVATION } = require('../../dist/core/browser_task_runtime');
const { createHash } = require('node:crypto');
let admittedReceipt, uncertainAttribution = false;
let maxPromptBytes = 0, externalEffectAssessments = 0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0;
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(`<title>${request.url === '/' ? 'Native fixture' : 'Other controlled target'}</title><p>Public receipt</p><p>Public receipt</p>`); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
        try {
          const input = JSON.parse(body), prompt = input.messages.at(-1).content;
          assert.ok(!prompt.includes('Other controlled target'));
          response.setHeader('content-type', 'application/json');
          if (prompt.includes('Verify the consequence of one browser action')) {
            assert.ok(uncertainAttribution); assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after'));
            externalEffectAssessments++;
            response.end(JSON.stringify({ message: { content: JSON.stringify({ effect: 'uncertain', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'],
              uncertainty: 'Fixture external evaluator preserves uncertain attribution while current closure remains observable.' }) }, done: true })); return;
          }
          assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));
          maxPromptBytes = Math.max(maxPromptBytes, Buffer.byteLength(prompt)); assert.ok(Buffer.byteLength(prompt) <= 7000); modelCalls++;
          assert.ok(prompt.includes('resource_id=tabs supports native_state/tab_absent'));
          const action = { action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify(commandQueue.shift() ?? command), thought: 'The requested other tab is absent', effect_dependency: 'independent' };
          const expectation = { schema_version: 1, subject: { kind: 'native_resource', resource_id: 'tabs' }, predicate: { kind: 'native_state', state: { kind: 'tab_absent', tab_id: command.tab_id } } };
          response.end(JSON.stringify({ message: { content: JSON.stringify({ action, expectation }) }, done: true }));
        } catch { response.statusCode = 500; response.end(JSON.stringify({ error: 'unsupported_controlled_fixture_request' })); }
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'execution-profile', partition: 'persist:profile-execution-profile', status: 'active' };
    const tabId = 'execution-tab'; let windowId;
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    windowId = `window-${owner.id}`;
    windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => Boolean(activeExtensions?.isBusy), getBrowserSession: partition => session.fromPartition(partition), getBrowserManager: () => manager });
    require('../../dist/main/tabs').setCanvasBounds({ x: 0, y: 124, width: 800, height: 444 }, windowId);
    assert.ok(createTab(endpoint, profile, { id: tabId, targetWindowId: windowId, activation: 'foreground' }));
    assert.equal(switchToTab(tabId), true);
    view = getBrowserTabs().get(tabId).view;
    await view.webContents.loadURL(endpoint);
    assert.equal(getTabDomainWindowId(), windowId);
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = () => { dialogs++; throw new Error('Save dialog is outside this smoke scope'); };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    view.webContents.printToPDF = () => { fileExports++; throw new Error('PDF is outside this smoke scope'); };
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    assert.ok(client.status.capabilities.includes('agent.typed-effect-expectation.v1'));
    const baselines = [], observeTask = client.observeTask.bind(client);
    client.observeTask = async (...args) => { const value = args[1]?.content?.native_tabs_baseline; if (value) baselines.push(structuredClone(value)); return observeTask(...args); };
    const beginNative = client.beginNativeToolAction.bind(client);
    client.beginNativeToolAction = async (...args) => { const receipt = await beginNative(...args); admittedReceipt = structuredClone(receipt); return receipt; };
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager();
    manager.setActiveTabProvider(id => !id || id === tabId ? { tabId, webContents: view.webContents } : undefined);
    await manager.attachToTab(tabId);
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    const diagnostics = [], outgoing = [], evaluations = [];
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        const assessmentPrompt = messages.map(message => String(message.content)).join('\n');
        if (assessmentPrompt.includes('TASK COMPLETION ASSESSMENT') && !assessmentPrompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)')) return { response: JSON.stringify({ answer: null, status: 'pending', completed: false, quote: null, confidence: 1, evidence: ['page_after'], explanation: 'Controlled operation is pending.', next_requirement: { kind: 'action', missing_delivery: 'Close the controlled target tab', next_step: 'Use the authorized native tool and verify its readback' } }) };
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        const before = view.webContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(view.webContents.getZoomFactor(), before); manualBlocks++;
        const prompt = messages[0].content;
        assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)'));
        const state = JSON.parse(prompt.match(/HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Native delivery|HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Cite only/).slice(1).find(Boolean));
        const completion = prompt.includes('TASK COMPLETION ASSESSMENT');
        evaluations.push({ completion, state, pageQuoteRequired: false });
        const pending = completion && nextOccurrenceMode && ++goalChecks === 1;
        return { response: JSON.stringify(completion ? {answer:(!pending)?{schema_version:1,text:('The current controlled native readback satisfies the requested browser service state.')}:null, next_requirement: pending ? { kind: 'action', missing_delivery: 'Next matching occurrence has not been inspected', next_step: 'Inspect the next match using current native session evidence' } : null, status: pending ? 'pending' : 'complete', completed: !pending, quote: null, confidence: 0.99,
          evidence: ['page_after', 'native_after'], explanation: 'The current controlled native readback satisfies the requested browser service state.' }
          : { effect: uncertainAttribution ? 'uncertain' : 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'], uncertainty: uncertainAttribution ? 'Current closure is observable, but this fixture leaves its causal attribution uncertain.' : null }) };
      } };
    const extensions = { isBusy: false, embeddedModels: reasoning, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => diagnostics.push(item) });
    let approved = true, approvalRequests = 0, manualCloseBlocks = 0;
    sharedPermissionManager.setRequestHandler(request => {
      approvalRequests++;
      assert.equal(request.command.type, 'nativeTool'); assert.equal(request.risk, 'mutating');
      assert.equal(request.command.data.tool, 'tab_close');
      assert.equal(request.target.tagName, 'tab'); assert.equal(request.target.text, getBrowserTabs().get(request.command.data.tab_id).title.trim());
      assert.equal(closeTab(request.command.data.tab_id), false); manualCloseBlocks++;
      assert.equal(closeTab(request.command.data.tab_id, { taskPermit: {}, includePinned: true, confirmSensitive: true }), false); manualCloseBlocks++;
      sharedPermissionManager.resolve(request.id, approved);
    });
    const results = [];
    for (const variant of ['approved', 'declined']) {
      const consent = variant !== 'declined'; approved = consent; uncertainAttribution = variant === 'uncertain-attribution';
      const targetId = createTab(endpoint + '/other', profile, { targetWindowId: windowId, activation: 'background' });
      assert.ok(targetId); const target = getBrowserTabs().get(targetId), targetContents = target.view.webContents;
      if (target.view.webContents.isLoading()) await new Promise(resolve => target.view.webContents.once('did-finish-load', resolve));
      assert.equal(getActiveTabIdForWindow(windowId), tabId);
      command = { tool: 'tab_close', tab_id: targetId }; commandQueue = [command];
      const beforeCalls = modelCalls, beforeEval = evaluations.length, beforeDiagnostics = diagnostics.length, beforeBaseline = baselines.length;
      const result = await handleChatInput('Feche a outra aba desta janela', tabId);
      if (result.success !== consent) console.error('FIXTURE_FAILURE', JSON.stringify({ result, diagnostics: diagnostics.slice(beforeDiagnostics), baseline: baselines.slice(beforeBaseline), modelCalls, approvalRequests, evaluations }));
      assert.equal(result.success, consent, JSON.stringify(getBrowserTabs().get(tabId).messages.at(-1)));
      assert.equal(modelCalls - beforeCalls, 1);
      assert.ok(baselines.slice(beforeBaseline).some(item => item.active_tab_id === tabId && item.tab_ids.includes(tabId) && item.tab_ids.includes(targetId)));
      assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
      assert.equal(getActiveTabIdForWindow(windowId), tabId); assert.equal(manager.getCurrentTabId(), undefined);
      assert.equal(getBrowserTabs().has(targetId), !consent); assert.equal(targetContents.isDestroyed(), consent);
      if (consent) {
        const accepted = diagnostics.slice(beforeDiagnostics).find(item => item.event === 'rust-effect-assessed');
        assert.equal(accepted.effect, uncertainAttribution ? 'uncertain' : 'confirmed');
        if (uncertainAttribution) assert.equal(accepted.assessor, 'external_reasoning');
        assert.equal(evaluations.length - beforeEval, 2);
        assert.deepEqual(evaluations.at(-1).state, { kind: 'tabs', tab_count: 1, active_tab_id: tabId, task_tab_present: true, expected_tab_id: targetId, expected_tab_present: false });
        const replacement = createTab(endpoint + '/replacement', profile, { id: targetId, targetWindowId: windowId, activation: 'background' });
        assert.equal(replacement, targetId);
        const replacementContents = getBrowserTabs().get(replacement).view.webContents;
        if (replacementContents.isLoading()) await new Promise(resolve => replacementContents.once('did-finish-load', resolve));
        assert.equal(await closeTabForTask(admittedReceipt.scope, targetId, structuredClone(admittedReceipt), () => true), 'denied');
        assert.equal(replacementContents.isDestroyed(), false); assert.equal(closeTab(replacement), true);
      } else { assert.equal(evaluations.length - beforeEval, 0); assert.equal(closeTab(targetId), true); }
      results.push({ variant, consent, effectAttributionUncertain: uncertainAttribution, actualTargetClosed: consent, taskAnchorRetained: true, assessments: evaluations.length - beforeEval, busyReleased: true });
    }
    assert.equal(approvalRequests, 2); assert.equal(manualCloseBlocks, 4); assert.equal(genericExecutions, 0); assert.equal(pins, unpins);
    assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    const report = { passed: true, productionChatRuntime: true, actualSharedTabCloseAndLifecycle: true, actualBrowserManagerIsolatedCdp: true, actualRustAuthority: true, typedFixtureGate: true,
      fixturePlanner: true, fixtureAssessor: true, fixtureConsent: true, anchorTabCreatedByProductionService: true, targetTabsCreatedByProductionService: true,
      renderedUiVerified: false, taskScopeTransitionImplemented: false, selfCloseCreateActivateTested: false, realModelQualityAttested: false,
      platform: process.platform, arch: process.arch, baselineCount: baselines.length, results, recreatedIdReceiptReplayDenied: true, localConsentTargetLabel: true, targetLabelExcludedFromModelRequests: true, approvalRequests, manualCloseBlocks, modelCalls, externalEffectAssessments, maxPromptBytes, genericExecutions, clipboardWrites, fileExports, dialogs };
    if (process.env.OYVYO_TAB_CLOSE_REPORT) fs.writeFileSync(process.env.OYVYO_TAB_CLOSE_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native tab close smoke failed:', error); process.exitCode = 1; }
  finally {
    sharedPermissionManager.cancelAll(); sharedPermissionManager.setRequestHandler(() => {});
    if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} });
    for (const tab of getBrowserTabs().values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false });
    getBrowserTabs().clear(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (owner && !owner.isDestroyed()) owner.destroy(); if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native tab close smoke failed:', error); app.exit(1); });
